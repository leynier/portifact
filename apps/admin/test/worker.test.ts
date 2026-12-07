// The admin panel's Worker (decision 0030): the Access check refuses everything but a valid
// token of the configured application naming an allowed email, on every path; the API is read
// only, records its views and searches, and never returns content.
import { env } from "cloudflare:test";
import { regionsFromEnv, schema } from "@portifact/db";
import { type CryptoKey, exportJWK, generateKeyPair, type JWK, SignJWT } from "jose";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ACCESS_HEADER, accessKeyFetches, clearAccessKeyCache } from "../src/worker/access.ts";
import type { Env } from "../src/worker/env.ts";
import productionWorker, { ADMIN_CSP, createAdminWorker } from "../src/worker/index.ts";

const NOW = Date.UTC(2026, 11, 6, 12);
const ISSUER = "https://team.cloudflareaccess.com";
const AUD = "a".repeat(64);
const CERTS = `${ISSUER}/cdn-cgi/access/certs`;
const ORIGIN = "https://admin.portifact.com";

let signing: CryptoKey;
let other: CryptoKey;
let publicJwk: JWK;
let certsCalls: string[] = [];
let certsUp = true;
let clock = NOW;

async function keys() {
  const pair = await generateKeyPair("RS256", { extractable: true });
  const stranger = await generateKeyPair("RS256", { extractable: true });
  signing = pair.privateKey;
  other = stranger.privateKey;
  publicJwk = { ...(await exportJWK(pair.publicKey)), kid: "k1", alg: "RS256", use: "sig" };
}

const worker = createAdminWorker({
  fetch: async (input) => {
    certsCalls.push(input);
    if (!certsUp) return new Response("down", { status: 503 });
    if (input !== CERTS) return new Response("nope", { status: 404 });
    return Response.json({ keys: [publicJwk, { kty: "EC", kid: "ec" }] });
  },
  now: () => clock,
});

interface Claims {
  email?: unknown;
  aud?: string | string[];
  iss?: string;
  exp?: number;
  iat?: number;
}

async function token(claims: Claims = {}, key: CryptoKey = signing, kid = "k1") {
  const body: Record<string, unknown> = {
    email: "ops@example.com",
    aud: [AUD],
    iss: ISSUER,
    iat: Math.floor(NOW / 1000) - 10,
    exp: Math.floor(NOW / 1000) + 3600,
    ...claims,
  };
  return new SignJWT(body).setProtectedHeader({ alg: "RS256", kid }).sign(key);
}

function request(path: string, jwt: string | null, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  if (jwt !== null) headers.set(ACCESS_HEADER, jwt);
  if (path.startsWith("/api") && !headers.has("sec-fetch-site")) {
    headers.set("sec-fetch-site", "same-origin");
  }
  return new Request(`${ORIGIN}${path}`, { ...init, headers });
}

const call = (req: Request, bindings: Partial<Env> = {}) =>
  worker.fetch(req, { ...(env as unknown as Env), ...bindings });

async function adminEvents() {
  return regionsFromEnv(env).global.select().from(schema.adminEvents);
}

beforeAll(keys);
beforeEach(() => {
  clearAccessKeyCache();
  certsCalls = [];
  certsUp = true;
  clock = NOW;
});
afterEach(() => clearAccessKeyCache());

