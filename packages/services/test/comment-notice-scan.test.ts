// The scan of comment notices, which runs every minute and again with maintenance: what it reads
// when nothing is due, how a crowd hears, that nobody gets digests closer together than with
// maintenance alone, the day's allowance of the every-minute runs, and overlapping runs. Counts,
// plans and virtual times only.
import { env } from "cloudflare:test";
import { globalDb, type RegionalDb, regionalDb, regionsFromEnv, schema } from "@portifact/db";
import { COMMENT_NOTICE } from "@portifact/domain";
import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { scheduleCommentNotices } from "../src/comment-notices.ts";
import { DAY, db, MINUTE, NOW, racing, user } from "./fixtures.ts";

const AHEAD = { ahead: true };
const eu = () => regionsFromEnv(env).get("eu").db;
const cn = schema.commentNotices;
const ALPHABET = "abcdefghijklmnopqrstuvwxyz234567";
let threads: { threadId: string; artifactId: string }[] = [];

/** An artifact with three threads, which the pending rows hang from. */
async function seedThreads(database: RegionalDb) {
  const ownerId = (await user()).id;
  let artifactId = "";
  for (const byte of crypto.getRandomValues(new Uint8Array(10))) artifactId += ALPHABET[byte % 32];
  await database.insert(schema.artifacts).values({
    id: artifactId,
    ownerId,
    type: "site",
    name: "Plan",
    state: "active",
    annotations: "open",
    expiresAt: NOW + 30 * DAY,
  });
  await database.insert(schema.versions).values({
    id: `${artifactId}_v1`,
    artifactId,
    number: 1,
    authorId: ownerId,
    state: "committed",
    entrypoint: "index.html",
    publishedBytes: 10,
    committedAt: NOW,
  });
  const ids = [0, 1, 2].map((i) => `${artifactId}_t${i}`);
  for (const id of ids) {
    await database.insert(schema.annotationThreads).values({
      id,
      artifactId,
      versionId: `${artifactId}_v1`,
      ownerId,
      authorId: ownerId,
      target: "{}",
      targetBytes: 2,
      path: "index.html",
      updatedAt: NOW,
    });
  }
  return ids.map((threadId) => ({ threadId, artifactId }));
}

/** Pending activity of each recipient on one thread, as a comment's own batch marks it. */
async function mark(recipients: string[], at: number, database = db(), thread = threads[0]) {
  if (!thread) throw new Error("expected a thread");
  await database.run(
    sql`insert into comment_notices (recipient_id, thread_id, artifact_id, created, replies, resolved, first_at) select value, ${thread.threadId}, ${thread.artifactId}, 0, 1, 0, ${at} from json_each(${JSON.stringify(recipients)}) where true on conflict (recipient_id, thread_id) do update set replies = replies + 1`,
  );
}

const crowd = (n: number, name = "p") =>
  Array.from({ length: n }, (_, i) => `u_${name}${String(i).padStart(3, "0")}`);

/** Takes the waiting jobs, as the queue does within the minute, and gives who they are for. */
async function takeJobs(database = db()): Promise<{ subject: string; replies: number }[]> {
  const rows = await database
    .delete(schema.outbox)
    .where(eq(schema.outbox.topic, "comment_notice"))
    .returning();
  return rows.map((row) => ({
    subject: row.subject ?? "",
    replies: ((row.payload as { threads?: { replies: number }[] }).threads ?? []).reduce(
      (n, thread) => n + thread.replies,
      0,
    ),
  }));
}

const waiting = async () => (await db().select({ id: cn.recipientId }).from(cn)).length;

