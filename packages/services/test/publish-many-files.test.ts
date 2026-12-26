// Publishes with as many files as a version may hold. D1 binds at most 100 parameters per
// statement, so a write that binds a parameter per file works in a small test and throws for an
// ordinary site: these run the real prepare and commit at the sizes around that limit.
import { env } from "cloudflare:test";
import { LIMITS } from "@portifact/contracts";
import { schema } from "@portifact/db";
import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { commitPublish, type ManifestEntry, preparePublish } from "../src/publish.ts";
import { db, NOW, sha256, user } from "./fixtures.ts";

const byPath = (a: { kind: string; path: string }, b: { kind: string; path: string }) =>
  `${a.kind} ${a.path}` < `${b.kind} ${b.path}` ? -1 : 1;

/** Distinct files with the characters a JSON or SQL mistake would change. */
async function site(count: number) {
  return Promise.all(
    Array.from({ length: count }, async (_, i) => {
      const body = i === 1 ? "" : `<p>file ${i}</p>`;
      const file: ManifestEntry = {
        path: i === 0 ? "index.html" : `d${i % 7}/it's "ñ" 100% 日本 $[0] ${i}.html`,
        kind: i % 5 === 4 ? "source" : "published",
        sha256: await sha256(body),
        size: body.length,
        contentType: i % 2 === 0 ? 'text/html; charset="utf-8"' : "text/plain",
      };
      return { body, file };
    }),
  );
}

async function filesOf(versionId: string) {
  const { versionFiles: vf } = schema;
  const rows = await db()
    .select({
      path: vf.path,
      kind: vf.kind,
      sha256: vf.sha256,
      size: vf.size,
      contentType: vf.contentType,
      ownerId: vf.ownerId,
    })
    .from(vf)
    .where(eq(vf.versionId, versionId));
  return rows.sort(byPath);
}

