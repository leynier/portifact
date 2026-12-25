// The head start of a job someone waits for (src/head-start.ts): accepting a suggestion, publishing
// a draft and asking for a review (the API and MCP) send their own outbox row to the jobs queue after the answer, and nothing
// about the queue changes the answer.
import { env } from "cloudflare:workers";
import { type EditOperation, type JobMessage, Plan } from "@portifact/contracts";
import { regionsFromEnv, schema } from "@portifact/db";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { publishSite, type TokenClient, tokenClient } from "./api-client.ts";
import { createHarness, type Harness, ORIGIN } from "./harness.ts";
import { callTool, connect, mcpToken } from "./mcp-helpers.ts";

const db = () => regionsFromEnv(env).get("default").db;
const OPERATION: EditOperation = {
  kind: "text",
  target: {
    schema: 1,
    path: "index.html",
    anchor: {
      kind: "text",
      quote: { exact: "draft", prefix: "", suffix: "" },
      position: { start: 5, end: 10 },
    },
  },
  after: "final",
};

let h: Harness;
let owner: TokenClient;
let artifactId: string;
let sent: JobMessage[];
/** What the queue does with a batch; each test may replace it. */
let accept: () => Promise<void>;

const queue = {
  async sendBatch(messages: Iterable<{ body: JobMessage }>) {
    await accept();
    for (const message of messages) sent.push(message.body);
  },
} as unknown as Queue<JobMessage>;

