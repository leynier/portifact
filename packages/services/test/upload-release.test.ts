// A first publish that closes without a version takes its manifests with it, so the batch that
// closes it names its files in a `release_objects` job. The job runs once the upload links have
// expired and only proposes: `releaseOrphans` keeps what anything else uses.
import { env } from "cloudflare:test";
import { RELEASE_OBJECTS_DELAY_MS, ReleaseObjectsPayload } from "@portifact/contracts";
import { aliasBinding, regionsFromEnv, schema } from "@portifact/db";
import { and, eq, isNull, lte } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  abortPublish,
  commitPublish,
  deleteArtifact,
  expireUploads,
  preparePublish,
  pruneVersions,
  sweepOrphanObjects,
} from "../src/index.ts";
import { runJob } from "../src/outbox.ts";
import { db, NOW, sha256 } from "./fixtures.ts";

const OWNER = "u_owner";
const HOUR = 3_600_000;
const LATER = NOW + RELEASE_OBJECTS_DELAY_MS;

interface Open {
  bodies: string[];
  now?: number;
  key?: string;
  base?: { artifactId: string; versionId: string };
}

/** Prepares an upload of one page per body and puts the bytes the server asked for. */
async function open({ bodies, now = NOW, key, base }: Open) {
  const files = await Promise.all(
    bodies.map(async (body, i) => ({
      path: i === 0 ? "index.html" : `p${i}.html`,
      kind: "published" as const,
      sha256: await sha256(body),
      size: body.length,
      contentType: "text/html",
    })),
  );
  const prepared = await preparePublish(db(), {
    userId: OWNER,
    type: "site",
    name: "Docs",
    entrypoint: "index.html",
    baseVersionId: base?.versionId ?? null,
    ...(base ? { artifactId: base.artifactId } : {}),
    key,
    files,
    now,
  });
  if (!prepared.ok) throw new Error(prepared.message);
  for (const body of bodies) {
    const hash = await sha256(body);
    const target = prepared.value.uploads.find((upload) => upload.sha256 === hash);
    if (target) await env.ARTIFACTS.put(target.r2Key, body);
  }
  return prepared.value;
}

const abort = (sessionId: string, now = NOW) =>
  abortPublish(db(), { userId: OWNER, sessionId, now });
const commit = (sessionId: string, now = NOW) =>
  commitPublish(db(), env.ARTIFACTS, { userId: OWNER, sessionId, now });

function jobs(due = Number.MAX_SAFE_INTEGER) {
  const o = schema.outbox;
  return db()
    .select()
    .from(o)
    .where(and(eq(o.topic, "release_objects"), lte(o.availableAt, due), isNull(o.dispatchedAt)));
}

/** Runs the release jobs due at `now`, as the relay and the queue would. */
async function runDue(now: number) {
  const due = await jobs(now);
  for (const { id } of due) {
    expect(await runJob(db(), env.ARTIFACTS, { id, topic: "release_objects" }, now)).toBe("done");
  }
  return due.length;
}

const rows = async () =>
  (await db().select({ sha256: schema.objects.sha256 }).from(schema.objects))
    .map((row) => row.sha256)
    .sort();
const stored = async () => (await env.ARTIFACTS.list()).objects.map((o) => o.key).sort();
const hashes = async (...bodies: string[]) => (await Promise.all(bodies.map(sha256))).sort();
const keys = async (...bodies: string[]) =>
  (await hashes(...bodies)).map((hash) => `objects/${OWNER}/${hash}`);

beforeEach(async () => {
  const listed = await env.ARTIFACTS.list();
  if (listed.objects.length > 0) await env.ARTIFACTS.delete(listed.objects.map((o) => o.key));
  for (const table of [
    "version_files",
    "versions",
    "objects",
    "artifacts",
    "upload_sessions",
    "account_usage",
    "usage_events",
    "lifecycle_events",
    "outbox",
    "tombstones",
  ]) {
    await env.DB.exec(`DELETE FROM ${table}`);
  }
});

