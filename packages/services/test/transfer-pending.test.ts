// A move into a space where an upload announced one of the artifact's files. The announced row is
// `pending`: its bytes may never arrive, so the move must bring the stored copy with it, and the
// upload then commits, is cancelled, expires or sends the file late without taking it away.
import { env } from "cloudflare:test";
import { type RegionalDb, regionsFromEnv, schema } from "@portifact/db";
import { and, eq, inArray, lte } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { deleteArtifact } from "../src/lifecycle.ts";
import { expireUploads, pruneVersions, sweepOrphanObjects } from "../src/maintenance.ts";
import { runJob } from "../src/outbox.ts";
import { abortPublish, commitPublish, preparePublish, uploadProgress } from "../src/publish.ts";
import { transferArtifact } from "../src/transfer.ts";
import { rollbackArtifact } from "../src/versions.ts";
import { createWorkspace } from "../src/workspaces.ts";
import { grantPlan, NOW, sha256, user, value } from "./fixtures.ts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

type Shape = "one database" | "a separate region";
const SHAPES = ["one database", "a separate region"] as const;
const stores = {
  "one database": { bucket: env.ARTIFACTS, region: "default" as const },
  "a separate region": { bucket: env.ARTIFACTS_EU, region: "eu" as const },
};

interface Upload {
  sessionId: string;
  artifactId: string;
  versionId: string;
  bodies: string[];
  uploads: { sha256: string; r2Key: string }[];
}

