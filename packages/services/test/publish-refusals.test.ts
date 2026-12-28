// A commit may refuse a publish whose files are not all there, but never for longer than it must
// and never as a conflict nobody caused. Each test sets up a refusal and then takes the path the
// clients document: ask for the status, send what it lists, commit again.
import { env } from "cloudflare:test";
import { schema } from "@portifact/db";
import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  abortPublish,
  commitPublish,
  deleteArtifact,
  type MultipartOption,
  preparePublish,
  uploadProgress,
} from "../src/index.ts";
import { runJob } from "../src/outbox.ts";
import { transferArtifact } from "../src/transfer.ts";
import { db, grantPlan, NOW, racing, sha256, user, value } from "./fixtures.ts";
import { raceBeforeStatement } from "./race.ts";
import { workspace } from "./version-support.ts";

const MINUTE = 60_000;
/** The longest a commit distrusts a file sent again after its old copy was released. */
const LONGEST = 5 * MINUTE;

interface File {
  path: string;
  body: string;
  kind?: "published" | "source";
}
interface Publish {
  userId: string;
  files: File[];
  type?: "site" | "markdown";
  ownerId?: string;
  base?: { artifactId: string; versionId: string };
  now?: number;
  handle?: ReturnType<typeof db>;
  multipart?: MultipartOption;
}

async function open(input: Publish) {
  const { userId, files, type = "site", ownerId, base, now = NOW, handle = db() } = input;
  const entries = await Promise.all(
    files.map(async ({ path, body, kind = "published" }) => ({
      path,
      kind,
      sha256: await sha256(body),
      size: body.length,
      contentType: type === "site" ? "text/html" : "text/markdown",
    })),
  );
  const prepared = value(
    await preparePublish(
      handle,
      {
        userId,
        targetOwnerId: ownerId,
        ...(base ? { artifactId: base.artifactId } : {}),
        type,
        name: "Plan",
        entrypoint: files[0]?.path ?? "",
        baseVersionId: base?.versionId ?? null,
        files: entries,
        now,
      },
      input.multipart,
    ),
  );
  await send(prepared.uploads, files);
  return prepared;
}

async function send(uploads: { sha256: string; r2Key: string }[], files: File[]) {
  const wanted = new Map(uploads.map((upload) => [upload.sha256, upload.r2Key]));
  for (let i = 0; i < files.length; i += 50) {
    const some = files.slice(i, i + 50).map(async ({ body }) => {
      const hash = await sha256(body);
      const key = wanted.get(hash);
      if (key) await env.ARTIFACTS.put(key, body, { sha256: hash });
    });
    await Promise.all(some);
  }
}

const commit = (userId: string, sessionId: string, now = NOW, handle = db()) =>
  commitPublish(handle, env.ARTIFACTS, { userId, sessionId, now });

/** What a client does after `upload_incomplete`: the status, the files it lists, the commit. */
async function resume(userId: string, sessionId: string, files: File[], now = NOW) {
  const status = value(await uploadProgress(db(), { userId, sessionId, now }));
  await send(status.uploads, files);
  return commit(userId, sessionId, now);
}

async function publish(input: Publish) {
  const prepared = await open(input);
  value(await commit(input.userId, prepared.sessionId, input.now));
  return prepared;
}

/** Storage that refuses every delete. */
const failing = new Proxy(env.ARTIFACTS, {
  get(target, property) {
    if (property === "delete") return () => Promise.reject(new Error("R2 is down"));
    const real = Reflect.get(target, property, target);
    return typeof real === "function" ? real.bind(target) : real;
  },
});

const remove = (userId: string, artifactId: string, bucket: R2Bucket = env.ARTIFACTS) =>
  deleteArtifact(db(), bucket, { userId, artifactId, now: NOW });

const deleteJobs = () =>
  db().select().from(schema.outbox).where(eq(schema.outbox.topic, "delete_objects"));

/** Files of the owner's current versions without a verified row or their bytes. */
async function holes(ownerId: string) {
  const [a, vf, o] = [schema.artifacts, schema.versionFiles, schema.objects];
  const files = await db()
    .select({ path: vf.path, kind: vf.kind, state: o.state, key: o.r2Key })
    .from(a)
    .innerJoin(vf, eq(vf.versionId, a.currentVersionId))
    .leftJoin(o, and(eq(o.ownerId, vf.ownerId), eq(o.sha256, vf.sha256)))
    .where(eq(a.ownerId, ownerId));
  const stored = await Promise.all(files.map((f) => env.ARTIFACTS.head(f.key ?? "none")));
  return files.filter((file, i) => file.state !== "verified" || !stored[i]);
}

