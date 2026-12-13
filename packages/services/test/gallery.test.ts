import { env } from "cloudflare:test";
import { DEFAULT_POLICY, GalleryQuery, GalleryRequest } from "@portifact/contracts";
import { regionsFromEnv, schema } from "@portifact/db";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { browseGallery, getGalleryEntry, manageGallery, openGalleryEntry } from "../src/gallery.ts";
import { value } from "./fixtures.ts";

const now = Date.now();
const regions = () => regionsFromEnv(env);
const db = () => regions().get("default").db;
const id = "aaaaaaaaaa";
const owner = "publisher";
const change = (artifactId = id) => ({
  byline: "One author",
  category: "design" as const,
  versionId: `v-${artifactId}`,
});
async function add(artifactId = id, ownerId = owner) {
  const { versionId } = change(artifactId);
  await db()
    .insert(schema.artifacts)
    .values({
      id: artifactId,
      ownerId,
      state: "active",
      name: "Example",
      type: "site",
      accessMode: "public",
      currentVersionId: versionId,
      expiresAt: now + 60000,
    });
  await db().insert(schema.versions).values({
    id: versionId,
    artifactId,
    authorId: ownerId,
    number: 1,
    state: "committed",
    entrypoint: "index.html",
    publishedBytes: 50,
  });
}
async function addWorkspaceListing(ownerId: string) {
  await add(id, ownerId);
  await db()
    .insert(schema.galleryListings)
    .values({
      artifactId: id,
      ownerId,
      ...change(),
      policyGeneration: 1,
      lifecycleGeneration: 1,
      profileId: crypto.randomUUID(),
      listedAt: now + 100,
    });
}

const list = (query: unknown = {}) => browseGallery(regions(), GalleryQuery.parse(query), now);
describe("public gallery", () => {
  beforeEach(async () => {
    await db().delete(schema.artifacts);
  });
  it("requires explicit consent for this version by a person with sharing rights and supports removal", async () => {
    await add();
    expect(await list()).toEqual({ items: [], more: false });
    expect(await manageGallery(db(), "other", id, now, change())).toMatchObject({
      ok: false,
      code: "not_found",
    });
    expect(
      await manageGallery(db(), owner, id, now, { ...change(), versionId: "wrong" }),
    ).toMatchObject({ ok: false, code: "version_conflict" });
    expect(GalleryRequest.safeParse({ ...change(), byline: "<img>" }).success).toBe(false);
    const item = value(await manageGallery(db(), owner, id, now, change())).entry;
    expect(item).toMatchObject({ title: "Example", byline: "One author", opens: 0 });
    expect(item).not.toHaveProperty("ownerId");
    expect((await list()).items).toEqual([item]);
    expect(value(await manageGallery(db(), owner, id, now, null)).entry).toBeNull();
    expect(await openGalleryEntry(db(), id, now)).toBe(false);
    expect((await list()).items).toEqual([]);
  });
  it("groups only the same owner's byline, and counts opens since listing", async () => {
    const b = "bbbbbbbbbb",
      c = "cccccccccc";
    for (const [i, artifact] of [id, b, c].entries()) {
      const author = artifact === c ? "another" : owner;
      await add(artifact, author);
      value(await manageGallery(db(), author, artifact, now + i, change(artifact)));
    }
    const entry = await getGalleryEntry(db(), id, now);
    expect((await list({ creator: entry?.profileId })).items.map((i) => i.artifactId)).toEqual([
      b,
      id,
    ]);
    expect((await list()).items[0]?.artifactId).toBe(c);
    expect(await openGalleryEntry(db(), id, now)).toBe(true);
    expect((await list({ order: "popular" })).items[0]).toMatchObject({ artifactId: id, opens: 1 });
    expect((await list({ order: "featured" })).items[0]?.artifactId).toBe(id);
    expect((await list({ category: "other" })).items).toEqual([]);
  });
  it("applies the quota to currently listed works and bounds pages", async () => {
    for (let i = 0; i < 21; i++) {
      const key = String(i).padStart(10, "a");
      await add(key);
      const result = await manageGallery(db(), owner, key, now + i, change(key));
      if (i < 20) expect(result.ok).toBe(true);
      else expect(result).toMatchObject({ ok: false, code: "quota_exceeded" });
    }
    const first = await list();
    expect(first.more).toBe(true);
    expect(first.items).toHaveLength(18);
    expect((await list({ page: 2 })).items).toHaveLength(2);
    // Even if a newer listing belongs to an unavailable workspace, the older eligible items
    // must still be reachable. Simulate a workspace policy change after initial publication.
    await addWorkspaceListing(`ws_${"b".repeat(32)}`);
    expect((await list()).more).toBe(true);
    value(await manageGallery(db(), owner, "aaaaaaaaa0", now, null));
    value(await manageGallery(db(), owner, "aaaaaaaa20", now, change("aaaaaaaa20")));
  });
  it("rechecks global policy on every regional result and redirect", async () => {
    const ownerId = `ws_${"a".repeat(32)}`;
    await addWorkspaceListing(ownerId);
    expect((await list()).items).toHaveLength(0);
    await db().global.insert(schema.workspaces).values({
      id: ownerId,
      slug: "example",
      name: "A private name",
      createdBy: owner,
      updatedAt: now,
    });
    expect((await list()).items).toHaveLength(1);
    for (const policy of [
      { ...DEFAULT_POLICY, ipAllowlist: ["192.0.2.0/24"] },
      { ...DEFAULT_POLICY, publicAccess: "forbidden" },
    ]) {
      await db()
        .global.update(schema.workspaces)
        .set({ policy })
        .where(eq(schema.workspaces.id, ownerId));
      expect((await list()).items).toHaveLength(0);
      expect(await openGalleryEntry(db(), id, now)).toBe(false);
    }
  });
  it("hides stale consent on access, lifecycle, version and owner changes, expiry or suspension", async () => {
    await add();
    value(await manageGallery(db(), owner, id, now, change()));
    expect(await getGalleryEntry(db(), id, now + 60000)).toBeNull();
    for (const edit of [
      { state: "suspended" },
      { accessMode: "restricted" },
      { policyGeneration: 2 },
      { lifecycleGeneration: 2 },
      { currentVersionId: "v2" },
      { ownerId: "different" },
    ] as const) {
      await db()
        .update(schema.artifacts)
        .set({
          state: "active",
          accessMode: "public",
          policyGeneration: 1,
          lifecycleGeneration: 1,
          currentVersionId: change().versionId,
          ownerId: owner,
          ...edit,
        })
        .where(eq(schema.artifacts.id, id));
      expect(await getGalleryEntry(db(), id, now)).toBeNull();
      expect(await openGalleryEntry(db(), id, now)).toBe(false);
    }
  });
});
