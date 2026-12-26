// A version never becomes current with a file it does not have. A publish reuses the files its
// owner already stores, and those may be released (their last artifact deleted, a version pruned)
// while it runs: each test lets that happen at one point and then looks for holes.
import { env } from "cloudflare:test";
import { aliasBinding, regionsFromEnv, schema } from "@portifact/db";
import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { saveDraft } from "../src/edit-drafts.ts";
import {
  abortPublish,
  commitPublish,
  deleteArtifact,
  preparePublish,
  rollbackArtifact,
  uploadProgress,
} from "../src/index.ts";
import { runJob } from "../src/outbox.ts";
import { acceptSuggestion, publishDraft } from "../src/suggestion-accept.ts";
import { planDraft, planSuggestion } from "../src/suggestion-plans.ts";
import { submitSuggestion } from "../src/suggestions.ts";
import { NOW, racing, sha256, user, value } from "./fixtures.ts";
import { raceBeforeBatchWith } from "./race.ts";
import {
  attempts,
  currentText,
  DOMAIN,
  humanCheck,
  JOB_DEPS,
  jobsOf,
  PAGE,
  publishDoc,
  runJobs,
  textOp,
} from "./suggestion-support.ts";

const OWNER = "u_owner";
const db = () => regionsFromEnv(env).get("default").db;
type Handle = ReturnType<typeof db>;
type Base = { artifactId: string; versionId: string };
const SWITCH = /update "artifacts" set .*"current_version_id"/;

interface Publish {
  bodies: Record<string, string>;
  type?: "site" | "markdown";
  base?: Base;
  handle?: Handle;
}

async function prepare({ bodies, type = "site", base, handle = db() }: Publish) {
  const files = await Promise.all(
    Object.entries(bodies).map(async ([path, body]) => ({
      path,
      kind: "published" as const,
      sha256: await sha256(body),
      size: body.length,
      contentType: type === "site" ? "text/html" : "text/markdown",
    })),
  );
  const result = await preparePublish(handle, {
    userId: OWNER,
    type,
    name: "Plan",
    entrypoint: files[0]?.path ?? "",
    baseVersionId: base?.versionId ?? null,
    ...(base ? { artifactId: base.artifactId } : {}),
    files,
    now: NOW,
  });
  if (!result.ok) throw new Error(result.message);
  return result.value;
}

/** Sends the bytes the server asks for, as a client does. */
async function send(uploads: { sha256: string; r2Key: string }[], bodies: Record<string, string>) {
  for (const body of Object.values(bodies)) {
    const hash = await sha256(body);
    const target = uploads.find((upload) => upload.sha256 === hash);
    if (target) await env.ARTIFACTS.put(target.r2Key, body, { sha256: hash });
  }
}

const commit = (sessionId: string, handle = db(), bucket: R2Bucket = env.ARTIFACTS) =>
  commitPublish(handle, bucket, { userId: OWNER, sessionId, now: NOW });

async function publish(input: Publish) {
  const prepared = await prepare(input);
  await send(prepared.uploads, input.bodies);
  const result = await commit(prepared.sessionId);
  if (!result.ok) throw new Error(result.message);
  return prepared;
}

const remove = async (artifactId: string, bucket: R2Bucket = env.ARTIFACTS) => {
  const input = { userId: OWNER, artifactId, now: NOW };
  expect((await deleteArtifact(db(), bucket, input)).ok).toBe(true);
};

/** The files of current versions without a verified row or without their bytes. */
async function holes() {
  const [a, vf, o] = [schema.artifacts, schema.versionFiles, schema.objects];
  const files = await db()
    .select({ path: vf.path, kind: vf.kind, state: o.state, key: o.r2Key })
    .from(a)
    .innerJoin(vf, eq(vf.versionId, a.currentVersionId))
    .leftJoin(o, and(eq(o.ownerId, vf.ownerId), eq(o.sha256, vf.sha256)));
  const stored = new Set((await env.ARTIFACTS.list()).objects.map((object) => object.key));
  return files.filter((file) => file.state !== "verified" || !stored.has(file.key ?? ""));
}

const current = async (artifactId: string) =>
  (
    await db()
      .select({ id: schema.artifacts.currentVersionId })
      .from(schema.artifacts)
      .where(eq(schema.artifacts.id, artifactId))
  )[0]?.id;

async function usage() {
  const [row] = await db().select().from(schema.accountUsage);
  return row;
}

