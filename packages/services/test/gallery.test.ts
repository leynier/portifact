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
  it("lists no hidden or unlisted work under any order, category, creator or page", async () => {
    await add();
    await add("unlisted00");
    const { entry } = value(await manageGallery(db(), owner, id, now, change()));
    // Each one differs from the visible listing in a single condition.
    const hidden = {
      suspended0: { state: "suspended" },
      archived00: { state: "archived" },
      purging000: { state: "purging" },
      restricted: { accessMode: "restricted" },
      signedin00: { accessMode: "authenticated" },
      expired000: { expiresAt: now },
      newversion: { currentVersionId: "v2" },
      newpolicy0: { policyGeneration: 2 },
      restored00: { lifecycleGeneration: 2 },
      newowner00: { ownerId: "different" },
    } as const;
    for (const [i, [key, edit]] of Object.entries(hidden).entries()) {
      await add(key);
      value(await manageGallery(db(), owner, key, now + i + 1, change(key)));
      await db().update(schema.artifacts).set(edit).where(eq(schema.artifacts.id, key));
    }
    expect(await db().$count(schema.galleryListings)).toBe(Object.keys(hidden).length + 1);
    for (const order of ["newest", "popular", "featured"]) {
      for (const filter of [{}, { category: "design" }, { creator: entry?.profileId }]) {
        const query = { order, ...filter };
        expect(await list(query), JSON.stringify(query)).toEqual({ items: [entry], more: false });
        expect(await list({ ...query, page: 2 })).toEqual({ items: [], more: false });
      }
    }
  });
  it("reads the listings of a page, never the platform's other active artifacts", async () => {
    const listed = 40;
    const others = 400;
    const profile = "00000000-0000-4000-8000-00000000000";
    await env.DB.batch([
      env.DB.prepare(
        `with recursive s(i) as (select 1 union all select i + 1 from s where i < ${listed + others})
        insert into artifacts (id, owner_id, type, name, state, access_mode, current_version_id, created_at, updated_at)
        select printf('p%09d', i), 'owner' || (i % 7), 'site', 'Work', 'active', 'public', printf('v%09d', i), ${now}, ${now} from s`,
      ),
      env.DB.prepare(
        `insert into versions (id, artifact_id, number, author_id, state, entrypoint, published_bytes)
        select current_version_id, id, 1, owner_id, 'committed', 'index.html', 50 from artifacts`,
      ),
      env.DB.prepare(
        `insert into gallery_listings (artifact_id, owner_id, version_id, policy_generation, lifecycle_generation, category, byline, profile_id, listed_at, opens)
        select id, owner_id, current_version_id, 1, 1, 'design', owner_id, '${profile}' || substr(owner_id, 6), ${now} - rowid, rowid % 5 from artifacts order by id limit ${listed}`,
      ),
    ]);
    const statements: { query: string; params: unknown[] }[] = [];
    const recording = new Proxy(env.DB, {
      get(target, key) {
        if (key === "prepare") {
          return (query: string) => {
            const statement = target.prepare(query);
            return new Proxy(statement, {
              get(inner, property) {
                const member = Reflect.get(inner, property, inner);
                if (property === "bind") {
                  return (...params: unknown[]) => {
                    statements.push({ query, params });
                    return member.apply(inner, params);
                  };
                }
                return typeof member === "function" ? member.bind(inner) : member;
              },
            });
          };
        }
        const member = Reflect.get(target, key);
        return typeof member === "function" ? member.bind(target) : member;
      },
    });
    for (const [query, index, most] of [
      // A listing and its artifact for each of the page's 18 works and the one that says "more".
      [{}, "gallery_recent_idx", 2 * 19],
      [{ order: "popular" }, "gallery_popular_idx", 2 * 19],
      [{ page: 2 }, "gallery_recent_idx", 2 * 37],
      [{ order: "featured" }, "gallery_popular_idx", 2 * 19],
      [{ category: "design" }, "gallery_recent_idx", 2 * 19],
      [{ creator: `${profile}3` }, "gallery_profile_idx", 2 * 19],
    ] as const) {
      statements.length = 0;
      const page = await browseGallery(
        regionsFromEnv({ ...env, DB: recording }),
        GalleryQuery.parse(query),
        now,
      );
      expect(page.items.length).toBeGreaterThan(0);
      const [statement] = statements;
      if (!statement) throw new Error("no statement");
      const bound = (prefix = "") =>
        env.DB.prepare(prefix + statement.query).bind(...statement.params);
      const plan = (await bound("explain query plan ").all<{ detail: string }>()).results;
      const steps = plan.map((row) => row.detail);
      expect(steps[0], steps.join("; ")).toContain(`gallery_listings USING INDEX ${index}`);
      expect(steps[1]).toMatch(/^SEARCH artifacts USING INDEX sqlite_autoindex_artifacts_1/);
      expect((await bound().all()).meta.rows_read, JSON.stringify(query)).toBeLessThanOrEqual(most);
    }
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
