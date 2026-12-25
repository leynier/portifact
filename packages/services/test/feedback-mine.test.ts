// The "mine" filter of a space's open feedback: exactly the threads of the unfiltered list that the
// caller wrote in or on artifacts they published, in the same order, pages and counts; and a cost
// that follows neither the caller's messages times the open threads nor the messages of each thread.
import { env } from "cloudflare:test";
import { globalDb, type RegionalDb, regionalDb } from "@portifact/db";
import { encodeFeedbackCursor } from "@portifact/domain";
import { describe, expect, it } from "vitest";
import { type FeedbackEntry, type FeedbackInput, listOpenFeedback } from "../src/feedback.ts";
import { createWorkspace, resolveOwnerScope } from "../src/workspaces.ts";
import { DAY, db, grantPlan, NOW, user, value } from "./fixtures.ts";

type Person = Awaited<ReturnType<typeof user>>;
type Shape = "one" | "separate";
type Row = Record<string, string | number | null>;
const regional = (shape: Shape) => (shape === "one" ? env.DB : env.DB_EU);
const handle = (shape: Shape) => regionalDb(regional(shape), db().global);

/** Inserts rows of a table many at a time, through one JSON parameter per statement. */
async function insertRows(d1: D1Database, table: string, rows: Row[]) {
  const columns = Object.keys(rows[0] ?? {});
  for (let at = 0; at < rows.length; at += 500) {
    await d1
      .prepare(
        `insert into ${table} (${columns.join(", ")}) select ${columns.map((c) => `value ->> '${c}'`).join(", ")} from json_each(?)`,
      )
      .bind(JSON.stringify(rows.slice(at, at + 500)))
      .run();
  }
}