async function usage(ownerId: string) {
  const au = schema.accountUsage;
  const [row] = await db().select().from(au).where(eq(au.ownerId, ownerId));
  return row;
}

async function verifiedBytes(ownerId: string) {
  const o = schema.objects;
  const rows = await db().select().from(o).where(eq(o.ownerId, ownerId));
  return rows.reduce((sum, row) => sum + (row.state === "verified" ? row.size : 0), 0);
}

beforeEach(async () => {
  await env.DB.exec("DELETE FROM outbox");
});

describe("a storage delete that keeps failing", () => {
  it.each([
    { type: "site" as const, path: "index.html" },
    { type: "markdown" as const, path: "plan.md" },
  ])("holds a republish back for minutes, not until it works ($type)", async ({ type, path }) => {
    const { id } = await user();
    const files = [{ path, body: `# Same ${id}` }];
    const old = await publish({ userId: id, files, type });
    await expect(remove(id, old.artifactId, failing)).rejects.toThrow("R2 is down");
    const owed = await deleteJobs();
    expect(owed.length).toBeGreaterThan(0);

    // Published again an hour later, with the delete still owed.
    const start = NOW + 60 * MINUTE;
    const again = await open({ userId: id, files, type, now: start });
    const refused = await commit(id, again.sessionId, start);
    expect(refused).toMatchObject({ ok: false, code: "upload_incomplete" });
    // It says what to do, and resuming is that.
    if (!refused.ok) expect(refused.message).toContain("Try again in a few minutes");
    // A document waits once more, for its page: nobody knows its name before the source is read.
    const waits = type === "site" ? 1 : 2;
    if (type === "markdown") {
      expect(await resume(id, again.sessionId, files, start + LONGEST)).toMatchObject({
        ok: false,
      });
    }
    value(await resume(id, again.sessionId, files, start + waits * LONGEST));
    expect(await holes(id)).toEqual([]);

    // The owed deletes run at last, and take nothing that is published.
    for (const job of owed) {
      const message = { id: job.id, topic: "delete_objects" as const };
      expect(await runJob(db(), env.ARTIFACTS, message, start + 60 * MINUTE)).toBe("done");
    }
    expect(await holes(id)).toEqual([]);
    expect(await usage(id)).toMatchObject({
      storedBytes: await verifiedBytes(id),
      reservedBytes: 0,
      openUploads: 0,
    });
  });

  it("lets a client that cancels and starts over, as the CLI does, publish as soon", async () => {
    const { id } = await user();
    const files = [{ path: "index.html", body: `<p>${id}</p>` }];
    const old = await publish({ userId: id, files });
    await expect(remove(id, old.artifactId, failing)).rejects.toThrow("R2 is down");
    const first = await open({ userId: id, files });
    expect((await commit(id, first.sessionId)).ok).toBe(false);
    await abortPublish(db(), { userId: id, sessionId: first.sessionId, now: NOW });
    const second = await open({ userId: id, files, now: NOW + LONGEST });
    value(await commit(id, second.sessionId, NOW + LONGEST));
    expect(await holes(id)).toEqual([]);
  });

  it("holds nobody back with a key another owner's row still has after a transfer", async () => {
    const team = await workspace(() => user());
    await grantPlan(team.id, "team", { seats: 5 });
    const { id } = team.admin;
    const files = [{ path: "index.html", body: `<p>moved ${id}</p>` }];
    const moved = await publish({ userId: id, files });
    const to = { userId: id, artifactId: moved.artifactId, workspace: team.id.slice(3, 23) };
    value(await transferArtifact(db(), env.ARTIFACTS, { ...to, now: NOW }));
    // The release after the transfer died: its job names the key the workspace's row has now.
    const key = `objects/${id}/${await sha256(files[0]?.body ?? "")}`;
    await db()
      .insert(schema.outbox)
      .values({ topic: "delete_objects", payload: { keys: [key] }, availableAt: NOW, subject: id });
    const update = await open({
      userId: id,
      base: moved,
      files: [...files, { path: "b.html", body: `<p>new ${id}</p>` }],
    });
    value(await commit(id, update.sessionId));
    expect(await holes(team.id)).toEqual([]);
  });
});

