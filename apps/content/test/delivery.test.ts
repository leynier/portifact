import { createExecutionContext, env, waitOnExecutionContext } from "cloudflare:test";
import { regionsFromEnv, schema } from "@portifact/db";
import { beforeEach, describe, expect, it, vi } from "vitest";
import worker, { artifactIdFromHost, handle, requestedPath } from "../src/index.ts";

const ID = "k7d2qm4xab";
const ORIGIN = `https://${ID}.portifact.dev`;
const NOW = Date.UTC(2026, 10, 8, 12);
const DAY = 86_400_000;
const sha = (c: string) => c.repeat(64);

const files = {
  "index.html": { body: "<h1>Plan</h1>", type: "text/html; charset=utf-8", hash: sha("a") },
  "docs/index.html": { body: "<h1>Docs</h1>", type: "text/html; charset=utf-8", hash: sha("b") },
  "assets/app.js": { body: "console.log('hi')", type: "text/javascript", hash: sha("c") },
  "data.txt": { body: "0123456789", type: "text/plain; charset=utf-8", hash: sha("d") },
} as const;

async function seed(overrides: Partial<typeof schema.artifacts.$inferInsert> = {}) {
  const db = regionsFromEnv(env).get("default").db;
  for (const table of ["version_files", "versions", "objects", "artifacts"]) {
    await env.DB.exec(`DELETE FROM ${table}`);
  }
  await db.insert(schema.artifacts).values({
    id: ID,
    ownerId: "u_owner",
    type: "site",
    name: "Plan",
    state: "active",
    accessMode: "public",
    currentVersionId: "v1",
    expiresAt: NOW + 10 * DAY,
    ...overrides,
  });
  await db.insert(schema.versions).values({
    id: "v1",
    artifactId: ID,
    number: 1,
    authorId: "u_owner",
    entrypoint: "index.html",
    publishedBytes: 60,
  });
  for (const [path, file] of Object.entries(files)) {
    const key = `objects/u_owner/${file.hash}`;
    await env.ARTIFACTS.put(key, file.body);
    await db.insert(schema.objects).values({
      ownerId: "u_owner",
      sha256: file.hash,
      size: file.body.length,
      r2Key: key,
      state: "verified",
    });
    await db.insert(schema.versionFiles).values({
      versionId: "v1",
      kind: "published",
      path,
      ownerId: "u_owner",
      sha256: file.hash,
      size: file.body.length,
      contentType: file.type,
    });
  }
  // A private source file shares an object with a published file but must never be served.
  await db.insert(schema.versionFiles).values({
    versionId: "v1",
    kind: "source",
    path: "src/secret.ts",
    ownerId: "u_owner",
    sha256: sha("a"),
    size: 13,
    contentType: "text/plain",
  });
}

function get(path: string, init: RequestInit = {}, origin = ORIGIN) {
  return handle(new Request(`${origin}${path}`, init), env, NOW);
}