/** A small seeded generator, so a failure is repeatable. */
function random(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ALPHABET = "abcdefghijklmnopqrstuvwxyz234567";
const artifactId = () =>
  [...crypto.getRandomValues(new Uint8Array(10))].map((byte) => ALPHABET[byte % 32]).join("");

const artifactRow = (id: string, ownerId: string, more: Row = {}): Row => ({
  id,
  owner_id: ownerId,
  type: "site",
  name: "Artifact",
  state: "active",
  annotations: "open",
  access_mode: "authenticated",
  comment_visibility: "everyone",
  created_by: null,
  current_version_id: `${id}_2`,
  expires_at: NOW + 9 * DAY,
  created_at: NOW - DAY,
  updated_at: NOW - DAY,
  ...more,
});
const threadRow = (id: string, artifact: string, ownerId: string, more: Row = {}): Row => ({
  id,
  artifact_id: artifact,
  version_id: `${artifact}_2`,
  owner_id: ownerId,
  author_id: "u_other",
  target: '{"schema":1,"path":"index.html","anchor":{"kind":"document"}}',
  target_bytes: 60,
  path: "index.html",
  state: "open",
  message_count: 1,
  created_at: NOW - DAY,
  updated_at: NOW - DAY,
  ...more,
});
const messageRow = (thread: string, artifact: string, ownerId: string, author: string): Row => ({
  id: crypto.randomUUID(),
  thread_id: thread,
  artifact_id: artifact,
  owner_id: ownerId,
  author_id: author,
  body: "hi",
  body_bytes: 2,
  state: "visible",
  created_at: NOW - DAY,
});

/** A workspace in the shape's region with an admin, an editor and two members. */
async function space(shape: Shape) {
  const people = [await user(), await user(), await user(), await user()];
  const [admin, ...others] = people as [Person, ...Person[]];
  const slug = `f-${crypto.randomUUID().slice(0, 8)}`;
  const { id } = value(
    await createWorkspace(db().global, {
      slug,
      name: "Space",
      adminUserId: admin.id,
      now: NOW,
      region: shape === "one" ? "default" : "eu",
    }),
  );
  await grantPlan(id, "enterprise", { seats: 10 });
  await insertRows(
    env.DB,
    "workspace_members",
    others.map((person, i) => ({
      workspace_id: id,
      user_id: person.id,
      role: i === 0 ? "editor" : "member",
      updated_at: NOW,
    })),
  );
  await insertRows(regional(shape), "annotation_usage", [
    { owner_id: id, messages: 0, bytes: 0, messages_limit: 1_000_000, bytes_limit: 1_000_000_000 },
  ]);
  return { id, slug, people };
}

async function list(
  database: RegionalDb,
  userId: string,
  slug: string | null,
  options: Partial<FeedbackInput> = {},
) {
  const actor = value(await resolveOwnerScope(db().global, userId, slug ?? undefined));
  return value(await listOpenFeedback(database, { actor, limit: 100, now: NOW, ...options }));
}

describe.each(["one", "separate"] as const)("open feedback that is mine, %s database", (shape) => {
  it("is the caller's part of the whole list, in its order, pages and counts", async () => {
    let kept = 0;
    let dropped = 0;
    for (let run = 1; run <= 8; run += 1) {
      const rand = random(run);
      const pick = <T>(from: readonly T[]) => from[Math.floor(rand() * from.length)] as T;
      const upTo = (max: number) => Math.floor(rand() * (max + 1));
      const { id: workspaceId, slug, people } = await space(shape);
      // One run in four in a personal space, where everybody else is only an author.
      const personal = run % 4 === 0;
      const ownerId = personal ? (people[0]?.id as string) : workspaceId;
      const authors = [...people.map((person) => person.id), "u_other"];
      const groups = ["a", "b"].map((name) => `gr_${name}_${workspaceId}`);
      await insertRows(
        env.DB,
        "workspace_groups",
        groups.map((id, i) => ({
          id,
          workspace_id: workspaceId,
          name: `Group ${i}`,
          created_at: NOW,
          updated_at: NOW,
        })),
      );
      await insertRows(
        env.DB,
        "workspace_group_members",
        groups.flatMap((group_id, i) =>
          people.slice(2 + i).map((person) => ({
            id: crypto.randomUUID(),
            group_id,
            workspace_id: workspaceId,
            user_id: person.id,
            created_at: NOW,
          })),
        ),
      );
      const t: Record<string, Row[]> = {
        artifacts: [],
        artifact_readers: [],
        artifact_groups: [],
        annotation_threads: [],
        annotation_messages: [],
      };
      const publisher = new Map<string, string | null>();
      const writers = new Map<string, Set<string>>();
      for (let a = 0; a < 10; a += 1) {
        const id = artifactId();
        const createdBy = pick([null, ...authors]);
        publisher.set(id, createdBy);
        t.artifacts?.push(
          artifactRow(id, ownerId, {
            annotations: pick(["open", "open", "locked", "off"]),
            access_mode: pick(
              personal
                ? ["restricted", "authenticated"]
                : ["restricted", "restricted", "authenticated", "workspace"],
            ),
            comment_visibility: pick(["owner", "everyone"]),
            created_by: createdBy,
          }),
        );
        for (const person of people) {
          if (rand() < 0.4) {
            t.artifact_readers?.push({
              artifact_id: id,
              email: person.email,
              comment_visibility: pick([null, "all", "own"]),
            });
          }
        }
        for (const group_id of groups) {
          if (!personal && rand() < 0.4) {
            t.artifact_groups?.push({
              artifact_id: id,
              group_id,
              comment_visibility: pick([null, "all", "own"]),
              created_at: NOW,
            });
          }
        }
        for (let c = 0; c < upTo(6); c += 1) {
          const thread = crypto.randomUUID();
          const author = pick(authors);
          const wrote = new Set([author]);
          t.annotation_threads?.push(
            threadRow(thread, id, ownerId, {
              author_id: author,
              state: pick(["open", "open", "open", "resolved"]),
              version_id: `${id}_${pick([1, 2, 2, 2])}`,
              // Few different times, so the order falls back to the ID.
              updated_at: NOW - pick([1, 2, 3]) * 1000,
            }),
          );
          for (let m = 0; m < upTo(4); m += 1) {
            const by = pick(authors);
            const state = pick(["visible", "visible", "hidden", "deleted"]);
            if (state !== "deleted") wrote.add(by);
            t.annotation_messages?.push({
              ...messageRow(thread, id, ownerId, by),
              state,
              body: state === "deleted" ? null : "hi",
              body_bytes: state === "deleted" ? 0 : 2,
            });
          }
          writers.set(thread, wrote);
        }
      }
      for (const [table, rows] of Object.entries(t)) {
        if (rows.length > 0) await insertRows(regional(shape), table, rows);
      }

      for (const { id: userId } of personal ? people.slice(0, 1) : people) {
        const where = personal ? null : slug;
        for (const since of [undefined, NOW - 3000]) {
          const all = await list(handle(shape), userId, where, { since });
          const own = all.items.filter(
            ({ artifact, thread }) =>
              publisher.get(artifact.id) === userId || writers.get(thread.id)?.has(userId),
          );
          const expected = own.map((entry) => ({
            ...entry,
            counts: {
              ...entry.counts,
              artifactOpenThreads: own.filter((o) => o.artifact.id === entry.artifact.id).length,
            },
          }));
          kept += own.length;
          dropped += all.items.length - own.length;
          expect(await list(handle(shape), userId, where, { since, mine: true })).toEqual({
            role: all.role,
            items: expected,
            nextCursor: null,
          });

          const paged: FeedbackEntry[] = [];
          for (let cursor: string | undefined, more = true; more; ) {
            const page = await list(handle(shape), userId, where, {
              since,
              mine: true,
              limit: 3,
              cursor,
            });
            paged.push(...page.items);
            const last = page.items.at(-1);
            more = paged.length < expected.length;
            expect(page.nextCursor).toBe(
              more && last
                ? encodeFeedbackCursor({
                    updatedAt: Date.parse(last.thread.updatedAt),
                    threadId: last.thread.id,
                  })
                : null,
            );
            cursor = page.nextCursor ?? undefined;
          }
          expect(paged).toEqual(expected);
        }
      }
    }
    // The filter kept some and dropped some.
    expect(kept).toBeGreaterThan(50);
    expect(dropped).toBeGreaterThan(50);
  });

  /** The rows the page and its counts read for a caller, beside 40 open threads of others. */
  async function cost(ownMessages: number, messagesPerThread: number) {
    const { id: ownerId, slug, people } = await space(shape);
    const caller = people[1]?.id as string;
    const d1 = regional(shape);
    const [listed, elsewhere] = [artifactId(), artifactId()];
    await insertRows(d1, "artifacts", [
      artifactRow(listed, ownerId),
      artifactRow(elsewhere, "u_other"),
    ]);
    const open = Array.from({ length: 40 }, () => crypto.randomUUID());
    const others = Array.from({ length: 10 }, () => crypto.randomUUID());
    await insertRows(d1, "annotation_threads", [
      ...open.map((id) => threadRow(id, listed, ownerId)),
      ...others.map((id) => threadRow(id, elsewhere, "u_other")),
    ]);
    await insertRows(d1, "annotation_messages", [
      ...open.flatMap((id) =>
        Array.from({ length: messagesPerThread }, () => messageRow(id, listed, ownerId, "u_other")),
      ),
      // What the caller wrote in another space, and one reply here.
      ...Array.from({ length: ownMessages }, (_, i) =>
        messageRow(others[i % 10] as string, elsewhere, "u_other", caller),
      ),
      messageRow(open[0] as string, listed, ownerId, caller),
    ]);

    const total = { read: 0, statements: 0 };
    const metered = (statement: D1PreparedStatement, query: string): D1PreparedStatement =>
      new Proxy(statement, {
        get(target, property) {
          const real = Reflect.get(target, property, target);
          if (typeof real !== "function") return real;
          if (property === "bind") {
            return (...args: unknown[]) => metered(target.bind(...args), query);
          }
          if (
            property !== "raw" ||
            !query.includes('"annotation_threads" inner join "artifacts"')
          ) {
            return real.bind(target);
          }
          return async (...args: unknown[]) => {
            total.read += (await target.all()).meta.rows_read;
            total.statements += 1;
            return real.apply(target, args);
          };
        },
      });
    const binding = new Proxy(d1, {
      get(target, property) {
        if (property === "prepare") {
          return (query: string) => metered(target.prepare(query), query);
        }
        const real = Reflect.get(target, property, target);
        return typeof real === "function" ? real.bind(target) : real;
      },
    });
    const global = shape === "one" ? globalDb(binding) : db().global;
    const page = await list(regionalDb(binding, global), caller, slug, { mine: true, limit: 10 });
    expect(page.items.map((item) => item.thread.id)).toEqual([open[0]]);
    expect(total.statements).toBe(2);
    return total.read;
  }

  it("reads the caller's own messages once per statement, not once per open thread", async () => {
    const [few, many] = [await cost(10, 1), await cost(2000, 1)];
    // Two statements, each with the index entry and the row of every message at most.
    expect(many - few).toBeLessThanOrEqual(2 * 2 * 1990 + 20);
  });

  it("does not read every message of the open threads for a caller who wrote little", async () => {
    expect(await cost(1, 200)).toBeLessThanOrEqual((await cost(1, 1)) + 20);
  });
});