/** Someone who is an admin of two spaces, and what they do in them. */
async function person(shape: Shape) {
  const { bucket, region } = stores[shape];
  const db = (): RegionalDb => regionsFromEnv(env).get(region).db;
  const { id: userId } = await user();
  const space = async () => {
    const slug = `t-${crypto.randomUUID().slice(0, 12)}`;
    const ws = value(
      await createWorkspace(regionsFromEnv(env).global, {
        slug,
        name: "Team",
        adminUserId: userId,
        now: NOW,
        region,
      }),
    );
    await grantPlan(ws.id, "team", { seats: 5 });
    return { id: ws.id, slug: slug as string | null };
  };
  const spaces =
    shape === "one database"
      ? [{ id: userId, slug: null as string | null }, await space()]
      : [await space(), await space()];
  if (shape === "one database") await grantPlan(userId, "team");
  const ids = spaces.map((s) => s.id);

  const open = async (
    into: number,
    bodies: string[],
    now = NOW,
    base?: { artifactId: string; versionId: string },
  ): Promise<Upload> => {
    const files = await Promise.all(
      bodies.map(async (body, i) => ({
        path: i === 0 ? "index.html" : `p${i}.html`,
        kind: "published" as const,
        sha256: await sha256(body),
        size: body.length,
        contentType: "text/html",
      })),
    );
    const prepared = value(
      await preparePublish(db(), {
        userId,
        ...(base ? { artifactId: base.artifactId } : { targetOwnerId: ids[into] }),
        type: "site",
        name: "Page",
        entrypoint: "index.html",
        baseVersionId: base?.versionId ?? null,
        files,
        now,
      }),
    );
    return { ...prepared, bodies };
  };
  const send = async (upload: Upload, targets = upload.uploads) => {
    for (const body of upload.bodies) {
      const hash = await sha256(body);
      const target = targets.find((t) => t.sha256 === hash);
      if (target) await bucket.put(target.r2Key, body, { sha256: hash });
    }
  };
  const commit = ({ sessionId }: Upload, now = NOW) =>
    commitPublish(db(), bucket, { userId, sessionId, now });
  /** The rest of an upload as a client does it: what the status lists, then the commit. */
  const finish = async (upload: Upload, now = NOW) => {
    const status = value(await uploadProgress(db(), { userId, sessionId: upload.sessionId, now }));
    await send(upload, status.uploads);
    return commit(upload, now);
  };
  const cancel = ({ sessionId }: Upload, now = NOW) =>
    abortPublish(db(), { userId, sessionId, now });
  const publish = async (into: number, bodies: string[]) => {
    const upload = await open(into, bodies);
    await send(upload);
    value(await commit(upload));
    return upload;
  };
  const move = (artifactId: string, to: number, now = NOW) =>
    transferArtifact(db(), bucket, {
      userId,
      artifactId,
      workspace: spaces[to]?.slug ?? null,
      now,
    });
  const remove = (artifactId: string, now = NOW) =>
    deleteArtifact(db(), bucket, { userId, artifactId, now });

  /** The storage jobs due for the two spaces, as the relay and the queue run them. */
  const runDue = async (now: number) => {
    const o = schema.outbox;
    const due = await db()
      .select({ id: o.id, topic: o.topic })
      .from(o)
      .where(
        and(
          inArray(o.topic, ["release_objects", "delete_objects"]),
          inArray(o.subject, ids),
          lte(o.availableAt, now),
        ),
      );
    for (const job of due) expect(await runJob(db(), bucket, job, now)).toBe("done");
  };

  /** Files of current versions without a verified row, or without their bytes in storage. */
  const holes = async () => {
    const [a, vf, o] = [schema.artifacts, schema.versionFiles, schema.objects];
    const files = await db()
      .select({ artifact: a.id, path: vf.path, state: o.state, key: o.r2Key })
      .from(a)
      .innerJoin(vf, eq(vf.versionId, a.currentVersionId))
      .leftJoin(o, and(eq(o.ownerId, vf.ownerId), eq(o.sha256, vf.sha256)))
      .where(inArray(a.ownerId, ids));
    const heads = await Promise.all(files.map((file) => bucket.head(file.key ?? "none")));
    return files.filter((file, i) => file.state !== "verified" || !heads[i]);
  };

  /** What each space is counted, beside what it stores and what its open uploads reserve. */
  const counted = async () => {
    const [o, us, au] = [schema.objects, schema.uploadSessions, schema.accountUsage];
    const all = [];
    for (const id of ids) {
      const rows = await db().select().from(o).where(eq(o.ownerId, id));
      const sessions = await db()
        .select()
        .from(us)
        .where(and(eq(us.ownerId, id), inArray(us.state, ["uploading", "ready"])));
      const [usage] = await db().select().from(au).where(eq(au.ownerId, id));
      all.push({
        counted: { stored: usage?.storedBytes ?? 0, reserved: usage?.reservedBytes ?? 0 },
        real: {
          stored: rows.reduce((sum, row) => sum + (row.state === "verified" ? row.size : 0), 0),
          reserved: sessions.reduce((sum, session) => sum + session.reservedBytes, 0),
        },
      });
    }
    return all;
  };
  const expectWhole = async (said = "") => {
    expect(await holes(), said).toEqual([]);
    for (const space of await counted()) expect(space.counted, said).toEqual(space.real);
  };

  /** Keys stored for the two spaces that no row names. */
  const strays = async () => {
    const o = schema.objects;
    const named = new Set(
      (await db().select({ key: o.r2Key }).from(o).where(inArray(o.ownerId, ids))).map(
        (r) => r.key,
      ),
    );
    const listed = await Promise.all(ids.map((id) => bucket.list({ prefix: `objects/${id}/` })));
    return listed
      .flatMap((l) => l.objects.map((object) => object.key))
      .filter((k) => !named.has(k));
  };
  const tools = { db, bucket, userId, ids, open, send, commit, finish, cancel, publish, move };
  return { ...tools, remove, runDue, holes, counted, expectWhole, strays };
}

const page = (words: string) => `<p>${words}</p>`;

