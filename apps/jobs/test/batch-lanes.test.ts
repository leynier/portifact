// How one batch of the jobs queue runs its jobs: comment and review emails beside the rest, at
// most `EMAILS_AT_ONCE` at a time, and every other job one after another with the ones a person
// waits for first. The tests hold a send or an R2 call open and look at counts and order.
import { createExecutionContext, createMessageBatch, env, getQueueResult } from "cloudflare:test";
import type { JobMessage } from "@portifact/contracts";
import { regionsFromEnv, schema } from "@portifact/db";
import { COMMENT_NOTICE_EMAILS_PER_CYCLE, emailDay } from "@portifact/domain";
import { createAnnotationThread, emailsSentInCycle } from "@portifact/services";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { EMAILS_AT_ONCE, type Env, runQueue } from "../src/index.ts";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 10, 12, 9);
const ARTIFACT = "batch2anes";
const PEOPLE = Array.from({ length: 10 }, (_, i) => `u_batch_${i}`);
const db = () => regionsFromEnv(env).get("default").db;
let threadId = "";

beforeAll(async () => {
  for (const id of ["u_batch_owner", ...PEOPLE]) {
    await db()
      .insert(schema.users)
      .values({
        id,
        name: "Someone",
        email: `${id}@example.test`,
        emailVerified: true,
        createdAt: new Date(NOW - 60 * DAY),
        updatedAt: new Date(NOW),
      });
  }
  const ownerId = "u_batch_owner";
  const versionId = `${ARTIFACT}_v1`;
  await db()
    .insert(schema.ownerPlans)
    .values({ ownerId, plan: "pro", seats: 1, grantedBy: "test", updatedAt: NOW });
  await db()
    .insert(schema.artifacts)
    .values({
      id: ARTIFACT,
      ownerId,
      type: "site",
      name: "Launch plan",
      state: "active",
      annotations: "open",
      accessMode: "authenticated",
      commentVisibility: "everyone",
      expiresAt: NOW + 20 * DAY,
    });
  await db().insert(schema.versions).values({
    id: versionId,
    artifactId: ARTIFACT,
    number: 1,
    authorId: ownerId,
    state: "committed",
    entrypoint: "index.html",
    publishedBytes: 10,
    committedAt: NOW,
  });
  await db()
    .insert(schema.versionFiles)
    .values({
      versionId,
      kind: "published",
      path: "index.html",
      ownerId,
      sha256: "b".repeat(64),
      size: 10,
      contentType: "text/html",
    });
  await db()
    .update(schema.artifacts)
    .set({ currentVersionId: versionId })
    .where(eq(schema.artifacts.id, ARTIFACT));
  const created = await createAnnotationThread(db(), {
    userId: ownerId,
    artifactId: ARTIFACT,
    versionId,
    target: { schema: 1, path: "index.html", anchor: { kind: "document" } },
    body: "Never in an email",
    humanCheck: { token: "solved", verify: async () => "passed" },
    now: NOW,
  });
  if (!created.ok) throw new Error(created.message);
  const [thread] = await db()
    .select({ id: schema.annotationThreads.id })
    .from(schema.annotationThreads)
    .where(eq(schema.annotationThreads.artifactId, ARTIFACT));
  threadId = thread?.id ?? "";
});

type Row = typeof schema.outbox.$inferInsert;

/** Writes the jobs' rows and gives their messages, in the same order. */
async function jobs(rows: Row[]): Promise<JobMessage[]> {
  const messages: JobMessage[] = [];
  for (const row of rows) {
    const [written] = await db().insert(schema.outbox).values(row).returning();
    if (!written) throw new Error("expected a row");
    messages.push({ id: written.id, topic: written.topic });
  }
  return messages;
}

const emailTo = (userId: string): Row => ({
  topic: "comment_notice",
  subject: userId,
  availableAt: NOW,
  payload: {
    claim: crypto.randomUUID(),
    threads: [{ artifactId: ARTIFACT, threadId, created: 0, replies: 1, resolved: 0 }],
  },
});
const heavy = (key: string): Row => ({
  topic: "delete_objects",
  payload: { keys: [`objects/u_batch_owner/${key}`] },
  availableAt: NOW,
});
/** A message whose row is gone: the job is done as soon as its turn comes. */
const gone = (topic: JobMessage["topic"]): JobMessage => ({ id: 999_999_999, topic });

/** Something the batch waits on: it counts who waits until it is opened. */
function gate() {
  const opened = Promise.withResolvers<void>();
  const state = { active: 0, most: 0, done: [] as string[] };
  return {
    state,
    open: opened.resolve,
    async pass(name: string) {
      state.active += 1;
      state.most = Math.max(state.most, state.active);
      await opened.promise;
      state.active -= 1;
      state.done.push(name);
    },
  };
}

