import { env } from "cloudflare:workers";
import { aliasBinding } from "@portifact/db";
import { beforeEach, describe, expect, it } from "vitest";
import { LIVE_JOIN_LIMITS } from "../src/auth/limits.ts";
import { publishSite, tokenClient } from "./api-client.ts";
import { createHarness, ORIGIN } from "./harness.ts";

const OFFICE = "198.51.100.7";
const statements: string[] = [];
const DB = aliasBinding(
  new Proxy(env.DB, {
    get(target, property) {
      const value = Reflect.get(target, property, target);
      if (typeof value !== "function") return value;
      if (property !== "prepare") return value.bind(target);
      return (query: string) => {
        statements.push(query);
        return target.prepare(query);
      };
    },
  }),
  env.DB,
);
const h = createHarness({ env: { DB } });

const sessionReads = () => statements.filter((q) => /from "?sessions"?/i.test(q)).length;

/** Leaves the counter as if `count` joins had been made in this window. */
async function spend(key: string, count: number) {
  await env.DB.prepare("insert into rate_limits (key, window_start, count) values (?, ?, ?)")
    .bind(`review-live:${key}`, Date.now(), count)
    .run();
}

async function counters() {
  const { results } = await env.DB.prepare(
    "select key, count from rate_limits where key like 'review-live:%' order by key",
  ).all<{ key: string; count: number }>();
  return Object.fromEntries(
    results.map((row) => [row.key.slice("review-live:".length), row.count]),
  );
}

async function join(id: string, cookie?: string): Promise<number> {
  statements.length = 0;
  const response = await h.request(`/api/v1/artifacts/${id}/viewer/live`, {
    headers: {
      origin: ORIGIN,
      upgrade: "websocket",
      "cf-connecting-ip": OFFICE,
      ...(cookie ? { cookie } : {}),
    },
  });
  response.webSocket?.accept();
  response.webSocket?.close();
  return response.status;
}

describe("the limits on joining the live review", () => {
  let id: string;
  let owner: Awaited<ReturnType<typeof tokenClient>>;

  beforeEach(async () => {
    owner = await tokenClient(h, `join-${crypto.randomUUID()}@example.test`);
    id = await publishSite(owner);
    await env.DB.exec("DELETE FROM rate_limits");
  });

  it("counts a signed-in person by account, however busy their address is", async () => {
    await spend(`ip:${OFFICE}`, LIVE_JOIN_LIMITS.anonymous.max);
    expect(await join(id, owner.cookie)).toBe(101);
    expect(await counters()).toEqual({
      [`ip:${OFFICE}`]: LIVE_JOIN_LIMITS.anonymous.max,
      [`session-ip:${OFFICE}`]: 1,
      [`user:${owner.userId}`]: 1,
    });
  });

  it("refuses an account over its own limit, and nobody else at that address", async () => {
    const other = await tokenClient(h, `join-${crypto.randomUUID()}@example.test`);
    await env.DB.exec("DELETE FROM rate_limits");
    await spend(`user:${owner.userId}`, LIVE_JOIN_LIMITS.user.max);
    expect(await join(id, owner.cookie)).toBe(429);
    // They cannot read this artifact, so they get past the limit to the access check.
    expect(await join(id, other.cookie)).toBe(404);
  });

  it("counts an anonymous visitor by address, without reading a session", async () => {
    await spend(`ip:${OFFICE}`, LIVE_JOIN_LIMITS.anonymous.max - 1);
    expect(await join(id)).toBe(404);
    expect(await join(id)).toBe(429);
    expect(sessionReads()).toBe(0);
    expect(Object.keys(await counters())).toEqual([`ip:${OFFICE}`]);
  });

  it("counts a cookie whose session ended as anonymous", async () => {
    await env.DB.prepare("delete from sessions where user_id = ?").bind(owner.userId).run();
    await spend(`ip:${OFFICE}`, LIVE_JOIN_LIMITS.anonymous.max - 1);
    expect(await join(id, owner.cookie)).toBe(404);
    expect(await join(id, owner.cookie)).toBe(429);
  });

  it("stops reading sessions for an address over the higher limit", async () => {
    await spend(`session-ip:${OFFICE}`, LIVE_JOIN_LIMITS.session.max - 1);
    expect(await join(id, owner.cookie)).toBe(101);
    expect(sessionReads()).toBeGreaterThan(0);
    expect(await join(id, owner.cookie)).toBe(429);
    expect(sessionReads()).toBe(0);
    expect(statements).toHaveLength(1);
  });
});