/** What the account stores, to compare with what it is counted. */
const storedBytes = async () =>
  (await db().select().from(schema.objects))
    .filter((object) => object.state === "verified")
    .reduce((sum, object) => sum + object.size, 0);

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

const SHARED = "<p>shared</p>";
/** D1 calls of a site's commit, as before the checks these tests cover. */
const TRIPS = 6;

describe("a stored file released before the prepare names it", () => {
  it("refuses the commit until the client sends the file, then publishes it", async () => {
    const other = await publish({ bodies: { "index.html": SHARED } });
    const bodies = { "index.html": "<p>new</p>", "a.html": SHARED, "b.html": SHARED };
    const prepared = await prepare({ bodies, handle: racing(() => remove(other.artifactId)) });
    await send(prepared.uploads, bodies);
    expect(await commit(prepared.sessionId)).toMatchObject({
      ok: false,
      code: "upload_incomplete",
      message: expect.stringContaining(await sha256(SHARED)),
    });
    expect(await holes()).toEqual([]);
    expect(await current(prepared.artifactId)).toBeNull();

    // The same upload goes on: its status now asks for the file.
    const progress = await uploadProgress(db(), {
      userId: OWNER,
      sessionId: prepared.sessionId,
      now: NOW,
    });
    if (!progress.ok) throw new Error(progress.message);
    expect(progress.value.uploads.map((upload) => upload.sha256)).toContain(await sha256(SHARED));
    await send(progress.value.uploads, bodies);
    expect((await commit(prepared.sessionId)).ok).toBe(true);
    expect(await holes()).toEqual([]);
    expect(await usage()).toMatchObject({
      storedBytes: await storedBytes(),
      reservedBytes: 0,
      openUploads: 0,
      activeArtifacts: 1,
    });
  });

  it("keeps an update's earlier version current, and gives everything back when cancelled", async () => {
    const mine = await publish({ bodies: { "index.html": "<p>v1</p>" } });
    const other = await publish({ bodies: { "index.html": SHARED } });
    const prepared = await prepare({
      bodies: { "index.html": SHARED },
      base: mine,
      handle: racing(() => remove(other.artifactId)),
    });
    expect(prepared.uploads).toEqual([]);
    const refused = await Promise.all([commit(prepared.sessionId), commit(prepared.sessionId)]);
    expect(refused.map((result) => result.ok)).toEqual([false, false]);
    expect(await current(mine.artifactId)).toBe(mine.versionId);
    // Counted once, however many commits found it.
    expect(await usage()).toMatchObject({ reservedBytes: SHARED.length });
    await abortPublish(db(), { userId: OWNER, sessionId: prepared.sessionId, now: NOW });
    expect(await usage()).toMatchObject({
      storedBytes: await storedBytes(),
      reservedBytes: 0,
      openUploads: 0,
    });
  });
});

describe("a file released at any later point", () => {
  it("is kept once the prepare named it", async () => {
    const other = await publish({ bodies: { "index.html": SHARED } });
    const bodies = { "index.html": "<p>new</p>", "a.html": SHARED };
    const prepared = await prepare({ bodies });
    await send(prepared.uploads, bodies);
    const raced = raceBeforeBatchWith(SWITCH, () => remove(other.artifactId));
    expect((await commit(prepared.sessionId, raced)).ok).toBe(true);
    expect(await holes()).toEqual([]);
  });

  it("is kept for a rollback, whose version still names it", async () => {
    const other = await publish({ bodies: { "index.html": SHARED } });
    const first = await publish({ bodies: { "index.html": SHARED } });
    const second = await publish({ bodies: { "index.html": "<p>v2</p>" }, base: first });
    const result = await rollbackArtifact(
      racing(() => remove(other.artifactId)),
      {
        userId: OWNER,
        artifactId: first.artifactId,
        versionId: first.versionId,
        baseVersionId: second.versionId,
        now: NOW,
      },
    );
    expect(result.ok).toBe(true);
    expect(await holes()).toEqual([]);
  });
});

