// Statements that must start from the few rows they are about, never from everything the owner, or
// everybody, has stored: an upload's status, a move between spaces, an invitation and the version
// prune's deletes. Each reads the same rows whatever else is stored, and changes exactly the rows
// the plain condition, kept here as the oracle, selects.
import { env } from "cloudflare:test";
import { globalDb, type RegionalDb, regionalDb } from "@portifact/db";
import { entitlements, versionRetention } from "@portifact/domain";
import { beforeEach, describe, expect, it } from "vitest";
import { inviteMember } from "../src/invitations.ts";
import { pruneVersions } from "../src/maintenance.ts";
import { preparePublish, uploadProgress } from "../src/publish.ts";
import { transferArtifact } from "../src/transfer.ts";
import { createWorkspace } from "../src/workspaces.ts";
import { DAY, db, grantPlan, NOW, user, value } from "./fixtures.ts";
import { raceBeforeStatement, raceBeforeStatementIn } from "./race.ts";

type Shape = "one" | "separate";
type Row = Record<string, string | number | null>;
/** A seek may read the next index entry too, which depends on the random IDs around it. */
const SLACK = 10;
const SHAPES = ["one", "separate"] as const;
const regional = (shape: Shape) => (shape === "one" ? env.DB : env.DB_EU);
const bucketOf = (shape: Shape) => (shape === "one" ? env.ARTIFACTS : env.ARTIFACTS_EU);

