// A re-render whose new page the owner already stores, or is being deleted, because another
// document has the same one. The version may move to the new renderer only when the bytes of its
// page are there to stay; otherwise it keeps the old page and the next pass tries again.
import { env } from "cloudflare:test";
import { type RegionalDb, regionsFromEnv, schema } from "@portifact/db";
import { RENDERER_VERSION } from "@portifact/render";
import { and, eq } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { deleteArtifact } from "../src/lifecycle.ts";
import { rerenderDocuments } from "../src/maintenance.ts";
import { runJob } from "../src/outbox.ts";
import { commitPublish, preparePublish } from "../src/publish.ts";
import { createWorkspace } from "../src/workspaces.ts";
import { grantPlan, NOW, sha256, user, value } from "./fixtures.ts";
import { raceBeforeBatchWith } from "./race.ts";

const SHAPES = ["one database", "a separate region"] as const;
const stores = {
  "one database": { d1: env.DB, bucket: env.ARTIFACTS, region: "default" as const },
  "a separate region": { d1: env.DB_EU, bucket: env.ARTIFACTS_EU, region: "eu" as const },
};
/** The batch that moves the version to the new renderer. */
const SWITCH = /update "versions" set "renderer_version"/;

afterEach(() => {
  vi.restoreAllMocks();
});

/** Two documents with one text and name, so one page; the second still has an older page. */
async function twins(shape: (typeof SHAPES)[number]) {
  const { bucket, d1, region } = stores[shape];
  const db = (): RegionalDb => regionsFromEnv(env).get(region).db;
  const { id: userId } = await user();
  const slug = `r-${crypto.randomUUID().slice(0, 12)}`;
  const team = value(
    await createWorkspace(regionsFromEnv(env).global, {
      slug,
      name: "Team",
      adminUserId: userId,
      now: NOW,
      region,
    }),
  );
  await grantPlan(team.id, "team", { seats: 5 });
  const [vf, o, v, au] = [
    schema.versionFiles,
    schema.objects,
    schema.versions,
    schema.accountUsage,
  ];
  const publish = async () => {
    const body = `# Same ${userId}`;
    const hash = await sha256(body);
    const file = { path: "index.md", kind: "published" as const, sha256: hash };
    const upload = value(
      await preparePublish(db(), {
        userId,
        targetOwnerId: team.id,
        type: "markdown",
        name: "Plan",
        entrypoint: "index.md",
        baseVersionId: null,
        files: [{ ...file, size: body.length, contentType: "text/markdown" }],
        now: NOW,
      }),
    );
    for (const target of upload.uploads) await bucket.put(target.r2Key, body, { sha256: hash });
    return value(
      await commitPublish(db(), bucket, { userId, sessionId: upload.sessionId, now: NOW }),
    );
  };
  const [first, second] = [await publish(), await publish()];
  const page = and(eq(vf.versionId, second.versionId), eq(vf.kind, "rendered"));
  const old = { sha256: await sha256(`old ${userId}`), size: 4 + userId.length };
  await bucket.put(`objects/${team.id}/${old.sha256}`, `old ${userId}`);
  await db()
    .insert(o)
    .values({
      ownerId: team.id,
      ...old,
      r2Key: `objects/${team.id}/${old.sha256}`,
      state: "verified",
    });
  await db().update(vf).set(old).where(page);
  const makeDue = () =>
    db().update(v).set({ rendererVersion: "0" }).where(eq(v.id, second.versionId));
  await makeDue();
  const usage = async () =>
    (await db().select().from(au).where(eq(au.ownerId, team.id)))[0]?.storedBytes ?? 0;
  await db()
    .update(au)
    .set({ storedBytes: (await usage()) + old.size })
    .where(eq(au.ownerId, team.id));

  const rerender = async (handle = db(), storage = bucket) => {
    await db().delete(schema.maintenanceCursors);
    return rerenderDocuments(handle, storage, NOW);
  };
  const remove = (storage = bucket, artifactId = first.artifactId) =>
    deleteArtifact(db(), storage, { userId, artifactId, now: NOW });
  /** The second document's files: which renderer, and whether their bytes are stored. */
  const state = async () => {
    const files = await db()
      .select({ kind: vf.kind, sha256: vf.sha256, state: o.state, key: o.r2Key })
      .from(vf)
      .leftJoin(o, and(eq(o.ownerId, vf.ownerId), eq(o.sha256, vf.sha256)))
      .where(eq(vf.versionId, second.versionId));
    const heads = await Promise.all(files.map((file) => bucket.head(file.key ?? "none")));
    const [version] = await db().select().from(v).where(eq(v.id, second.versionId));
    const rows = await db().select().from(o).where(eq(o.ownerId, team.id));
    return {
      renderer: version?.rendererVersion,
      oldPage: files.some((file) => file.sha256 === old.sha256),
      missing: files.filter((file, i) => file.state !== "verified" || !heads[i]).map((f) => f.kind),
      drift:
        (await usage()) -
        rows.reduce((sum, row) => sum + (row.state === "verified" ? row.size : 0), 0),
    };
  };
  const whole = { renderer: RENDERER_VERSION, oldPage: false, missing: [], drift: 0 };
  const waiting = { renderer: "0", oldPage: true, missing: [], drift: 0 };
  const made = { team, second, publish, whole, waiting };
  return { db, d1, bucket, ...made, rerender, remove, state, makeDue };
}

