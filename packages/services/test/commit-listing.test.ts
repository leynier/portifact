// A commit looks many new files up in one listing of the owner's objects instead of one storage
// call per file. Only a listed object with the declared key, size and SHA-256 counts; everything
// else must cost and answer exactly what it did with a `head` per file. Counts, never times.
import { env } from "cloudflare:test";
import { regionsFromEnv, schema } from "@portifact/db";
import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { commitPublish, type ManifestEntry, preparePublish } from "../src/publish.ts";
import { createWorkspace } from "../src/workspaces.ts";
import { db, grantPlan, NOW, sha256, user, value } from "./fixtures.ts";
import { raceBeforeStatement } from "./race.ts";

interface Stored {
  body: string;
  size: number;
  /** The hex SHA-256 storage verified at upload; null for an object sent without one. */
  sha256: string | null;
}
type Listing = "checksums" | "no checksums" | "short pages" | "fails" | "fails later" | "never";

const PAGE = 1_000;
const bytesOf = (hex: string) =>
  Uint8Array.from(hex.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16)).buffer;

/**
 * A bucket in memory that counts its calls. Heads answer only after every listing page asked for
 * at the same time, so the counts are exact: five heads leave before the first page is back.
 */
class Bucket {
  heads = 0;
  gets = 0;
  lists = 0;
  waiting = 0;
  most = 0;
  readonly prefixes = new Set<string | undefined>();
  readonly objects = new Map<string, Stored>();
  #keys: string[] | null = null;

  constructor(readonly listing: Listing = "checksums") {}

  store(key: string, object: Stored) {
    this.objects.set(key, object);
    this.#keys = null;
  }

  get r2(): R2Bucket {
    return this as unknown as R2Bucket;
  }

  async #call<T>(answer: () => T | Promise<T>): Promise<T> {
    this.waiting += 1;
    this.most = Math.max(this.most, this.waiting);
    try {
      return await answer();
    } finally {
      this.waiting -= 1;
    }
  }

  #object(key: string, checksums = true) {
    const object = this.objects.get(key);
    if (!object) return null;
    const known = checksums && object.sha256 !== null;
    return {
      key,
      size: object.size,
      checksums: known ? { sha256: bytesOf(object.sha256 as string) } : {},
    };
  }

  head(key: string) {
    this.heads += 1;
    return this.#call(async () => {
      await scheduler.wait(0);
      return this.#object(key);
    });
  }

  get(key: string) {
    this.gets += 1;
    return this.#call(() => {
      const object = this.objects.get(key);
      return object ? { size: object.size, body: new Blob([object.body]).stream() } : null;
    });
  }

  list({ prefix = "", cursor }: { prefix?: string; cursor?: string }) {
    this.lists += 1;
    this.prefixes.add(prefix);
    return this.#call(() => {
      if (this.listing === "never") return new Promise<never>(() => {});
      if (this.listing === "fails" || (this.listing === "fails later" && cursor)) {
        throw new Error("list: Internal error (10001)");
      }
      this.#keys ??= [...this.objects.keys()].sort();
      const keys = this.#keys.filter((key) => key.startsWith(prefix) && key > (cursor ?? ""));
      const page = keys.slice(0, this.listing === "short pages" ? 60 : PAGE);
      const truncated = page.length < keys.length;
      return {
        objects: page.map((key) => this.#object(key, this.listing !== "no checksums")),
        truncated,
        ...(truncated ? { cursor: page.at(-1) } : {}),
      };
    });
  }
}