/** A handle that adds up the rows D1 reads for the statements that match `pattern`. */
function metered(shape: Shape, pattern: RegExp) {
  const total = { read: 0, statements: 0 };
  const real = new WeakMap<object, { statement: D1PreparedStatement; query: string }>();
  const add = (query: string | undefined, result: D1Result) => {
    if (!query || !pattern.test(query)) return;
    total.read += result.meta.rows_read;
    total.statements += 1;
  };
  const wrap = (statement: D1PreparedStatement, query: string): D1PreparedStatement => {
    const proxy = new Proxy(statement, {
      get(target, property) {
        if (property === "bind") return (...args: unknown[]) => wrap(target.bind(...args), query);
        // `raw` answers no counts; `all` runs the same statement and does.
        if (property === "raw" || property === "all" || property === "run") {
          return async () => {
            const result = await target.all<Record<string, unknown>>();
            add(query, result);
            return property === "raw" ? result.results.map((row) => Object.values(row)) : result;
          };
        }
        const real = Reflect.get(target, property, target);
        return typeof real === "function" ? real.bind(target) : real;
      },
    });
    real.set(proxy, { statement, query });
    return proxy;
  };
  const meter = (binding: D1Database) =>
    new Proxy(binding, {
      get(target, property) {
        if (property === "prepare") return (query: string) => wrap(target.prepare(query), query);
        if (property === "batch") {
          return async (statements: D1PreparedStatement[]) => {
            const results = await target.batch(statements.map((s) => real.get(s)?.statement ?? s));
            for (const [i, result] of results.entries()) {
              add(real.get(statements[i] as object)?.query, result);
            }
            return results;
          };
        }
        const value = Reflect.get(target, property, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
  const global = meter(env.DB);
  const database = regionalDb(shape === "one" ? global : meter(env.DB_EU), globalDb(global));
  return { database, total };
}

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
const pick = <T>(rand: () => number, from: readonly T[]) =>
  from[Math.floor(rand() * from.length)] as T;
const upTo = (rand: () => number, max: number) => Math.floor(rand() * (max + 1));

const hash = (n: number) => n.toString(16).padStart(64, "0");
const artifactId = (n: number) => `a${String(n).padStart(9, "0")}`;

const artifactRow = (id: string, ownerId: string, currentVersionId: string | null): Row => ({
  id,
  owner_id: ownerId,
  type: "site",
  name: "Artifact",
  state: "active",
  access_mode: "restricted",
  current_version_id: currentVersionId,
  expires_at: NOW + 9 * DAY,
  created_at: NOW - 400 * DAY,
  updated_at: NOW - DAY,
});
const versionRow = (id: string, artifact: string, number: number, replaced: number | null) => ({
  id,
  artifact_id: artifact,
  number,
  author_id: "u_author",
  state: "committed",
  entrypoint: "index.html",
  published_bytes: 1,
  created_at: NOW - 400 * DAY,
  superseded_at: replaced,
});
const objectRow = (ownerId: string, n: number): Row => ({
  owner_id: ownerId,
  sha256: hash(n),
  size: 1,
  r2_key: `objects/${ownerId}/${hash(n)}`,
  state: "verified",
  created_at: NOW,
});
const fileRow = (versionId: string, ownerId: string, path: string, n: number): Row => ({
  version_id: versionId,
  kind: "published",
  path,
  owner_id: ownerId,
  sha256: hash(n),
  size: 1,
  content_type: "text/html",
});
const threadRow = (id: string, artifact: string, versionId: string, ownerId: string): Row => ({
  id,
  artifact_id: artifact,
  version_id: versionId,
  owner_id: ownerId,
  author_id: "u_author",
  target: "{}",
  target_bytes: 2,
  path: "index.html",
  state: "open",
  message_count: 1,
  updated_at: NOW,
  kind: "comment",
  suggestion_state: null,
  edit: null,
  edit_bytes: 0,
  attempt_id: null,
  decided_at: null,
});
const messageRow = (id: string, threadId: string, artifact: string, ownerId: string): Row => ({
  id,
  thread_id: threadId,
  artifact_id: artifact,
  owner_id: ownerId,
  author_id: "u_author",
  body: "hi",
  body_bytes: 2,
  state: "visible",
  created_at: NOW,
});
const issueRow = (id: string, threadId: string, artifact: string, ownerId: string): Row => ({
  id,
  thread_id: threadId,
  artifact_id: artifact,
  owner_id: ownerId,
  connection_id: "ic_1",
  service: "github",
  target: "o/r",
  target_name: "o/r",
  idempotency_key: id,
  write_id: id,
  include_link: 1,
  include_name: 1,
  include_quote: 0,
  include_message: 0,
  title: "Title",
  state: "pending",
  created_at: NOW,
});

async function clear() {
  for (const d1 of [env.DB, env.DB_EU]) {
    await d1.batch(
      [
        "delete from artifacts",
        "delete from objects",
        "delete from upload_sessions",
        "delete from annotation_usage",
        "delete from account_usage",
        "delete from legal_holds",
        "delete from owner_plans",
        "delete from maintenance_cursors",
        "delete from outbox",
      ].map((query) => d1.prepare(query)),
    );
  }
}

/** A workspace of `admin` in the shape's region, with room for whatever the tests seed. */
async function workspace(shape: Shape, admin: { id: string }) {
  const slug = `o-${crypto.randomUUID().slice(0, 8)}`;
  const region = shape === "one" ? "default" : "eu";
  const { id } = value(
    await createWorkspace(db().global, {
      slug,
      name: "Space",
      adminUserId: admin.id,
      now: NOW,
      region,
    }),
  );
  await grantPlan(id, "enterprise", { seats: 100 });
  await insertRows(regional(shape), "account_usage", [
    {
      owner_id: id,
      month_started_at: NOW,
      // The slots of the artifacts seeded for it, which a move gives back.
      active_artifacts: 10,
      active_limit: 1_000_000,
      bytes_limit: 1_000_000_000_000,
    },
  ]);
  await insertRows(regional(shape), "annotation_usage", [
    { owner_id: id, messages: 0, bytes: 0, messages_limit: 1_000_000, bytes_limit: 1_000_000_000 },
  ]);
  return { id, slug };
}

beforeEach(clear);

describe.each(SHAPES)("the rows read, %s database", (shape) => {
  /** `size` files, comments and issues of another artifact of the owner. */
  async function other(ownerId: string, size: number) {
    const d1 = regional(shape);
    const id = artifactId(1);
    const each = Array.from({ length: size }, (_, i) => i);
    await insertRows(d1, "artifacts", [artifactRow(id, ownerId, "ver_other")]);
    await insertRows(d1, "versions", [versionRow("ver_other", id, 1, null)]);
    await insertRows(
      d1,
      "objects",
      each.map((i) => objectRow(ownerId, 1_000_000 + i)),
    );
    await insertRows(
      d1,
      "version_files",
      each.map((i) => fileRow("ver_other", ownerId, `f${i}.html`, 1_000_000 + i)),
    );
    await insertRows(
      d1,
      "annotation_threads",
      each.map((i) => threadRow(`other_${i}`, id, "ver_other", ownerId)),
    );
    await insertRows(
      d1,
      "annotation_messages",
      each.map((i) => messageRow(`other_${i}`, `other_${i}`, id, ownerId)),
    );
    await insertRows(
      d1,
      "thread_issues",
      each.map((i) => issueRow(`other_${i}`, `other_${i}`, id, ownerId)),
    );
  }

  it("by an upload's status do not grow with the files the owner has", async () => {
    const cost = async (size: number) => {
      await clear();
      const admin = await user();
      const space = await workspace(shape, admin);
      await other(space.id, size);
      const plain = regionalDb(regional(shape), db().global);
      const files = [1, 2, 3].map((n) => ({
        path: n === 1 ? "index.html" : `${n}.html`,
        kind: "published" as const,
        sha256: hash(n),
        size: n,
        contentType: "text/html",
      }));
      const prepared = value(
        await preparePublish(plain, {
          userId: admin.id,
          targetOwnerId: space.id,
          type: "site",
          name: "New",
          entrypoint: "index.html",
          baseVersionId: null,
          files,
          now: NOW,
        }),
      );
      const { database, total } = metered(shape, /from "objects" inner join "version_files"/);
      const progress = value(
        await uploadProgress(database, {
          userId: admin.id,
          sessionId: prepared.sessionId,
          now: NOW,
        }),
      );
      expect(progress.uploads.map((u) => u.sha256).sort()).toEqual([hash(1), hash(2), hash(3)]);
      expect(total.statements).toBe(1);
      return total.read;
    };
    expect(await cost(2000)).toBeLessThanOrEqual((await cost(10)) + SLACK);
  });

  it("by a move do not grow with the files, comments and issues of other artifacts", async () => {
    const cost = async (size: number) => {
      await clear();
      const admin = await user();
      const [from, to] = [await workspace(shape, admin), await workspace(shape, admin)];
      await other(from.id, size);
      const d1 = regional(shape);
      const id = artifactId(2);
      await insertRows(d1, "artifacts", [artifactRow(id, from.id, "ver_moved")]);
      await insertRows(d1, "versions", [versionRow("ver_moved", id, 1, null)]);
      await insertRows(d1, "objects", [objectRow(from.id, 1)]);
      await insertRows(d1, "version_files", [fileRow("ver_moved", from.id, "index.html", 1)]);
      await insertRows(d1, "annotation_threads", [threadRow("moved", id, "ver_moved", from.id)]);
      await insertRows(d1, "annotation_messages", [messageRow("moved", "moved", id, from.id)]);
      await insertRows(d1, "thread_issues", [issueRow("moved", "moved", id, from.id)]);
      const { database, total } = metered(shape, /./);
      const moved = value(
        await transferArtifact(database, bucketOf(shape), {
          userId: admin.id,
          artifactId: id,
          workspace: to.slug,
          now: NOW,
        }),
      );
      expect(moved.ownerId).toBe(to.id);
      return total.read;
    };
    expect(await cost(2000)).toBeLessThanOrEqual((await cost(10)) + SLACK);
  });

  it("by each version pruned do not grow with the artifacts, read once for the run", async () => {
    const cost = async (artifacts: number) => {
      await clear();
      const d1 = regional(shape);
      const each = Array.from({ length: artifacts }, (_, i) => i);
      await insertRows(
        d1,
        "artifacts",
        each.map((i) => artifactRow(artifactId(i), "u_free", `ver_${i}`)),
      );
      await insertRows(
        d1,
        "versions",
        each.map((i) => versionRow(`ver_${i}`, artifactId(i), 100, null)),
      );
      await insertRows(
        d1,
        "versions",
        each.slice(0, 10).map((i) => versionRow(`old_${i}`, artifactId(i), 1, NOW - 100 * DAY)),
      );
      const deletes = metered(shape, /^delete from "versions"/);
      expect(await pruneVersions(deletes.database, bucketOf(shape), NOW)).toEqual({
        processed: 10,
      });
      expect(deletes.total.statements).toBe(10);
      return deletes.total.read;
    };
    expect(await cost(2000)).toBeLessThanOrEqual((await cost(10)) + SLACK);
  });
});

it("by an invitation do not grow with the accounts, and it lifts only that address's removal", async () => {
  const admin = await user();
  const invite = async () => {
    const space = await workspace("one", admin);
    const tag = crypto.randomUUID();
    const accounts = ["Mixed.Case", "other"].map((name) => ({
      id: `u_${name}_${tag}`,
      name,
      email: `${name}-${tag}@example.test`,
      email_verified: 1,
      created_at: NOW,
      updated_at: NOW,
    }));
    await insertRows(env.DB, "users", accounts);
    await insertRows(
      env.DB,
      "workspace_removals",
      accounts.map((a) => ({ workspace_id: space.id, user_id: a.id, removed_at: NOW })),
    );
    // The same account removed from another workspace stays removed there.
    const elsewhere = await workspace("one", admin);
    await insertRows(env.DB, "workspace_removals", [
      { workspace_id: elsewhere.id, user_id: accounts[0]?.id as string, removed_at: NOW },
    ]);
    const { database, total } = metered("one", /^delete from "workspace_removals"/);
    value(
      await inviteMember(
        database.global,
        {
          userId: admin.id,
          slug: space.slug,
          email: `mixed.CASE-${tag}@example.test`,
          role: "member",
          now: NOW,
        },
        { send: async () => {} },
      ),
    );
    const { results } = await env.DB.prepare(
      "select workspace_id, user_id from workspace_removals where workspace_id in (?, ?) order by user_id",
    )
      .bind(space.id, elsewhere.id)
      .all();
    expect(results).toEqual([
      { workspace_id: elsewhere.id, user_id: accounts[0]?.id },
      { workspace_id: space.id, user_id: accounts[1]?.id },
    ]);
    expect(total.statements).toBe(1);
    return total.read;
  };
  const few = await invite();
  await insertRows(
    env.DB,
    "users",
    Array.from({ length: 2000 }, (_, i) => ({
      id: `u_many_${i}`,
      name: "Many",
      email: `many-${i}@example.test`,
      email_verified: 1,
      created_at: NOW,
      updated_at: NOW,
    })),
  );
  expect(await invite()).toBeLessThanOrEqual(few + SLACK);
});

describe.each(SHAPES)("what a move changes, %s database", (shape) => {
  const TABLES = {
    version_files: "version_id, kind, path",
    annotation_threads: "id",
    annotation_messages: "id",
    thread_issues: "id",
    change_items: "id",
    objects: "owner_id, sha256",
  };
  const snapshot = async () => {
    const d1 = regional(shape);
    const tables = Object.entries(TABLES);
    const results = await d1.batch<Row>(
      tables.map(([table, key]) => d1.prepare(`select * from ${table} order by ${key}`)),
    );
    return Object.fromEntries(
      tables.map(([table], i) => [table, results[i]?.results ?? []]),
    ) as Record<keyof typeof TABLES, Row[]>;
  };

  const SUGGESTIONS = ["pending", "applying", "accepted", "rejected", "withdrawn", "outdated"];
  // `u_gone` has no account any more: what it wrote stays under its ID, its deleted words null.
  const AUTHORS = ["u_author", "u_reader", "u_gone"];

  /** Artifacts of random owners with versions, shared files, threads, issues and suggestions. */
  async function seed(rand: () => number, owners: string[]) {
    const t: Record<string, Row[]> = {
      artifacts: [],
      versions: [],
      version_files: [],
      annotation_threads: [],
      annotation_messages: [],
      thread_issues: [],
      change_items: [],
    };
    const objects = new Map<string, Row>();
    const artifacts: { id: string; ownerId: string }[] = [];
    for (let a = 0; a < 5; a += 1) {
      const id = artifactId(a);
      const ownerId = a === 0 ? (owners[0] as string) : pick(rand, owners);
      const last = 1 + upTo(rand, 3);
      artifacts.push({ id, ownerId });
      t.artifacts?.push(artifactRow(id, ownerId, `ver_${a}_${last}`));
      for (let n = 1; n <= last; n += 1) {
        const versionId = `ver_${a}_${n}`;
        t.versions?.push(versionRow(versionId, id, n, n < last ? NOW - n : null));
        for (let f = 0; f <= upTo(rand, 6); f += 1) {
          const content = upTo(rand, 12);
          objects.set(`${ownerId}/${content}`, objectRow(ownerId, content));
          t.version_files?.push({
            ...fileRow(versionId, ownerId, `f${f}`, content),
            kind: pick(rand, ["published", "source", "rendered", "block_map"]),
          });
        }
      }
      for (let c = 0; c < upTo(rand, 8); c += 1) {
        const threadId = `th_${a}_${c}`;
        const versionId = `ver_${a}_${1 + upTo(rand, last - 1)}`;
        const thread = threadRow(threadId, id, versionId, ownerId);
        const state = rand() < 0.5 ? pick(rand, SUGGESTIONS) : null;
        t.annotation_threads?.push({
          ...thread,
          author_id: pick(rand, AUTHORS),
          state: state === "pending" || state === "applying" || rand() < 0.5 ? "open" : "resolved",
          kind: state ? "suggestion" : "comment",
          suggestion_state: state,
          edit: state && state !== "withdrawn" ? "{}" : null,
          edit_bytes: state && state !== "withdrawn" ? 2 : 0,
          attempt_id: state === "applying" ? `att_${threadId}` : null,
          decided_at: state === "accepted" || state === "rejected" ? NOW : null,
        });
        for (let m = 0; m <= upTo(rand, 4); m += 1) {
          const messageState = pick(rand, ["visible", "hidden", "deleted"]);
          t.annotation_messages?.push({
            ...messageRow(`${threadId}_${m}`, threadId, id, ownerId),
            author_id: pick(rand, AUTHORS),
            state: messageState,
            body: messageState === "deleted" ? null : "hi",
            body_bytes: messageState === "deleted" ? 0 : 2,
          });
        }
        for (let i = 0; i < upTo(rand, 3); i += 1) {
          t.thread_issues?.push({
            ...issueRow(`${threadId}_${i}`, threadId, id, ownerId),
            state: pick(rand, ["pending", "created", "failed"]),
          });
        }
        if (state && rand() < 0.6) {
          t.change_items?.push({
            id: `ci_${threadId}`,
            artifact_id: id,
            owner_id: ownerId,
            origin: "suggestion",
            thread_id: threadId,
            version_id: versionId,
            path: "index.html",
            envelope: "{}",
            bytes: 2,
            reason: "not_text",
            state: "open",
            created_at: NOW,
          });
        }
      }
    }
    await insertRows(regional(shape), "objects", [...objects.values()]);
    for (const [table, rows] of Object.entries(t)) {
      if (rows.length > 0) await insertRows(regional(shape), table, rows);
    }
    return artifacts;
  }

  it("is every row of the artifact and nothing else, on random artifacts", async () => {
    const admin = await user();
    let issues = 0;
    let suggestions = 0;
    for (let run = 0; run < 12; run += 1) {
      await clear();
      const spaces = [
        await workspace(shape, admin),
        await workspace(shape, admin),
        await workspace(shape, admin),
      ] as const;
      const rand = random(run + 1);
      const [moved] = await seed(
        rand,
        spaces.map((space) => space.id),
      );
      const id = moved?.id as string;
      const [from, to] = spaces;
      const before = await snapshot();
      value(
        await transferArtifact(regionalDb(regional(shape), db().global), bucketOf(shape), {
          userId: admin.id,
          artifactId: id,
          workspace: to.slug,
          now: NOW + 1,
        }),
      );
      const after = await snapshot();

      const versions = before.version_files.filter((f) =>
        String(f.version_id).startsWith(`ver_${Number(id.slice(1))}_`),
      );
      const owned = (rows: Row[]) =>
        rows.map((row) => (row.artifact_id === id ? { ...row, owner_id: to.id } : row));
      expect(after.version_files).toEqual(
        before.version_files.map((f) => (versions.includes(f) ? { ...f, owner_id: to.id } : f)),
      );
      expect(after.annotation_threads).toEqual(owned(before.annotation_threads));
      expect(after.annotation_messages).toEqual(owned(before.annotation_messages));
      expect(after.change_items).toEqual(owned(before.change_items));
      expect(after.thread_issues).toEqual(
        before.thread_issues.map((issue) =>
          issue.artifact_id === id && issue.state === "pending"
            ? {
                ...issue,
                state: "failed",
                failure: "artifact_moved",
                title: null,
                completed_at: NOW + 1,
              }
            : issue,
        ),
      );
      // The target holds each file of the artifact beside its own; the source keeps the ones its
      // other artifacts still use.
      const holds = (rows: Row[], owner: string) =>
        [...new Set(rows.filter((f) => f.owner_id === owner).map((f) => f.sha256))].sort();
      for (const { id: owner } of spaces) {
        expect(holds(after.objects, owner)).toEqual(holds(after.version_files, owner));
      }
      expect(holds(after.version_files, to.id)).toEqual(
        expect.arrayContaining(versions.map((f) => f.sha256)),
      );
      // What each space's comments count follows them (the usage triggers).
      const { results: usage } = await regional(shape)
        .prepare("select owner_id, messages, bytes from annotation_usage order by owner_id")
        .all<Row>();
      const sum = (rows: Row[], column: string) =>
        rows.reduce((total, row) => total + Number(row[column]), 0);
      for (const row of usage) {
        const of = (rows: Row[]) => rows.filter((r) => r.owner_id === row.owner_id);
        const threads = of(after.annotation_threads);
        const messages = of(after.annotation_messages);
        expect(row).toMatchObject({
          messages: messages.filter((m) => m.state !== "deleted").length,
          bytes:
            sum(threads, "target_bytes") +
            sum(threads, "edit_bytes") +
            sum(messages, "body_bytes") +
            sum(of(after.change_items), "bytes"),
        });
      }
      expect(from.id).not.toBe(to.id);
      issues += before.thread_issues.filter((i) => i.artifact_id === id).length;
      suggestions += before.annotation_threads.filter(
        (t) => t.artifact_id === id && t.kind === "suggestion",
      ).length;
    }
    // The seeds moved some of each.
    expect(issues).toBeGreaterThan(5);
    expect(suggestions).toBeGreaterThan(5);
  });
});

describe.each(SHAPES)("the versions the prune keeps, %s database", (shape) => {
  const handle = (): RegionalDb => regionalDb(regional(shape), db().global);
  const left = async () =>
    (
      await regional(shape).prepare("select id from versions order by id").all<{ id: string }>()
    ).results.map((row) => row.id);

  it("are the same as when each delete looked at every artifact, on random artifacts", async () => {
    const free = versionRetention(entitlements(null, NOW).limits);
    let mistakes = 0;
    for (let run = 0; run < 12; run += 1) {
      await clear();
      const rand = random(100 + run);
      const versions: Row[] = [];
      for (let a = 0; a < 6; a += 1) {
        const last = 1 + upTo(rand, 6);
        let replaced = NOW;
        for (let n = last; n >= 1; n -= 1) {
          versions.push(versionRow(`ver_${a}_${n}`, artifactId(a), n, n < last ? replaced : null));
          replaced -= pick(rand, [1, DAY, 40 * DAY]);
        }
      }
      // Mostly its own last version; by mistake an older one of its own, or another artifact's.
      const pointer = (a: number) => {
        const own = versions.filter((v) => v.artifact_id === artifactId(a));
        const from = rand() < 0.5 ? own.slice(0, 1) : rand() < 0.3 ? own : versions;
        return rand() < 0.1 ? null : String(pick(rand, from).id);
      };
      const artifacts = Array.from({ length: 6 }, (_, a) =>
        artifactRow(artifactId(a), "u_free", pointer(a)),
      );
      await insertRows(regional(shape), "artifacts", artifacts);
      await insertRows(regional(shape), "versions", versions);

      // The rule and the guard as they were: one delete at a time, over every artifact.
      const pointedAt = new Set(artifacts.map((a) => a.current_version_id));
      const kept = new Map(versions.map((v) => [v.id, v]));
      const prunable = versions.filter((v) => {
        if (v.superseded_at === null) return false;
        const newer = versions.filter(
          (o) =>
            o.artifact_id === v.artifact_id &&
            o.superseded_at !== null &&
            Number(o.number) > Number(v.number),
        );
        return (
          Number(v.superseded_at) <= NOW - free.days * DAY || newer.length >= free.previousVersions
        );
      });
      for (const v of prunable) {
        if (!pointedAt.has(String(v.id))) kept.delete(v.id);
        else if (artifacts.every((a) => a.id !== v.artifact_id || a.current_version_id !== v.id)) {
          mistakes += 1;
        }
      }
      await pruneVersions(handle(), bucketOf(shape), NOW, 500);
      expect(await left()).toEqual([...kept.keys()].sort());
    }
    // Some were kept only because another artifact pointed at them.
    expect(mistakes).toBeGreaterThan(5);
  });

  it("include one that became its artifact's current version after it was chosen", async () => {
    const d1 = regional(shape);
    const id = artifactId(1);
    await insertRows(d1, "artifacts", [artifactRow(id, "u_free", "ver_2")]);
    await insertRows(d1, "versions", [
      versionRow("ver_1", id, 1, NOW - 100 * DAY),
      versionRow("ver_2", id, 2, null),
    ]);
    const change = async () => {
      await d1.prepare("update artifacts set current_version_id = 'ver_1'").run();
    };
    const raced =
      shape === "one"
        ? raceBeforeStatement(/^delete from "versions"/i, change)
        : raceBeforeStatementIn(env.DB_EU, /^delete from "versions"/i, change);
    expect(await pruneVersions(raced, bucketOf(shape), NOW)).toEqual({ processed: 0 });
    expect(await left()).toEqual(["ver_1", "ver_2"]);
  });
});
