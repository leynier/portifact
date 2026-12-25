// Account usage: the counters and windows the publish admission reads, and the blocks they cause.
import { env } from "cloudflare:test";
import { LIMITS, PLANS } from "@portifact/contracts";
import { aliasBinding, regionsFromEnv, schema } from "@portifact/db";
import { type Actor, personalActor } from "@portifact/domain";
import { beforeEach, describe, expect, it } from "vitest";
import { commitPublish, preparePublish } from "../src/publish.ts";
import { recordTraffic } from "../src/traffic.ts";
import { getAccountUsage } from "../src/usage.ts";
import { value } from "./fixtures.ts";

const OWNER = "u_owner";
const OTHER = "u_other";
const NOW = Date.UTC(2026, 10, 20, 12);
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const db = () => regionsFromEnv(env).get("default").db;

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function prepare(ownerId: string, body: string, now = NOW) {
  const prepared = await preparePublish(db(), {
    userId: ownerId,
    type: "text",
    name: "Notes",
    entrypoint: "notes.txt",
    baseVersionId: null,
    files: [
      {
        path: "notes.txt",
        kind: "published",
        sha256: await sha256(body),
        size: body.length,
        contentType: "text/plain",
      },
    ],
    now,
  });
  if (!prepared.ok) throw new Error(prepared.message);
  return prepared.value;
}

async function publish(ownerId: string, body: string, now = NOW) {
  const prepared = await prepare(ownerId, body, now);
  const hash = await sha256(body);
  await env.ARTIFACTS.put(`objects/${ownerId}/${hash}`, body, { sha256: hash });
  const committed = await commitPublish(db(), env.ARTIFACTS, {
    userId: ownerId,
    sessionId: prepared.sessionId,
    now,
  });
  if (!committed.ok) throw new Error(committed.message);
}

beforeEach(async () => {
  for (const table of [
    "version_files",
    "versions",
    "objects",
    "artifacts",
    "upload_sessions",
    "account_usage",
    "usage_events",
    "traffic_counters",
    "lifecycle_events",
    "sessions",
    "users",
  ]) {
    await env.DB.exec(`DELETE FROM ${table}`);
  }
  const at = new Date(NOW - 30 * DAY);
  await db()
    .insert(schema.users)
    .values(
      [OWNER, OTHER].map((id) => ({
        id,
        name: id,
        email: `${id}@example.com`,
        emailVerified: true,
        createdAt: at,
        updatedAt: at,
      })),
    );
});

