// What a page after a cursor reads (`refreshFilter`): the threads of one version are walked without
// every newer thread of the others, and a client still hears of each thread it must drop.
import { env } from "cloudflare:test";
import { schema } from "@portifact/db";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  encodeAnnotationCursor,
  listAnnotations,
  replyToAnnotationThread,
  setAnnotationThreadState,
} from "../src/annotations.ts";
import { planSuggestion } from "../src/suggestion-plans.ts";
import { submitSuggestion } from "../src/suggestions.ts";
import { db, NOW, user, value } from "./fixtures.ts";
import { recording } from "./recording.ts";
import {
  DOC,
  DOMAIN,
  type Doc,
  humanCheck,
  publishDoc,
  republish,
  runJobs,
  textOp,
} from "./suggestion-support.ts";

type Page = Parameters<typeof listAnnotations>[1];

/** Adds `count` open threads on a version, as the comments of an import: in one batch each. */
async function threads(doc: Doc, ownerId: string, count: number): Promise<string[]> {
  const ids = Array.from({ length: count }, () => `th_${crypto.randomUUID()}`);
  const target = JSON.stringify({ schema: 1, path: doc.path, anchor: { kind: "document" } });
  for (const id of ids) {
    const writeId = crypto.randomUUID();
    await env.DB.batch([
      env.DB.prepare(
        "insert into annotation_events (artifact_id, thread_id, actor_id, write_id, kind, at) values (?, ?, ?, ?, 'thread_created', ?)",
      ).bind(doc.artifactId, id, ownerId, writeId, NOW),
      env.DB.prepare(
        "insert into annotation_threads (id, artifact_id, version_id, owner_id, author_id, target, target_bytes, path, change_seq, created_at, updated_at) select ?1, ?2, ?3, ?4, ?4, ?5, length(?5), ?6, id, ?7, ?7 from annotation_events where write_id = ?8",
      ).bind(id, doc.artifactId, doc.versionId, ownerId, target, doc.path, NOW, writeId),
    ]);
  }
  return ids;
}

/** Follows every page, counting requests, D1 calls and the IDs in `removed`. */
async function walk(input: Omit<Page, "now" | "limit">, limit = 25) {
  const held: string[] = [];
  const removed: string[] = [];
  const { database, count } = recording();
  let requests = 0;
  let cursor = input.cursor;
  for (;;) {
    const page = value(
      await listAnnotations(database, {
        ...input,
        limit,
        now: NOW,
        ...(cursor === undefined ? {} : { cursor }),
      }),
    );
    requests++;
    held.push(...page.threads.map((thread) => thread.id));
    removed.push(...page.removed);
    cursor = page.cursor;
    if (!page.hasMore) return { held, removed, requests, calls: count(), cursor };
  }
}

const reply = (doc: Doc, userId: string, threadId: string) =>
  replyToAnnotationThread(db(), {
    humanCheck,
    userId,
    artifactId: doc.artifactId,
    threadId,
    body: "Reply",
    now: NOW,
  });