describe("a first publish that closes without a version", () => {
  it.each([
    { how: "is cancelled", at: NOW, close: (id: string) => abort(id) },
    { how: "expires", at: NOW + 25 * HOUR, close: () => expireUploads(db(), NOW + 25 * HOUR) },
  ])("releases its files without the sweep when it $how", async ({ at, close }) => {
    const upload = await open({ bodies: ["one", "two", "two"] });
    await close(upload.sessionId);
    const [job, ...rest] = await jobs();
    expect(rest).toEqual([]);
    expect(job).toMatchObject({ subject: OWNER, availableAt: at + RELEASE_OBJECTS_DELAY_MS });
    expect(ReleaseObjectsPayload.parse(job?.payload).hashes.sort()).toEqual(
      await hashes("one", "two"),
    );

    // Until the links expire nothing is released, so a late upload still has its row.
    expect(await runDue(at + RELEASE_OBJECTS_DELAY_MS - 1)).toBe(0);
    expect(await rows()).toEqual(await hashes("one", "two"));

    expect(await runDue(at + RELEASE_OBJECTS_DELAY_MS)).toBe(1);
    expect(await rows()).toEqual([]);
    expect(await stored()).toEqual([]);
    expect(await db().select().from(schema.outbox)).toEqual([]);
    const [usage] = await db().select().from(schema.accountUsage);
    expect(usage).toMatchObject({ storedBytes: 0, reservedBytes: 0, activeArtifacts: 0 });
  });

  it("writes one job however often it is cancelled, and running it again does nothing", async () => {
    const upload = await open({ bodies: ["one"] });
    await Promise.all([abort(upload.sessionId), abort(upload.sessionId)]);
    await abort(upload.sessionId);
    const [job, ...rest] = await jobs();
    expect(rest).toEqual([]);
    await runDue(LATER);
    await db()
      .insert(schema.outbox)
      .values({ ...(job as NonNullable<typeof job>) });
    await runDue(LATER);
    expect(await rows()).toEqual([]);
  });

  it("keeps what a published version or another open upload still needs", async () => {
    const published = await open({ bodies: ["shared by a version", "own"] });
    expect((await commit(published.sessionId)).ok).toBe(true);
    const waiting = await open({ bodies: ["shared by an upload"] });
    const cancelled = await open({
      bodies: ["shared by a version", "shared by an upload", "alone"],
    });
    await abort(cancelled.sessionId);
    await runDue(LATER);
    const kept = ["shared by a version", "own", "shared by an upload"];
    expect(await rows()).toEqual(await hashes(...kept));
    expect(await stored()).toEqual(await keys(...kept));
    expect((await commit(waiting.sessionId, LATER)).ok).toBe(true);
  });

  it("keeps the files of the same publish started again before the job runs", async () => {
    const first = await open({ bodies: ["one", "two"] });
    await abort(first.sessionId);
    const again = await open({ bodies: ["one", "two"], now: NOW + 1 });
    await runDue(LATER);
    expect(await stored()).toEqual(await keys("one", "two"));
    expect((await commit(again.sessionId, LATER)).ok).toBe(true);
  });

  it("waits for the last of two uploads of the artifact, then names the files of both", async () => {
    const first = await open({ bodies: ["one"], key: "docs" });
    const second = await open({ bodies: ["two"], key: "docs" });
    expect(second.artifactId).toBe(first.artifactId);
    await abort(first.sessionId);
    expect(await jobs()).toEqual([]);
    await abort(second.sessionId);
    expect(await runDue(LATER)).toBe(1);
    expect(await rows()).toEqual([]);
  });

  it("writes no job for a committed upload or a cancelled update", async () => {
    const first = await open({ bodies: ["one"] });
    expect((await commit(first.sessionId)).ok).toBe(true);
    await abort(first.sessionId);
    const update = await open({ bodies: ["one", "two"], base: first });
    await abort(update.sessionId);
    expect(await jobs()).toEqual([]);
    // The artifact keeps the update's manifest, whose pruning releases its files.
    await pruneVersions(db(), env.ARTIFACTS, NOW);
    expect(await rows()).toEqual(await hashes("one"));
  });
});