function start(messages: JobMessage[], refuse?: string) {
  const mail = gate();
  const r2 = gate();
  const settled: string[] = [];
  const batch = createMessageBatch(
    "portifact-jobs",
    messages.map((body, i) => ({ id: `m${i}`, timestamp: new Date(NOW), attempts: 1, body })),
  );
  for (const message of batch.messages) {
    for (const how of ["ack", "retry"] as const) {
      const real = message[how].bind(message) as (options?: QueueRetryOptions) => void;
      vi.spyOn(message, how).mockImplementation((options?: QueueRetryOptions) => {
        settled.push(`${message.id} ${how}`);
        real(options);
      });
    }
  }
  const sendBatch = vi.fn(async () => {});
  const testEnv: Env = {
    ...env,
    UNSUBSCRIBE_SECRET: "jobs-test-unsubscribe-secret",
    EMAIL: {
      async send({ to }: { to: string }) {
        await mail.pass(to);
        if (to === refuse) throw new Error("provider unavailable");
        return { messageId: to };
      },
    } as unknown as SendEmail,
    ARTIFACTS: {
      delete: (keys: string[]) => r2.pass(String(keys[0]).split("/").at(-1) ?? ""),
    } as unknown as R2Bucket,
    JOBS: { sendBatch } as unknown as Queue<JobMessage>,
  };
  const ran = runQueue(batch, testEnv, NOW);
  return {
    mail,
    r2,
    settled,
    sendBatch,
    /** Opens both gates, so a failed expectation never leaves the batch hanging. */
    async finish() {
      mail.open();
      r2.open();
      await ran;
      return getQueueResult(batch, createExecutionContext());
    },
  };
}

describe("jobs of one batch", () => {
  it("sends the emails while a heavy job runs, and follow-ups only after both", async () => {
    const [first, second, ...emails] = await jobs([
      heavy("one"),
      heavy("two"),
      emailTo("u_batch_0"),
      emailTo("u_batch_1"),
    ]);
    // The next step of a chain, as a job of this batch would have written it.
    const [next] = await jobs([
      {
        topic: "search_index",
        payload: { versionId: "ver_gone" },
        availableAt: NOW,
        createdAt: NOW,
      },
    ]);
    const run = start([
      first as JobMessage,
      second as JobMessage,
      gone("search_index"),
      gone("review_notice"),
      ...emails,
    ]);
    try {
      run.mail.open();
      await vi.waitFor(() => expect(run.settled.sort()).toEqual(["m3 ack", "m4 ack", "m5 ack"]));
      expect(run.mail.state.done).toHaveLength(2);
      // The first heavy job is still held: the second has not started and nothing was sent on.
      expect(run.r2.state).toEqual({ active: 1, most: 1, done: [] });
      expect(run.sendBatch).not.toHaveBeenCalled();
    } finally {
      await run.finish();
    }
    expect(run.r2.state).toEqual({ active: 0, most: 1, done: ["one", "two"] });
    expect(run.sendBatch).toHaveBeenCalledExactlyOnceWith([{ body: next }]);
    await db()
      .delete(schema.outbox)
      .where(eq(schema.outbox.id, next?.id ?? 0));
  });

  it("sends a few emails at once, each once, whatever a duplicate message says", async () => {
    const emails = await jobs(PEOPLE.slice(0, 9).map(emailTo));
    const run = start([...emails, emails[0] as JobMessage]);
    try {
      await vi.waitFor(() => expect(run.mail.state.active).toBe(EMAILS_AT_ONCE));
    } finally {
      expect((await run.finish()).explicitAcks).toHaveLength(10);
    }
    expect(run.mail.state.most).toBe(EMAILS_AT_ONCE);
    expect(run.mail.state.done.sort()).toEqual(
      PEOPLE.slice(0, 9).map((id) => `${id}@example.test`),
    );
  });

  it("retries only the email that failed", async () => {
    const run = start(
      await jobs(["u_batch_0", "u_batch_1", "u_batch_2"].map(emailTo)),
      "u_batch_1@example.test",
    );
    const result = await run.finish();
    expect(result.explicitAcks.sort()).toEqual(["m0", "m2"]);
    expect(result.retryMessages.map((message) => message.msgId)).toEqual(["m1"]);
    // Back in the outbox for the relay, once.
    const back = await db()
      .delete(schema.outbox)
      .where(eq(schema.outbox.subject, "u_batch_1"))
      .returning();
    expect(back.map((row) => row.topic)).toEqual(["comment_notice"]);
  });

  it("runs the jobs a person waits for first, one at a time with the heavy ones", async () => {
    const [one, two, accept] = await jobs([
      heavy("one"),
      heavy("two"),
      // Suggestions are switched off here, so this one is thrown back on its own.
      { topic: "suggestion_accept", payload: {}, availableAt: NOW, subject: ARTIFACT },
    ]);
    const run = start([
      one as JobMessage,
      gone("suggestion_carry"),
      accept as JobMessage,
      two as JobMessage,
      gone("draft_publish"),
    ]);
    await run.finish();
    expect(run.settled).toEqual(["m2 retry", "m4 ack", "m0 ack", "m1 ack", "m3 ack"]);
    expect(run.r2.state.most).toBe(1);
  });

  it("passes the month's comment notices by the emails in flight at most", async () => {
    const c = schema.emailCounters;
    const day = emailDay(NOW);
    const already = COMMENT_NOTICE_EMAILS_PER_CYCLE - 1;
    await db().delete(c);
    await db().insert(c).values({ day, sent: already });
    const run = start(await jobs(PEOPLE.map(emailTo)));
    try {
      await vi.waitFor(() => expect(run.mail.state.active).toBe(EMAILS_AT_ONCE));
    } finally {
      await run.finish();
    }
    // One was left: the others in flight pass it, and the rest of the batch is refused.
    expect(run.mail.state.done).toHaveLength(EMAILS_AT_ONCE);
    expect(await emailsSentInCycle(db().global, NOW)).toBe(already + EMAILS_AT_ONCE);
    await db().delete(c);
  });
});
