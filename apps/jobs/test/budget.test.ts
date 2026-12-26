import { env } from "cloudflare:test";
import { regionsFromEnv, schema } from "@portifact/db";
import { CodedError, EMPTY_METRICS } from "@portifact/domain";
import {
  emailsSentInCycle,
  getBudgetState,
  listBudgetAlerts,
  recordHoldAlerts,
  recordScanAlerts,
} from "@portifact/services";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AnalyticsCollector, AnalyticsMetrics } from "../src/analytics.ts";
import { alertEmail, type BudgetEmail, notifierFromEnv, runBudget } from "../src/budget.ts";
import { runScheduledBudget } from "../src/index.ts";

const db = () => regionsFromEnv(env).get("default").db;
// November has 30 days: the 16th at 00:00 is half the cycle, so counters project to double.
const MID = Date.UTC(2026, 10, 16);

/** A collector reporting counters that project `usd` dollars (US$9 fixed plus D1 writes). */
function spending(usd: number): AnalyticsCollector {
  return { collect: async () => ({ d1RowsWritten: (50_000_000 + (usd - 9) * 1e6) / 2 }) };
}

function recordingNotifier(fail = false) {
  const sent: BudgetEmail[] = [];
  return {
    sent,
    notifier: {
      async send(email: BudgetEmail) {
        if (fail) throw new Error("provider down");
        sent.push(email);
      },
    },
  };
}