describe("getAccountUsage", () => {
  it("reports an account that never published as empty, with the plan's limits", async () => {
    const usage = value(await getAccountUsage(db(), { actor: personalActor(OWNER), now: NOW }));
    expect(usage).toEqual({
      plan: {
        plan: "free",
        seats: 1,
        validUntil: null,
        limits: PLANS.free.limits,
        features: [],
        data: PLANS.free.data,
      },
      activeArtifacts: { used: 0, limit: 50 },
      storage: { used: 0, reserved: 0, limit: 2_500_000_000 },
      publishesLast24h: { used: 0, limit: 100 },
      newFilesLast24h: { used: 0, limit: 10_000 },
      newBytesLast24h: { used: 0, limit: 5_000_000_000 },
      newObjectsThisMonth: { used: 0, limit: 100_000, resetsAt: Date.UTC(2026, 11, 1) },
      openUploads: { used: 0, limit: 2 },
      trafficThisMonth: {
        requests: { used: 0, limit: 1_000_000 },
        bytes: { used: 0, limit: 25_000_000_000 },
        resetsAt: Date.UTC(2026, 11, 1),
      },
      versionLimits: { publishedBytes: 250_000_000, files: 1_000, documentBytes: 5_000_000 },
      publicAccessFrom: NOW - 30 * DAY + 15 * 60_000,
      blocks: [],
    });
  });

  it("counts the account's publishes, new files and bytes, and nobody else's", async () => {
    await publish(OWNER, "hello", NOW - 2 * HOUR);
    await publish(OWNER, "world!", NOW - HOUR);
    // Content the account already stores is not new.
    await publish(OWNER, "hello", NOW - HOUR);
    await publish(OTHER, "someone else");
    // Outside the 24-hour window.
    await publish(OWNER, "old", NOW - DAY - 1);

    const usage = value(await getAccountUsage(db(), { actor: personalActor(OWNER), now: NOW }));
    expect(usage.activeArtifacts.used).toBe(4);
    expect(usage.publishesLast24h.used).toBe(3);
    expect(usage.newFilesLast24h.used).toBe(2);
    expect(usage.newBytesLast24h.used).toBe(11);
    // Stored bytes include the rendered pages of the text documents.
    const [row] = await db().select().from(schema.accountUsage);
    expect(row?.storedBytes).toBeGreaterThan(14);
    expect(usage.storage).toMatchObject({ used: row?.storedBytes, reserved: 0 });
    expect(usage.newObjectsThisMonth.used).toBe(3);
    expect(usage.blocks).toEqual([]);
  });

  it("reports open uploads and their reserved bytes, blocking at the limit until one expires", async () => {
    const first = await prepare(OWNER, "first", NOW - 2 * HOUR);
    await prepare(OWNER, "second", NOW - HOUR);
    const usage = value(await getAccountUsage(db(), { actor: personalActor(OWNER), now: NOW }));
    expect(usage.openUploads).toEqual({ used: 2, limit: LIMITS.concurrentUploads });
    expect(usage.storage.reserved).toBe(11);
    expect(usage.blocks).toEqual([
      {
        reason: "open_uploads",
        stops: "publishing",
        message: expect.any(String),
        until: first.expiresAt,
      },
    ]);
  });

  it("explains a full publish window and when it frees room", async () => {
    const events = Array.from({ length: LIMITS.publishesPer24h }, (_, i) => ({
      ownerId: OWNER,
      kind: "publish" as const,
      amount: 1,
      at: NOW - DAY + (i + 1) * 60_000,
    }));
    for (let i = 0; i < events.length; i += 20) {
      await db()
        .insert(schema.usageEvents)
        .values(events.slice(i, i + 20));
    }
    const usage = value(await getAccountUsage(db(), { actor: personalActor(OWNER), now: NOW }));
    expect(usage.publishesLast24h.used).toBe(100);
    expect(usage.blocks).toEqual([
      expect.objectContaining({ reason: "publishes_per_24h", until: NOW + 60_000 }),
    ]);
    // The admission agrees.
    await expect(prepare(OWNER, "one more")).rejects.toThrow(/100 times/);
  });

  it("resets the monthly count in a new month and reports a new account's public block", async () => {
    await db()
      .insert(schema.accountUsage)
      .values({
        ownerId: OWNER,
        newObjectsThisMonth: LIMITS.newObjectsPerMonth,
        monthStartedAt: Date.UTC(2026, 9, 1),
      });
    const lastMonth = value(await getAccountUsage(db(), { actor: personalActor(OWNER), now: NOW }));
    expect(lastMonth.newObjectsThisMonth.used).toBe(0);
    expect(lastMonth.blocks).toEqual([]);

    await db()
      .update(schema.accountUsage)
      .set({ monthStartedAt: Date.UTC(2026, 10, 1) });
    const thisMonth = value(await getAccountUsage(db(), { actor: personalActor(OWNER), now: NOW }));
    expect(thisMonth.blocks).toEqual([
      expect.objectContaining({ reason: "new_objects_per_month", until: Date.UTC(2026, 11, 1) }),
    ]);

    const fresh = value(
      await getAccountUsage(db(), { actor: personalActor("u_missing"), now: NOW }),
    );
    expect(fresh.publicAccessFrom).toBe(NOW + 15 * 60_000);
    expect(fresh.blocks.map((block) => block.reason)).toEqual(["account_too_new_for_public"]);
  });

  it("reports this month's traffic and blocks serving once it is used up, until the next month", async () => {
    const cycle = Date.UTC(2026, 10, 1);
    await recordTraffic(
      db(),
      [
        { ownerId: OWNER, cycleStart: cycle, requests: 10, bytes: 1_000 },
        { ownerId: OWNER, cycleStart: Date.UTC(2026, 9, 1), requests: 999_999, bytes: 9 },
        { ownerId: OTHER, cycleStart: cycle, requests: 1_000_000, bytes: 0 },
      ],
      NOW,
    );
    const usage = value(await getAccountUsage(db(), { actor: personalActor(OWNER), now: NOW }));
    expect(usage.trafficThisMonth).toEqual({
      requests: { used: 10, limit: 1_000_000 },
      bytes: { used: 1_000, limit: 25_000_000_000 },
      resetsAt: Date.UTC(2026, 11, 1),
    });
    expect(usage.blocks).toEqual([]);

    const other = value(await getAccountUsage(db(), { actor: personalActor(OTHER), now: NOW }));
    expect(other.blocks).toEqual([
      {
        reason: "traffic",
        stops: "serving",
        message: expect.stringContaining("429"),
        until: Date.UTC(2026, 11, 1),
      },
    ]);
    // A new month starts from zero.
    const december = value(
      await getAccountUsage(db(), { actor: personalActor(OTHER), now: Date.UTC(2026, 11, 1) }),
    );
    expect(december.trafficThisMonth.requests.used).toBe(0);
    expect(december.blocks).toEqual([]);
  });
});

