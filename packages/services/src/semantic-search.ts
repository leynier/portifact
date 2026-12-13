// On-demand, bounded semantic ranking. No vector store or second copy of a customer's data.
import { DEFAULT_REGION, SEMANTIC_LIMITS, type SemanticPreference } from "@portifact/contracts";
import { hitRateLimit, type RegionalDb, schema } from "@portifact/db";
import {
  type Actor,
  authorize,
  fail,
  indexText,
  ok,
  type Result,
  semanticRanking,
  versionRetention,
} from "@portifact/domain";
import { and, desc, eq, getTableColumns, gt, inArray, isNull, ne, or } from "drizzle-orm";
import { actorOn } from "./actors.ts";
import { activityColumns, reachConditions, withActivity } from "./artifacts.ts";
import type { SearchPage } from "./content-search.ts";
import { ownerEntitlements } from "./plans.ts";

const consent = schema.semanticConsent;
const a = schema.artifacts;
const v = schema.versions;
const f = schema.versionFiles;
const o = schema.objects;

export type Embed = (texts: string[]) => Promise<number[][]>;

async function optedIn(db: RegionalDb, actor: Actor) {
  const [row] = await db.global
    .select({ owner: consent.ownerId })
    .from(consent)
    .where(eq(consent.ownerId, actor.ownerId));
  return !!row;
}

export async function semanticPreference(
  db: RegionalDb,
  actor: Actor,
  provider: boolean,
  change?: boolean,
): Promise<Result<SemanticPreference>> {
  const permission = authorize(actor, "search");
  if (!permission.ok) return permission;
  const available = actor.region === DEFAULT_REGION && provider;
  const canManage = actor.role === "admin" && !actor.token;
  if (change !== undefined) {
    if (!canManage)
      return fail("forbidden", "Only the owner or a workspace admin can change semantic search.");
    if (change) {
      if (!available)
        return fail("capacity_unavailable", "Semantic search is unavailable in this region.");
      const own = actor.userId === actor.ownerId;
      await db.global
        .insert(consent)
        .values({
          ownerId: actor.ownerId,
          personalId: own ? actor.userId : null,
          workspaceId: own ? null : actor.ownerId,
        })
        .onConflictDoNothing();
    } else await db.global.delete(consent).where(eq(consent.ownerId, actor.ownerId));
  }
  return ok({ available, canManage, enabled: await optedIn(db, actor) });
}

type Target =
  | { mode: "semantic" | "hybrid"; query: string }
  | { mode: "related"; artifactId: string };
type Request = {
  actor: Actor;
  now: number;
  limit: number;
  cursor?: string | undefined;
  target: Target;
};

function reachable(actor: Actor, now: number) {
  return and(
    eq(a.ownerId, actor.ownerId),
    eq(a.state, "active"),
    or(isNull(a.expiresAt), gt(a.expiresAt, now)),
    reachConditions(actor),
  );
}

function entries(
  db: RegionalDb,
  { actor, now }: Request,
  source: string | undefined,
  onlySource: boolean,
) {
  return db
    .select({
      id: a.id,
      name: a.name,
      type: a.type,
      version: v.id,
      path: f.path,
      key: o.r2Key,
      bytes: f.size,
    })
    .from(a)
    .innerJoin(v, eq(v.id, a.currentVersionId))
    .innerJoin(
      f,
      and(
        eq(f.versionId, v.id),
        eq(f.ownerId, a.ownerId),
        eq(f.kind, "published"),
        eq(f.path, v.entrypoint),
      ),
    )
    .innerJoin(o, and(eq(o.ownerId, f.ownerId), eq(o.sha256, f.sha256)))
    .where(
      and(
        reachable(actor, now),
        source ? (onlySource ? eq(a.id, source) : ne(a.id, source)) : undefined,
      ),
    )
    .orderBy(desc(a.updatedAt), desc(a.id))
    .limit(onlySource ? 1 : SEMANTIC_LIMITS.candidates - (source ? 1 : 0));
}

type Entry = Awaited<ReturnType<typeof entries>>[number];

async function sample(bucket: R2Bucket, row: Entry) {
  const length = Math.min(row.bytes, SEMANTIC_LIMITS.entryBytes);
  const object = await bucket.get(row.key, length ? { range: { offset: 0, length } } : {});
  if (!object) return null;
  const raw = new TextDecoder().decode(await object.arrayBuffer());
  const { text, cut } = indexText(raw, row.type === "site", SEMANTIC_LIMITS.excerptBytes);
  return { ...row, text, partial: cut || row.bytes > length || row.type === "site" };
}