describe("publishing the same files again", () => {
  /** The bucket, running `during` before the release's first delete, which then may fail. */
  function deleting(during: () => Promise<void>, fails = false) {
    let fired = false;
    return new Proxy(env.ARTIFACTS, {
      get(target, property) {
        if (property === "delete" && !fired) {
          return async (keys: string | string[]) => {
            fired = true;
            await during();
            if (fails) throw new Error("R2 is down");
            return target.delete(keys);
          };
        }
        const value = Reflect.get(target, property, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
  }

  it("is never held back by a release that still waits", async () => {
    const first = await open({ bodies: ["one", "two"] });
    await abort(first.sessionId);
    const again = await open({ bodies: ["one", "two"], now: NOW + 1 });
    expect((await commit(again.sessionId, NOW + 1)).ok).toBe(true);
    expect(await jobs()).toHaveLength(1);
    await runDue(LATER);
    expect(await stored()).toEqual(await keys("one", "two"));
  });

  // The job deletes through `releaseOrphans` as the sweep does, so a commit is refused
  // (`bytesLeaving` in publish.ts) in the same moment and for as long.
  const ways = [
    {
      way: "the job",
      release: async (bucket: R2Bucket) => {
        const [job] = await jobs(LATER);
        const message = { id: job?.id ?? 0, topic: "release_objects" as const };
        await runJob(db(), bucket, message, LATER);
      },
    },
    {
      way: "the sweep",
      release: async (bucket: R2Bucket) => {
        await sweepOrphanObjects(db(), bucket, LATER);
      },
    },
  ];

  it.each(ways)("waits only while $way deletes the old copy", async ({ release }) => {
    await abort((await open({ bodies: ["one"] })).sessionId);
    let again: Awaited<ReturnType<typeof open>> | undefined;
    await release(
      deleting(async () => {
        again = await open({ bodies: ["one"], now: LATER });
        expect(await commit(again.sessionId, LATER)).toMatchObject({
          ok: false,
          code: "upload_incomplete",
        });
      }),
    );
    // The late delete took the new copy too: sent again, it is published at once.
    const { sessionId, uploads } = again as NonNullable<typeof again>;
    await env.ARTIFACTS.put(uploads[0]?.r2Key ?? "", "one");
    expect((await commit(sessionId, LATER)).ok).toBe(true);
  });

  it("owes a delete that failed at the same time, whichever released it", async () => {
    const owed: number[] = [];
    for (const { release } of ways) {
      await db().delete(schema.outbox);
      await abort((await open({ bodies: ["one"] })).sessionId);
      await expect(release(deleting(async () => {}, true))).rejects.toThrow("R2 is down");
      const rows = await db()
        .select()
        .from(schema.outbox)
        .where(eq(schema.outbox.topic, "delete_objects"));
      expect(rows).toHaveLength(1);
      owed.push(rows[0]?.availableAt ?? 0);
    }
    expect(owed[0]).toBe(owed[1]);
  });
});

describe("what closing an upload reads", () => {
  it("does not grow with the files the account already has", async () => {
    const other = await open({ bodies: ["published"] });
    expect((await commit(other.sessionId)).ok).toBe(true);
    await env.DB.prepare(
      "with recursive s(i) as (select 1 union all select i + 1 from s where i < 5000) insert into version_files (version_id, kind, path, owner_id, sha256, size, content_type) select ?1, 'source', 'f' || i, ?2, printf('%064x', i), 1, 'text/html' from s",
    )
      .bind(other.versionId, OWNER)
      .run();
    const upload = await open({ bodies: ["one", "two"] });
    let read = 0;
    const metered = new Proxy(env.DB, {
      get(target, property) {
        if (property === "batch") {
          return async (statements: D1PreparedStatement[]) => {
            const results = await target.batch(statements);
            for (const result of results) read += result.meta.rows_read;
            return results;
          };
        }
        const value = Reflect.get(target, property, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    const handle = regionsFromEnv({ ...env, DB: aliasBinding(metered, env.DB) }).get("default").db;
    const input = { userId: OWNER, sessionId: upload.sessionId, now: NOW };
    expect((await abortPublish(handle, input)).ok).toBe(true);
    expect(await jobs()).toHaveLength(1);
    expect(read).toBeGreaterThan(0);
    expect(read).toBeLessThan(200);
  });
});

describe("on random histories", () => {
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

  /** Every file a manifest names has its row, and its bytes: these uploads put them at once. */
  async function nothingLost(when: string) {
    const [known, have] = [new Set(await rows()), new Set(await stored())];
    const named = await db()
      .selectDistinct({ sha256: schema.versionFiles.sha256 })
      .from(schema.versionFiles);
    const lost = named.filter(
      ({ sha256: hash }) => !known.has(hash) || !have.has(`objects/${OWNER}/${hash}`),
    );
    expect(lost, when).toEqual([]);
  }

  it.each([1, 2, 3, 4])("loses nothing in use and leaves the sweep nothing (%i)", async (seed) => {
    const rand = random(seed);
    const pick = <T>(list: T[]) => list[Math.floor(rand() * list.length)];
    const waiting: string[] = [];
    const live: string[] = [];
    let cancelled = 0;
    let now = NOW;
    for (let step = 0; step < 40; step += 1) {
      now += Math.floor(rand() * 15 * 60_000);
      const roll = rand();
      const session = pick(waiting);
      // A few bodies shared by every publish, so uploads and versions often need the same file.
      if (waiting.length === 0 || (roll < 0.45 && waiting.length < 2)) {
        const bodies = Array.from(
          { length: 1 + Math.floor(rand() * 3) },
          () => `body ${Math.floor(rand() * 8)}`,
        );
        waiting.push((await open({ bodies, now })).sessionId);
      } else if (session && roll < 0.8) {
        waiting.splice(waiting.indexOf(session), 1);
        if (rand() < 0.6) {
          expect((await abort(session, now)).ok).toBe(true);
          cancelled += 1;
        } else {
          const done = await commit(session, now);
          if (!done.ok) throw new Error(done.message);
          live.push(done.value.artifactId);
        }
      } else if (live.length > 0) {
        const artifactId = live.splice(Math.floor(rand() * live.length), 1)[0] ?? "";
        const input = { userId: OWNER, artifactId, now };
        expect((await deleteArtifact(db(), env.ARTIFACTS, input)).ok).toBe(true);
      }
      await runDue(now);
      await nothingLost(`step ${step}`);
    }
    expect(cancelled).toBeGreaterThan(3);
    for (const session of waiting) await abort(session, now);
    await runDue(now + RELEASE_OBJECTS_DELAY_MS);
    await nothingLost("the end");
    expect(await sweepOrphanObjects(db(), env.ARTIFACTS, now)).toEqual({ processed: 0 });
    // Neither rows nor bytes are left that no manifest names.
    expect((await stored()).length).toBe((await rows()).length);
  });
});