function call(path: string, method: string, body?: unknown, key: string = crypto.randomUUID()) {
  return h.request(`/api/v1/artifacts/${artifactId}${path}`, {
    method,
    headers: {
      cookie: owner.cookie,
      "sec-fetch-site": "same-origin",
      origin: ORIGIN,
      "idempotency-key": key,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function setUp(jobs: Queue<JobMessage> | undefined) {
  h = createHarness({ env: { SUGGESTIONS_ENABLED: "true", JOBS: jobs } });
  owner = await tokenClient(h, `head-start-${crypto.randomUUID()}@example.test`);
  artifactId = await publishSite(owner, "Plan draft");
  await db()
    .update(schema.artifacts)
    .set({ annotations: "open" })
    .where(eq(schema.artifacts.id, artifactId));
}

/** A suggestion or a draft with its plan, and the request that confirms it. */
async function planned(kind: "suggestion" | "draft") {
  const [row] = await db()
    .select({ versionId: schema.artifacts.currentVersionId })
    .from(schema.artifacts)
    .where(eq(schema.artifacts.id, artifactId));
  const edit = { operations: [OPERATION] };
  let path = "/draft";
  if (kind === "suggestion") {
    const made = await call("/suggestions", "POST", {
      versionId: row?.versionId,
      edit,
      body: "Better word",
    });
    path = `/suggestions/${(await made.json<{ id: string }>()).id}`;
  } else {
    await call("/draft", "PUT", {
      baseVersionId: row?.versionId,
      edit,
      baseRevision: null,
      baseIncarnation: null,
    });
  }
  const { digest } = Plan.parse(await (await call(`${path}/plan`, "POST")).json());
  const key = crypto.randomUUID();
  return (value = digest) =>
    call(`${path}/${kind === "suggestion" ? "accept" : "publish"}`, "POST", { digest: value }, key);
}

const jobs = () => db().select().from(schema.outbox).where(eq(schema.outbox.subject, artifactId));

beforeEach(async () => {
  await env.DB.exec("DELETE FROM rate_limits");
  sent = [];
  accept = async () => {};
});

describe("the head start of a job someone waits for", () => {
  it.each([
    ["suggestion", "suggestion_accept"],
    ["draft", "draft_publish"],
  ] as const)("sends the %s's own job once, not on a replay", async (kind, topic) => {
    await setUp(queue);
    const confirm = await planned(kind);
    expect((await confirm()).status).toBe(202);
    const [job] = (await jobs()).filter((row) => row.topic === topic);
    expect(sent).toEqual([{ id: job?.id, topic }]);
    expect(job).toMatchObject({ attempts: 1, dispatchedAt: expect.any(Number) });
    expect((await confirm()).status).toBe(202);
    expect(sent).toHaveLength(1);
  });

  it("sends nothing for a refused confirmation", async () => {
    await setUp(queue);
    const confirm = await planned("suggestion");
    expect((await confirm("0".repeat(64))).status).toBe(409);
    expect(sent).toEqual([]);
  });

  it("answers the same and leaves the job to the relay when the queue refuses it", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    accept = () => Promise.reject(new Error("queue unavailable"));
    await setUp(queue);
    const confirm = await planned("suggestion");
    expect((await confirm()).status).toBe(202);
    expect(await jobs()).toContainEqual(
      expect.objectContaining({ topic: "suggestion_accept", dispatchedAt: null, attempts: 0 }),
    );
    expect(log.mock.calls.map(([line]) => JSON.parse(String(line)))).toContainEqual({
      event: "outbox_head_start_failed",
      region: "default",
      error: "Error",
    });
    log.mockRestore();
  });

  it("does nothing without the binding", async () => {
    await setUp(undefined);
    const confirm = await planned("suggestion");
    expect((await confirm()).status).toBe(202);
    expect(await jobs()).toContainEqual(
      expect.objectContaining({ topic: "suggestion_accept", dispatchedAt: null }),
    );
  });
});

describe("the head start of a review request's emails", () => {
  const reviewers = ["head-start-ana@example.test"];
  const ask = (key?: string, body: object = { reviewers }) =>
    call("/review/request", "POST", body, key);

  /** The reviewer may read, and the owner's plan has reviews and their emails. */
  async function reviewable(jobsQueue: Queue<JobMessage> | undefined) {
    await setUp(jobsQueue);
    await regionsFromEnv(env)
      .global.insert(schema.ownerPlans)
      .values({ ownerId: owner.userId, plan: "team", grantedBy: "test", updatedAt: Date.now() });
    expect((await call("/access", "PATCH", { addReaders: reviewers })).status).toBe(200);
  }
  const notices = () =>
    db().select().from(schema.outbox).where(eq(schema.outbox.topic, "review_notice"));

  beforeEach(async () => {
    await db().delete(schema.outbox).where(eq(schema.outbox.topic, "review_notice"));
  });

  it("sends the request's own job once from the API, not on a replay or a change", async () => {
    await reviewable(queue);
    const key = crypto.randomUUID();
    expect((await ask(key)).status).toBe(201);
    const [job] = await notices();
    expect(sent).toEqual([{ id: job?.id, topic: "review_notice" }]);
    expect(job).toMatchObject({ attempts: 1, dispatchedAt: expect.any(Number) });
    expect((await ask(key)).status).toBe(201);
    expect((await call("/review/request", "PATCH", { showStatus: true })).status).toBe(200);
    expect(sent).toHaveLength(1);
  });

  it("sends it from MCP too", async () => {
    const email = `head-start-mcp-${crypto.randomUUID()}@example.test`;
    await reviewable(queue);
    const client = await connect(h, await mcpToken(h, email));
    const [account] = await regionsFromEnv(env)
      .global.select({ id: schema.users.id })
      .from(schema.users)
      .where(eq(schema.users.email, email));
    await db()
      .update(schema.artifacts)
      .set({ ownerId: account?.id as string })
      .where(eq(schema.artifacts.id, artifactId));
    await regionsFromEnv(env)
      .global.insert(schema.ownerPlans)
      .values({
        ownerId: account?.id as string,
        plan: "team",
        grantedBy: "test",
        updatedAt: Date.now(),
      });
    const asked = await callTool(client, "request_review", { artifactId, reviewers });
    expect(asked.isError, JSON.stringify(asked.content)).toBeFalsy();
    const [job] = await notices();
    expect(sent).toEqual([{ id: job?.id, topic: "review_notice" }]);
  });

  it("sends nothing for a refused request", async () => {
    await reviewable(queue);
    expect((await ask(undefined, { reviewers: ["stranger@example.test"] })).ok).toBe(false);
    expect(sent).toEqual([]);
  });

  it.each([
    ["the queue refuses it", queue],
    ["the binding is missing", undefined],
  ])("answers the same and leaves the job to the relay when %s", async (_, jobsQueue) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    accept = () => Promise.reject(new Error("queue unavailable"));
    await reviewable(jobsQueue);
    expect((await ask()).status).toBe(201);
    expect(await notices()).toMatchObject([{ dispatchedAt: null, attempts: 0 }]);
    log.mockRestore();
  });
});
