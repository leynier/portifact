// The next step of a chained job goes to the queue as soon as the step before it ends
// (`relayFollowUps`), only for topics whose chains always make progress. Every outbox topic is
// classified here, with the reason it waits for the scheduled relay when it does.
import { env } from "cloudflare:test";
import type { JobMessage } from "@portifact/contracts";
import { schema } from "@portifact/db";
import { asc, eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  FOLLOW_UP_TOPICS,
  relayFollowUps,
  relayOutbox,
  runJob,
  writesFollowUps,
} from "../src/outbox.ts";
import { db, grantPlan, MINUTE, NOW, user } from "./fixtures.ts";
import { publishVersion } from "./version-support.ts";

type Topic = JobMessage["topic"];
const o = schema.outbox;

const CLASSIFIED: Record<Topic, "sent on" | string> = {
  review_notice: "sent on", // one event becomes one row per person, which writes no more
  search_index: "sent on", // each continuation names a later file
  suggestion_carry: "sent on", // each run settles at least one group of suggestions
  change_list_check: "sent on", // each continuation starts after a later item
  suggestion_accept: "written by a request, which gives it its own head start",
  draft_publish: "written by a request, which gives it its own head start",
  purge_artifact: "nobody waits; the queue retries a purge itself",
  account_deletion: "paced: retried by the queue every two minutes until it ends",
  workspace_deletion: "paced: retried by the queue every two minutes until it ends",
  delete_objects: "nobody waits; attachments and logos are deleted after a deliberate delay",
  release_objects: "due 20 minutes later on purpose; nobody waits",
  abort_multipart: "nobody waits",
  erase_access_events: "nobody waits; paced by the queue's retry",
  access_history_move: "nobody waits; paced by the queue's retry",
  owner_retention: "nobody waits; paced by the queue's retry",
  plan_region: "nobody waits",
  expiry_notice: "written by a scan; a failed send is put back as due",
  comment_notice: "written by a scan; a failed send is put back as due",
  domain_notice: "a failed send is put back as due",
  directory_notice: "a failed send is put back as due",
  retention_notice: "a failed send is put back as due",
  comment_retention_notice: "dated ahead; a failed send is put back as due",
  plan_grace_notice: "waits for its mark on purpose; a failed send is put back",
  moderation_notice: "nobody waits; the queue retries it",
  report_outcome: "nobody waits; the queue retries it",
  data_rights_request: "a failed send is put back as due",
  webhook_delivery: "waits a minute on purpose, to gather a burst",
  audit_stream: "moves its own row to now while it is behind: the minute is its pace",
  thread_issue: "moves its own row to its retry time",
  delete_custom_hostname: "nobody waits",
  workspace_policy: "paced by the queue's retry",
  comment_tombstones: "nobody waits",
  legal_hold_release: "paced by the queue's retry",
  data_fence: "nobody waits; a corrective fence writes another one",
  data_erase: "waits on purpose before a new erase",
  data_author_erasure: "moves its own row to now: the minute paces the documents object",
  data_own_erasure: "moves its own row to now: the minute paces the documents object",
  data_reconcile: "moves its own row to now: the minute paces the walk",
  data_export: "moves its own row to now: the minute paces the documents object",
  data_resolve: "nobody waits; may wait for a hold",
  data_audit: "waits 30 seconds on purpose",
  data_reset: "may wait a day for a hold",
};

const sent: JobMessage[] = [];
const queue = {
  async sendBatch(messages: Iterable<{ body: JobMessage }>) {
    for (const message of messages) sent.push(message.body);
  },
} as unknown as Queue<JobMessage>;

const add = async (topic: Topic, times: { availableAt?: number; createdAt?: number } = {}) => {
  const [row] = await db()
    .insert(o)
    .values({ topic, payload: {}, availableAt: NOW, createdAt: NOW, ...times })
    .returning();
  return (row as { id: number }).id;
};

beforeEach(async () => {
  sent.length = 0;
  await db().delete(o);
});

describe("follow-up jobs", () => {
  it("classifies every topic, and sends on exactly the listed ones", async () => {
    expect(Object.keys(CLASSIFIED).sort()).toEqual([...schema.OUTBOX_TOPICS].sort());
    const listed = Object.keys(CLASSIFIED).filter((t) => CLASSIFIED[t as Topic] === "sent on");
    expect(listed.sort()).toEqual([...FOLLOW_UP_TOPICS].sort());
    for (const topic of schema.OUTBOX_TOPICS) await add(topic);
    await relayFollowUps(db(), queue, NOW, "eu");
    expect(sent.map((job) => job.topic).sort()).toEqual(listed);
    expect(new Set(sent.map((job) => job.region))).toEqual(new Set(["eu"]));
    expect(schema.OUTBOX_TOPICS.filter(writesFollowUps).sort()).toEqual(
      [...FOLLOW_UP_TOPICS, "suggestion_accept", "draft_publish"].sort(),
    );
  });

  it("leaves a deliberate delay, a row put back after a failure and one already sent", async () => {
    await add("review_notice", { availableAt: NOW + 1 });
    await add("review_notice", { createdAt: NOW - MINUTE });
    await add("review_notice", { availableAt: NOW - 1, createdAt: NOW - 1 });
    expect(await relayFollowUps(db(), queue, NOW)).toEqual({ relayed: 0 });
    const id = await add("review_notice");
    expect(await relayFollowUps(db(), queue, NOW)).toEqual({ relayed: 1 });
    expect(await relayFollowUps(db(), queue, NOW)).toEqual({ relayed: 0 });
    expect(sent).toEqual([{ id, topic: "review_notice" }]);
  });

  it("reads only this moment's rows beside a backlog of the same topic", async () => {
    const topics = sql.join(
      FOLLOW_UP_TOPICS.map((topic) => sql`${topic}`),
      sql`, `,
    );
    const plan = await db().all<{ detail: string }>(
      sql`explain query plan select id from ${o} where +${o.topic} in (${topics}) and ${o.availableAt} = ${NOW} and ${o.createdAt} = ${NOW} and ${o.availableAt} <= ${NOW} and ${o.dispatchedAt} is null order by ${o.id} limit 80`,
    );
    expect(plan.map((step) => step.detail).join()).toContain(
      "outbox_pending_idx (dispatched_at=? AND available_at=?)",
    );
  });

  it("indexes a large version without the scheduled relay after its first job", async () => {
    const owner = await user();
    await grantPlan(owner.id, "team");
    const pages = Object.fromEntries(
      Array.from({ length: 90 }, (_, i) => [i ? `p${i}.html` : "index.html", `<p>word${i}</p>`]),
    );
    const { artifactId } = await publishVersion(owner.id, pages, { now: NOW });
    await db().delete(o).where(sql`${o.topic} <> 'search_index'`);
    await relayOutbox(db(), queue, NOW);
    let steps = 0;
    for (let job = sent.shift(); job; job = sent.shift()) {
      steps += 1;
      expect(steps).toBeLessThan(10);
      const now = NOW + steps * 1_000;
      expect(await runJob(db(), env.ARTIFACTS, job, now)).toBe("done");
      await relayFollowUps(db(), queue, now);
    }
    expect(steps).toBeGreaterThan(1);
    const [indexed] = await db()
      .select({ nextFile: schema.searchArtifacts.nextFile })
      .from(schema.searchArtifacts)
      .where(eq(schema.searchArtifacts.artifactId, artifactId));
    expect(indexed).toEqual({ nextFile: null });
    expect(await db().select().from(o).orderBy(asc(o.id))).toEqual([]);
  });
});
