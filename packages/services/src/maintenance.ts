// Maintenance jobs (plan section 10). Each job takes a small batch, is idempotent and safe to
// run concurrently: state changes are conditional on the lifecycle generation, and storage is
// released only by the statement that actually deletes the object rows.

import {
  DEFAULT_REGION,
  DELETE_OBJECTS_KEYS_MAX,
  LIMITS,
  type WorkspacePolicy,
} from "@portifact/contracts";
import {
  bothSides,
  type Db,
  type GlobalDb,
  type Region,
  type RegionalDb,
  schema,
} from "@portifact/db";
import {
  CodedError,
  type Entitlements,
  entitlements,
  errorLabel,
  FREE_LIMIT_COLUMNS,
  logEvent,
  maxLifeOf,
  purgeDate,
  type VersionRetention,
  versionRetention,
} from "@portifact/domain";
import { SECURE_RENDERER_VERSION } from "@portifact/render";
import { and, asc, eq, gt, inArray, lte, notExists, or, type SQL, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { eraseAccessEventsJob } from "./access-log.ts";
import { processAccountDeletions } from "./account-data.ts";
import { pruneAdminEvents } from "./admin.ts";
import { recheckApprovalReviewers } from "./approval-reviews.ts";
import { dataEraseJob, pruneJournalCursors, pruneJournalEntries } from "./artifact-data.ts";
import { pruneAttachmentUploads } from "./attachments.ts";
import { auditEvent, pruneAuditEvents } from "./audit.ts";
import { pruneAuthRecords } from "./auth-records.ts";
import { scheduleCommentNotices } from "./comment-notices.ts";
import { enforceCommentRetention } from "./comment-retention.ts";
import { dropLapsedSearchIndexes, scheduleSearchIndexing } from "./content-search.ts";
import { domainDbsOf, releaseArtifactDomains } from "./custom-domains.ts";
import { endSignedOutDataGrants, pruneDataGrants } from "./data-grants.ts";
import { pruneDataRightsRequests } from "./data-rights.ts";
import { putRenderings, renderDocument, renderingRows, renderingStatements } from "./documents.ts";
import { pruneEmailCounters, pruneEmailSuppressions } from "./email.ts";
import { scheduleExpiryNotices } from "./expiry-notices.ts";
import { pruneFederatedCredentials, pruneUsedGitHubTokens } from "./github-trust.ts";
import {
  markArtifactGone,
  pruneGoneHistory,
  pruneStaleFindings,
  pruneUploadHistory,
} from "./history-retention.ts";
import { pruneOperations } from "./idempotency.ts";
import { prunePendingConnections } from "./integrations.ts";
import { pruneExpiredInvitations } from "./invitations.ts";
import { releaseDueHolds } from "./legal-holds.ts";
import {
  cursorFor,
  cursorRead,
  resumeAt,
  type ScanCaps,
  savedCursorSql,
} from "./maintenance-cursors.ts";
import { giveBackTarget } from "./max-life.ts";
import { objectKey } from "./objects.ts";
import { closeJobs, OUTBOX_INLINE_GRACE_MS, purgeJobs } from "./outbox.ts";
import { scheduleGraceNoticesOrHold } from "./plan-grace-notices.ts";
import {
  alignPlanLimits,
  maintainPlanGraces,
  ownerEntitlements,
  redateDatedPlans,
  unpinLapsedPlans,
} from "./plans.ts";
import { closeUploadSession } from "./publish.ts";
import { pruneReadSessions } from "./read-access.ts";
import { previousPrunableChoiceSql, previousPrunableSql } from "./retention.ts";
import { pruneReviewSessions } from "./review-access.ts";
import { runScans } from "./scan-runner.ts";
import { pruneDirectoryUsers } from "./scim.ts";
import { chunked, jsonValues, ownerOfRegion } from "./shapes.ts";
import { pruneShareLinks } from "./share-links.ts";
import { syncSsoRequirementStates } from "./sso-required.ts";
import {
  expireAcceptAttempts,
  pruneDraftsWithoutRole,
  pruneSuggestionRecords,
} from "./suggestion-maintenance.ts";
import { PREVIEW_PRUNE, prunePreviewCodes } from "./suggestion-previews.ts";
import { requeueThreadIssues } from "./thread-issues.ts";
import { pruneTrafficCounters } from "./traffic.ts";
import { maintainWebhooks } from "./webhooks.ts";
import { pruneArtifactGroups, pruneGroupTombstones } from "./workspace-groups.ts";
import { enforceWorkspacePolicies, ownerEntitlementsAndPolicy } from "./workspace-policies.ts";
import { type DeletionRegions, processWorkspaceDeletions, singleRegion } from "./workspaces.ts";

const DEFAULT_BATCH = 50;
/** In the statement's text: D1 binds numbers as reals, and the division must be an integer's. */
export const KEYS_PER_JOB = sql.raw(String(DELETE_OBJECTS_KEYS_MAX));

export interface JobResult {
  processed: number;
}

/**
 * Archives active artifacts whose 30 days are over. Delivery already treats them as archived.
 * Pinned artifacts have no expiry, so they are never due. Each archive is kept for the months of
 * its owner's plan at this moment.
 */
export async function archiveExpired(
  db: RegionalDb,
  now: number,
  limit = DEFAULT_BATCH,
): Promise<JobResult> {
  const due = await db
    .select({
      id: schema.artifacts.id,
      ownerId: schema.artifacts.ownerId,
      generation: schema.artifacts.lifecycleGeneration,
      expiresAt: schema.artifacts.expiresAt,
      capped: schema.artifacts.uncappedExpiresAt,
    })
    .from(schema.artifacts)
    .where(and(eq(schema.artifacts.state, "active"), lte(schema.artifacts.expiresAt, now)))
    .limit(limit);

  let processed = 0;
  const owners = new Map<string, { owner: Entitlements; policy: WorkspacePolicy | undefined }>();
  for (const artifact of due) {
    // The archive starts at the expiry, not when this job happens to run.
    const archivedAt = artifact.expiresAt ?? now;
    let found = owners.get(artifact.ownerId);
    if (!found) {
      // The plan and, for a workspace, its policy in one round trip, as the plan alone was.
      found = await ownerEntitlementsAndPolicy(db.global, artifact.ownerId, now);
      owners.set(artifact.ownerId, found);
    }
    const { owner, policy } = found;
    const still = and(
      eq(schema.artifacts.id, artifact.id),
      eq(schema.artifacts.state, "active"),
      eq(schema.artifacts.lifecycleGeneration, artifact.generation),
      lte(schema.artifacts.expiresAt, now),
    );
    const archive = db
      .update(schema.artifacts)
      .set({
        state: "archived",
        archivedAt,
        purgeAt: purgeDate(new Date(archivedAt), owner.limits.archiveMonths).getTime(),
        lifecycleGeneration: artifact.generation + 1,
        updatedAt: now,
      })
      .where(still)
      .returning({ id: schema.artifacts.id });
    let archived: { id: string }[];
    if (artifact.capped === null) {
      archived = await archive;
    } else {
      // A cap no current rule asks for (decision 0023: the maximum was removed or lengthened while
      // the artifact was out of the policy's reach) is given back first, in the same batch: it
      // moves the generation, so the archive and its event below then match nothing. An artifact
      // still capped by its workspace's current maximum is archived with the trail of a manual
      // archive (`artifact.archived` by the system, naming the policy); never a policy the owner
      // does not have.
      const target = giveBackTarget(policy, now);
      const credited = maxLifeOf(policy) !== null;
      const [back, ...rest] = (await db.batch([
        db
          .update(schema.artifacts)
          .set({
            expiresAt: sql`max(${schema.artifacts.expiresAt}, ${target})`,
            uncappedExpiresAt: sql`case when ${target} >= ${schema.artifacts.uncappedExpiresAt} then null else ${schema.artifacts.uncappedExpiresAt} end`,
            lifecycleGeneration: artifact.generation + 1,
            updatedAt: now,
          })
          .where(
            and(
              still,
              sql`${schema.artifacts.uncappedExpiresAt} is not null and ${schema.artifacts.pinned} = 0 and ${target} > ${now}`,
            ),
          )
          .returning({ id: schema.artifacts.id }),
        ...(credited
          ? [
              auditEvent(
                db,
                {
                  ownerId: artifact.ownerId,
                  kind: "artifact.archived",
                  actor: { type: "system" },
                  targetId: artifact.id,
                  artifactId: artifact.id,
                  detail: { policy: "artifactMaxDays" },
                  now,
                },
                sql`exists (select 1 from ${schema.artifacts} where ${still} and ${schema.artifacts.uncappedExpiresAt} is not null)`,
              ),
            ]
          : []),
        archive,
      ])) as unknown as [{ id: string }[], ...unknown[]];
      if (back.length > 0) continue;
      archived = rest.at(-1) as { id: string }[];
    }
    if (archived.length === 0) continue;
    processed += 1;
    await db.insert(schema.lifecycleEvents).values({
      artifactId: artifact.id,
      actorId: null,
      channel: "system",
      event: "archived",
      at: now,
    });
  }
  return { processed };
}

/** Releases uploads that were never committed within their 24 hours. */
export async function expireUploads(
  db: Db,
  now: number,
  limit = DEFAULT_BATCH,
): Promise<JobResult> {
  const stale = await db
    .select({ id: schema.uploadSessions.id, ownerId: schema.uploadSessions.ownerId })
    .from(schema.uploadSessions)
    .where(
      and(
        inArray(schema.uploadSessions.state, ["uploading", "ready"]),
        lte(schema.uploadSessions.expiresAt, now),
      ),
    )
    .limit(limit);
  for (const session of stale) {
    await closeUploadSession(
      db,
      { ownerId: session.ownerId, sessionId: session.id, now },
      "expired",
    );
  }
  return { processed: stale.length };
}

/**
 * How much of the plans the pruning reads per run (decision 0005, "Second delivery"): at most
 * `maxPages` pages of `pageSize` plan rows (with one database, one regional read per row), then
 * it resumes from `maintenance_cursors` on the next run, wrapping around at the end.
 */
export const PRUNE_PLAN_CAPS: ScanCaps = { pageSize: 50, maxPages: 1 };
/** With a separate regional database, the free owners' candidate versions read per run. */
export const PRUNE_FREE_CAPS: ScanCaps = { pageSize: 200, maxPages: 1 };

/**
 * A version whose upload was closed without a commit. Read from the closed uploads, which their
 * index by state finds and which go after 30 days (`pruneUploadHistory`), so an idle run never
 * reads every version: `+state` keeps the planner from starting at `versions`.
 */
const ABANDONED_UPLOAD = sql`+${schema.versions.state} = 'uploading' and ${schema.versions.id} in (select ${schema.uploadSessions.versionId} from ${schema.uploadSessions} where ${schema.uploadSessions.state} in ('failed', 'aborted', 'expired'))`;

/**
 * True for a version its own artifact points at. Part of every delete of the prune, so the current
 * version is never deleted, even if it changed after the choice.
 */
const CURRENT_IN_ITS_ARTIFACT = sql`exists (select 1 from "artifacts" as "own" where "own"."id" = "versions"."artifact_id" and "own"."current_version_id" = "versions"."id")`;

/**
 * The versions of `ids` that any artifact points at, its own or, by mistake, another one. No index
 * finds an artifact by its current version, so the whole table is read once for the run instead of
 * once per delete. Every write that switches an artifact's version takes one of its own
 * (`commitPublish`, `rollbackArtifact`), so only a mistake from before the run needs this, and
 * `CURRENT_IN_ITS_ARTIFACT` holds the rest at the delete itself.
 */
async function currentSomewhere(db: Db, ids: string[]): Promise<Set<string | null>> {
  if (ids.length === 0) return new Set();
  const a = schema.artifacts;
  const rows = await db
    .select({ id: a.currentVersionId })
    .from(a)
    .where(sql`${a.currentVersionId} in ${jsonValues(ids)}`);
  return new Set(rows.map((row) => row.id));
}

/**
 * Deletes versions nobody can reach any more: previous versions their owner's plan no longer
 * keeps (past its days, or older than its number of previous versions), read at `now`, and
 * versions whose upload was abandoned. Then releases the objects only they referenced. Owners
 * without a plan row are pruned with the free plan's values in one query; each owner with a row
 * gets its own, and each delete is conditioned on the plan row it was decided from, so a grant
 * that lands meanwhile is never pruned with stale values. At most `limit` versions per run, and
 * at most `caps` of the plans read, resumed on the next run.
 */
export async function pruneVersions(
  db: RegionalDb,
  bucket: R2Bucket,
  now: number,
  limit = DEFAULT_BATCH,
  /** The region `db` is, for a separate regional database: which plan owners live there. */
  region: Region = DEFAULT_REGION,
  caps: { plans?: ScanCaps; free?: ScanCaps } = {},
): Promise<JobResult> {
  const plans = caps.plans ?? PRUNE_PLAN_CAPS;
  const both = bothSides(db);
  if (both) return pruneOneDatabase(db, both, bucket, now, limit, region, plans);
  return pruneSeparateRegion(db, bucket, now, limit, region, plans, caps.free ?? PRUNE_FREE_CAPS);
}

const planColumns = {
  ownerId: schema.ownerPlans.ownerId,
  plan: schema.ownerPlans.plan,
  seats: schema.ownerPlans.seats,
  validUntil: schema.ownerPlans.validUntil,
  overrides: schema.ownerPlans.overrides,
  grace: schema.ownerPlans.grace,
  updatedAt: schema.ownerPlans.updatedAt,
};

async function pruneOneDatabase(
  db: RegionalDb,
  w: Db,
  bucket: R2Bucket,
  now: number,
  limit: number,
  region: Region,
  caps: ScanCaps,
): Promise<JobResult> {
  const v = schema.versions;
  const a = schema.artifacts;
  const p = schema.ownerPlans;
  const victims: { id: string; guard: SQL }[] = (
    await w.select({ id: v.id }).from(v).where(ABANDONED_UPLOAD).limit(limit)
  ).map(({ id }) => ({ id, guard: sql`1` }));

  const free = versionRetention(entitlements(null, now).limits);
  const noPlan = (ownerId: SQL) =>
    sql`not exists (select 1 from ${p} where ${p.ownerId} = ${ownerId})`;
  if (victims.length < limit) {
    const rows = await w
      .select({ id: v.id, ownerId: a.ownerId })
      .from(v)
      .innerJoin(a, eq(a.id, v.artifactId))
      .where(and(previousPrunableChoiceSql(free, now), noPlan(sql`${a.ownerId}`)))
      .limit(limit - victims.length);
    for (const row of rows) {
      victims.push({
        id: row.id,
        guard: sql`${previousPrunableSql(free, now)} and ${noPlan(sql`${row.ownerId}`)}`,
      });
    }
  }

  // The plans, a page at a time from where the last run stopped; the saved cursor is read in the
  // batch of the first page, so a pass that fits in one run costs what it always did.
  const name = `prune_versions:${region}`;
  const page = (after: SQL) =>
    w.select(planColumns).from(p).where(after).orderBy(asc(p.ownerId)).limit(caps.pageSize);
  let started = "";
  let cursor: string | null = null;
  let resume: string | null = null;
  let ended = false;
  let examined = 0;
  const maxPlans = caps.pageSize * caps.maxPages;
  while (victims.length < limit && examined < maxPlans) {
    let plans: Awaited<ReturnType<typeof page>>;
    if (cursor === null) {
      const [saved, first] = await w.batch([
        cursorRead(w, name),
        page(sql`${p.ownerId} > ${savedCursorSql(name)}`),
      ]);
      started = saved[0]?.cursor ?? "";
      resume = started;
      plans = first;
    } else {
      plans = await page(gt(p.ownerId, cursor));
    }
    if (plans.length === 0) {
      ended = true;
      break;
    }
    cursor = (plans.at(-1) as (typeof plans)[number]).ownerId;
    for (const plan of plans) {
      if (victims.length >= limit || examined >= maxPlans) break;
      examined += 1;
      const retention = versionRetention(entitlements(plan, now).limits);
      const prunable = previousPrunableSql(retention, now);
      const wanted = limit - victims.length;
      const rows = await w
        .select({ id: v.id })
        .from(v)
        .innerJoin(a, eq(a.id, v.artifactId))
        .where(and(eq(a.ownerId, plan.ownerId), previousPrunableChoiceSql(retention, now)))
        .limit(wanted);
      const samePlan = sql`exists (select 1 from ${p} where ${p.ownerId} = ${plan.ownerId} and ${p.updatedAt} = ${plan.updatedAt})`;
      for (const row of rows) victims.push({ id: row.id, guard: sql`${prunable} and ${samePlan}` });
      // An owner whose versions filled the run is read again next time.
      if (rows.length < wanted) resume = plan.ownerId;
    }
  }
  if (cursor !== null) await resumeAt(w, name, started, ended ? null : resume, now);

  const pointedAt = await currentSomewhere(
    w,
    victims.map((version) => version.id),
  );
  let processed = 0;
  for (const version of victims) {
    const owners = await w
      .select({ ownerId: schema.versionFiles.ownerId, sha256: schema.versionFiles.sha256 })
      .from(schema.versionFiles)
      .where(eq(schema.versionFiles.versionId, version.id));
    const deleted = await w
      .delete(v)
      .where(
        and(
          eq(v.id, version.id),
          version.guard,
          sql`not ${CURRENT_IN_ITS_ARTIFACT}`,
          pointedAt.has(version.id) ? sql`0` : undefined,
        ),
      )
      .returning({ id: v.id });
    if (deleted.length === 0) continue;
    processed += 1;
    await releaseOrphans(db, bucket, owners, now);
  }
  return { processed };
}

/** A version chosen for pruning, with the retention it was chosen under. */
interface Victim {
  id: string;
  /** Null for an abandoned upload, which no plan keeps. */
  ownerId: string | null;
  retention: string | null;
  guard: SQL;
}

type PlanRow = {
  ownerId: string;
  plan: string;
  seats: number;
  validUntil: number | null;
  overrides: unknown;
  updatedAt: number;
};

/** The retention an owner's plan row gives at `now` (none, expired or unknown: the free one). */
function retentionOf(plan: PlanRow | null | undefined, now: number): VersionRetention {
  return versionRetention(entitlements(plan ?? null, now).limits);
}

/**
 * Version pruning in a region with its own database (decision 0005). Every owner is pruned by
 * exactly one of two branches, by the retention its plan row gives at `now`:
 *
 * - the free retention (no plan row, an expired or an unknown plan): candidate versions are read
 *   in version order from a cursor, with their owners' plan rows read from the global database,
 *   and the ones whose owner has a better retention are left to the second branch;
 * - any other retention: the region's plans are paged from the global database from their own
 *   cursor and grouped by retention, one regional query per group.
 *
 * Both cursors live in the region's `maintenance_cursors` and wrap around, so versions that are
 * skipped never hold back the rest. A delete cannot be conditioned on the global plan row, so the
 * owner's plan is read again right before each delete and the version is kept when the
 * retention it gives changed: a grant that lands in the one round trip between that read and the
 * delete is the window.
 */
async function pruneSeparateRegion(
  db: RegionalDb,
  bucket: R2Bucket,
  now: number,
  limit: number,
  region: Region,
  planCaps: ScanCaps,
  freeCaps: ScanCaps,
): Promise<JobResult> {
  const v = schema.versions;
  const a = schema.artifacts;
  const p = schema.ownerPlans;
  const victims = new Map<string, Victim>();
  for (const { id } of await db.select({ id: v.id }).from(v).where(ABANDONED_UPLOAD).limit(limit)) {
    victims.set(id, { id, ownerId: null, retention: null, guard: sql`1` });
  }

  const freeRetention = retentionOf(null, now);
  const freeKey = JSON.stringify(freeRetention);
  const free = previousPrunableSql(freeRetention, now);
  if (victims.size < limit) {
    const name = `prune_versions_free:${region}`;
    const started = await cursorFor(db, name);
    let cursor = started;
    let ended = false;
    for (let pages = 0; pages < freeCaps.maxPages && victims.size < limit; pages += 1) {
      const rows = await db
        .select({ id: v.id, ownerId: a.ownerId })
        .from(v)
        .innerJoin(a, eq(a.id, v.artifactId))
        .where(and(previousPrunableChoiceSql(freeRetention, now), gt(v.id, cursor)))
        .orderBy(asc(v.id))
        .limit(freeCaps.pageSize);
      const plans = await plansOf(db.global, [...new Set(rows.map((row) => row.ownerId))]);
      let examined = 0;
      for (const row of rows) {
        if (victims.size >= limit) break;
        examined += 1;
        cursor = row.id;
        if (JSON.stringify(retentionOf(plans.get(row.ownerId), now)) !== freeKey) continue;
        if (victims.has(row.id)) continue;
        victims.set(row.id, { id: row.id, ownerId: row.ownerId, retention: freeKey, guard: free });
      }
      if (rows.length < freeCaps.pageSize && examined === rows.length) {
        ended = true;
        break;
      }
    }
    await resumeAt(db, name, started, ended ? null : cursor, now);
  }

  if (victims.size < limit) {
    const name = `prune_versions_plans:${region}`;
    const started = await cursorFor(db, name);
    let cursor = started;
    let resume = started;
    let ended = false;
    for (let pages = 0; pages < planCaps.maxPages && victims.size < limit; pages += 1) {
      const page = await db.global
        .select(planColumns)
        .from(p)
        .where(and(gt(p.ownerId, cursor), ownerOfRegion(p.ownerId, region)))
        .orderBy(asc(p.ownerId))
        .limit(planCaps.pageSize);
      if (page.length === 0) {
        ended = true;
        break;
      }
      const groups = new Map<string, { retention: VersionRetention; owners: string[] }>();
      for (const plan of page) {
        const retention = retentionOf(plan, now);
        const key = JSON.stringify(retention);
        // Owners with the free retention are the first branch's.
        if (key === freeKey) continue;
        const group = groups.get(key) ?? { retention, owners: [] };
        group.owners.push(plan.ownerId);
        groups.set(key, group);
      }
      let filled = false;
      for (const [key, group] of groups) {
        if (victims.size >= limit) break;
        const prunable = previousPrunableSql(group.retention, now);
        const wanted = limit - victims.size;
        const rows = await db
          .select({ id: v.id, ownerId: a.ownerId })
          .from(v)
          .innerJoin(a, eq(a.id, v.artifactId))
          .where(
            and(
              previousPrunableChoiceSql(group.retention, now),
              sql`${a.ownerId} in ${jsonValues(group.owners)}`,
            ),
          )
          .orderBy(asc(v.id))
          .limit(wanted);
        for (const row of rows) {
          if (victims.has(row.id)) continue;
          victims.set(row.id, {
            id: row.id,
            ownerId: row.ownerId,
            retention: key,
            guard: prunable,
          });
        }
        if (rows.length >= wanted) filled = true;
      }
      cursor = (page.at(-1) as (typeof page)[number]).ownerId;
      // A page whose versions filled the run is read again next time.
      if (filled) break;
      resume = cursor;
      if (page.length < planCaps.pageSize) {
        ended = true;
        break;
      }
    }
    await resumeAt(db, name, started, ended ? null : resume, now);
  }

  const pointedAt = await currentSomewhere(db, [...victims.keys()]);
  let processed = 0;
  for (const version of victims.values()) {
    if (version.ownerId !== null) {
      const [current] = await db.global
        .select(planColumns)
        .from(p)
        .where(eq(p.ownerId, version.ownerId))
        .limit(1);
      if (JSON.stringify(retentionOf(current, now)) !== version.retention) continue;
    }
    const owners = await db
      .select({ ownerId: schema.versionFiles.ownerId, sha256: schema.versionFiles.sha256 })
      .from(schema.versionFiles)
      .where(eq(schema.versionFiles.versionId, version.id));
    const deleted = await db
      .delete(v)
      .where(
        and(
          eq(v.id, version.id),
          version.guard,
          sql`not ${CURRENT_IN_ITS_ARTIFACT}`,
          pointedAt.has(version.id) ? sql`0` : undefined,
        ),
      )
      .returning({ id: v.id });
    if (deleted.length === 0) continue;
    processed += 1;
    await releaseOrphans(db, bucket, owners, now);
  }
  return { processed };
}

/** The plan rows of `owners`, read from the global database in one statement. */
async function plansOf(global: GlobalDb, owners: string[]): Promise<Map<string, PlanRow>> {
  if (owners.length === 0) return new Map();
  const p = schema.ownerPlans;
  const rows = await global
    .select(planColumns)
    .from(p)
    .where(sql`${p.ownerId} in ${jsonValues(owners)}`);
  return new Map(rows.map((row) => [row.ownerId, row]));
}

/**
 * Permanently deletes artifacts six months after archiving: claims them as `purging` (so a
 * restore can no longer happen), removes versions, readers and orphaned objects, and leaves a
 * tombstone so the ID is never reused. Resumes artifacts left in `purging` by a failed run.
 */
export async function purgeArchived(
  db: RegionalDb,
  bucket: R2Bucket,
  now: number,
  limit = DEFAULT_BATCH,
): Promise<JobResult> {
  const due = await db
    .select({
      id: schema.artifacts.id,
      state: schema.artifacts.state,
      generation: schema.artifacts.lifecycleGeneration,
    })
    .from(schema.artifacts)
    .where(
      or(
        and(eq(schema.artifacts.state, "archived"), lte(schema.artifacts.purgeAt, now)),
        eq(schema.artifacts.state, "purging"),
      ),
    )
    .limit(limit);

  let processed = 0;
  for (const artifact of due) {
    if (artifact.state === "archived") {
      const a = schema.artifacts;
      const stillDue = and(
        eq(a.id, artifact.id),
        eq(a.state, "archived"),
        eq(a.lifecycleGeneration, artifact.generation),
        lte(a.purgeAt, now),
      ) as SQL;
      // The job is written with the claim, conditioned on the same old state, so a crash after
      // the claim leaves the purge to the queue; the claim goes last.
      const [, claimed] = await db.batch([
        purgeJobs(db, stillDue, now, now + OUTBOX_INLINE_GRACE_MS),
        db
          .update(a)
          .set({ state: "purging", lifecycleGeneration: artifact.generation + 1, updatedAt: now })
          .where(stillDue)
          .returning({ id: a.id }),
      ]);
      if (claimed.length === 0) continue;
    }
    await deleteArtifactData(db, bucket, artifact.id, now);
    processed += 1;
  }
  return { processed };
}

export async function deleteArtifactData(
  db: RegionalDb,
  bucket: R2Bucket,
  artifactId: string,
  now: number,
) {
  // Its custom domains are global: detached first, so the name stops serving and Cloudflare's
  // hostname is deleted by its own job whatever happens to this batch.
  await releaseArtifactDomains(domainDbsOf(db), artifactId, "purged", now);
  const files = await db
    .select({ ownerId: schema.versionFiles.ownerId, sha256: schema.versionFiles.sha256 })
    .from(schema.versionFiles)
    .innerJoin(schema.versions, eq(schema.versions.id, schema.versionFiles.versionId))
    .where(eq(schema.versions.artifactId, artifactId));
  // The tombstone is global and the artifact regional (decision 0005): written first, so a
  // `purging` artifact never comes back; a crash before the batch below is finished by the next
  // run of the job, which finds the tombstone already there.
  await db.global
    .insert(schema.tombstones)
    .values({ kind: "artifact", id: artifactId, deletedAt: now })
    .onConflictDoNothing();
  await db.batch([
    db.insert(schema.lifecycleEvents).values({
      artifactId,
      actorId: null,
      channel: "system",
      event: "purged",
      at: now,
    }),
    // Its suspensions start their retention now (`pruneGoneHistory`).
    markArtifactGone(
      db,
      artifactId,
      sql`exists (select 1 from ${schema.artifacts} where ${schema.artifacts.id} = ${artifactId} and ${schema.artifacts.state} = 'purging')`,
      now,
    ),
    // Its access log is in another database: a job erases it, written only by the batch that
    // deletes the artifact.
    eraseAccessEventsJob(
      db,
      "artifact",
      artifactId,
      sql`exists (select 1 from ${schema.artifacts} where ${schema.artifacts.id} = ${artifactId} and ${schema.artifacts.state} = 'purging')`,
      now,
    ),
    // Its document database (decision 0026): the whole erase the purge requires, written from the
    // `artifact_data` row the delete below takes with it. An artifact without data gets none.
    dataEraseJob(
      db,
      artifactId,
      sql`exists (select 1 from ${schema.artifacts} where ${schema.artifacts.id} = ${artifactId} and ${schema.artifacts.state} = 'purging')`,
      now,
    ),
    // Cascades to readers, versions and manifest entries.
    db
      .delete(schema.artifacts)
      .where(and(eq(schema.artifacts.id, artifactId), eq(schema.artifacts.state, "purging"))),
    closeJobs(
      db,
      "purge_artifact",
      artifactId,
      sql`not exists (select 1 from ${schema.artifacts} where ${schema.artifacts.id} = ${artifactId})`,
    ),
  ]);
  await releaseOrphans(db, bucket, files, now);
}

/**
 * Deletes objects that no manifest references any more. One batch writes a `delete_objects` job
 * with their R2 keys, releases their bytes from the account and deletes their rows, so only the
 * run whose batch deletes a row releases it, and a crash before the R2 delete leaves it to the
 * queue instead of leaking the object.
 */
export async function releaseOrphans(
  db: Db,
  bucket: R2Bucket,
  candidates: { ownerId: string; sha256: string }[],
  now: number,
): Promise<void> {
  const byOwner = new Map<string, Set<string>>();
  for (const { ownerId, sha256 } of candidates) {
    const set = byOwner.get(ownerId) ?? new Set<string>();
    set.add(sha256);
    byOwner.set(ownerId, set);
  }
  const o = schema.objects;
  const vf = schema.versionFiles;
  for (const [ownerId, hashes] of byOwner) {
    const list = [...hashes];
    for (const chunk of chunked(list)) {
      const orphan = sql`${o.ownerId} = ${ownerId} and ${o.sha256} in ${jsonValues(chunk)} and not exists (select 1 from ${vf} where ${vf.ownerId} = ${o.ownerId} and ${vf.sha256} = ${o.sha256})`;
      const [jobs, , removed] = await db.batch([
        db
          .insert(schema.outbox)
          .select(
            sql`select null, 'delete_objects', json_object('keys', json_group_array(r2_key)), ${now + OUTBOX_INLINE_GRACE_MS}, null, 0, ${now}, ${ownerId}, null from (select ${o.r2Key} as r2_key, (row_number() over () - 1) / ${KEYS_PER_JOB} as part from ${o} where ${orphan}) group by part`,
          )
          .returning({ id: schema.outbox.id }),
        db
          .update(schema.accountUsage)
          .set({
            storedBytes: sql`max(0, ${schema.accountUsage.storedBytes} - (select coalesce(sum(${o.size}), 0) from ${o} where ${orphan} and ${o.state} = 'verified'))`,
            updatedAt: now,
          })
          .where(eq(schema.accountUsage.ownerId, ownerId)),
        db.delete(o).where(orphan).returning({ r2Key: o.r2Key }),
      ]);
      if (removed.length === 0) continue;
      // A transferred artifact's objects share their R2 key with the new owner's rows
      // (transfer.ts): a key goes only once no row of any owner has it.
      const keys = removed.map((object) => object.r2Key);
      const kept = new Set(
        (
          await db
            .select({ key: o.r2Key })
            .from(o)
            .where(sql`${o.r2Key} in ${jsonValues(keys)}`)
        ).map((row) => row.key),
      );
      const gone = keys.filter((key) => !kept.has(key));
      if (gone.length > 0) await bucket.delete(gone);
      // Every removed row had its key in one of these jobs, `DELETE_OBJECTS_KEYS_MAX` to a job.
      const done = jobs.map((job) => job.id);
      await db.delete(schema.outbox).where(inArray(schema.outbox.id, done));
    }
  }
}

/**
 * How many objects the orphan sweep reads per run: short pages, so no statement holds the
 * database for long, and enough of them that a pass over a million objects ends within a day.
 */
export const ORPHAN_SWEEP_CAPS: ScanCaps = { pageSize: 2_000, maxPages: 10 };
const ORPHAN_CURSOR = "orphan_objects";

/**
 * Releases objects that no manifest references, for example the pending uploads of a first
 * publish that was aborted (its draft artifact and version are gone) or leftovers of a crash.
 * Each run walks the primary key from where the last one stopped and wraps around at the end, so
 * a table under `maxPages - 1` pages is read whole by every run and a larger one in turns. The
 * cursor is only a position (its row may be gone) and is saved after the release, so a run that
 * dies is repeated; what is released is decided again by `releaseOrphans`, never by the page.
 */
export async function sweepOrphanObjects(
  db: Db,
  bucket: R2Bucket,
  now: number,
  limit = DEFAULT_BATCH,
  caps: ScanCaps = ORPHAN_SWEEP_CAPS,
): Promise<JobResult> {
  const orphans: { ownerId: string; sha256: string }[] = [];
  let started = "";
  let position: string | null = null;
  let wrapped = false;
  for (let pages = 0; pages < caps.maxPages; pages += 1) {
    let page: OrphanPage;
    if (position === null) {
      const [saved, first] = await db.batch([
        cursorRead(db, ORPHAN_CURSOR),
        orphanPage(db, savedCursorSql(ORPHAN_CURSOR), null, caps.pageSize),
      ]);
      started = saved[0]?.cursor ?? "";
      page = first;
    } else {
      const until = wrapped ? started : null;
      page = await orphanPage(db, sql`${position}`, until, caps.pageSize);
    }
    const found = page.filter((row) => row.orphan === 1).slice(0, limit - orphans.length);
    orphans.push(...found);
    const last = orphans.length >= limit ? found.at(-1) : page[caps.pageSize - 1];
    if (last) position = last.ownerId + last.sha256;
    if (orphans.length >= limit) break;
    if (last) continue;
    // The end of the range: every object was read, or what is before the start is left.
    position = "";
    if (wrapped || started === "") break;
    wrapped = true;
  }
  await releaseOrphans(db, bucket, orphans, now);
  await resumeAt(db, ORPHAN_CURSOR, started, position, now);
  return { processed: orphans.length };
}

type OrphanPage = Awaited<ReturnType<typeof orphanPage>>;

/**
 * The `size` objects after `after` (and up to `until`) in primary key order, each with whether it
 * is an orphan. A position is an owner ID followed by a SHA-256, whose 64 characters tell them
 * apart; the empty one is the start. Every row is returned: picking the orphans and the page's
 * last object in an outer query makes D1 read, and bill, each row twice.
 */
export function orphanPage(db: Db, after: SQL, until: string | null, size: number) {
  const o = schema.objects;
  const key = sql`(${o.ownerId}, ${o.sha256})`;
  const at = (position: SQL) =>
    sql`(substr(${position}, 1, length(${position}) - 64), substr(${position}, -64))`;
  return db
    .select({
      ownerId: o.ownerId,
      sha256: o.sha256,
      orphan: sql<number>`${notExists(
        db
          .select({ one: sql`1` })
          .from(schema.versionFiles)
          .where(
            and(
              eq(schema.versionFiles.ownerId, schema.objects.ownerId),
              eq(schema.versionFiles.sha256, schema.objects.sha256),
            ),
          ),
      )}`,
    })
    .from(o)
    .where(
      and(
        sql`${key} > ${at(after)}`,
        until === null ? undefined : sql`${key} <= ${at(sql`${until}`)}`,
      ),
    )
    .orderBy(asc(o.ownerId), asc(o.sha256))
    .limit(size);
}

/** The re-render scan's caps, and what a run may do instead while it catches up. */
export interface RerenderCaps extends ScanCaps {
  catchUpPages: number;
  /** Versions, bytes of their sources and time a catch-up run spends, whichever ends first. */
  catchUp: { versions: number; bytes: number; ms: number };
  /** Documents a run passes over because they threw, before it leaves the rest to the next. */
  failures: number;
}

/**
 * How many artifacts the re-render scan reads per run, sites included: 10,000, so an idle pass
 * over a million takes about a day. After `SECURE_RENDERER_VERSION` changes, 200,000 until
 * `CATCH_UP_PASSES` whole passes have ended: a pass over a million takes 5 runs. A run stops
 * sooner only at its limit of due documents: 10, or `catchUp`'s while it catches up. The bytes
 * stand for the CPU time, which a Worker cannot read: together no more than the one largest
 * document. The three leave most of the invocation to the other scans and regions
 * (docs/operations.md has the arithmetic).
 */
export const RERENDER_CAPS: RerenderCaps = {
  pageSize: 2_000,
  maxPages: 5,
  catchUpPages: 100,
  catchUp: { versions: 200, bytes: LIMITS.documentBytes, ms: 120_000 },
  failures: 10,
};
const RERENDER_CURSOR = "rerender_documents";
/** `<secure version>:<whole passes ended since it was first seen>`. */
const RERENDER_PASSES = "rerender_passes";
/**
 * The second pass finds at once what turned up behind the first one: a document an older app
 * Worker committed during the deploy, or a rollback's copy of a version not re-rendered yet.
 */
const CATCH_UP_PASSES = 2;

/** What makes a version's rendering due: older than the oldest secure renderer, or missing. */
const OUTDATED_RENDERING = sql`(${schema.versions.rendererVersion} is null or cast(${schema.versions.rendererVersion} as integer) < ${Number(SECURE_RENDERER_VERSION)})`;

/**
 * The `size` artifacts after a position, in ID order, each with whether it is a document with an
 * outdated version. A position is an artifact's ID (10 characters), alone once the artifact was
 * done, or followed by the ID of its last version taken when the limit cut it short, so that
 * artifact is read again. Every row is returned, as in `orphanPage`.
 */
export function documentPage(db: Db, after: SQL, size: number) {
  const a = schema.artifacts;
  const v = schema.versions;
  return db
    .select({
      id: a.id,
      outdated: sql<number>`case when ${inArray(a.type, ["markdown", "text"])} and ${inArray(a.state, ["active", "archived", "suspended"])} then exists (select 1 from ${v} where ${v}."artifact_id" = ${a}."id" and ${v}."state" = 'committed' and ${OUTDATED_RENDERING}) else 0 end`,
    })
    .from(a)
    .where(
      sql`${a.id} >= substr(${after}, 1, 10) and (length(${after}) > 10 or ${a.id} <> ${after})`,
    )
    .orderBy(asc(a.id))
    .limit(size);
}

/**
 * The next document versions to re-render, at most `limit` (`caps.catchUp.versions` while
 * catching up), walking the artifacts from where the last run stopped, and where the next run resumes (null once the pass reached the end). The walk
 * never stops, whatever the passes recorded: they only decide how many pages a run reads, so a
 * wrong record can make a document wait for the idle pass but never hide it.
 */
export async function outdatedDocuments(db: Db, limit: number, caps: RerenderCaps = RERENDER_CAPS) {
  const due: Awaited<ReturnType<typeof outdatedVersions>> = [];
  const [saved, recorded, first] = await db.batch([
    cursorRead(db, RERENDER_CURSOR),
    cursorRead(db, RERENDER_PASSES),
    documentPage(db, savedCursorSql(RERENDER_CURSOR), caps.pageSize),
  ]);
  const started = saved[0]?.cursor ?? "";
  const progress = recorded[0]?.cursor ?? "";
  const [version, ended] = progress.split(":");
  const known = version === SECURE_RENDERER_VERSION;
  const passes = known ? Number(ended) || 0 : 0;
  const catchingUp = passes < CATCH_UP_PASSES;
  const maxPages = catchingUp ? caps.catchUpPages : caps.maxPages;
  const most = catchingUp ? caps.catchUp.versions : limit;
  // Another secure version than the one recorded: its first pass starts at the beginning.
  let position = known ? started : "";
  let page = position === started ? first : await documentPage(db, sql`${""}`, caps.pageSize);
  const samePass = `${SECURE_RENDERER_VERSION}:${passes}`;
  const stop = (resume: string | null) => ({
    due,
    started,
    resume,
    catchingUp,
    progress,
    /** What to record when the run ends inside the pass, and after all of `due`. */
    samePass,
    nextProgress:
      resume === null
        ? `${SECURE_RENDERER_VERSION}:${Math.min(passes + 1, CATCH_UP_PASSES)}`
        : samePass,
  });
  for (let pages = 1; ; pages += 1) {
    const outdated = page.filter((row) => row.outdated === 1).map((row) => row.id);
    if (outdated.length > 0) {
      due.push(...(await outdatedVersions(db, outdated, position, most - due.length)));
      const last = due.at(-1);
      if (last && due.length >= most) return stop(last.artifactId + last.versionId);
    }
    const end = page[caps.pageSize - 1];
    if (!end) return stop(null);
    position = end.id;
    if (pages >= maxPages) return stop(position);
    page = await documentPage(db, sql`${position}`, caps.pageSize);
  }
}

/** The outdated versions of `artifacts` after `position`, by artifact and version. */
function outdatedVersions(db: Db, artifacts: string[], position: string, limit: number) {
  return db
    .select({
      artifactId: schema.artifacts.id,
      versionId: schema.versions.id,
      entrypoint: schema.versions.entrypoint,
      rendererVersion: schema.versions.rendererVersion,
      ownerId: schema.artifacts.ownerId,
      type: schema.artifacts.type,
      name: schema.artifacts.name,
      sourceSha256: schema.objects.sha256,
      sourceKey: schema.objects.r2Key,
      sourceBytes: schema.objects.size,
    })
    .from(schema.versions)
    .innerJoin(schema.artifacts, eq(schema.artifacts.id, schema.versions.artifactId))
    .innerJoin(
      schema.versionFiles,
      and(
        eq(schema.versionFiles.versionId, schema.versions.id),
        eq(schema.versionFiles.kind, "published"),
        eq(schema.versionFiles.path, schema.versions.entrypoint),
      ),
    )
    .innerJoin(
      schema.objects,
      and(
        eq(schema.objects.ownerId, schema.versionFiles.ownerId),
        eq(schema.objects.sha256, schema.versionFiles.sha256),
      ),
    )
    .where(
      and(
        sql`${schema.artifacts.id} in ${jsonValues(artifacts)}`,
        sql`(${schema.artifacts.id}, ${schema.versions.id}) > (${position.slice(0, 10)}, ${position.slice(10)})`,
        inArray(schema.artifacts.type, ["markdown", "text"]),
        inArray(schema.artifacts.state, ["active", "archived", "suspended"]),
        eq(schema.versions.state, "committed"),
        OUTDATED_RENDERING,
      ),
    )
    .orderBy(asc(schema.artifacts.id), asc(schema.versions.id))
    .limit(limit);
}

export interface RerenderResult extends JobResult {
  /** Documents that threw: logged, passed over and tried again by a later pass. */
  failed: number;
  /** Documents whose source is gone or no longer reads as text: they keep their old rendering. */
  unrenderable: number;
}

/**
 * Re-renders retained document versions whose rendering is older than the oldest secure
 * renderer, or missing. Documents are otherwise never re-rendered, so this does nothing until a
 * security fix raises `SECURE_RENDERER_VERSION`. The fix applies even to an account at its
 * storage limit: the new bytes are counted up to the limit, never refused. Each run walks the
 * artifacts from where the last one stopped (`RERENDER_CAPS`), one version after another. One
 * that throws keeps its old renderer version, so it stays due, and never holds back the ones
 * after it. The cursor is saved after the work and the passes after the cursor, so a run that
 * dies is repeated and never counted as a pass.
 */
export async function rerenderDocuments(
  db: Db,
  bucket: R2Bucket,
  now: number,
  limit = 10,
  caps: RerenderCaps = RERENDER_CAPS,
  options: { region?: Region; clock?: () => number } = {},
): Promise<RerenderResult> {
  const { region = DEFAULT_REGION, clock = Date.now } = options;
  const start = clock();
  const next = await outdatedDocuments(db, limit, caps);
  const result = { processed: 0, failed: 0, unrenderable: 0 };
  let { resume, nextProgress } = next;
  let last: (typeof next.due)[number] | undefined;
  let bytes = 0;
  for (const version of next.due) {
    bytes += version.sourceBytes;
    const spent =
      next.catchingUp && (bytes > caps.catchUp.bytes || clock() - start >= caps.catchUp.ms);
    if (last && (spent || result.failed >= caps.failures)) {
      // The rest waits for the next run, right after the last one tried; the pass has not ended.
      resume = last.artifactId + last.versionId;
      nextProgress = next.samePass;
      break;
    }
    last = version;
    try {
      if (await rerenderVersion(db, bucket, version, now)) result.processed += 1;
      else result.unrenderable += 1;
    } catch (error) {
      result.failed += 1;
      const { versionId } = version;
      logEvent("error", "rerender_failed", { versionId, region, error: errorLabel(error) });
    }
  }
  await resumeAt(db, RERENDER_CURSOR, next.started, resume, now);
  await resumeAt(db, RERENDER_PASSES, next.progress, nextProgress, now);
  return result;
}

/** Renders one version again and moves it to the new renderer; false when its source is gone. */
async function rerenderVersion(
  db: Db,
  bucket: R2Bucket,
  version: Awaited<ReturnType<typeof outdatedVersions>>[number],
  now: number,
): Promise<boolean> {
  if (version.type === "site") return false;
  const rendered = await renderDocument(bucket, {
    type: version.type,
    name: version.name,
    sourceKey: version.sourceKey,
    sourceSha256: version.sourceSha256,
  });
  // A committed source rendered once, so this only fails if its bytes are gone; skip it.
  if (!rendered.ok) return false;
  const { ownerId } = version;
  const { files } = rendered.value;
  const o = schema.objects;
  const names = JSON.stringify(files.map((file) => [file.sha256, objectKey(ownerId, file.sha256)]));
  // Together, before any byte is written: a delete of these bytes writes its job with the rows it
  // deletes and closes it once they are gone, so either the rows or the job are seen here.
  const [previous, rows, leaving] = await db.batch([
    db
      .select({ ownerId: schema.versionFiles.ownerId, sha256: schema.versionFiles.sha256 })
      .from(schema.versionFiles)
      .where(
        and(
          eq(schema.versionFiles.versionId, version.versionId),
          inArray(schema.versionFiles.kind, ["rendered", "block_map"]),
        ),
      ),
    renderingRows(db, ownerId, files),
    db
      .select({ id: schema.outbox.id })
      .from(schema.outbox)
      .where(
        and(
          eq(schema.outbox.topic, "delete_objects"),
          sql`exists (select 1 from json_each(${schema.outbox.payload}, '$.keys') as "gone", json_each(${names}) as "file" left join ${o} on ${o.ownerId} = ${ownerId} and ${o.sha256} = json_extract("file"."value", '$[0]') where "gone"."value" = coalesce(${o.r2Key}, json_extract("file"."value", '$[1]')) and ${o.state} is not 'verified')`,
        ),
      )
      .limit(1),
  ]);
  if (leaving.length > 0) throw new CodedError("RENDERING_LEAVING");
  await putRenderings(bucket, ownerId, files, rows);
  // Only the run that still sees the old renderer version applies its rendering, and only on
  // bytes that stay: a file found stored still is, and one just written has its row as it was and
  // no delete of its key owed. The rows of this batch keep every later delete away.
  const due = sql`exists (select 1 from ${schema.versions} where ${schema.versions.id} = ${version.versionId} and ${schema.versions.rendererVersion} is ${version.rendererVersion})`;
  const read = JSON.stringify(
    files.map((file) => {
      const row = rows.find((known) => known.sha256 === file.sha256);
      return [file.sha256, row?.r2Key ?? objectKey(ownerId, file.sha256), row?.state ?? null];
    }),
  );
  const [hash, key, was] = [0, 1, 2].map((i) =>
    sql.raw(`json_extract("file"."value", '$[${i}]')`),
  ) as [SQL, SQL, SQL];
  const row = sql`from ${o} where ${o.ownerId} = ${ownerId} and ${o.sha256} = ${hash}`;
  const stays = sql`not exists (select 1 from json_each(${read}) as "file" where (${was} is not null and not exists (select 1 ${row})) or exists (select 1 ${row} and ${o.state} <> 'verified' and (${was} is 'verified' or ${o.r2Key} <> ${key})) or (${was} is not 'verified' and exists (select 1 from ${schema.outbox}, json_each(${schema.outbox.payload}, '$.keys') as "gone" where ${schema.outbox.topic} = 'delete_objects' and "gone"."value" = ${key})))`;
  const unchanged = sql`(${due} and ${stays})`;
  const accountUpdates = rendered.value.files.map((file) =>
    db
      .update(schema.accountUsage)
      .set({
        storedBytes: sql`min(${schema.accountUsage.storedBytes} + ${file.bytes.byteLength}, ${schema.accountUsage.bytesLimit} - ${schema.accountUsage.reservedBytes})`,
        updatedAt: now,
      })
      .where(
        and(
          eq(schema.accountUsage.ownerId, version.ownerId),
          unchanged,
          sql`not exists (select 1 from ${schema.objects} where ${schema.objects.ownerId} = ${version.ownerId} and ${schema.objects.sha256} = ${file.sha256} and ${schema.objects.state} = 'verified')`,
        ),
      ),
  );
  // Bytes are counted before the objects become verified, so each new object counts once,
  // and the version moves to the new renderer last.
  const statements: BatchItem<"sqlite">[] = [
    db
      .select({ id: schema.versions.id })
      .from(schema.versions)
      .where(sql`${schema.versions.id} = ${version.versionId} and ${due} and not ${stays}`),
    ...accountUpdates,
    ...renderingStatements(db, {
      ownerId: version.ownerId,
      versionId: version.versionId,
      entrypoint: version.entrypoint,
      files: rendered.value.files,
      state: "verified",
      guard: unchanged,
      now,
    }),
    db
      .update(schema.versions)
      .set({ rendererVersion: rendered.value.rendererVersion })
      .where(and(eq(schema.versions.id, version.versionId), unchanged)),
    // Where the version's page is now, to look for its bytes.
    db
      .selectDistinct({ key: o.r2Key })
      .from(schema.versionFiles)
      .innerJoin(
        o,
        and(eq(o.ownerId, schema.versionFiles.ownerId), eq(o.sha256, schema.versionFiles.sha256)),
      )
      .where(
        and(
          eq(schema.versionFiles.versionId, version.versionId),
          inArray(schema.versionFiles.kind, ["rendered", "block_map"]),
        ),
      ),
  ];
  const results = await db.batch(statements as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]]);
  // The version stays due, with its old page: the next pass finds the delete done.
  if ((results[0] as unknown[]).length > 0) throw new CodedError("RENDERING_LEAVING");
  // An identical document published and deleted, whole, since the first read took the bytes and
  // left nothing the batch could see. From the batch on no delete takes them, so one look is enough.
  const lost = await lostRenderings(db, bucket, version, results.at(-1) as { key: string }[]);
  if (lost.length > 0) await renderAgain(db, lost, now);
  await releaseOrphans(db, bucket, previous, now);
  if (lost.length > 0) throw new CodedError("RENDERING_LEAVING");
  return true;
}