/** A handle that records every statement it runs with the rows it read. */
function metered() {
  const ran: { query: string; read: number }[] = [];
  const wrap = (statement: D1PreparedStatement, query: string): D1PreparedStatement =>
    new Proxy(statement, {
      get(target, property) {
        if (property === "bind") return (...args: unknown[]) => wrap(target.bind(...args), query);
        if (property === "raw") {
          return async () => {
            const result = await target.all<Record<string, unknown>>();
            ran.push({ query, read: result.meta.rows_read });
            return result.results.map((row) => Object.values(row));
          };
        }
        const value = Reflect.get(target, property, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
  const binding = new Proxy(env.DB, {
    get(target, property) {
      if (property === "prepare") return (query: string) => wrap(target.prepare(query), query);
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  return { database: regionalDb(binding, globalDb(binding)), ran };
}

beforeEach(async () => {
  for (const database of [db(), eu()]) {
    await database.delete(cn);
    await database.delete(schema.outbox).where(eq(schema.outbox.topic, "comment_notice"));
  }
  await db().global.run(sql`delete from rate_limits where key like 'comment-notices:%'`);
  threads = await seedThreads(db());
});

describe("an idle run", () => {
  it("is one read of the settled rows, whatever waits to settle", async () => {
    for (const size of [0, 10, 1000]) {
      await mark(crowd(size), NOW);
      const { database, ran } = metered();
      expect(await scheduleCommentNotices(database, NOW + 9 * MINUTE, AHEAD)).toEqual({
        recipients: 0,
        optedOut: 0,
      });
      expect(ran, `${size} rows`).toHaveLength(1);
      // Two for the grouping of an empty result, never one per waiting row.
      expect(ran[0]?.read, `${size} rows`).toBeLessThanOrEqual(2);
      const plan = await env.DB.prepare(`explain query plan ${ran[0]?.query}`)
        .bind(...Array((ran[0]?.query.match(/\?/g) ?? []).length).fill(1))
        .all<{ detail: string }>();
      const details = plan.results.map((row) => row.detail).join("\n");
      expect(details).toMatch(/SEARCH comment_notices USING INDEX comment_notices_first_idx/);
      expect(details).not.toMatch(/SCAN (comment_notices|outbox)/);
    }
  });

  it("picks the recipients the grouped read of every row picked", async () => {
    // The read before this scan ran every minute, on random rows and waiting jobs.
    const people = crowd(60);
    const pick = (list: string[]) => list.filter(() => Math.random() < 0.5);
    for (let round = 0; round < 12; round += 1) {
      await db().delete(cn);
      for (const thread of threads) {
        for (let i = 0; i < 4; i += 1) {
          await mark(pick(people), NOW + Math.floor(Math.random() * 30) * MINUTE, db(), thread);
        }
      }
      for (const id of pick(people).slice(0, 10)) {
        await db()
          .insert(schema.outbox)
          .values({ topic: "comment_notice", payload: {}, availableAt: NOW, subject: id });
      }
      const now = NOW + (10 + round * 2) * MINUTE;
      const before = await db().all<{ id: string }>(
        sql`select recipient_id as id from comment_notices where not exists (select 1 from outbox where topic = 'comment_notice' and subject = comment_notices.recipient_id) group by recipient_id having min(first_at) <= ${now - COMMENT_NOTICE.windowMs} limit ${COMMENT_NOTICE.recipientsPerRun}`,
      );
      const held = new Set(
        (
          await db()
            .select({ id: schema.outbox.id })
            .from(schema.outbox)
            .where(eq(schema.outbox.topic, "comment_notice"))
        ).map((row) => row.id),
      );
      await db().global.run(sql`delete from rate_limits where key like 'comment-notices:%'`);
      await scheduleCommentNotices(db(), now);
      const jobs = await db()
        .select()
        .from(schema.outbox)
        .where(eq(schema.outbox.topic, "comment_notice"));
      expect(jobs.filter((job) => !held.has(job.id)).map((job) => job.subject)).toEqual(
        before.map((row) => row.id),
      );
      await takeJobs();
    }
  });
});

describe("a crowd", () => {
  it("hears in as many minutes as it fills runs, each person once", async () => {
    for (const [size, runs] of [
      [1, 1],
      [50, 2],
      [200, 8],
    ] as const) {
      const people = crowd(size, `c${size}_`);
      await mark(people, NOW);
      const heard: string[] = [];
      let minutes = 0;
      while ((await waiting()) > 0) {
        await scheduleCommentNotices(db(), NOW + (10 + minutes) * MINUTE, AHEAD);
        heard.push(...(await takeJobs()).map((job) => job.subject));
        minutes += 1;
      }
      expect(minutes).toBe(runs);
      expect(heard.sort()).toEqual(people);
    }
  });

  it("falls back to maintenance's pace once the day's allowance is spent", async () => {
    await mark(crowd(COMMENT_NOTICE.aheadPerDay + 100), NOW);
    const at = NOW + 10 * MINUTE;
    let ahead = 0;
    for (let minute = 0; minute < 40; minute += 1) {
      ahead += (await scheduleCommentNotices(db(), at + minute * MINUTE, AHEAD)).recipients;
    }
    expect(ahead).toBe(COMMENT_NOTICE.aheadPerDay);
    expect(await waiting()).toBe(100);
    // Maintenance goes on at 25 a run, and another region has its own allowance.
    expect(await scheduleCommentNotices(db(), at + 45 * MINUTE)).toMatchObject({ recipients: 25 });
    const [other] = await seedThreads(eu());
    await mark(crowd(3), NOW, eu(), other);
    expect(await scheduleCommentNotices(eu(), at, { ...AHEAD, region: "eu" })).toMatchObject({
      recipients: 3,
    });
    // A day after it started, the allowance is whole again.
    expect(await scheduleCommentNotices(db(), at + DAY, AHEAD)).toMatchObject({ recipients: 25 });
  });
});

describe("one person's digests", () => {
  it("are at least fifteen minutes apart, four an hour, and tell everything once", async () => {
    const people = crowd(6, "busy");
    const sent = new Map<string, number[]>(people.map((id) => [id, []]));
    const told = new Map<string, number>();
    const marked = new Map<string, number>();
    for (let minute = 0; minute < 200; minute += 1) {
      const now = NOW + minute * MINUTE;
      if (minute < 170) {
        // The first person hears of something every minute, the others now and then.
        const active = people.filter((_, i) => i === 0 || Math.random() < 0.15);
        const thread = threads[minute % threads.length];
        if (active.length > 0) await mark(active, now, db(), thread);
        for (const id of active) marked.set(id, (marked.get(id) ?? 0) + 1);
      }
      await scheduleCommentNotices(db(), now, AHEAD);
      if (minute % 15 === 0) await scheduleCommentNotices(db(), now);
      for (const job of await takeJobs()) {
        sent.get(job.subject)?.push(minute);
        told.set(job.subject, (told.get(job.subject) ?? 0) + job.replies);
      }
    }
    for (const [id, minutes] of sent) {
      for (const [i, minute] of minutes.entries()) {
        if (i > 0) expect(minute - (minutes[i - 1] ?? 0), id).toBeGreaterThanOrEqual(15);
        const hour = minutes.filter((other) => other >= minute && other < minute + 60);
        expect(hour.length, id).toBeLessThanOrEqual(4);
      }
    }
    // Something every minute: ten minutes to settle, then one digest every fifteen.
    expect(sent.get("u_busy000")?.slice(0, 5)).toEqual([10, 25, 40, 55, 70]);
    expect([...told].sort()).toEqual([...marked].sort());
    expect(await waiting()).toBe(0);
  });

  it("wait together, and only until the next may go", async () => {
    await mark(["u_one"], NOW);
    await scheduleCommentNotices(db(), NOW + 10 * MINUTE, AHEAD);
    expect(await takeJobs()).toHaveLength(1);
    await mark(["u_one"], NOW + 10 * MINUTE);
    await mark(["u_one"], NOW + 19 * MINUTE, db(), threads[1]);
    for (const minute of [20, 22, 24]) {
      expect(await scheduleCommentNotices(db(), NOW + minute * MINUTE, AHEAD)).toEqual({
        recipients: 0,
        optedOut: 0,
      });
    }
    expect(await waiting()).toBe(2);
    await scheduleCommentNotices(db(), NOW + 25 * MINUTE, AHEAD);
    expect(await takeJobs()).toEqual([{ subject: "u_one", replies: 2 }]);
  });
});

describe("overlapping runs", () => {
  it("schedule each person once, whichever of the two schedules they are", async () => {
    for (const [first, second] of [
      [AHEAD, {}],
      [{}, AHEAD],
      [AHEAD, AHEAD],
    ]) {
      const people = crowd(20, crypto.randomUUID().slice(0, 4));
      await mark(people, NOW);
      const competing = racing(() => scheduleCommentNotices(db(), NOW + 10 * MINUTE, second));
      await scheduleCommentNotices(competing, NOW + 10 * MINUTE, first);
      expect((await takeJobs()).map((job) => job.subject).sort()).toEqual(people.sort());
      expect(await waiting()).toBe(0);
    }
  });
});