describe("a server publish whose new text was stored by another artifact", () => {
  // A page: a document whose source is gone is refused by its rendering already.
  const NEXT = PAGE.replace("Second", "Next");

  it.each(["suggestion_accept", "draft_publish"] as const)(
    "publishes no hole when that artifact goes meanwhile, and can be started again (%s)",
    async (topic) => {
      const owner = await user("Owner");
      const doc = await publishDoc(owner.id, { type: "site" });
      const other = await publishDoc(owner.id, { type: "site", body: NEXT });
      const input = { userId: owner.id, artifactId: doc.artifactId, now: NOW + 100 };
      const edit = { operations: [textOp(doc, PAGE, "Second", "Next")] };
      const from = { ...input, contentDomain: DOMAIN };
      let start: () => Promise<unknown>;
      if (topic === "suggestion_accept") {
        const { id: threadId } = value(
          await submitSuggestion(db(), {
            ...input,
            versionId: doc.versionId,
            edit,
            body: "Please fix",
            humanCheck,
          }),
        );
        start = async () => {
          const { digest } = value(
            await planSuggestion(db(), env.ARTIFACTS, { ...from, threadId }),
          );
          value(await acceptSuggestion(db(), env.ARTIFACTS, { ...from, threadId, digest }));
        };
      } else {
        value(
          await saveDraft(db(), {
            ...input,
            baseVersionId: doc.versionId,
            edit,
            baseRevision: null,
            baseIncarnation: null,
          }),
        );
        start = async () => {
          const { digest } = value(await planDraft(db(), env.ARTIFACTS, from));
          value(await publishDraft(db(), env.ARTIFACTS, { ...from, digest }));
        };
      }
      await start();
      const [job] = await jobsOf(topic, doc.artifactId);
      let raced = false;
      const handle = raceBeforeBatchWith(/insert into "upload_sessions"/, async () => {
        raced = true;
        const gone = { userId: owner.id, artifactId: other.artifactId, now: NOW + 100 };
        expect((await deleteArtifact(db(), env.ARTIFACTS, gone)).ok).toBe(true);
      });
      const message = { id: job?.id ?? 0, topic };
      await runJob(handle, env.ARTIFACTS, message, NOW + 2_000, JOB_DEPS);
      expect(raced).toBe(true);
      expect(await holes()).toEqual([]);
      expect(await current(doc.artifactId)).toBe(doc.versionId);
      expect((await attempts(doc.artifactId))[0]).toMatchObject({ state: "ended" });

      await start();
      await runJobs(topic, doc.artifactId);
      expect(await holes()).toEqual([]);
      expect(await currentText(doc.artifactId, "index.html")).toBe(NEXT);
    },
  );
});