describe("a file asked for again while a slower commit runs", () => {
  it("is not a conflict: the slower commit publishes what is there", async () => {
    const { id } = await user();
    const files = [
      { path: "index.html", body: `<p>new ${id}</p>` },
      { path: "b.html", body: `<p>shared ${id}</p>` },
    ];
    const other = await publish({
      userId: id,
      files: [{ path: "index.html", body: files[1]?.body ?? "" }],
    });
    const upload = await open({
      userId: id,
      files,
      handle: racing(() => remove(id, other.artifactId)),
    });
    // The slow commit read the upload; a second one asks for the file, and the client sends it.
    const slow = raceBeforeStatement(/left join "objects"/, async () => {
      expect(await commit(id, upload.sessionId)).toMatchObject({ code: "upload_incomplete" });
      const status = value(
        await uploadProgress(db(), { userId: id, sessionId: upload.sessionId, now: NOW }),
      );
      await send(status.uploads, files);
    });
    expect(await commit(id, upload.sessionId, NOW, slow)).toMatchObject({
      ok: true,
      value: { versionId: upload.versionId },
    });
    expect(await holes(id)).toEqual([]);
    expect(await usage(id)).toMatchObject({
      storedBytes: await verifiedBytes(id),
      reservedBytes: 0,
      openUploads: 0,
      activeArtifacts: 1,
    });
  });
});

describe("unusual uploads", () => {
  it("publishes a file listed as published and as source, and an empty one", async () => {
    const { id } = await user();
    const body = `<p>${id}</p>`;
    const files = [
      { path: "index.html", body },
      { path: "copy.html", body },
      { path: "empty.txt", body: "" },
      { path: "index.html", body, kind: "source" as const },
      { path: "empty.txt", body: "", kind: "source" as const },
    ];
    const first = await publish({ userId: id, files });
    const second = await open({ userId: id, files, base: first });
    expect(second.uploads).toEqual([]);
    value(await commit(id, second.sessionId));
    expect(await holes(id)).toEqual([]);
    expect(await usage(id)).toMatchObject({ storedBytes: body.length, reservedBytes: 0 });
  });

  it("asks for all of 1,000 lost files at once, then publishes them", async () => {
    const { id } = await user();
    const files = Array.from({ length: 1_000 }, (_, i) => ({
      path: i === 0 ? "index.html" : `p${i}.html`,
      body: `${id} ${i}`,
    }));
    const other = await publish({ userId: id, files });
    const upload = await open({
      userId: id,
      files,
      handle: racing(() => remove(id, other.artifactId)),
    });
    expect(upload.uploads).toEqual([]);
    expect(await commit(id, upload.sessionId)).toMatchObject({ code: "upload_incomplete" });
    value(await resume(id, upload.sessionId, files));
    expect(await holes(id)).toEqual([]);
    expect(await usage(id)).toMatchObject({
      storedBytes: await verifiedBytes(id),
      reservedBytes: 0,
      openUploads: 0,
    });
  }, 60_000);

  it("asks for a lost file of a multipart upload in one request", async () => {
    const { id } = await user();
    const large = `<p>${id}</p>`.repeat(20);
    const files = [
      { path: "index.html", body: "<p>small</p>" },
      { path: "large.html", body: large },
    ];
    const other = await publish({ userId: id, files: [{ path: "index.html", body: large }] });
    const upload = await open({
      userId: id,
      files,
      handle: racing(() => remove(id, other.artifactId)),
      multipart: {
        bucket: env.ARTIFACTS,
        config: { thresholdBytes: 100, partBytes: 5 * 1024 * 1024 },
      },
    });
    expect(await commit(id, upload.sessionId)).toMatchObject({ code: "upload_incomplete" });
    const status = value(
      await uploadProgress(db(), { userId: id, sessionId: upload.sessionId, now: NOW }),
    );
    const lost = await sha256(large);
    expect(status.uploads.find((target) => target.sha256 === lost)).toEqual({
      sha256: lost,
      size: large.length,
      r2Key: `objects/${id}/${lost}`,
    });
    value(await resume(id, upload.sessionId, files));
    expect(await holes(id)).toEqual([]);
  });
});