/** A binding that adds the rows D1 reports read by every statement over the objects table. */
function countingObjects(binding: D1Database, read: (rows: number) => void): D1Database {
  const wrap = (statement: D1PreparedStatement): D1PreparedStatement =>
    new Proxy(statement, {
      get(target, property) {
        if (property === "bind") return (...args: unknown[]) => wrap(target.bind(...args));
        if (property === "raw") {
          return async () => {
            read((await target.all()).meta.rows_read);
            return target.raw();
          };
        }
        const value = Reflect.get(target, property, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
  return new Proxy(binding, {
    get(target, property) {
      if (property === "prepare") {
        return (query: string) => {
          const statement = target.prepare(query);
          return query.includes('from "objects"') ? wrap(statement) : statement;
        };
      }
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

let logs: ReturnType<typeof vi.spyOn>;
let errors: ReturnType<typeof vi.spyOn>;

beforeEach(async () => {
  await db().delete(schema.platformBudget);
  await db().delete(schema.budgetAlerts);
  await db().global.delete(schema.ownerPlans);
  await db().delete(schema.emailCounters);
  for (const region of regionsFromEnv(env).all()) await region.db.delete(schema.objects);
  logs = vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  errors = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => vi.restoreAllMocks());

describe("budget run", () => {
  it("uses D1 alone when analytics are not configured, and sends nothing", async () => {
    const result = await runBudget(regionsFromEnv(env), MID, { analytics: null, notifier: null });
    expect(result).toEqual({
      level: "none",
      projectedUsd: 9,
      actions: [],
      analytics: "off",
      newAlerts: [],
      notified: 0,
    });
  });

  it("alerts once per threshold per cycle and emails each alert once", async () => {
    const { sent, notifier } = recordingNotifier();
    const first = await runBudget(regionsFromEnv(env), MID, { analytics: spending(60), notifier });
    expect(first).toMatchObject({
      level: "alert50",
      analytics: "ok",
      newAlerts: ["spend_25", "spend_50"],
      notified: 2,
    });
    expect(sent).toHaveLength(1);
    expect(sent[0]?.subject).toBe("Portifact budget: projected US$60.00 this cycle (alert50)");
    // The alert email counts toward the cycle's emails like any other.
    expect(await emailsSentInCycle(db().global, MID)).toBe(1);

    const again = await runBudget(regionsFromEnv(env), MID + 900_000, {
      analytics: spending(62),
      notifier,
    });
    expect(again).toMatchObject({ newAlerts: [], notified: 0 });
    expect(sent).toHaveLength(1);

    const protect = await runBudget(regionsFromEnv(env), MID + 1_800_000, {
      analytics: spending(112),
      notifier,
    });
    expect(protect).toMatchObject({
      level: "protect100",
      actions: [
        "stop_new_artifacts",
        "block_uploads",
        "pause_data_writes",
        "pause_annotation_writes",
      ],
      newAlerts: ["spend_75", "spend_100"],
      notified: 2,
    });
    expect(sent[1]?.text).toMatch(/- spend_75 at US\$111\.\d\d \(2026-11-16T00:30:00\.000Z\)/);
    expect(sent[1]?.text).toContain(
      "Protection in effect: stop_new_artifacts, block_uploads, pause_data_writes, pause_annotation_writes.",
    );
  });

  it("emails more alerts than D1 binds parameters once, with the holds that end unannounced", async () => {
    const { sent, notifier } = recordingNotifier();
    const failed = Array.from({ length: 150 }, (_, i) => ({ region: "eu", scan: `scan${i}` }));
    await recordScanAlerts(db().global, failed, MID);
    // Only an owner that still has its plan row is named.
    await db().global.insert(schema.ownerPlans).values({
      ownerId: "ws_1",
      plan: "free",
      seats: 1,
      grantedBy: "test",
      updatedAt: MID,
    });
    const until = MID + 3 * 86_400_000;
    const holds = [
      { ownerId: "ws_1", until },
      { ownerId: "ws_gone", until },
    ];
    await recordHoldAlerts(db().global, holds, MID);
    const deps = { analytics: null, notifier };
    expect(await runBudget(regionsFromEnv(env), MID, deps)).toMatchObject({ notified: 151 });
    expect(await runBudget(regionsFromEnv(env), MID + 900_000, deps)).toMatchObject({
      notified: 0,
    });
    expect(sent).toHaveLength(1);
    expect(sent[0]?.subject).toBe(
      "Portifact maintenance: 1 hold ends unannounced, 150 scans failed",
    );
    expect(sent[0]?.text).toContain("- ws_1, on 2026-11-19");
  });

  it("keeps alerts pending when the email fails and retries on the next run", async () => {
    const failing = recordingNotifier(true);
    const result = await runBudget(regionsFromEnv(env), MID, {
      analytics: spending(30),
      notifier: failing.notifier,
    });
    expect(result).toMatchObject({ newAlerts: ["spend_25"], notified: 0 });
    const working = recordingNotifier();
    const retry = await runBudget(regionsFromEnv(env), MID + 900_000, {
      analytics: spending(30),
      notifier: working.notifier,
    });
    expect(retry).toMatchObject({ newAlerts: [], notified: 1 });
    expect((await listBudgetAlerts(db().global, { limit: 5 }))[0]?.notifiedAt).toBe(MID + 900_000);
  });

  it("falls back to D1 and carried-forward counters when analytics fail", async () => {
    await runBudget(regionsFromEnv(env), MID, { analytics: spending(130), notifier: null });
    const failing: AnalyticsCollector = {
      collect: async () => {
        // A revoked token: the code and the status say which, never the response.
        throw new CodedError("ANALYTICS_HTTP", 401);
      },
    };
    const result = await runBudget(regionsFromEnv(env), MID + 900_000, {
      analytics: failing,
      notifier: null,
    });
    expect(result).toMatchObject({ analytics: "failed", level: "protect100" });
    // The error's label only: its message is free text (decision 0005, "What leaves the region").
    expect(errors).toHaveBeenCalledWith(
      JSON.stringify({ event: "budget_analytics_failed", error: "Error:ANALYTICS_HTTP:401" }),
    );
  });

  it("ignores values that are not finite numbers", async () => {
    const odd: AnalyticsCollector = {
      collect: async () => ({ storedBytes: Number.NaN, workerRequests: 5 }),
    };
    await runBudget(regionsFromEnv(env), MID, { analytics: odd, notifier: null });
    expect((await getBudgetState(db().global, MID))?.metrics).toMatchObject({
      storedBytes: 0,
      workerRequests: 5,
    });
  });

  it("formats an email without protection", () => {
    const email = alertEmail([], { projectedUsd: 25, level: "alert25", actions: [] });
    expect(email.text).toContain("Protection in effect: none.");
    expect(email.html).toContain("Protection in effect");
    expect(email.html).toContain("US$25.00");
  });
});

describe("what a budget run reads from the objects table", () => {
  const LAST_CYCLE = Date.UTC(2026, 9, 20);
  /** Per region, 2 of them created this cycle. */
  const OBJECTS = 3;
  const complete: AnalyticsMetrics = {
    storedBytes: 7_000,
    r2ClassA: 40,
    r2ClassB: 50,
    workerRequests: 60,
    d1RowsRead: 70,
    d1RowsWritten: 80,
  };
  const { storedBytes: _bytes, ...withoutBytes } = complete;
  const { r2ClassA: _classA, ...withoutClassA } = complete;
  const { storedBytes: _both, ...withoutObjects } = withoutClassA;
  const answers = (metrics: AnalyticsMetrics): AnalyticsCollector => ({
    collect: async () => metrics,
  });

  async function seed() {
    for (const [index, { db: regional }] of regionsFromEnv(env).all().entries()) {
      await regional.insert(schema.objects).values(
        [LAST_CYCLE, MID - 2, MID - 1].map((createdAt, i) => ({
          ownerId: `u_budget_${index}`,
          sha256: `${index}${i}`.padEnd(64, "0"),
          size: (index + 1) * 100 + i,
          r2Key: `objects/${index}/${i}`,
          createdAt,
        })),
      );
    }
  }

  describe.each([
    // The D1 figures of the seed above: 100 + 101 + 102, and 200 + 201 + 202 in the EU.
    { name: "one region", regions: 1, d1Bytes: 303, d1ClassA: 2 },
    { name: "two regions", regions: 2, d1Bytes: 906, d1ClassA: 4 },
  ])("with $name", ({ regions, d1Bytes, d1ClassA }) => {
    async function run(analytics: AnalyticsCollector | null) {
      let rowsRead = 0;
      const count = (rows: number) => {
        rowsRead += rows;
      };
      const measured = regionsFromEnv({
        DB: countingObjects(env.DB, count),
        ...(regions === 2 ? { DB_EU: countingObjects(env.DB_EU, count) } : {}),
      });
      expect(measured.all()).toHaveLength(regions);
      const result = await runBudget(measured, MID, { analytics, notifier: null });
      const metrics = (await getBudgetState(db().global, MID))?.metrics;
      return { analytics: result.analytics, metrics, scans: rowsRead / (OBJECTS * regions) };
    }

    beforeEach(seed);

    it.each<{ name: string; metrics: AnalyticsMetrics; delay: number }>([
      { name: "complete", metrics: complete, delay: 0 },
      { name: "slow", metrics: complete, delay: 50 },
      // Zero is a measurement, never a missing one.
      { name: "zero", metrics: { ...complete, storedBytes: 0, r2ClassA: 0 }, delay: 0 },
    ])("reads no object when the analytics are $name", async ({ metrics, delay }) => {
      const collector: AnalyticsCollector = {
        collect: () => new Promise((resolve) => setTimeout(resolve, delay, metrics)),
      };
      expect(await run(collector)).toEqual({
        analytics: "ok",
        metrics: { ...EMPTY_METRICS, emails: 0, ...metrics },
        scans: 0,
      });
    });

    it("reads only the stored bytes when only they are missing", async () => {
      expect(await run(answers(withoutBytes))).toEqual({
        analytics: "ok",
        metrics: { ...EMPTY_METRICS, emails: 0, ...complete, storedBytes: d1Bytes },
        scans: 1,
      });
    });

    it("reads only the uploads when only they are missing", async () => {
      expect(await run(answers(withoutClassA))).toEqual({
        analytics: "ok",
        metrics: { ...EMPTY_METRICS, emails: 0, ...complete, r2ClassA: d1ClassA },
        scans: 1,
      });
    });

    it.each([
      { name: "neither is there", metrics: withoutObjects },
      {
        name: "neither is a finite number",
        metrics: { ...complete, storedBytes: Number.NaN, r2ClassA: null },
      },
    ])("reads both when $name", async ({ metrics }) => {
      expect(await run(answers(metrics))).toEqual({
        analytics: "ok",
        metrics: {
          ...EMPTY_METRICS,
          emails: 0,
          ...complete,
          storedBytes: d1Bytes,
          r2ClassA: d1ClassA,
        },
        scans: 2,
      });
    });

    it("reads both without analytics", async () => {
      expect(await run(null)).toEqual({
        analytics: "off",
        metrics: { ...EMPTY_METRICS, emails: 0, storedBytes: d1Bytes, r2ClassA: d1ClassA },
        scans: 2,
      });
    });

    it("reads both when the analytics fail, and carries the other counters forward", async () => {
      await run(answers(complete));
      const failing: AnalyticsCollector = {
        collect: async () => {
          throw new CodedError("ANALYTICS_HTTP", 500);
        },
      };
      expect(await run(failing)).toEqual({
        analytics: "failed",
        metrics: {
          ...EMPTY_METRICS,
          emails: 0,
          ...complete,
          storedBytes: d1Bytes,
          r2ClassA: d1ClassA,
        },
        scans: 2,
      });
    });
  });
});

describe("budget notifier", () => {
  it("is a no-op unless the binding, recipient and sender are all configured", async () => {
    const send = vi.fn(async () => ({ messageId: "m" }));
    const binding = { send } as unknown as SendEmail;
    expect(notifierFromEnv({})).toBeNull();
    expect(
      notifierFromEnv({ BUDGET_EMAIL: binding, BUDGET_ALERT_TO: "ops@example.test" }),
    ).toBeNull();
    const notifier = notifierFromEnv({
      BUDGET_EMAIL: binding,
      BUDGET_ALERT_TO: "ops@example.test",
      BUDGET_ALERT_FROM: "budget@example.test",
    });
    await notifier?.send({ subject: "S", text: "T", html: "<p>H</p>" });
    expect(send).toHaveBeenCalledWith({
      from: { email: "budget@example.test", name: "Portifact budget" },
      to: "ops@example.test",
      subject: "S",
      text: "T",
      html: "<p>H</p>",
    });
  });
});

describe("scheduled budget run", () => {
  it("builds the collector from the environment and logs the result", async () => {
    const fetcher = vi.fn(async () => Response.json({ data: { viewer: { accounts: [{}] } } }));
    const configured = { ...env, CF_ANALYTICS_TOKEN: "t", CF_ACCOUNT_ID: "a" };
    expect(await runScheduledBudget(configured, MID, fetcher)).toMatchObject({ analytics: "ok" });
    // The platform's query, the data Worker's requests (no namespace ran, so no usage query) and
    // the storage gauge of the known namespaces.
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(await runScheduledBudget(env, MID)).toMatchObject({ analytics: "off" });
    expect(logs).toHaveBeenCalledWith(expect.stringContaining('"event":"budget"'));
  });
});