describe("what a commit reads", () => {
  it("is bounded by the version's own files and adds no trip", async () => {
    const mine = await publish({ bodies: { "index.html": "<p>v1</p>" } });
    // An owner with many files, stored and named by another version.
    await env.DB.batch([
      env.DB.prepare(
        "with recursive s(i) as (select 1 union all select i + 1 from s where i < 6000) insert into objects (owner_id, sha256, size, r2_key, state, created_at) select ?1, printf('%064x', i), 1, 'k' || i, 'verified', 1 from s",
      ).bind(OWNER),
      env.DB.prepare(
        "with recursive s(i) as (select 1 union all select i + 1 from s where i < 6000) insert into version_files (version_id, kind, path, owner_id, sha256, size, content_type) select ?2, 'source', 'f' || i, ?1, printf('%064x', i), 1, 'text/html' from s",
      ).bind(OWNER, mine.versionId),
    ]);
    const bodies = Object.fromEntries(
      Array.from({ length: 20 }, (_, i) => [i === 0 ? "index.html" : `p${i}.html`, `<p>${i}</p>`]),
    );
    const other = await prepare({ bodies });
    await send(other.uploads, bodies);
    let read = 0;
    let trips = 0;
    const real = new WeakMap<object, D1PreparedStatement>();
    const wrap = (statement: D1PreparedStatement): D1PreparedStatement => {
      const proxy = new Proxy(statement, {
        get(target, property) {
          if (property === "bind") return (...args: unknown[]) => wrap(target.bind(...args));
          if (property === "raw") {
            return async () => {
              const [result, rows] = [await target.all(), await target.raw()];
              trips += 1;
              read += result.meta.rows_read;
              return rows;
            };
          }
          const value = Reflect.get(target, property, target);
          return typeof value === "function" ? value.bind(target) : value;
        },
      });
      real.set(proxy, statement);
      return proxy;
    };
    const metered = new Proxy(env.DB, {
      get(target, property) {
        if (property === "prepare") return (query: string) => wrap(target.prepare(query));
        if (property === "batch") {
          return async (statements: D1PreparedStatement[]) => {
            const results = await target.batch(statements.map((s) => real.get(s) ?? s));
            trips += 1;
            for (const result of results) read += result.meta.rows_read;
            return results;
          };
        }
        const value = Reflect.get(target, property, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    const handle = regionsFromEnv({ ...env, DB: aliasBinding(metered, env.DB) }).get("default").db;
    expect((await commit(other.sessionId, handle)).ok).toBe(true);
    console.log(`COST trips=${trips} read=${read}`);
    expect(trips).toBe(TRIPS);
    expect(read).toBeLessThan(1_000);
  });
});

describe("the commit's own batch", () => {
  it("does not switch to a version whose file lost its row, whatever removed it", async () => {
    const mine = await publish({ bodies: { "index.html": "<p>v1</p>" } });
    await publish({ bodies: { "index.html": SHARED } });
    const prepared = await prepare({ bodies: { "index.html": SHARED }, base: mine });
    const hash = await sha256(SHARED);
    const raced = raceBeforeBatchWith(SWITCH, async () => {
      await env.DB.prepare("delete from objects where sha256 = ?").bind(hash).run();
    });
    expect(await commit(prepared.sessionId, raced)).toMatchObject({
      ok: false,
      code: "upload_incomplete",
    });
    expect(await current(mine.artifactId)).toBe(mine.versionId);
  });

  it("does not switch to the version of an upload cancelled meanwhile", async () => {
    const mine = await publish({ bodies: { "index.html": "<p>v1</p>" } });
    const bodies = { "index.html": "<p>v2</p>" };
    const prepared = await prepare({ bodies, base: mine });
    await send(prepared.uploads, bodies);
    const raced = raceBeforeBatchWith(SWITCH, async () => {
      await abortPublish(db(), { userId: OWNER, sessionId: prepared.sessionId, now: NOW });
    });
    expect((await commit(prepared.sessionId, raced)).ok).toBe(false);
    expect(await current(mine.artifactId)).toBe(mine.versionId);
    expect(await holes()).toEqual([]);
  });
});

describe("bytes on their way out of storage", () => {
  /** The bucket, running `during` after a release decided its keys and before it deletes them. */
  function slowDelete(during: () => Promise<void>) {
    let fired = false;
    return new Proxy(env.ARTIFACTS, {
      get(target, property) {
        if (property === "delete" && !fired) {
          return async (keys: string | string[]) => {
            fired = true;
            await during();
            return target.delete(keys);
          };
        }
        const value = Reflect.get(target, property, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
  }

  it.each([
    { type: "site" as const, path: "index.html", body: SHARED },
    { type: "markdown" as const, path: "plan.md", body: "# Shared" },
  ])("are not published by a $type sent again before the delete lands", async (test) => {
    const bodies = { [test.path]: test.body };
    const other = await publish({ type: test.type, bodies });
    let again: Awaited<ReturnType<typeof prepare>> | undefined;
    const bucket = slowDelete(async () => {
      again = await prepare({ type: test.type, bodies });
      await send(again.uploads, bodies);
      const early = await commit(again.sessionId);
      if (!early.ok) expect(early.code).toBe("upload_incomplete");
    });
    await remove(other.artifactId, bucket);
    expect(await holes()).toEqual([]);

    // Once the delete is done the same upload finishes.
    const upload = again as NonNullable<typeof again>;
    const status = await uploadProgress(db(), {
      userId: OWNER,
      sessionId: upload.sessionId,
      now: NOW,
    });
    if (!status.ok) throw new Error(status.message);
    await send(status.value.uploads, bodies);
    expect((await commit(upload.sessionId)).ok).toBe(true);
    expect(await holes()).toEqual([]);
  });

  it("are not published when only a document's rendering is on its way out", async () => {
    // Another document with the same name and text gives the same page; only its source is kept.
    const text = "# Shared";
    const other = await publish({ type: "markdown", bodies: { "plan.md": text } });
    await publish({ type: "site", bodies: { "index.html": text } });
    const bucket = slowDelete(async () => {
      const again = await prepare({ type: "markdown", bodies: { "plan.md": text } });
      const early = await commit(again.sessionId);
      if (!early.ok) expect(early.code).toBe("upload_incomplete");
    });
    await remove(other.artifactId, bucket);
    expect(await holes()).toEqual([]);
  });
});