describe("artifact delivery", () => {
  beforeEach(() => seed());

  it("serves the entrypoint at the root with security headers", async () => {
    const response = await get("/");
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("<h1>Plan</h1>");
    expect(Object.fromEntries(response.headers)).toMatchObject({
      "content-type": "text/html; charset=utf-8",
      "x-content-type-options": "nosniff",
      "x-robots-tag": "noindex",
      "cache-control": "no-cache",
      "cross-origin-resource-policy": "same-site",
      "content-security-policy": "frame-ancestors 'self' https://app.portifact.com",
      etag: `"${sha("a")}"`,
      "content-length": "13",
    });
  });

  it("gives unfurlers only escaped public metadata, the voluntary alias and a safe cover", async () => {
    await seed({ name: 'Research & "</title><script>bad</script>' });
    const db = regionsFromEnv(env).get("default").db;
    const headers = { "User-Agent": "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)" };
    const generic = await get("/?private=hidden", { headers });
    expect(generic.headers.get("cache-control")).toContain("no-store");
    expect(generic.headers.get("vary")).toContain("User-Agent");
    const text = await generic.text();
    expect(text).toContain('property="og:title" content="Research &amp; &quot;&lt;/title&gt;');
    expect(text).toContain('property="og:image" content="https://portifact.com/brand/symbol.png"');
    expect(text).not.toMatch(/<script>|u_owner|private=hidden/);
    await db.insert(schema.galleryListings).values({
      artifactId: ID,
      versionId: "v1",
      profileId: crypto.randomUUID(),
      byline: "Design team",
      ownerId: "u_owner",
      lifecycleGeneration: 1,
      policyGeneration: 1,
      category: "design",
      listedAt: NOW,
    });
    await db.insert(schema.versionFiles).values({
      versionId: "v1",
      kind: "published",
      path: "portifact-preview.png",
      ownerId: "u_owner",
      sha256: sha("a"),
      size: 13,
      contentType: "image/png",
    });
    const card = await (await get("/", { headers })).text();
    expect(card).toContain("Design team");
    expect(card).toContain(`${ORIGIN}/portifact-preview.png`);
    expect(await (await get("/", { headers, method: "HEAD" })).text()).toBe("");
    expect(await (await get("/data.txt", { headers })).text()).toBe(files["data.txt"].body);
    expect(
      await (await get("/", { headers: { ...headers, "Sec-Fetch-Dest": "empty" } })).text(),
    ).toBe("<h1>Plan</h1>");
  });

  it("never distinguishes private, unavailable and unknown artifacts in link previews", async () => {
    const init = { headers: { "User-Agent": "WhatsApp/2.0", Cookie: "__Host-pf_read=ignored" } };
    const missing = await (await get("/", init, "https://aaaaaaaaaa.portifact.dev")).text();
    expect(missing).toContain('property="og:title" content="Portifact"');
    expect(missing).not.toContain("og:url");
    for (const override of [
      { accessMode: "restricted" },
      { state: "suspended" },
      { expiresAt: NOW - 1 },
    ] as const) {
      await seed(override);
      expect(await (await get("/", init)).text()).toBe(missing);
    }
  });

  it("serves files and directory indexes", async () => {
    expect(await (await get("/assets/app.js")).text()).toBe("console.log('hi')");
    expect(await (await get("/docs/")).text()).toBe("<h1>Docs</h1>");
    expect(await (await get("/docs")).text()).toBe("<h1>Docs</h1>");
  });

  it("returns 404 for missing files and private sources", async () => {
    expect((await get("/missing.css")).status).toBe(404);
    expect((await get("/src/secret.ts")).status).toBe(404);
  });

  it("refuses traversal, reserved and malformed paths", async () => {
    expect((await get("/%2e%2e/%2e%2e/etc/passwd")).status).toBe(404);
    expect((await get("/__portifact/anything")).status).toBe(404);
    expect((await get("/%E0%A4%A")).status).toBe(404);
  });

  it("only serves hosts that are artifact origins", async () => {
    expect((await get("/", {}, "https://portifact.dev")).status).toBe(404);
    expect((await get("/", {}, `https://a.${ID}.portifact.dev`)).status).toBe(404);
    expect((await get("/", {}, `https://${ID}.example.com`)).status).toBe(404);
  });

  it("answers revalidation with 304 when the ETag matches", async () => {
    const response = await get("/", { headers: { "If-None-Match": `"${sha("a")}"` } });
    expect(response.status).toBe(304);
    expect(response.headers.get("etag")).toBe(`"${sha("a")}"`);
    expect(await response.text()).toBe("");
  });

  // The edge weakens the ETag of what it compresses, so browsers revalidate with `W/"…"`.
  it.each([
    ["weak", `W/"${sha("d")}"`],
    ["a list", `"${sha("a")}", W/"${sha("d")}"`],
    ["any", "*"],
  ])("answers 304 without reading storage for a matching If-None-Match: %s", async (_, tag) => {
    const read = vi.spyOn(env.ARTIFACTS, "get");
    try {
      const headers = { "If-None-Match": tag };
      for (const init of [
        { headers },
        { headers, method: "HEAD" },
        // If-None-Match is evaluated before Range (RFC 9110, section 13.2.2).
        { headers: { ...headers, Range: "bytes=2-5" } },
      ]) {
        const response = await get("/data.txt", init);
        expect(response.status).toBe(304);
        expect(response.headers.get("etag")).toBe(`"${sha("d")}"`);
        expect(response.headers.get("cache-control")).toBe("no-cache");
        expect(response.headers.get("content-range")).toBeNull();
        expect(await response.text()).toBe("");
      }
      expect(read).not.toHaveBeenCalled();
    } finally {
      read.mockRestore();
    }
  });

  it.each([
    ["another weak tag", `W/"${sha("a")}"`],
    ["malformed", `W/${sha("d")}`],
  ])("sends the file or the range when If-None-Match does not match: %s", async (_, tag) => {
    const headers = { "If-None-Match": tag };
    const whole = await get("/data.txt", { headers });
    expect(whole.status).toBe(200);
    expect(await whole.text()).toBe("0123456789");
    const head = await get("/data.txt", { headers, method: "HEAD" });
    expect(head.status).toBe(200);
    expect(head.headers.get("content-length")).toBe("10");
    const part = await get("/data.txt", { headers: { ...headers, Range: "bytes=2-5" } });
    expect(part.status).toBe(206);
    expect(await part.text()).toBe("2345");
  });

  it("answers a missing file with 404 whatever If-None-Match says", async () => {
    expect((await get("/missing.css", { headers: { "If-None-Match": "*" } })).status).toBe(404);
  });

  it("answers HEAD without a body", async () => {
    const response = await get("/data.txt", { method: "HEAD" });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-length")).toBe("10");
    expect(await response.text()).toBe("");
  });

  it("serves byte ranges", async () => {
    const response = await get("/data.txt", { headers: { Range: "bytes=2-5" } });
    expect(response.status).toBe(206);
    expect(response.headers.get("content-range")).toBe("bytes 2-5/10");
    expect(await response.text()).toBe("2345");
    const open = await get("/data.txt", { headers: { Range: "bytes=7-" } });
    expect(open.headers.get("content-range")).toBe("bytes 7-9/10");
    expect(await open.text()).toBe("789");
  });

  it("serves suffix ranges", async () => {
    const response = await get("/data.txt", { headers: { Range: "bytes=-3" } });
    expect(response.status).toBe(206);
    expect(response.headers.get("content-range")).toBe("bytes 7-9/10");
    expect(await response.text()).toBe("789");
  });

  it("resumes a download only while the file is the one the client holds", async () => {
    const resume = (tag: string) =>
      get("/data.txt", { headers: { Range: "bytes=4-", "If-Range": tag } });
    const same = await resume(`"${sha("d")}"`);
    expect(same.status).toBe(206);
    expect(same.headers.get("content-range")).toBe("bytes 4-9/10");
    expect(await same.text()).toBe("456789");
    for (const tag of [
      `"${sha("a")}"`,
      // The edge weakens the tag of what it compresses; a weak tag proves no bytes.
      `W/"${sha("d")}"`,
      `"${sha("a")}", "${sha("d")}"`,
      sha("d"),
      "*",
      "Sun, 08 Nov 2026 12:00:00 GMT",
    ]) {
      const whole = await resume(tag);
      expect(whole.status, tag).toBe(200);
      expect(whole.headers.get("content-range")).toBeNull();
      expect(whole.headers.get("content-length")).toBe("10");
      expect(await whole.text()).toBe("0123456789");
    }
  });

  it("answers a range outside the file with 416 and its size, without reading storage", async () => {
    const read = vi.spyOn(env.ARTIFACTS, "get");
    try {
      for (const range of [
        "bytes=10-",
        "bytes=10-20",
        "bytes=999999999999999999999-",
        "bytes=-0",
      ]) {
        const response = await get("/data.txt", { headers: { Range: range } });
        expect(response.status, range).toBe(416);
        expect(response.headers.get("content-range")).toBe("bytes */10");
        expect(response.headers.get("cache-control")).toBe("no-cache");
        expect(await response.text()).toBe("");
      }
      expect(read).not.toHaveBeenCalled();
    } finally {
      read.mockRestore();
    }
    // A client that holds another file is sent this one, wherever its range starts.
    const changed = await get("/data.txt", {
      headers: { Range: "bytes=10-", "If-Range": `"${sha("a")}"` },
    });
    expect(changed.status).toBe(200);
    expect(await changed.text()).toBe("0123456789");
  });

  it("sends the whole file for ranges it does not serve", async () => {
    for (const range of [
      "bytes=0-1,4-5",
      "bytes=0-1,90-",
      "bytes=5-2",
      "bytes=-",
      "bytes=a-b",
      "lines=0-1",
      "2-5",
    ]) {
      const response = await get("/data.txt", { headers: { Range: range } });
      expect(response.status, range).toBe(200);
      expect(response.headers.get("content-range")).toBeNull();
      expect(response.headers.get("content-length")).toBe("10");
      expect(await response.text()).toBe("0123456789");
    }
  });

  it("asks R2 for exact bytes, never for what the client's headers say", async () => {
    // R2 throws for an unsatisfiable range header, which the local simulator does not do.
    const read = vi.spyOn(env.ARTIFACTS, "get");
    try {
      await (await get("/data.txt", { headers: { Range: "bytes=0-" } })).text();
      await (await get("/data.txt", { headers: { Range: "bytes=8-50" } })).text();
      await (await get("/data.txt", { headers: { Range: "bytes=50-", "If-Range": "*" } })).text();
      expect(read.mock.calls.map(([, options]) => options)).toEqual([
        { range: { offset: 0, length: 10 } },
        { range: { offset: 8, length: 2 } },
        {},
      ]);
    } finally {
      read.mockRestore();
    }
  });

  describe("reusing a public page's hashed files", () => {
    const HASHED = "assets/index-a1b2c3d4.js";
    const REUSED = "private, max-age=60";
    const TAG = `"${sha("c")}"`;
    const load = { "Sec-Fetch-Site": "same-origin", "Sec-Fetch-Dest": "script" };
    const run = (sql: string, ...values: unknown[]) =>
      env.DB.prepare(sql)
        .bind(...values)
        .run();
    const rename = (path: string, to: string) =>
      run("UPDATE version_files SET path = ? WHERE path = ?", to, path);
    const policy = async (headers: Record<string, string>, path = `/${HASHED}`, method = "GET") => {
      const response = await get(path, { headers, method });
      return [response.status, response.headers.get("cache-control")];
    };

    beforeEach(() => rename("assets/app.js", HASHED));

    it("lets the page's own scripts, styles, fonts and images be used again for a minute", async () => {
      for (const dest of ["script", "style", "font", "image"]) {
        expect(await policy({ ...load, "Sec-Fetch-Dest": dest })).toEqual([200, REUSED]);
      }
      expect(await policy({ ...load, "If-None-Match": TAG })).toEqual([304, REUSED]);
    });

    it("keeps a held copy to the same kind of load of the same page, and to this browser", async () => {
      const { headers } = await get(`/${HASHED}`, { headers: load });
      // A typed address, a sibling artifact and a `fetch` send other values, so they ask again.
      expect(headers.get("vary")).toBe("Sec-Fetch-Dest, Sec-Fetch-Mode, Sec-Fetch-Site");
      for (const name of ["age", "expires", "set-cookie", "cdn-cache-control"]) {
        expect(headers.get(name), name).toBeNull();
      }
    });

    it("asks again for everything else", async () => {
      for (const headers of [
        {},
        { ...load, "Sec-Fetch-Site": "same-site" },
        { ...load, "Sec-Fetch-Site": "cross-site" },
        { ...load, "Sec-Fetch-Site": "none" },
        ...[
          "document",
          "iframe",
          "object",
          "empty",
          "manifest",
          "video",
          "worker",
          "serviceworker",
        ].map((dest) => ({ ...load, "Sec-Fetch-Dest": dest })),
      ]) {
        expect(await policy(headers), JSON.stringify(headers)).toEqual([200, "no-cache"]);
      }
      expect(await policy(load, `/${HASHED}`, "HEAD")).toEqual([200, "no-cache"]);
      expect(await policy(load, "/data.txt")).toEqual([200, "no-cache"]);
      await rename("docs/index.html", "docs/page-a1b2c3d4.html");
      expect(await policy(load, "/docs/page-a1b2c3d4.html")).toEqual([200, "no-cache"]);
    });

    it("asks again for ranges, whatever their answer", async () => {
      const range = (value: string, more = {}) => policy({ ...load, Range: value, ...more });
      expect(await range("bytes=0-3")).toEqual([206, "no-cache"]);
      expect(await range("bytes=999-")).toEqual([416, "no-cache"]);
      expect(await range("bytes=0-1,3-4")).toEqual([200, "no-cache"]);
      expect(await range("bytes=0-3", { "If-Range": '"old"' })).toEqual([200, "no-cache"]);
      expect(await range("bytes=0-3", { "If-None-Match": TAG })).toEqual([304, "no-cache"]);
    });

    it("never lets an answer that sets a cookie be used again", async () => {
      // A cookie a sibling planted, which the answer expires.
      const response = await get(`/${HASHED}`, {
        headers: { ...load, Cookie: "__Secure-pf_read=planted" },
      });
      expect(response.status).toBe(200);
      expect(response.headers.getSetCookie()).not.toEqual([]);
      expect(response.headers.get("cache-control")).toBe("no-cache");
    });

    it("never lets a refusal, an error or Portifact's own paths be used again", async () => {
      const refused = async (headers = {}, path = `/${HASHED}`) => {
        const [status, cache] = await policy({ ...load, ...headers }, path);
        expect(cache, `${status} ${path}`).toBe("no-store");
        return status;
      };
      expect(await refused({}, "/assets/gone-a1b2c3d4.js")).toBe(404);
      expect(await refused({}, "/__portifact/index-a1b2c3d4.js")).toBe(404);
      expect(await refused({ "Service-Worker": "script" })).toBe(403);
      await env.ARTIFACTS.delete(`objects/u_owner/${sha("c")}`);
      expect(await refused()).toBe(503);
      const month = Date.UTC(2026, 10, 1);
      await run(
        "INSERT INTO traffic_counters (owner_id, cycle_start, requests, bytes, updated_at) VALUES ('u_owner', ?, 1000000000, 0, ?)",
        month,
        NOW,
      );
      expect(await refused()).toBe(429);
      await run("DELETE FROM traffic_counters");
    });

    it("follows the access mode of the moment", async () => {
      const become = (mode: string) => run("UPDATE artifacts SET access_mode = ?", mode);
      for (const mode of ["restricted", "authenticated", "workspace", "domain"]) {
        await become(mode);
        expect(await policy(load), mode).toEqual([401, "no-store"]);
        expect(await policy({ ...load, "If-None-Match": TAG }), mode).toEqual([401, "no-store"]);
      }
      await become("public");
      expect(await policy(load)).toEqual([200, REUSED]);
    });

    // A page left open that needs the file every second, in a browser that follows the headers.
    it.each([
      ["suspended", "UPDATE artifacts SET state = 'suspended'"],
      ["archived", "UPDATE artifacts SET state = 'archived'"],
      ["deleted", "UPDATE artifacts SET state = 'purging'"],
      ["made private", "UPDATE artifacts SET access_mode = 'restricted'"],
    ])("holds a file less than a minute after the artifact is %s", async (_, change) => {
      const longest = [];
      for (const changedAt of [1, 59, 60, 61, 121]) {
        await seed();
        await rename("assets/app.js", HASHED);
        let freshUntil = 0;
        let tag: string | null = null;
        let lastUse = 0;
        const answers: number[] = [];
        for (let second = 0; second < changedAt + 130; second++) {
          if (second === changedAt) await run(change);
          if (second < freshUntil) {
            lastUse = second;
            continue;
          }
          const headers = { ...load, ...(tag === null ? {} : { "If-None-Match": tag }) };
          const response = await handle(
            new Request(`${ORIGIN}/${HASHED}`, { headers }),
            env,
            NOW + second * 1000,
          );
          answers.push(response.status);
          if (response.status >= 400) break;
          lastUse = second;
          tag = response.headers.get("etag") ?? tag;
          const age = /^private, max-age=(\d+)$/.exec(response.headers.get("cache-control") ?? "");
          freshUntil = second + Number(age?.[1] ?? 0);
        }
        // Renewed by a 304 each minute, then refused at the first question after the change.
        expect(answers).toEqual([200, ...Array(Math.ceil(changedAt / 60) - 1).fill(304), 401]);
        longest.push(lastUse - changedAt);
      }
      // The worst case is an answer in the second before the change.
      expect(longest).toEqual([58, 0, -1, 58, 58]);
    });
  });

  it("keeps two artifacts' files apart when they share a path", async () => {
    const otherId = "p3n5wq7yzc";
    const otherPage = "<h1>Other</h1>";
    const otherHash = sha("e");
    const db = regionsFromEnv(env).get("default").db;
    await env.ARTIFACTS.put(`objects/u_other/${otherHash}`, otherPage);
    await db.insert(schema.artifacts).values({
      id: otherId,
      ownerId: "u_other",
      type: "site",
      name: "Other",
      state: "active",
      accessMode: "public",
      currentVersionId: "v2",
      expiresAt: NOW + 10 * DAY,
    });
    await db.insert(schema.versions).values({
      id: "v2",
      artifactId: otherId,
      number: 1,
      authorId: "u_other",
      entrypoint: "index.html",
      publishedBytes: otherPage.length,
    });
    await db.insert(schema.objects).values({
      ownerId: "u_other",
      sha256: otherHash,
      size: otherPage.length,
      r2Key: `objects/u_other/${otherHash}`,
      state: "verified",
    });
    await db.insert(schema.versionFiles).values({
      versionId: "v2",
      kind: "published",
      path: "index.html",
      ownerId: "u_other",
      sha256: otherHash,
      size: otherPage.length,
      contentType: "text/html; charset=utf-8",
    });
    const mine = await get("/index.html");
    const theirs = await get("/index.html", {}, `https://${otherId}.portifact.dev`);
    expect(await mine.text()).toBe(files["index.html"].body);
    expect(await theirs.text()).toBe(otherPage);
    expect(theirs.headers.get("etag")).toBe(`"${otherHash}"`);
    // Revalidating one artifact's file with the other's ETag never gets a 304.
    const crossed = await get("/index.html", { headers: { "If-None-Match": `"${otherHash}"` } });
    expect(crossed.status).toBe(200);
    expect(await crossed.text()).toBe(files["index.html"].body);
  });

  it("serves artifacts without an expiry date", async () => {
    await seed({ expiresAt: null });
    expect((await get("/")).status).toBe(200);
  });

  it("handles requests through the Worker entry point and meters them after the response", async () => {
    // The entry point reads the real clock, so the expiry must follow it, not the fixed NOW.
    await seed({ expiresAt: Date.now() + 10 * DAY });
    await env.DB.exec("DELETE FROM traffic_counters");
    const ctx = createExecutionContext();
    const response = await worker.fetch(new Request(`${ORIGIN}/`), env, ctx);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("<h1>Plan</h1>");
    // The write happens in waitUntil, once the isolate's window closes.
    await waitOnExecutionContext(ctx);
    const rows = await regionsFromEnv(env).get("default").db.select().from(schema.trafficCounters);
    expect(rows).toMatchObject([{ ownerId: "u_owner", requests: 1, bytes: 13 }]);
  });

  it("rejects other methods and service worker registration", async () => {
    const post = await get("/", { method: "POST" });
    expect(post.status).toBe(405);
    expect(post.headers.get("allow")).toBe("GET, HEAD");
    expect((await get("/assets/app.js", { headers: { "Service-Worker": "script" } })).status).toBe(
      403,
    );
  });

  it("does not serve artifacts that are not active and answers them like unknown ones", async () => {
    const unknown = await get("/", {}, "https://zzzzzzzzzz.portifact.dev");
    const unknownText = await unknown.text();
    for (const overrides of [
      { expiresAt: NOW - 1 },
      { state: "draft" as const },
      { state: "suspended" as const },
      { state: "archived" as const, archivedAt: NOW - DAY },
      { currentVersionId: null },
    ]) {
      await seed(overrides);
      const response = await get("/");
      expect(response.status).toBe(unknown.status);
      expect(await response.text()).toBe(unknownText);
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
  });

  it("keeps protected artifacts closed until sign-in exists", async () => {
    for (const accessMode of ["authenticated", "restricted"] as const) {
      await seed({ accessMode });
      const response = await get("/");
      expect(response.status).toBe(401);
      expect(await response.text()).not.toContain("<h1>Plan</h1>");
    }
  });

  it("sends visitors to the report form from a reserved path, for any artifact ID", async () => {
    for (const origin of [ORIGIN, "https://zzzzzzzzzz.portifact.dev"]) {
      const response = await get(
        "/__portifact/report",
        { headers: { "Sec-Fetch-Mode": "navigate" } },
        origin,
      );
      const id = new URL(origin).hostname.split(".")[0];
      expect(response.status).toBe(303);
      expect(response.headers.get("location")).toBe(`${env.APP_ORIGIN}/report?artifact=${id}`);
      expect(response.headers.get("referrer-policy")).toBe("no-referrer");
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
    // An uploaded file cannot shadow it.
    await seed({ state: "suspended" });
    const suspended = await get("/__portifact/report", {}, ORIGIN);
    expect(suspended.status).toBe(303);
  });

  it("lets owners opt into indexing and embedding", async () => {
    await seed({ indexable: true, embeddable: true });
    const response = await get("/");
    expect(response.headers.get("x-robots-tag")).toBeNull();
    expect(response.headers.get("content-security-policy")).toBe("frame-ancestors *");
    expect(response.headers.get("cross-origin-resource-policy")).toBe("cross-origin");
  });

  it("reports a missing object as temporarily unavailable", async () => {
    await env.ARTIFACTS.delete(`objects/u_owner/${sha("d")}`);
    expect((await get("/data.txt")).status).toBe(503);
  });
});

describe("routing helpers", () => {
  it("extracts artifact ids from hostnames", () => {
    expect(artifactIdFromHost(`${ID}.portifact.dev`, "portifact.dev")).toBe(ID);
    expect(artifactIdFromHost("UPPERCASE1.portifact.dev", "portifact.dev")).toBeNull();
    expect(artifactIdFromHost("portifact.dev", "portifact.dev")).toBeNull();
  });

  it("maps URL paths to canonical artifact paths", () => {
    expect(requestedPath("/")).toBe("index.html");
    expect(requestedPath("/a//b/")).toBe("a/b/index.html");
    expect(requestedPath("/caf%C3%A9.html")).toBe("café.html");
    expect(requestedPath("/%2e%2e/x")).toBeNull();
    expect(requestedPath("/%zz")).toBeNull();
  });
});