describe.each(SHAPES)("a move into a space that waits for the same file (%s)", (shape) => {
  /** A page moved while an upload in the target announced its file, and one more of its own. */
  async function moved() {
    const p = await person(shape);
    const same = page(`same ${p.userId}`);
    const old = await p.publish(0, [same]);
    const waiting = await p.open(1, [page(`own ${p.userId}`), same]);
    value(await p.move(old.artifactId, 1));
    return { p, old, waiting, same };
  }

  it("keeps the page whole, though the upload never sends the file", async () => {
    const { p } = await moved();
    await p.expectWhole();
  });

  it("stays whole when the upload commits, without asking for the file", async () => {
    const { p, waiting, same } = await moved();
    const status = value(
      await uploadProgress(p.db(), { userId: p.userId, sessionId: waiting.sessionId, now: NOW }),
    );
    expect(status.uploads.map((upload) => upload.sha256)).not.toContain(await sha256(same));
    value(await p.finish(waiting));
    await p.expectWhole();
    await p.runDue(NOW + HOUR);
    await p.expectWhole();
    expect(await p.strays()).toEqual([]);
  });

  it.each(["cancelled", "expired"] as const)("stays whole when the upload is %s", async (how) => {
    const { p, waiting } = await moved();
    const later = NOW + 25 * HOUR;
    if (how === "cancelled") value(await p.cancel(waiting));
    else while ((await expireUploads(p.db(), later)).processed > 0);
    await p.expectWhole();
    await p.runDue(later + HOUR);
    await sweepOrphanObjects(p.db(), p.bucket, later + HOUR);
    await p.expectWhole();
    expect(await p.strays()).toEqual([]);
  });

  it("stays whole, and leaves no stray copy, when the client sends the file anyway", async () => {
    const { p, waiting } = await moved();
    // To the target it was given before the move.
    await p.send(waiting);
    value(await p.commit(waiting));
    await p.runDue(NOW + HOUR);
    await p.expectWhole();
    expect(await p.strays()).toEqual([]);
  });

  it("stays whole after a cancelled upload's row, which waits to be released", async () => {
    const p = await person(shape);
    const same = page(`late ${p.userId}`);
    const old = await p.publish(0, [same]);
    value(await p.cancel(await p.open(1, [same])));
    value(await p.move(old.artifactId, 1));
    await p.expectWhole();
    await p.runDue(NOW + HOUR);
    await p.expectWhole();
  });

  it("lets either side delete its page without taking the other's file", async () => {
    const p = await person(shape);
    const same = page(`both ${p.userId}`);
    const [stays, goes] = [await p.publish(0, [same]), await p.publish(0, [same, page("x")])];
    const waiting = await p.open(1, [same]);
    value(await p.move(goes.artifactId, 1));
    // The source still publishes the file: both rows name the same stored copy.
    await p.expectWhole();
    value(await p.remove(stays.artifactId));
    await p.expectWhole();
    value(await p.finish(waiting));
    value(await p.remove(goes.artifactId));
    await p.expectWhole();
    value(await p.remove(waiting.artifactId));
    await p.runDue(NOW + HOUR);
    await p.expectWhole();
    expect(await p.strays()).toEqual([]);
    expect(await p.counted()).toMatchObject([
      { counted: { stored: 0, reserved: 0 } },
      { counted: { stored: 0, reserved: 0 } },
    ]);
  });
});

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

/** Moves that took over a file an open upload had announced, over every history. */
let taken = 0;

