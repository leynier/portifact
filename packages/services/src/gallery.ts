import {
  type GalleryEntry,
  type GalleryPage,
  type GalleryQuery,
  type GalleryRequest,
  type GalleryStatus,
  isWorkspaceId,
} from "@portifact/contracts";
import { type RegionalDb, type Regions, schema } from "@portifact/db";
import {
  fail,
  GALLERY_LIMIT,
  GALLERY_PAGE_SIZE,
  galleryPolicyAllows,
  galleryRank,
  ok,
  policyOf,
  type Result,
} from "@portifact/domain";
import { and, desc, eq, gt, gte, inArray, isNull, or, type SQL, sql } from "drizzle-orm";
import { authorizeOn } from "./actors.ts";

const a = schema.artifacts;
const g = schema.galleryListings;

function publicNow(now: number) {
  return and(
    eq(a.state, "active"),
    eq(a.accessMode, "public"),
    or(isNull(a.expiresAt), gt(a.expiresAt, now)),
  );
}

function current(now: number) {
  return and(
    publicNow(now),
    eq(a.id, g.artifactId),
    eq(a.ownerId, g.ownerId),
    eq(a.currentVersionId, g.versionId),
    eq(a.lifecycleGeneration, g.lifecycleGeneration),
    eq(a.policyGeneration, g.policyGeneration),
  );
}

// Read current global policies after the regional query. Never return an account ID or a workspace slug.
async function visible(
  db: RegionalDb,
  now: number,
  condition: SQL | undefined,
  order: GalleryQuery["order"],
  limit: number,
  offset = 0,
): Promise<GalleryEntry[]> {
  const rows = await db
    .select({
      ownerId: g.ownerId,
      artifactId: g.artifactId,
      title: a.name,
      type: a.type,
      category: g.category,
      byline: g.byline,
      profileId: g.profileId,
      listedAt: g.listedAt,
      opens: g.opens,
    })
    .from(g)
    // A cross join keeps SQLite from starting at every active artifact of the platform: the
    // listings come first, in an index's order, and each one probes its artifact by ID.
    .crossJoin(a)
    .where(and(current(now), condition))
    .orderBy(...(order === "newest" ? [] : [desc(g.opens)]), desc(g.listedAt), desc(g.artifactId))
    .limit(limit)
    .offset(offset);
  const owners = [...new Set(rows.map((r) => r.ownerId).filter(isWorkspaceId))];
  const w = schema.workspaces;
  const allowed = new Set<string>();
  for (let i = 0; i < owners.length; i += 80) {
    const policies = await db.global
      .select({ id: w.id, policy: w.policy })
      .from(w)
      .where(inArray(w.id, owners.slice(i, i + 80)));
    for (const row of policies) if (galleryPolicyAllows(policyOf(row.policy))) allowed.add(row.id);
  }
  const items = rows.flatMap(({ ownerId, ...item }) =>
    !isWorkspaceId(ownerId) || allowed.has(ownerId) ? [item] : [],
  );
  // Policy changes may temporarily hide a whole page of regional candidates. Keep reading
  // until this page fills, within the directory's bounded 20-page scan per region.
  if (
    limit > 1 &&
    rows.length === limit &&
    items.length < limit &&
    offset + limit < 20 * GALLERY_PAGE_SIZE
  ) {
    const next = await visible(db, now, condition, order, limit, offset + limit);
    return items.concat(next).slice(0, limit);
  }
  return items;
}

export async function getGalleryEntry(db: RegionalDb, artifactId: string, now: number) {
  return (await visible(db, now, eq(g.artifactId, artifactId), "newest", 1))[0] ?? null;
}

export async function browseGallery(
  regions: Regions,
  query: GalleryQuery,
  now: number,
): Promise<GalleryPage> {
  const condition = and(
    query.category ? eq(g.category, query.category) : undefined,
    query.creator ? eq(g.profileId, query.creator) : undefined,
    query.order === "featured" ? gte(g.listedAt, now - 7 * 86400000) : undefined,
  );
  const end = query.page * GALLERY_PAGE_SIZE;
  const pages = await Promise.all(
    regions.all().map(({ db }) => visible(db, now, condition, query.order, end + 1)),
  );
  const items = pages.flat().sort((l, r) => galleryRank(query.order, l, r));
  return {
    items: items.slice(end - GALLERY_PAGE_SIZE, end),
    more: query.page < 20 && items.length > end,
  };
}