describe.each(SHAPES)("a page another document has too (%s)", (shape) => {
  it("is used while that document is there", async () => {
    const t = await twins(shape);
    expect(await t.rerender()).toMatchObject({ processed: 1, failed: 0 });
    expect(await t.state()).toEqual(t.whole);
  });

  it("is not trusted once that document is deleted, and is written on the next pass", async () => {
    const t = await twins(shape);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const raced = raceBeforeBatchWith(
      SWITCH,
      async () => {
        value(await t.remove());
      },
      t.d1,
    );
    expect(await t.rerender(raced)).toMatchObject({ processed: 0, failed: 1 });
    expect(await t.state()).toEqual(t.waiting);
    expect(log.mock.calls.flat().join()).toContain("RENDERING_LEAVING");
    expect(await t.rerender()).toMatchObject({ processed: 1, failed: 0 });
    expect(await t.state()).toEqual(t.whole);
  });

  it("is not written while its delete is on the way to storage", async () => {
    const t = await twins(shape);
    vi.spyOn(console, "error").mockImplementation(() => {});
    let first = true;
    const slow = new Proxy(t.bucket, {
      get(target, property) {
        if (property === "delete") {
          return async (keys: string | string[]) => {
            // The rows are gone and the keys decided; the re-render runs before they are deleted.
            if (first) expect(await t.rerender()).toMatchObject({ processed: 0, failed: 1 });
            first = false;
            return target.delete(keys);
          };
        }
        const real = Reflect.get(target, property, target);
        return typeof real === "function" ? real.bind(target) : real;
      },
    });
    value(await t.remove(slow));
    expect(first).toBe(false);
    expect(await t.state()).toEqual(t.waiting);
    expect(await t.rerender()).toMatchObject({ processed: 1, failed: 0 });
    expect(await t.state()).toEqual(t.whole);
  });

  it("waits for a delete that storage refused, and is whole once it works", async () => {
    const t = await twins(shape);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const down = new Proxy(t.bucket, {
      get(target, property) {
        if (property === "delete") return () => Promise.reject(new Error("R2 is down"));
        const real = Reflect.get(target, property, target);
        return typeof real === "function" ? real.bind(target) : real;
      },
    });
    await expect(t.remove(down)).rejects.toThrow("R2 is down");
    expect(await t.rerender()).toMatchObject({ processed: 0, failed: 1 });
    expect(await t.state()).toEqual(t.waiting);
    const job = schema.outbox;
    const owed = await t
      .db()
      .select({ id: job.id })
      .from(job)
      .where(and(eq(job.topic, "delete_objects"), eq(job.subject, t.team.id)));
    for (const { id } of owed) {
      await runJob(t.db(), t.bucket, { id, topic: "delete_objects" }, NOW);
    }
    expect(await t.rerender()).toMatchObject({ processed: 1, failed: 0 });
    expect(await t.state()).toEqual(t.whole);
  });
});