describe.each(SHAPES)("moves on random histories (%s)", (shape) => {
  it.each([1, 2, 3, 4, 5, 6])(
    "lose no file and count what is stored (%i)",
    async (seed) => {
      const p = await person(shape);
      const rand = random(seed);
      const pick = <T>(list: T[]): T | undefined => list[Math.floor(rand() * list.length)];
      // Few files, so both spaces keep announcing, storing and moving the same ones.
      const pool = Array.from({ length: 5 }, (_, i) => page(`${i} ${p.userId}`));
      const live = new Map<string, { space: number; versions: string[] }>();
      /** One open upload a space: two that announce one file count it twice, moves or not. */
      const waiting: (Upload | undefined)[] = [undefined, undefined];
      const trail: string[] = [];
      let now = NOW;
      for (let step = 0; step < 45; step += 1) {
        now += Math.floor(rand() * 6 * MINUTE);
        const space = Math.floor(rand() * 2);
        const upload = waiting[space];
        const roll = rand();
        const id = pick([...live.keys()]);
        const known = id === undefined ? undefined : live.get(id);
        if (roll < 0.3 && !upload) {
          const bodies = Array.from({ length: 1 + Math.floor(rand() * 3) }, () => pick(pool) ?? "");
          const update = id !== undefined && known?.space === space && rand() < 0.4;
          const base = update
            ? { artifactId: id, versionId: known.versions.at(-1) ?? "" }
            : undefined;
          const opened = await p.open(space, bodies, now, base);
          // Many never send their files, or not yet.
          if (rand() < 0.4) await p.send(opened);
          waiting[space] = opened;
          trail.push(`open ${space} ${bodies.map((b) => pool.indexOf(b))} ${update}`);
        } else if (roll < 0.5 && upload) {
          const result = rand() < 0.7 ? await p.finish(upload, now) : await p.cancel(upload, now);
          trail.push(`end ${space} ${JSON.stringify(result.ok ? "ok" : result)}`);
          // Its base may be gone (deleted, or moved): then it has nothing to publish.
          if (result.ok && result.value !== true) {
            const { artifactId, versionId } = result.value;
            const versions = live.get(artifactId)?.versions ?? [];
            live.set(artifactId, { space, versions: [...versions, versionId] });
          }
          const [row] = await p
            .db()
            .select({ state: schema.uploadSessions.state })
            .from(schema.uploadSessions)
            .where(eq(schema.uploadSessions.id, upload.sessionId));
          if (row?.state !== "uploading" && row?.state !== "ready") waiting[space] = undefined;
        } else if (roll < 0.8 && id !== undefined && known) {
          const to = 1 - known.space;
          const before = await p.counted();
          const result = await p.move(id, to, now);
          trail.push(`move ${id} to ${to} ${result.ok ? "ok" : result.code}`);
          if (result.ok) {
            known.space = to;
            const after = await p.counted();
            if ((after[to]?.real.reserved ?? 0) < (before[to]?.real.reserved ?? 0)) taken += 1;
          }
        } else if (
          roll < 0.86 &&
          id !== undefined &&
          known &&
          !waiting.some((u) => u?.artifactId === id)
        ) {
          value(await p.remove(id, now));
          live.delete(id);
          trail.push(`remove ${id}`);
        } else if (roll < 0.91 && id !== undefined && known && known.versions.length > 1) {
          const result = await rollbackArtifact(p.db(), {
            userId: p.userId,
            artifactId: id,
            versionId: known.versions[0] ?? "",
            baseVersionId: known.versions.at(-1) ?? "",
            now,
          });
          if (result.ok) known.versions.push(result.value.versionId);
          trail.push(`roll back ${id} ${result.ok ? "ok" : result.code}`);
        } else {
          await p.runDue(now);
          if (rand() < 0.5) await pruneVersions(p.db(), p.bucket, now);
          trail.push("clean");
        }
        await p.expectWhole(`${trail.join("\n")}`);
      }
      // Everything ends: nothing is left reserved, and no stored copy without a row.
      now += 25 * HOUR;
      while ((await expireUploads(p.db(), now)).processed > 0);
      await pruneVersions(p.db(), p.bucket, now);
      await p.runDue(now + HOUR);
      await sweepOrphanObjects(p.db(), p.bucket, now + HOUR);
      await p.expectWhole(trail.join("\n"));
      expect(await p.strays(), trail.join("\n")).toEqual([]);
    },
    60_000,
  );
});

it("met files announced by an open upload on the way", () => {
  expect(taken).toBeGreaterThan(5);
});