/** `binding`, remembering each call's statements and the trip it left on: see `trips`. */
function recorded(binding: D1Database, log: { calls: number[]; trips: number }): D1Database {
  const sent = async <T>(statements: number, call: () => Promise<T>): Promise<T> => {
    const trip = log.trips + 1;
    log.calls.push(statements);
    try {
      return await call();
    } finally {
      log.trips = Math.max(log.trips, trip);
    }
  };
  const real = new WeakMap<object, D1PreparedStatement>();
  const wrap = (statement: D1PreparedStatement): D1PreparedStatement => {
    const wrapped = new Proxy(statement, {
      get(target, property) {
        const value = Reflect.get(target, property, target);
        if (typeof value !== "function") return value;
        if (property === "bind") return (...args: unknown[]) => wrap(value.apply(target, args));
        if (!["all", "raw", "run", "first"].includes(String(property))) return value.bind(target);
        return (...args: unknown[]) => sent(1, () => value.apply(target, args));
      },
    });
    real.set(wrapped, statement);
    return wrapped;
  };
  const proxy = new Proxy(binding, {
    get(target, property) {
      if (property === "prepare") return (sql: string) => wrap(target.prepare(sql));
      if (property === "batch") {
        return (list: D1PreparedStatement[]) =>
          sent(list.length, () => target.batch(list.map((s) => real.get(s) ?? s)));
      }
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  return aliasBinding(proxy, binding);
}

describe("what the usage report waits for", () => {
  /** The report's D1 calls (statements of each) and the trips one after another. */
  async function cost(region: "default" | "eu", actor: Actor) {
    const log = { calls: [] as number[], trips: 0 };
    const DB_EU = env.DB_EU && recorded(env.DB_EU, log);
    const regions = regionsFromEnv({ ...env, DB: recorded(env.DB, log), DB_EU });
    const report = await getAccountUsage(regions.get(region).db, { actor, now: NOW });
    return { ok: report.ok, calls: log.calls.sort(), trips: log.trips };
  }

  it("is one trip, with the seven statements in a batch per database", async () => {
    const seven = { ok: true, calls: [3, 4], trips: 1 };
    expect(await cost("default", personalActor(OWNER))).toEqual(seven);
    // A workspace whose region has its own database: each batch reaches only its own tables.
    const admin = { ...personalActor(OWNER), ownerId: "ws_eu", region: "eu" as const };
    expect(await cost("eu", admin)).toEqual(seven);
  });

  it("reads no account for a service token, and nothing at all without the role", async () => {
    const createdAt = NOW - DAY;
    const editor = { ...personalActor("st_ci"), ownerId: "ws_a", role: "editor" as const };
    const token = { restriction: { kind: "none" as const }, scopes: [], label: "CI", createdAt };
    expect(await cost("default", { ...editor, token })).toEqual({
      ok: true,
      calls: [2, 4],
      trips: 1,
    });
    const member = { ...personalActor(OWNER), ownerId: "ws_a", role: "member" as const };
    expect(await cost("default", member)).toEqual({ ok: false, calls: [], trips: 0 });
  });
});
