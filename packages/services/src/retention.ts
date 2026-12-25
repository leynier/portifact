// Which versions an artifact still retains, as SQL, from its owner's plan read now (premium plan
// P3; rules in packages/domain/src/versions.ts). Every reader of retention (the version list and
// manifest, downloads and reads, rollback, the artifact list's version count) and the pruning scan
// use this one condition, so a version is listed exactly until it is pruned. Counting an artifact's
// retained versions (`retainedVersionCountSql`) and choosing what the scan prunes
// (`previousPrunableChoiceSql`) have their own forms of it here, which property tests hold to the
// condition.
import { retentionCutoff, type VersionRetention } from "@portifact/domain";
import { type SQL, sql } from "drizzle-orm";

/**
 * Previous versions replaced after the row's version: those that count against the plan's number
 * of previous versions before it. Names its tables, so it holds in select fields too.
 */
const NEWER_PREVIOUS = sql`(select count(*) from "versions" as "newer" where "newer"."artifact_id" = "versions"."artifact_id" and "newer"."state" = 'committed' and "newer"."superseded_at" is not null and "newer"."number" > "versions"."number")`;

/**
 * True for a previous version (a committed `versions` row that was replaced) still inside the
 * owner's retention at `now`: replaced less than the plan's days ago and among its most recent
 * previous versions.
 */
export function previousRetainedSql(retention: VersionRetention, now: number): SQL {
  return sql`("versions"."state" = 'committed' and "versions"."superseded_at" > ${retentionCutoff(retention, now)} and ${NEWER_PREVIOUS} < ${retention.previousVersions})`;
}

/**
 * An open legal hold on the version's artifact: nothing of a held artifact is pruned
 * (docs/operations.md, "Legal holds"; a trigger backs it).
 */
const HELD = sql`exists (select 1 from "legal_holds" where "legal_holds"."artifact_id" = "versions"."artifact_id" and "legal_holds"."released_at" is null)`;

/**
 * The negation for the pruning scan: a replaced version the owner's plan no longer keeps, of an
 * artifact without a legal hold.
 */
export function previousPrunableSql(retention: VersionRetention, now: number): SQL {
  return sql`("versions"."state" = 'committed' and "versions"."superseded_at" is not null and ("versions"."superseded_at" <= ${retentionCutoff(retention, now)} or ${NEWER_PREVIOUS} >= ${retention.previousVersions}) and not ${HELD})`;
}

/**
 * True for exactly the versions `previousPrunableSql` is true for, for choosing them over whole
 * histories: the condition counts every newer version of each version, which is quadratic. Numbers
 * are unique in an artifact, so a version with `previousVersions` newer previous ones is at least
 * that far below the artifact's last number, one index entry that rules out nearly every retained
 * version; and the count stops once it reaches the plan's number. Each delete is still held to
 * `previousPrunableSql` itself.
 */
export function previousPrunableChoiceSql(retention: VersionRetention, now: number): SQL {
  const kept = retention.previousVersions;
  const last = sql`(select max("last"."number") from "versions" as "last" where "last"."artifact_id" = "versions"."artifact_id")`;
  const newer = sql`(select count(*) from (select 1 from "versions" as "newer" where "newer"."artifact_id" = "versions"."artifact_id" and "newer"."state" = 'committed' and "newer"."superseded_at" is not null and "newer"."number" > "versions"."number" limit ${kept}))`;
  return sql`("versions"."state" = 'committed' and "versions"."superseded_at" is not null and ("versions"."superseded_at" <= ${retentionCutoff(retention, now)} or ("versions"."number" <= ${last} - ${kept} and ${newer} >= ${kept})) and not ${HELD})`;
}

/** The artifact's current version (`current`, an ID or a column) or a retained previous one. */
export function retainedVersionSql(current: SQL, retention: VersionRetention, now: number): SQL {
  return sql`(("versions"."state" = 'committed' and "versions"."id" = ${current}) or ${previousRetainedSql(retention, now)})`;
}

/**
 * How many versions of an artifact `retainedVersionSql` is true for (`artifactId` and `current`
 * are columns of the outer row). The condition counts the newer versions of each version, which is
 * quadratic over a whole history; this reads the plan's number of newest previous versions once
 * and applies the cutoff to them, then adds the current version by its ID.
 */
export function retainedVersionCountSql(
  artifactId: SQL,
  current: SQL,
  retention: VersionRetention,
  now: number,
): SQL<number> {
  const previous = sql`select "previous"."id", "previous"."superseded_at" from "versions" as "previous" where "previous"."artifact_id" = ${artifactId} and "previous"."state" = 'committed' and "previous"."superseded_at" is not null order by "previous"."number" desc limit ${retention.previousVersions}`;
  return sql<number>`((select count(*) from (${previous}) as "newest" where "newest"."superseded_at" > ${retentionCutoff(retention, now)} and "newest"."id" is not ${current}) + (select count(*) from "versions" as "kept" where "kept"."id" = ${current} and "kept"."artifact_id" = ${artifactId} and "kept"."state" = 'committed'))`;
}