/** The keys without bytes in storage. When it does not answer, the version is due again. */
async function lostRenderings(
  db: Db,
  bucket: R2Bucket,
  version: { versionId: string; rendererVersion: string | null },
  files: { key: string }[],
): Promise<string[]> {
  try {
    const heads = await Promise.all(files.map(({ key }) => bucket.head(key)));
    return files.filter((_, i) => heads[i] === null).map(({ key }) => key);
  } catch (error) {
    const v = schema.versions;
    await db
      .update(v)
      .set({ rendererVersion: version.rendererVersion })
      .where(eq(v.id, version.versionId));
    throw error;
  }
}

/**
 * Has renderings whose bytes are gone written again: their rows stop counting as stored, and every
 * version that names them is due. Only rows still `verified`, so a repeated call changes nothing.
 * docs/operations.md has the same statements for an operator.
 */
async function renderAgain(db: Db, keys: string[], now: number): Promise<void> {
  const [o, vf, v, au] = [
    schema.objects,
    schema.versionFiles,
    schema.versions,
    schema.accountUsage,
  ];
  const gone = sql`${o.r2Key} in ${jsonValues(keys)} and ${o.state} = 'verified'`;
  await db.batch([
    db
      .update(au)
      .set({
        storedBytes: sql`max(0, ${au.storedBytes} - (select coalesce(sum(${o.size}), 0) from ${o} where ${gone} and ${o.ownerId} = ${au.ownerId}))`,
        updatedAt: now,
      })
      .where(sql`${au.ownerId} in (select ${o.ownerId} from ${o} where ${gone})`),
    db
      .update(v)
      .set({ rendererVersion: "0" })
      .where(
        sql`${v.state} = 'committed' and ${v.id} in (select ${vf.versionId} from ${o} inner join ${vf} on ${vf.ownerId} = ${o.ownerId} and ${vf.sha256} = ${o.sha256} where ${gone} and ${vf.kind} in ('rendered', 'block_map'))`,
      ),
    db.update(o).set({ state: "pending" }).where(gone),
  ]);
}