/** A repeatable sequence of numbers in [0, 1). */
function random(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

interface File {
  body: string;
  sha256: string;
}

async function filesOf(count: number, label = "file"): Promise<File[]> {
  return Promise.all(
    Array.from({ length: count }, async (_, i) => {
      const body = `<p>${label} ${i}</p>`;
      return { body, sha256: await sha256(body) };
    }),
  );
}

async function open(files: File[], region: "default" | "eu" = "default") {
  const { id: userId } = await user();
  const handle = regionsFromEnv(env).get(region).db;
  let id = userId;
  if (region === "eu") {
    const slug = `eu-${crypto.randomUUID().slice(0, 8)}`;
    const input = { slug, name: "EU", adminUserId: userId, now: NOW, region };
    id = value(await createWorkspace(db().global, input)).id;
    await grantPlan(id, "team", { seats: 5 });
  }
  const manifest = files.map(
    ({ body, sha256 }, i): ManifestEntry => ({
      path: i === 0 ? "index.html" : `p${i}.html`,
      kind: i % 5 === 4 ? "source" : "published",
      sha256,
      size: body.length,
      contentType: "text/html",
    }),
  );
  const prepared = value(
    await preparePublish(handle, {
      userId,
      targetOwnerId: id,
      type: "site",
      name: "Many files",
      entrypoint: "index.html",
      baseVersionId: null,
      files: manifest,
      now: NOW,
    }),
  );
  const commit = (bucket: R2Bucket, on = handle) =>
    commitPublish(on, bucket, { userId, sessionId: prepared.sessionId, now: NOW });
  return { id, key: (sha: string) => `objects/${id}/${sha}`, commit, ...prepared };
}

const right = ({ body, sha256 }: File): Stored => ({ body, size: body.length, sha256 });

/** Objects the owner already has: random hashes, as real ones are. */
function others(bucket: Bucket, ownerId: string, count: number) {
  const next = random(count);
  for (let i = 0; i < count; i += 1) {
    const words = Array.from({ length: 8 }, () =>
      Math.floor(next() * 4_294_967_296)
        .toString(16)
        .padStart(8, "0"),
    );
    const sha = words.join("");
    bucket.store(`objects/${ownerId}/${sha}`, { body: "", size: 7, sha256: sha });
  }
}

async function published(count: number, stored: number, listing?: Listing) {
  const files = await filesOf(count);
  const upload = await open(files);
  const bucket = new Bucket(listing);
  others(bucket, upload.id, stored);
  for (const file of files) bucket.store(upload.key(file.sha256), right(file));
  expect(await upload.commit(bucket.r2)).toMatchObject({ ok: true });
  expect(bucket.gets).toBe(0);
  // A Worker has six calls waiting at most; a seventh would only queue.
  expect(bucket.most).toBeLessThanOrEqual(6);
  return { heads: bucket.heads, lists: bucket.lists, prefixes: [...bucket.prefixes], upload };
}

beforeEach(async () => {
  await env.DB.exec("DELETE FROM outbox");
});

describe("the storage calls of a commit", () => {
  it.each([1, 10, 29])("asks for each of %i files as before, with no listing", async (count) => {
    expect(await published(count, 0)).toMatchObject({ heads: count, lists: 0 });
  });

  it.each([30, 200, 1_000])("checks %i files with one listing", async (count) => {
    const { upload, ...calls } = await published(count, 0);
    // The five heads that left while the listing was on its way.
    expect(calls).toEqual({ heads: 5, lists: 1, prefixes: [`objects/${upload.id}/`] });
  });

  it("reads on while pages settle enough files", async () => {
    const { heads, lists } = await published(1_000, 3_000);
    expect(lists).toBe(4);
    expect(heads).toBeLessThanOrEqual(5 + 25);
  });

  it.each([50, 1_000])(
    "gives up after one page when an owner of 100,000 objects sends %i files",
    async (count) => {
      const { heads, lists } = await published(count, 100_000);
      expect(lists).toBe(1);
      expect(heads).toBeLessThanOrEqual(count);
      expect(heads).toBeGreaterThan(count - 25);
    },
    30_000,
  );

  it.each(["no checksums", "fails", "never"] as const)(
    "costs one call more, and no answer, when the listing gives nothing (%s)",
    async (listing) => {
      expect(await published(200, 3_000, listing)).toMatchObject({ heads: 200, lists: 1 });
    },
  );

  it("keeps what the first page settled when a later one fails", async () => {
    const { heads, lists } = await published(1_000, 3_000, "fails later");
    expect(lists).toBe(2);
    expect(heads).toBeGreaterThan(500);
    expect(heads).toBeLessThan(900);
  });
});

describe("the answer of a commit", () => {
  const LISTINGS: Listing[] = ["checksums", "no checksums", "short pages", "fails", "fails later"];

  /** What storage holds for a file, and what a commit says about it. */
  const KINDS: Record<string, (file: File) => { stored: Stored | null; problem: string | null }> = {
    right: (file) => ({ stored: right(file), problem: null }),
    missing: ({ sha256 }) => ({ stored: null, problem: `${sha256} is missing` }),
    short: ({ body, sha256 }) => ({
      stored: { body: body.slice(1), size: body.length - 1, sha256 },
      problem: `${sha256} has ${body.length - 1} bytes, expected ${body.length}`,
    }),
    wrong: ({ body, sha256 }) => ({
      stored: { body, size: body.length, sha256: "ab".repeat(32) },
      problem: `${sha256} does not match its hash`,
    }),
    unchecked: (file) => ({ stored: { ...right(file), sha256: null }, problem: null }),
    "unchecked and wrong": ({ body, sha256 }) => ({
      stored: { body: body.replace("<p>", "<b>"), size: body.length, sha256: null },
      problem: `${sha256} does not match its hash`,
    }),
  };

  it.each([1, 2, 3, 4, 5, 6])(
    "is the one of a head per file, whatever is wrong (mix %i)",
    async (seed) => {
      const next = random(seed);
      const files = await filesOf(20 + Math.floor(next() * 150), `mix ${seed}`);
      const upload = await open(files);
      // Mostly right files, as in life, or as many of each kind.
      const mostly = seed % 2 === 0 ? 0.9 : 0;
      const names = Object.keys(KINDS);
      const cases = files.map((file, i) => {
        const pick = next() < mostly ? "right" : names[Math.floor(next() * names.length)];
        const kind = KINDS[i === 0 ? "missing" : (pick ?? "right")];
        if (!kind) throw new Error("no such kind");
        // Some rows name another owner's key, as a transferred artifact's do.
        const key = next() < 0.1 ? `objects/u_other/${file.sha256}` : upload.key(file.sha256);
        return { file, key, ...kind(file) };
      });
      const o = schema.objects;
      for (const { file, key } of cases) {
        if (key === upload.key(file.sha256)) continue;
        await db()
          .update(o)
          .set({ r2Key: key })
          .where(and(eq(o.ownerId, upload.id), eq(o.sha256, file.sha256)));
      }
      const fill = (bucket: Bucket) => {
        others(bucket, upload.id, 300);
        for (const { file, key, stored } of cases) {
          if (stored) bucket.store(key, stored);
          // The right bytes under the owner's own key say nothing about the key the row names.
          if (key !== upload.key(file.sha256)) bucket.store(upload.key(file.sha256), right(file));
        }
        return bucket;
      };
      const problems = cases
        .filter(({ problem }) => problem !== null)
        .sort((a, b) => (a.file.sha256 < b.file.sha256 ? -1 : 1))
        .map(({ problem }) => problem);
      for (const listing of LISTINGS) {
        const bucket = fill(new Bucket(listing));
        expect(await upload.commit(bucket.r2), listing).toEqual({
          ok: false,
          code: "upload_incomplete",
          message: `Some files are missing or invalid: ${problems.join("; ")}.`,
        });
        expect(bucket.lists > 0).toBe(files.length >= 30);
      }
      // The client sends what was wrong; then every listing publishes, the first time asked.
      const fixed = new Bucket(LISTINGS[seed % LISTINGS.length]);
      for (const { file, key } of cases) fixed.store(key, right(file));
      expect(await upload.commit(fixed.r2)).toMatchObject({ ok: true });
    },
    30_000,
  );

  it("never counts bytes that went before the listing was asked for", async () => {
    const files = await filesOf(100, "going");
    const upload = await open(files);
    const bucket = new Bucket();
    for (const file of files) bucket.store(upload.key(file.sha256), right(file));
    const gone = files[7] as File;
    // A delete lands while the commit reads which files it must check.
    const raced = raceBeforeStatement(/left join "objects"/, async () => {
      expect(bucket.lists + bucket.heads).toBe(0);
      bucket.objects.delete(upload.key(gone.sha256));
    });
    expect(await upload.commit(bucket.r2, raced)).toMatchObject({
      ok: false,
      message: `Some files are missing or invalid: ${gone.sha256} is missing.`,
    });
  });

  it("asks storage nothing while a delete of one of the files is owed", async () => {
    const files = await filesOf(100, "owed");
    const upload = await open(files);
    const bucket = new Bucket();
    for (const file of files) bucket.store(upload.key(file.sha256), right(file));
    await db()
      .insert(schema.outbox)
      .values({
        topic: "delete_objects",
        payload: { keys: [upload.key(files[3]?.sha256 ?? "")] },
        availableAt: NOW,
        subject: upload.id,
      });
    expect(await upload.commit(bucket.r2)).toMatchObject({ code: "upload_incomplete" });
    expect({ heads: bucket.heads, lists: bucket.lists }).toEqual({ heads: 0, lists: 0 });
  });
});

describe("with the platform's own storage", () => {
  /** The real bucket, counting what the listing settles; heads wait for it, as above. */
  function counted(real: R2Bucket) {
    const calls = { heads: 0, lists: 0 };
    let listed: Promise<unknown> = Promise.resolve();
    const bucket = new Proxy(real, {
      get(target, property) {
        if (property === "list") {
          return (options: R2ListOptions) => {
            calls.lists += 1;
            const page = target.list(options);
            listed = page;
            return page;
          };
        }
        if (property === "head") {
          return async (key: string) => {
            calls.heads += 1;
            await scheduler.wait(0);
            await listed;
            return target.head(key);
          };
        }
        const method = Reflect.get(target, property, target);
        return typeof method === "function" ? method.bind(target) : method;
      },
    });
    return { bucket, calls };
  }

  it.each(["default", "eu"] as const)(
    "settles files by their listed checksum, an empty one included (%s)",
    async (region) => {
      const real = region === "eu" ? env.ARTIFACTS_EU : env.ARTIFACTS;
      const files = await filesOf(60, region);
      files[5] = { body: "", sha256: await sha256("") };
      const upload = await open(files, region);
      for (const file of files) {
        await real.put(upload.key(file.sha256), file.body, { sha256: file.sha256 });
      }
      const { bucket, calls } = counted(real);
      expect(await upload.commit(bucket)).toMatchObject({ ok: true });
      expect(calls).toEqual({ heads: 5, lists: 1 });
    },
  );
});