describe("a publish with many files", () => {
  it.each([14, 15, 100, LIMITS.filesPerVersion])(
    "prepares and commits %i new files, then an update that changes one",
    async (count) => {
      const { id: ownerId } = await user();
      const files = await site(count);
      const manifest = files.map(({ file }) => file);
      const input = {
        userId: ownerId,
        type: "site" as const,
        name: "Many files",
        entrypoint: "index.html",
        now: NOW,
      };
      const prepared = await preparePublish(db(), {
        ...input,
        baseVersionId: null,
        files: manifest,
      });
      if (!prepared.ok) throw new Error(prepared.message);
      // One upload per file: published files first, then sources, each in the order sent.
      const ordered = (["published", "source"] as const).flatMap((kind) =>
        manifest.filter((file) => file.kind === kind),
      );
      expect(new Set(ordered.map((file) => file.sha256)).size).toBe(count);
      expect(prepared.value.uploads).toEqual(
        ordered.map((file) => ({
          sha256: file.sha256,
          size: file.size,
          r2Key: `objects/${ownerId}/${file.sha256}`,
        })),
      );
      // Every file is stored exactly as declared.
      expect(await filesOf(prepared.value.versionId)).toEqual(
        manifest.map((file) => ({ ...file, ownerId })).sort(byPath),
      );

      for (let i = 0; i < files.length; i += 50) {
        await Promise.all(
          files
            .slice(i, i + 50)
            .map(({ body, file }) =>
              env.ARTIFACTS.put(`objects/${ownerId}/${file.sha256}`, body, { sha256: file.sha256 }),
            ),
        );
      }
      const commit = (sessionId: string) =>
        commitPublish(db(), env.ARTIFACTS, { userId: ownerId, sessionId, now: NOW });
      expect(await commit(prepared.value.sessionId)).toMatchObject({ ok: true });

      const o = schema.objects;
      const objects = await db().select().from(o).where(eq(o.ownerId, ownerId));
      expect(new Map(objects.map((row) => [row.sha256, row]))).toEqual(
        new Map(
          manifest.map((file) => [
            file.sha256,
            {
              ownerId,
              sha256: file.sha256,
              size: file.size,
              r2Key: `objects/${ownerId}/${file.sha256}`,
              state: "verified",
              createdAt: NOW,
            },
          ]),
        ),
      );
      const [usage] = await db()
        .select()
        .from(schema.accountUsage)
        .where(eq(schema.accountUsage.ownerId, ownerId));
      expect(usage).toMatchObject({
        openUploads: 0,
        reservedBytes: 0,
        storedBytes: manifest.reduce((sum, file) => sum + file.size, 0),
        newObjectsThisMonth: count,
      });

      // An update deduplicates everything but the changed file.
      const page = "<p>changed</p>";
      const changed = { ...(manifest[0] as ManifestEntry), sha256: await sha256(page), size: 14 };
      const update = await preparePublish(db(), {
        ...input,
        artifactId: prepared.value.artifactId,
        baseVersionId: prepared.value.versionId,
        files: [changed, ...manifest.slice(1)],
      });
      if (!update.ok) throw new Error(update.message);
      expect(update.value.uploads.map((upload) => upload.sha256)).toEqual([changed.sha256]);
      await env.ARTIFACTS.put(`objects/${ownerId}/${changed.sha256}`, page, {
        sha256: changed.sha256,
      });
      expect(await commit(update.value.sessionId)).toMatchObject({
        ok: true,
        value: { versionNumber: 2 },
      });
      const pending = await db()
        .select()
        .from(o)
        .where(and(eq(o.ownerId, ownerId), eq(o.state, "pending")));
      expect(pending).toEqual([]);
    },
    // The largest case makes thousands of storage calls; the limit only catches a hang.
    300_000,
  );

  it("stores a manifest with the longest paths and content types a client may send", async () => {
    const { id: ownerId } = await user();
    const files = await Promise.all(
      Array.from({ length: LIMITS.filesPerVersion }, async (_, i): Promise<ManifestEntry> => {
        const name = `${String(i).padStart(4, "0")}/`;
        const segments = `${"語".repeat(200)}/`.repeat(6);
        return {
          path: (name + segments).slice(0, LIMITS.pathMaxLength - 1).replace(/\/$/, "語"),
          kind: "published",
          sha256: await sha256(`long ${i}`),
          size: 1,
          contentType: "\u0001".repeat(255),
        };
      }),
    );
    const prepared = await preparePublish(db(), {
      userId: ownerId,
      type: "site",
      name: "Long paths",
      entrypoint: (files[0] as ManifestEntry).path,
      baseVersionId: null,
      files,
      now: NOW,
    });
    if (!prepared.ok) throw new Error(prepared.message);
    expect(await filesOf(prepared.value.versionId)).toEqual(
      files.map((file) => ({ ...file, ownerId })).sort(byPath),
    );
  });

  it("opens a multipart upload for each of many large files", async () => {
    const { id: ownerId } = await user();
    const files = (await site(30)).map(({ file }) => ({ ...file, size: 10 }));
    const prepared = await preparePublish(
      db(),
      {
        userId: ownerId,
        type: "site",
        name: "Large files",
        entrypoint: "index.html",
        baseVersionId: null,
        files,
        now: NOW,
      },
      { bucket: env.ARTIFACTS, config: { thresholdBytes: 4, partBytes: 5 * 1024 * 1024 } },
    );
    if (!prepared.ok) throw new Error(prepared.message);
    const rows = await db()
      .select()
      .from(schema.multipartUploads)
      .where(eq(schema.multipartUploads.sessionId, prepared.value.sessionId));
    expect(new Map(rows.map((row) => [row.sha256, row]))).toEqual(
      new Map(
        prepared.value.uploads.map((upload) => [
          upload.sha256,
          {
            sessionId: prepared.value.sessionId,
            sha256: upload.sha256,
            ownerId,
            r2Key: upload.multipart?.key,
            uploadId: upload.multipart?.uploadId,
            partSize: 5 * 1024 * 1024,
            partCount: 1,
            createdAt: NOW,
          },
        ]),
      ),
    );
    expect(rows).toHaveLength(30);
  });
});