/** Counts gallery opens only. No visitor identifier, access-log data or paid analytics. */
export async function openGalleryEntry(db: RegionalDb, artifactId: string, now: number) {
  if (!(await getGalleryEntry(db, artifactId, now))) return false;
  const rows = await db
    .update(g)
    .set({ opens: sql`${g.opens}+1` })
    .where(and(eq(g.artifactId, artifactId), sql`exists(select 1 from ${a} where ${current(now)})`))
    .returning({ id: g.artifactId });
  return rows.length === 1;
}

/** Only a person with sharing rights can choose a public byline. Never infer it from their account. */
export async function manageGallery(
  db: RegionalDb,
  userId: string,
  artifactId: string,
  now: number,
  change?: GalleryRequest | null,
): Promise<Result<GalleryStatus>> {
  const missing = () => fail<never>("not_found", "Artifact not found.");
  const [row] = await db.select().from(a).where(eq(a.id, artifactId)).limit(1);
  if (!row || row.state === "deleted") return missing();
  const auth = await authorizeOn(db, userId, row, "access", missing);
  if (!auth.ok) return auth;
  if (auth.value.token) return fail("forbidden", "Only a person may list an artifact.");
  const canList =
    galleryPolicyAllows(auth.value.policy) &&
    row.state === "active" &&
    row.accessMode === "public" &&
    (row.expiresAt === null || row.expiresAt > now);
  if (change === null) {
    await db.delete(g).where(and(eq(g.artifactId, artifactId), eq(g.ownerId, row.ownerId)));
    return ok({ entry: null, canList });
  }
  if (!change) return ok({ entry: await getGalleryEntry(db, artifactId, now), canList });
  if (!canList)
    return fail(
      "forbidden",
      "Only active public artifacts without network restrictions can be listed.",
    );
  if (row.currentVersionId !== change.versionId)
    return fail("version_conflict", "Review the current version before listing.");
  // Reuse a profile only within one owner and one exact alias. Guard the quota and the consent
  // snapshot in the same write. Two first listings using the same alias cannot split the profile.
  const { ownerId } = row;
  const profileId = crypto.randomUUID();
  const match = and(
    eq(a.id, artifactId),
    eq(a.ownerId, ownerId),
    eq(a.currentVersionId, change.versionId),
    eq(a.policyGeneration, row.policyGeneration),
    eq(a.lifecycleGeneration, row.lifecycleGeneration),
    publicNow(now),
  );
  const changed = await db
    .insert(g)
    .select(
      sql`select ${a.id}, ${a.ownerId}, ${a.currentVersionId}, ${a.policyGeneration}, ${a.lifecycleGeneration}, ${change.category}, ${change.byline}, coalesce((select profile_id from gallery_listings where owner_id=${ownerId} and byline=${change.byline} limit 1),${profileId}), ${now}, 0 from ${a} where ${match} and (select count(*) from ${g} inner join ${a} on ${current(now)} where ${g.ownerId}=${ownerId} and ${g.artifactId}!=${artifactId})<${GALLERY_LIMIT}`,
    )
    .onConflictDoUpdate({
      target: g.artifactId,
      set: {
        ownerId: sql`excluded.owner_id`,
        versionId: sql`excluded.version_id`,
        policyGeneration: sql`excluded.policy_generation`,
        lifecycleGeneration: sql`excluded.lifecycle_generation`,
        category: sql`excluded.category`,
        byline: sql`excluded.byline`,
        profileId: sql`excluded.profile_id`,
        listedAt: sql`excluded.listed_at`,
        opens: 0,
      },
    })
    .returning({ id: g.artifactId });
  if (!changed.length)
    return fail("quota_exceeded", "The gallery limit is reached or the artifact changed.");
  return ok({ entry: await getGalleryEntry(db, artifactId, now), canList });
}