/** Runs every job once. Called from the scheduled handler. */
/**
 * The scans of a region other than the default one (decision 0005): what is stored in the
 * region, on its own database and bucket. The global scans (account and workspace deletions,
 * invitations, email counters and suppressions, group tombstones, global audit events) run once,
 * in `runMaintenance` with the default region, whose database is also the global one. Scans that
 * still read a plan or a setting through the regional database are left out until they read it
 * from the global one (decision 0005, "Two-region audit", what remains): they would read every
 * owner as free there. Leaving them out only delays work (versions kept longer, no expiry notice,
 * limit columns and pins realigned later), it never removes anything a plan keeps.
 */
export async function runRegionalMaintenance(
  db: RegionalDb,
  bucket: R2Bucket,
  now: number,
  region: Region,
) {
  // The scans of a region whose database is not the global one (decision 0005): every scan that
  // acts on an owner's data, each limited to the owners of `region` and bounded per run. The
  // global scans (deletions, invitations, directory users, email counters and suppressions, group
  // tombstones and the global audit events) run once, with the default region.
  return runScans(region, {
    // Holds whose release date came (docs/operations.md, "Legal holds"): first, so deletions
    // that waited for them go on in this run.
    releasedHolds: () => releaseDueHolds(db, now),
    archived: async () => (await archiveExpired(db, now)).processed,
    expiryNotices: async () => (await scheduleExpiryNotices(db, now)).owners,
    commentNotices: async () => (await scheduleCommentNotices(db, now, { region })).recipients,
    expiredUploads: async () => (await expireUploads(db, now)).processed,
    prunedVersions: async () =>
      (await pruneVersions(db, bucket, now, DEFAULT_BATCH, region)).processed,
    purged: async () => (await purgeArchived(db, bucket, now)).processed,
    orphanObjects: async () => (await sweepOrphanObjects(db, bucket, now)).processed,
    rerendered: () => rerenderDocuments(db, bucket, now, undefined, undefined, { region }),
    prunedOperations: () => pruneOperations(db, now),
    // History retention: lifecycle and moderation records of what is gone, upload and usage
    // history, stale storage findings (docs/operations.md, "History retention").
    goneHistory: () => pruneGoneHistory(db, now),
    uploadHistory: () => pruneUploadHistory(db, now),
    staleFindings: () => pruneStaleFindings(db, now),
    // Account journal scan positions left after their deletion ended (decision 0026).
    journalCursors: () => pruneJournalCursors(db, now),
    // Author journal entries 31 days after retirement, a page per run (decision 0026).
    journalEntries: () => pruneJournalEntries(db, bucket, now, region),
    readSessions: async () => (await pruneReadSessions(db, now)).processed,
    // Grant codes past their minute and grants of artifact data 30 days after they ended.
    // Grants whose app session ended (sign-out) start their 30 days from that end.
    signedOutGrants: async () => (await endSignedOutDataGrants(db, now)).ended,
    dataGrants: async () => (await pruneDataGrants(db, now)).processed,
    // Rights requests 30 days after they were delivered or resolved (decision 0026).
    dataRightsRequests: async () => (await pruneDataRightsRequests(db, now)).processed,
    artifactGroups: async () => (await pruneArtifactGroups(db, now)).removed,
    shareLinks: async () => (await pruneShareLinks(db, now)).processed,
    reviewSessions: async () => (await pruneReviewSessions(db, now)).processed,
    prunedTrafficCounters: () => pruneTrafficCounters(db, now),
    redatedPlans: async () => (await redateDatedPlans(db, now, region)).scheduled,
    graceNotices: async () => (await scheduleGraceNoticesOrHold(db, now, region)).scheduled,
    alignedPlanLimits: async () => (await alignPlanLimits(db, now, 50, region)).processed,
    unpinned: async () => (await unpinLapsedPlans(db, now, 50, region)).processed,
    droppedSearchIndexes: async () => (await dropLapsedSearchIndexes(db, now)).dropped,
    scheduledSearchIndexing: async () =>
      (await scheduleSearchIndexing(db, now, undefined, region)).scheduled,
    webhooks: () => maintainWebhooks(db, now),
    threadIssues: () => requeueThreadIssues(db, now),
    // Slack connections started and never completed (decision 0025): one delete.
    pendingConnections: () => prunePendingConnections(db, now),
    // Comment attachment uploads nobody attached within their hour (decision 0029): one delete.
    attachmentUploads: () => pruneAttachmentUploads(db, now),
    // Edit suggestions (decision 0027): overdue acceptances end, records past their time go, and
    // drafts of people who no longer act for the owner are deleted.
    acceptAttempts: async () => (await expireAcceptAttempts(db, now)).ended,
    suggestionRecords: () => pruneSuggestionRecords(db, now),
    draftsWithoutRole: async () => (await pruneDraftsWithoutRole(db, now)).deleted,
    // Preview codes of edit suggestions and their cached documents (decision 0027).
    previewCodes: () => prunePreviewCodes(db, bucket, now, PREVIEW_PRUNE, region),
    workspacePolicies: () => enforceWorkspacePolicies(db, now),
    // Comment retention (decision 0023): deletes for good, bounded, held to the rule in force.
    commentRetention: () => enforceCommentRetention(db, bucket, now, region),
    prunedAuditEvents: () => pruneAuditEvents(db, db.global, now),
    // Last, with its own call and time budget, as in the default region.
    approvalReviewers: async () => (await recheckApprovalReviewers(db, now)).checked,
  });
}