describe("the Access check", () => {
  it("lets a valid token with an allowed email in, on pages and the API", async () => {
    const jwt = await token();
    const page = await call(request("/", jwt));
    expect(page.status).toBe(200);
    expect(page.headers.get("content-security-policy")).toBe(ADMIN_CSP);
    expect(page.headers.get("x-frame-options")).toBe("DENY");
    expect(await page.text()).toContain("Portifact admin");
    const me = await call(request("/api/me", jwt));
    expect(me.status).toBe(200);
    const signedInAt = (Math.floor(NOW / 1000) - 10) * 1000;
    expect(await me.json()).toEqual({
      email: "ops@example.com",
      signedInAt,
      canActUntil: signedInAt + 3_600_000,
    });
    expect(me.headers.get("cache-control")).toBe("no-store");
  });

  it("accepts an audience given as a string and an email in another case", async () => {
    const me = await call(request("/api/me", await token({ aud: AUD, email: "OPS@example.com" })));
    expect(await me.json()).toMatchObject({ email: "ops@example.com" });
  });

  const refused: [string, () => Promise<string | null>][] = [
    ["no token", async () => null],
    ["a token that is not a JWT", async () => "not-a-token"],
    [
      "an expired token",
      () => token({ exp: Math.floor(NOW / 1000) - 120, iat: Math.floor(NOW / 1000) - 7200 }),
    ],
    [
      "a token issued more than a minute in the future",
      () => token({ iat: Math.floor(NOW / 1000) + 61 }),
    ],
    [
      "a token issued two minutes in the future",
      () => token({ iat: Math.floor(NOW / 1000) + 121 }),
    ],
    ["a token for another application", () => token({ aud: ["b".repeat(64)] })],
    ["a token from another issuer", () => token({ iss: "https://other.cloudflareaccess.com" })],
    ["a token signed by another key", () => token({}, other)],
    ["a token signed by an unknown key", () => token({}, other, "k2")],
    ["an email that is not allowed", () => token({ email: "someone@example.com" })],
    ["a token without an email", () => token({ email: undefined })],
    ["an email that is not a string", () => token({ email: ["ops@example.com"] })],
  ];
  for (const [label, make] of refused) {
    it(`refuses ${label}, everywhere, with one body`, async () => {
      const jwt = await make();
      for (const path of ["/", "/assets/app.js", "/api/me", "/api/users/u1"]) {
        const response = await call(request(path, jwt));
        expect(response.status, path).toBe(403);
        expect(await response.json()).toEqual({
          error: { code: "forbidden", message: "Forbidden." },
        });
      }
      expect(await adminEvents()).toEqual([]);
    });
  }

  it("refuses a token signed with another algorithm", async () => {
    const hs = await new SignJWT({ email: "ops@example.com", aud: [AUD], iss: ISSUER })
      .setProtectedHeader({ alg: "HS256", kid: "k1" })
      .setIssuedAt()
      .setExpirationTime("1h")
      .sign(new TextEncoder().encode("x".repeat(32)));
    expect((await call(request("/api/me", hs))).status).toBe(403);
  });

  it("fails closed when the configuration is missing or unusable", async () => {
    const jwt = await token();
    for (const bindings of [
      { ADMIN_EMAILS: "" },
      { ADMIN_EMAILS: "ops@example.com, not-an-address" },
      { ACCESS_AUD: "" },
      { ACCESS_TEAM_DOMAIN: "https://evil.example.com" },
    ] as Partial<Env>[]) {
      const response = await call(request("/api/me", jwt), bindings);
      expect(response.status, JSON.stringify(bindings)).toBe(403);
    }
    expect(certsCalls).toEqual([]);
  });

  it("ignores Portifact's own session cookie and bearer tokens", async () => {
    const response = await call(
      request("/api/me", null, {
        headers: {
          cookie: "__Secure-better-auth.session_token=abc",
          authorization: "Bearer pfst_x",
        },
      }),
    );
    expect(response.status).toBe(403);
  });

  it("fetches the team's keys once, then from the cache", async () => {
    const jwt = await token();
    await Promise.all([call(request("/api/me", jwt)), call(request("/api/me", jwt))]);
    await call(request("/api/me", jwt));
    expect(accessKeyFetches()).toBe(1);
    expect(certsCalls).toEqual([CERTS]);
  });

  it("refuses everyone while the keys cannot be fetched, without asking again at once", async () => {
    certsUp = false;
    const jwt = await token();
    expect((await call(request("/api/me", jwt))).status).toBe(403);
    expect((await call(request("/api/me", jwt))).status).toBe(403);
    expect(accessKeyFetches()).toBe(1);
  });

  it("stops trusting a cached key set once it expired and the refresh failed", async () => {
    const jwt = await token({ exp: Math.floor(NOW / 1000) + 3 * 3600 });
    expect((await call(request("/api/me", jwt))).status).toBe(200);
    certsUp = false;
    clock = NOW + 60 * 60_000 + 1;
    expect((await call(request("/api/me", jwt))).status).toBe(403);
    // The failed refresh holds the next attempt back a minute; the set stays unused meanwhile.
    clock += 30_000;
    expect((await call(request("/api/me", jwt))).status).toBe(403);
    expect(accessKeyFetches()).toBe(2);
    certsUp = true;
    clock += 31_000;
    expect((await call(request("/api/me", jwt))).status).toBe(200);
    expect(accessKeyFetches()).toBe(3);
  });

  it("accepts a token issued within the minute of clock difference", async () => {
    const jwt = await token({ iat: Math.floor(NOW / 1000) + 59 });
    expect((await call(request("/api/me", jwt))).status).toBe(200);
  });

  it("asks once again for a key it does not know, at most once a minute", async () => {
    const jwt = await token();
    expect((await call(request("/api/me", jwt))).status).toBe(200);
    expect((await call(request("/api/me", await token({}, other, "k9")))).status).toBe(403);
    expect(accessKeyFetches()).toBe(1);
  });
});