describe("walking the threads of an earlier version", () => {
  it("costs its own pages, however many threads later versions hold", async () => {
    const owner = await user();
    const first = await publishDoc(owner.id);
    const old = await threads(first, owner.id, 30);
    const as = { userId: owner.id, artifactId: first.artifactId, version: first.versionId };
    const alone = await walk(as);
    expect(alone).toMatchObject({ held: old, removed: [], requests: 2 });

    const second = await republish(owner.id, first, `${DOC}\nMore.\n`);
    await threads(second, owner.id, 80);
    const after = await walk(as);
    expect(after).toMatchObject({ held: old, removed: [], requests: 2, calls: alone.calls });
  });

  it("reads the pages after the first in change order, through the index", async () => {
    const owner = await user();
    const doc = await publishDoc(owner.id);
    await threads(doc, owner.id, 1);
    const statements: string[] = [];
    const { database } = recording(
      new Proxy(env.DB, {
        get(target, property) {
          if (property === "prepare") {
            return (query: string) => {
              statements.push(query);
              return target.prepare(query);
            };
          }
          const real = Reflect.get(target, property);
          return typeof real === "function" ? real.bind(target) : real;
        },
      }),
    );
    value(
      await listAnnotations(database, {
        userId: owner.id,
        artifactId: doc.artifactId,
        version: doc.versionId,
        cursor: encodeAnnotationCursor(1),
        limit: 25,
        now: NOW,
      }),
    );
    const pages = statements.filter((query) => query.includes('"origin_version_id" is not null'));
    expect(pages).toHaveLength(1);
    const [query = ""] = pages;
    const plan = await env.DB.prepare(`explain query plan ${query}`)
      .bind(...(query.match(/\?/g) ?? []).map(() => 1))
      .all<{ detail: string }>();
    expect(plan.results.map((row) => row.detail)).toEqual([
      expect.stringContaining(
        "annotation_threads_artifact_change_idx (artifact_id=? AND change_seq>?)",
      ),
    ]);
  });
});

describe("threads a client holds and must drop", () => {
  it("names a carried suggestion once it changes on the version it moved to", async () => {
    const owner = await user();
    const first = await publishDoc(owner.id);
    const as = { userId: owner.id, artifactId: first.artifactId };
    const suggestion = value(
      await submitSuggestion(db(), {
        ...as,
        now: NOW,
        versionId: first.versionId,
        edit: { operations: [textOp(first, DOC, "Second", "Next")] },
        body: "Fix",
        humanCheck,
      }),
    );
    value(
      await planSuggestion(db(), env.ARTIFACTS, {
        ...as,
        now: NOW,
        threadId: suggestion.id,
        contentDomain: DOMAIN,
      }),
    );
    const before = await walk({ ...as, version: first.versionId });
    expect(before.held).toEqual([suggestion.id]);

    const second = await republish(owner.id, first, `${DOC}\nMore.\n`);
    expect(await runJobs("suggestion_carry", first.artifactId)).toEqual(["done"]);
    const [other] = await threads(second, owner.id, 1);
    value(await reply(second, owner.id, suggestion.id));

    const left = await walk({ ...as, version: first.versionId, cursor: before.cursor });
    expect(left).toMatchObject({ held: [], removed: [suggestion.id] });
    const joined = await walk({ ...as, version: second.versionId, cursor: before.cursor });
    expect(joined).toMatchObject({ held: [other, suggestion.id], removed: [] });
  });

  it("names an earlier version's changed thread to a client that follows the current one", async () => {
    const owner = await user();
    const first = await publishDoc(owner.id);
    const [thread = ""] = await threads(first, owner.id, 1);
    const as = { userId: owner.id, artifactId: first.artifactId, version: "current" as const };
    const { cursor } = await walk(as);
    await republish(owner.id, first, `${DOC}\nMore.\n`);
    value(
      await setAnnotationThreadState(db(), {
        userId: owner.id,
        artifactId: first.artifactId,
        threadId: thread,
        state: "resolved",
        now: NOW,
      }),
    );
    expect(await walk({ ...as, cursor })).toMatchObject({ held: [], removed: [thread] });
  });

  it("names a thread that left the state, in a version named by its ID", async () => {
    const owner = await user();
    const doc = await publishDoc(owner.id);
    const [thread = ""] = await threads(doc, owner.id, 1);
    const as = { userId: owner.id, artifactId: doc.artifactId, version: doc.versionId };
    const { cursor } = await walk({ ...as, state: "open" });
    // As an accepted suggestion: resolved with no event, so nothing says it was ever open.
    await db()
      .update(schema.annotationThreads)
      .set({ state: "resolved", resolvedAt: NOW })
      .where(eq(schema.annotationThreads.id, thread));
    value(await reply(doc, owner.id, thread));
    expect(await walk({ ...as, state: "open", cursor })).toMatchObject({
      held: [],
      removed: [thread],
    });
  });
});