export async function runMaintenance(
  db: RegionalDb,
  bucket: R2Bucket,
  now: number,
  /** Every region, for the deletions that reach all of them; only `db`'s without it. */
  regions: DeletionRegions = singleRegion(db, bucket),
) {
  return runScans(DEFAULT_REGION, {
    // Holds whose release date came (docs/operations.md, "Legal holds"): first, so deletions
    // that waited for them go on in this run.
    releasedHolds: () => releaseDueHolds(db, now),
    archived: async () => (await archiveExpired(db, now)).processed,
    expiryNotices: async () => (await scheduleExpiryNotices(db, now)).owners,
    commentNotices: async () => (await scheduleCommentNotices(db, now)).recipients,
    expiredUploads: async () => (await expireUploads(db, now)).processed,
    prunedVersions: async () => (await pruneVersions(db, bucket, now)).processed,
    purged: async () => (await purgeArchived(db, bucket, now)).processed,
    orphanObjects: async () => (await sweepOrphanObjects(db, bucket, now)).processed,
    rerendered: () => rerenderDocuments(db, bucket, now),
    prunedOperations: () => pruneOperations(db, now),
    // History retention: lifecycle and moderation records of what is gone, upload and usage
    // history, stale storage findings (docs/operations.md, "History retention").
    goneHistory: () => pruneGoneHistory(db, now),
    uploadHistory: () => pruneUploadHistory(db, now),
    staleFindings: () => pruneStaleFindings(db, now),
    // Account journal scan positions left after their deletion ended (decision 0026).
    journalCursors: () => pruneJournalCursors(db, now),
    // Author journal entries 31 days after retirement, a page per run (decision 0026).
    journalEntries: () => pruneJournalEntries(db, bucket, now),
    // Expired sign-in records and unused app registrations (global; docs/operations.md).
    authRecords: () => pruneAuthRecords(db.global, now),
    readSessions: async () => (await pruneReadSessions(db, now)).processed,
    // Grant codes past their minute and grants of artifact data 30 days after they ended.
    // Grants whose app session ended (sign-out) start their 30 days from that end.
    signedOutGrants: async () => (await endSignedOutDataGrants(db, now)).ended,
    dataGrants: async () => (await pruneDataGrants(db, now)).processed,
    // Rights requests 30 days after they were delivered or resolved (decision 0026).
    dataRightsRequests: async () => (await pruneDataRightsRequests(db, now)).processed,
    // Artifact group rows whose group is gone grant nothing; the scan removes them (decision 0014):
    // one read of at most 500 rows, at most 6 global reads of 90 group IDs and at most 14 writes
    // of 40 rows.
    artifactGroups: async () => (await pruneArtifactGroups(db, now)).removed,
    // At most four statements of 500 rows (decision 0014, "Restores").
    groupTombstones: async () => (await pruneGroupTombstones(db.global, now)).deleted,
    shareLinks: async () => (await pruneShareLinks(db, now)).processed,
    accountDeletions: async () => (await processAccountDeletions(regions, now)).finished,
    workspaceDeletions: async () => (await processWorkspaceDeletions(regions, now)).finished,
    expiredInvitations: () => pruneExpiredInvitations(db.global, now),
    // Credentials GitHub runs were issued (decision 0024), an hour after they expire: one
    // statement of at most 500 rows.
    federatedCredentials: () => pruneFederatedCredentials(db.global, now),
    // GitHub ID tokens already exchanged, once they could no longer pass the time checks
    // (decision 0024): one statement of at most 500 rows.
    usedGitHubTokens: () => pruneUsedGitHubTokens(db.global, now),
    // What a directory said about people who never got an account, once its pending row lapsed
    // (decision 0017): one delete over the users with no account link.
    directoryUsers: () => pruneDirectoryUsers(db.global, now),
    reviewSessions: async () => (await pruneReviewSessions(db, now)).processed,
    prunedTrafficCounters: () => pruneTrafficCounters(db, now),
    prunedEmailCounters: () => pruneEmailCounters(db.global, now),
    prunedEmailSuppressions: () => pruneEmailSuppressions(db.global, now),
    // The admin panel's log (decision 0030): events older than two years, a batch per run.
    prunedAdminEvents: () => pruneAdminEvents(db.global, now),
    // Plan graces (decision 0022) are global rows: stored and ended once, here, before the scans
    // that read them.
    planGraces: async () => (await maintainPlanGraces(db.global, now)).processed,
    // After the grace scan, so a natural expiry's hold it stored is announced in the same run.
    graceNotices: async () => (await scheduleGraceNoticesOrHold(db, now)).scheduled,
    // Once after deploy (decision 0022): access log rows dated by the previous release's rule.
    redatedPlans: async () => (await redateDatedPlans(db, now)).scheduled,
    alignedPlanLimits: async () => (await alignPlanLimits(db, now)).processed,
    unpinned: async () => (await unpinLapsedPlans(db, now)).processed,
    // "SSO required" entering or leaving suspension when a plan expires (decision 0021): one
    // global read per run, a batch only for a workspace whose state changed.
    ssoRequirements: async () => (await syncSsoRequirementStates(db.global, now)).changed,
    // Content search (decision 0012): drop what a plan no longer covers, then index what is missing.
    droppedSearchIndexes: async () => (await dropLapsedSearchIndexes(db, now)).dropped,
    scheduledSearchIndexing: async () => (await scheduleSearchIndexing(db, now)).scheduled,
    webhooks: () => maintainWebhooks(db, now),
    // Issues requested from threads whose job went missing get one again (decision 0018).
    threadIssues: () => requeueThreadIssues(db, now),
    // Slack connections started and never completed, after 24 hours (decision 0025): one delete
    // of at most a few rows per owner, with no tombstone (they hold no credential).
    pendingConnections: () => prunePendingConnections(db, now),
    // Comment attachment uploads nobody attached within their hour (decision 0029): one delete.
    attachmentUploads: () => pruneAttachmentUploads(db, now),
    // Preview codes of edit suggestions and their cached documents (decision 0027).
    previewCodes: () => prunePreviewCodes(db, bucket, now),
    // Workspace policies (decision 0015): brings back in line what a request that read a policy
    // before it tightened let through after the policy's job ran.
    // Edit suggestions (decision 0027): overdue acceptances end, records past their time go, and
    // drafts of people who no longer act for the owner are deleted.
    acceptAttempts: async () => (await expireAcceptAttempts(db, now)).ended,
    suggestionRecords: () => pruneSuggestionRecords(db, now),
    draftsWithoutRole: async () => (await pruneDraftsWithoutRole(db, now)).deleted,
    workspacePolicies: () => enforceWorkspacePolicies(db, now),
    // Comment retention (decision 0023): deletes for good, bounded, held to the rule in force and
    // paused after a restore of the global database until the policies are applied again. One
    // global call while no workspace of the region sets it.
    commentRetention: () => enforceCommentRetention(db, bucket, now, DEFAULT_REGION),
    // The region's events, then the global ones (members, plans, domains); with one region both
    // passes read one database, and the second finds nothing left.
    prunedAuditEvents: async () =>
      (await pruneAuditEvents(db, db.global, now)) +
      (await pruneAuditEvents(db.global, db.global, now)),
    // Last, with its own call and time budget, so a backlog of review requests never keeps the
    // deletions and prunes above from running.
    approvalReviewers: async () => (await recheckApprovalReviewers(db, now)).checked,
  });
}