export async function semanticSearch(
  db: RegionalDb,
  bucket: R2Bucket,
  embed: Embed | undefined,
  input: Request,
): Promise<Result<SearchPage>> {
  const { actor, target, limit, now } = input;
  const preference = await semanticPreference(db, actor, !!embed);
  if (!preference.ok) return preference;
  if (!preference.value.enabled)
    return fail("forbidden", "The owner must first enable semantic search in the dashboard.");
  if (!embed || !preference.value.available)
    return fail("capacity_unavailable", "Semantic search is unavailable in this region.");
  const offset = input.cursor === undefined ? 0 : Number(input.cursor);
  if (
    input.cursor !== undefined &&
    (!Number.isInteger(offset) ||
      offset < 1 ||
      offset >= SEMANTIC_LIMITS.candidates ||
      String(offset) !== input.cursor)
  )
    return fail("invalid_input", "Invalid cursor.");
  const limits = [
    [`semantic-user:${actor.userId}`, 60000, SEMANTIC_LIMITS.actorPerMinute],
    [`semantic-owner:${actor.ownerId}`, 86400000, SEMANTIC_LIMITS.ownerPerDay],
  ] as const;
  for (const [key, window, max] of limits) {
    const hit = await hitRateLimit(db.global.$client, key, window, now);
    if (hit.count > max)
      return fail("rate_limited", "Semantic search quota reached. Try again later.");
  }
  const source = target.mode === "related" ? target.artifactId : undefined;
  const [origin] = source ? await entries(db, input, source, true) : [];
  if (source && !origin) return fail("not_found", "Artifact not found.");
  const rows = await entries(db, input, source, false);
  const samples: NonNullable<Awaited<ReturnType<typeof sample>>>[] = [];
  // Limit concurrent R2 reads even when every artifact is a cache miss.
  for (let i = 0; i < rows.length; i += 5) {
    for (const row of await Promise.all(rows.slice(i, i + 5).map((item) => sample(bucket, item))))
      if (row) samples.push(row);
  }
  const original = origin ? await sample(bucket, origin) : null;
  if (target.mode === "related" && !original) return fail("not_found", "Artifact not found.");
  if (!samples.length) return ok({ items: [], nextCursor: null });
  const passage = (sample: { name: string; text: string }) => `${sample.name}\n${sample.text}`;
  const texts = [
    original ? passage(original) : target.mode === "related" ? "" : target.query,
    ...samples.map(passage),
  ];
  // Check consent and every current version again after asynchronous object reads and inference.
  const observed = origin ? [origin, ...samples] : samples;
  async function current() {
    if (!(await optedIn(db, actor))) return false;
    const scope = await actorOn(db.global, actor.userId, actor.ownerId);
    if (
      !scope.ok ||
      !scope.value ||
      scope.value.region !== DEFAULT_REGION ||
      !authorize(scope.value, "search").ok
    )
      return false;
    if (scope.value.token && !scope.value.token.scopes.includes("artifacts:read")) return false;
    const visible = await db
      .select({ id: a.id, version: a.currentVersionId, name: a.name })
      .from(a)
      .where(
        and(
          reachable(scope.value, now),
          inArray(
            a.id,
            observed.map((row) => row.id),
          ),
        ),
      );
    return observed.every((row) =>
      visible.some(
        (other) => row.id === other.id && row.version === other.version && row.name === other.name,
      ),
    );
  }
  if (!(await current())) return fail("forbidden", "Search access changed. Try again.");
  let ranked: number[];
  try {
    ranked = semanticRanking(texts, await embed(texts), target.mode === "hybrid");
  } catch {
    return fail("capacity_unavailable", "Semantic search is temporarily unavailable.");
  }
  if (!(await current())) return fail("forbidden", "Search access changed. Try again.");
  const selected = ranked.slice(offset, offset + limit).flatMap((index) => samples[index] ?? []);
  if (!selected.length) return ok({ items: [], nextCursor: null });
  const owner = await ownerEntitlements(db.global, actor.ownerId, now);
  const items = await withActivity(
    db,
    await db
      .select({ ...getTableColumns(a), ...activityColumns(versionRetention(owner.limits), now) })
      .from(a)
      .where(
        and(
          reachable(actor, now),
          inArray(
            a.id,
            selected.map((row) => row.id),
          ),
        ),
      ),
  );
  return ok({
    items: selected.flatMap((hit) => {
      const artifact = items.find(
        (item) => item.id === hit.id && item.currentVersionId === hit.version,
      );
      return artifact
        ? [
            {
              artifact,
              path: hit.path,
              partial: hit.partial,
              snippet: { text: hit.text.slice(0, 220), highlights: [] },
            },
          ]
        : [];
    }),
    nextCursor: !source && ranked.length > offset + limit ? String(offset + limit) : null,
  });
}