describe("the API", () => {
  let jwt: string;
  beforeAll(async () => {
    jwt = await token();
  });

  it("refuses requests another site made the browser send", async () => {
    clearAccessKeyCache();
    for (const site of ["cross-site", "same-site", "none"]) {
      const response = await call(request("/api/me", jwt, { headers: { "sec-fetch-site": site } }));
      expect(response.status, site).toBe(403);
    }
    const missing = new Request(`${ORIGIN}/api/me`, { headers: { [ACCESS_HEADER]: jwt } });
    expect((await call(missing)).status).toBe(403);
  });

  it("records a detail view before answering it, with the Access email and the ID", async () => {
    const before = (await adminEvents()).length;
    const response = await call(request("/api/users/u_missing", jwt));
    expect(response.status).toBe(404);
    const events = await adminEvents();
    expect(events).toHaveLength(before + 1);
    expect(events.at(-1)).toMatchObject({
      actorEmail: "ops@example.com",
      kind: "view.user",
      targetId: "u_missing",
      at: NOW,
    });
  });

  it("records each kind of detail page", async () => {
    for (const [path, kind] of [
      ["/api/workspaces/acme", "view.workspace"],
      ["/api/artifacts/abcdefghij", "view.artifact"],
      ["/api/reports/rep_1", "view.report"],
    ] as const) {
      expect((await call(request(path, jwt))).status).toBe(404);
      expect((await adminEvents()).at(-1)).toMatchObject({ kind, targetId: path.split("/")[3] });
    }
  });

  it("records a search's kind but never what was searched for", async () => {
    const response = await call(
      request("/api/users", jwt, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ query: "someone@example.com", cursor: null }),
      }),
    );
    expect(response.status).toBe(200);
    const workspaces = await call(
      request("/api/workspaces", jwt, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ query: "acme" }),
      }),
    );
    expect(workspaces.status).toBe(200);
    const owner = await call(request("/api/artifacts?owner=u_someone", jwt));
    expect(owner.status).toBe(200);
    const events = await adminEvents();
    expect(events.slice(-3).map((event) => [event.kind, event.targetId])).toEqual([
      ["search.users", null],
      ["search.workspaces", null],
      ["search.artifacts", null],
    ]);
    expect(JSON.stringify(events)).not.toContain("someone@example.com");
    expect(JSON.stringify(events)).not.toContain("u_someone");
  });

  it("records nothing for a list without a search", async () => {
    const before = (await adminEvents()).length;
    const list = await call(
      request("/api/users", jwt, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      }),
    );
    expect(list.status).toBe(200);
    expect(await list.json()).toMatchObject({ items: [] });
    for (const path of [
      "/api/home",
      "/api/budget",
      "/api/artifacts?state=active&region=eu",
      "/api/reports?status=open",
      "/api/suspensions",
      "/api/holds?all=1",
      "/api/findings",
      "/api/suppressions",
      "/api/domains",
      "/api/blocked",
      "/api/log",
    ]) {
      const response = await call(request(path, jwt));
      expect(response.status, path).toBe(200);
    }
    expect((await adminEvents()).length).toBe(before);
  });

  it("refuses bad input without recording it", async () => {
    const before = (await adminEvents()).length;
    const bad: [string, RequestInit][] = [
      ["/api/users", { method: "POST", body: "{}" }],
      [
        "/api/users",
        { method: "POST", headers: { "content-type": "application/json" }, body: "{" },
      ],
      [
        "/api/users",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ query: 1 }),
        },
      ],
      ["/api/artifacts?state=nope", {}],
      ["/api/artifacts?region=mars", {}],
      ["/api/artifacts?owner=someone@example.com", {}],
      ["/api/reports?status=closed", {}],
    ];
    for (const [path, init] of bad) {
      expect((await call(request(path, jwt, init))).status, path).toBe(400);
    }
    expect((await call(request("/api/users/someone@example.com", jwt))).status).toBe(404);
    expect((await call(request("/api/users/a/b", jwt))).status).toBe(404);
    expect((await call(request("/api/nothing", jwt))).status).toBe(404);
    expect((await call(request("/api/nothing/x", jwt))).status).toBe(404);
    expect((await call(request("/api/me", jwt, { method: "DELETE" }))).status).toBe(405);
    expect((await call(request("/", jwt, { method: "POST" }))).status).toBe(405);
    expect((await adminEvents()).length).toBe(before);
  });

  it("answers a detail that exists, with metadata only", async () => {
    const global = regionsFromEnv(env).global;
    await global.insert(schema.users).values({
      id: "u_shown",
      name: "Shown",
      email: "shown@example.com",
      emailVerified: true,
      createdAt: new Date(NOW),
      updatedAt: new Date(NOW),
    });
    await global
      .insert(schema.abuseReports)
      .values({ id: "rep_shown", artifactId: "abcdefghij", reason: "spam", details: "look" });
    const user = await call(request("/api/users/u_shown", jwt));
    expect(await user.json()).toMatchObject({ id: "u_shown", email: "shown@example.com" });
    const report = await call(request("/api/reports/rep_shown", jwt));
    expect(await report.json()).toMatchObject({ id: "rep_shown", details: "look" });
    const log = await call(request("/api/log", jwt));
    const body = (await log.json()) as { items: { kind: string; targetId: string }[] };
    expect(body.items).toContainEqual(
      expect.objectContaining({ kind: "view.report", targetId: "rep_shown" }),
    );
  });

  it("does not serve a view it could not record", async () => {
    const failing = {
      ...(env as unknown as Env),
      DB: new Proxy(env.DB, {
        get(target, property) {
          if (property === "prepare") {
            return (query: string) => {
              if (query.includes("admin_events")) throw new Error("D1_ERROR: down");
              return target.prepare(query);
            };
          }
          const value = Reflect.get(target, property);
          return typeof value === "function" ? value.bind(target) : value;
        },
      }),
    } as Env;
    const response = await worker.fetch(request("/api/users/u_shown", jwt), failing);
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: { code: "internal", message: "Something went wrong." },
    });
  });
});

describe("the deployed entry", () => {
  it("checks Access with the platform's clock and fetch, which never reach Cloudflare here", async () => {
    clearAccessKeyCache();
    const live = env as unknown as Env;
    expect((await productionWorker.fetch(request("/", null), live)).status).toBe(403);
    // A well-formed token makes it fetch the team's keys; the test network refuses, so it is
    // refused too.
    expect((await productionWorker.fetch(request("/", await token()), live)).status).toBe(403);
    expect(accessKeyFetches()).toBe(1);
  });
});