describe.each(SHAPES)("a page whose bytes went before the switch (%s)", (shape) => {
  /** A twin published and deleted, whole, between the re-render's read and its batch. */
  async function crossed() {
    const t = await twins(shape);
    value(await t.remove());
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    let raced = false;
    const handle = raceBeforeBatchWith(
      SWITCH,
      async () => {
        raced = true;
        const { artifactId } = await t.publish();
        value(await t.remove(t.bucket, artifactId));
      },
      t.d1,
    );
    return { ...t, handle, log, raced: () => raced };
  }

  it("is found missing, counted out and rendered on the next pass", async () => {
    const t = await crossed();
    expect(await t.rerender(t.handle)).toMatchObject({ processed: 0, failed: 1 });
    expect(t.raced()).toBe(true);
    expect(t.log.mock.calls.flat().join()).toContain("RENDERING_LEAVING");
    // Due again, its page not counted as stored any more, and the older one released.
    expect(await t.state()).toEqual({ ...t.whole, renderer: "0", missing: ["rendered"] });
    expect(await t.rerender()).toMatchObject({ processed: 1, failed: 0 });
    expect(await t.state()).toEqual(t.whole);
    expect(await t.rerender()).toMatchObject({ processed: 0, failed: 0 });
  });

  it("comes back for every document that has it", async () => {
    const t = await twins(shape);
    value(await t.remove());
    vi.spyOn(console, "error").mockImplementation(() => {});
    // The bytes go although a document has the page: storage lost them, whatever the reason.
    const losing = new Proxy(t.bucket, {
      get(target, property) {
        if (property === "head") return async () => null;
        const real = Reflect.get(target, property, target);
        return typeof real === "function" ? real.bind(target) : real;
      },
    });
    const { versionId: third } = await t.publish();
    expect(await t.rerender(t.db(), losing)).toMatchObject({ processed: 0, failed: 1 });
    const v = schema.versions;
    const [other] = await t.db().select().from(v).where(eq(v.id, third));
    expect(other?.rendererVersion).toBe("0");
    expect((await t.state()).drift).toBe(0);
    expect(await t.rerender()).toMatchObject({ processed: 2, failed: 0 });
    expect(await t.state()).toEqual(t.whole);
  });

  it("is due again when storage does not answer, and loses nothing", async () => {
    const t = await twins(shape);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const silent = new Proxy(t.bucket, {
      get(target, property) {
        if (property === "head") return () => Promise.reject(new Error("R2 is down"));
        const real = Reflect.get(target, property, target);
        return typeof real === "function" ? real.bind(target) : real;
      },
    });
    expect(await t.rerender(t.db(), silent)).toMatchObject({ processed: 0, failed: 1 });
    expect(await t.state()).toEqual({ ...t.whole, renderer: "0" });
    expect(await t.rerender()).toMatchObject({ processed: 1, failed: 0 });
    expect(await t.state()).toEqual(t.whole);
  });
});

describe.each(SHAPES)("a page damaged before this was fixed (%s)", (shape) => {
  /** The page rendered, and then its bytes gone while its row says they are stored. */
  async function damaged() {
    const t = await twins(shape);
    await t.rerender();
    const [page] = await t
      .db()
      .select({ key: schema.objects.r2Key })
      .from(schema.versionFiles)
      .innerJoin(
        schema.objects,
        and(
          eq(schema.objects.ownerId, schema.versionFiles.ownerId),
          eq(schema.objects.sha256, schema.versionFiles.sha256),
        ),
      )
      .where(
        and(
          eq(schema.versionFiles.versionId, t.second.versionId),
          eq(schema.versionFiles.kind, "rendered"),
        ),
      );
    await t.bucket.delete(page?.key ?? "");
    // Nothing looks at it again by itself.
    expect(await t.rerender()).toMatchObject({ processed: 0, failed: 0 });
    return { ...t, key: `'${page?.key}'` };
  }

  it("comes back once its version is due: one pass finds it, the next renders it", async () => {
    const t = await damaged();
    vi.spyOn(console, "error").mockImplementation(() => {});
    await t.makeDue();
    expect(await t.rerender()).toMatchObject({ processed: 0, failed: 1 });
    expect(await t.rerender()).toMatchObject({ processed: 2, failed: 0 });
    expect(await t.state()).toEqual(t.whole);
  });

  it("comes back with the statements of docs/operations.md", async () => {
    const t = await damaged();
    const { key } = t;
    await t.d1.batch(
      [
        `update account_usage set stored_bytes = stored_bytes - (select size from objects where r2_key = ${key} and owner_id = account_usage.owner_id and state = 'verified') where owner_id in (select owner_id from objects where r2_key = ${key} and state = 'verified')`,
        `update versions set renderer_version = '0' where state = 'committed' and id in (select vf.version_id from version_files vf join objects o on o.owner_id = vf.owner_id and o.sha256 = vf.sha256 where o.r2_key = ${key} and vf.kind in ('rendered', 'block_map'))`,
        `update objects set state = 'pending' where r2_key = ${key} and state = 'verified'`,
      ].map((statement) => t.d1.prepare(statement)),
    );
    // Both documents have the page: the first writes it, the second finds it.
    expect(await t.rerender()).toMatchObject({ processed: 2, failed: 0 });
    expect(await t.state()).toEqual(t.whole);
  });
});
