// Transactional outbox (plan section 10). A state change that needs follow-up work writes an
// `outbox` row in the same D1 batch, so the job exists exactly when the change does. The
// scheduled run relays pending rows to the `portifact-jobs` queue and the consumer runs them; a
// job a person waits for gets a head start right after its batch (`relayNow`).
// Queues deliver at least once, so every job is idempotent: the row is the job's source of
// truth, a job whose row is gone is already done, and a purge carries the lifecycle generation
// it was claimed with, so it never acts on an artifact that changed since. The scheduled scans
// stay as a safety net for anything the queue loses.

import {
  DeleteObjectsPayload,
  EraseAccessEventsPayload,
  type JobMessage,
  ReleaseObjectsPayload,
} from "@portifact/contracts";
import { type AccessDb, type Db, type Region, type RegionalDb, schema } from "@portifact/db";
import { isAttachmentKey } from "@portifact/domain";
import { and, asc, eq, inArray, isNull, lte, or, type SQL, sql } from "drizzle-orm";
import { eraseAccessEvents } from "./access-log.ts";
import { advanceAccountDeletion } from "./account-data.ts";
import { applyOwnerRetention, moveAccessHistory } from "./analytics.ts";
import {
  type DataObjects,
  runDataAuthorErasure,
  runDataErase,
  runDataExport,
  runDataFence,
  runDataOwnErasure,
  runDataReconcile,
  runDataResolve,
} from "./artifact-data.ts";
import { runDataAudit, runDataReset } from "./artifact-data-owner.ts";
import { type AuditStreamDeps, deliverAuditStream } from "./audit-streams.ts";
import type { DomainDeps } from "./cloudflare-hostnames.ts";
import { type CommentNotifier, sendCommentNotice } from "./comment-notices.ts";
import { writeCommentTombstones } from "./comment-retention.ts";
import {
  type CommentRetentionNotifier,
  sendCommentRetentionNotice,
} from "./comment-retention-notices.ts";
import { runSearchIndex } from "./content-search.ts";
import { domainDbs, runDeleteHostname } from "./custom-domains.ts";
import { type DataRightsNotifier, sendDataRightsNotice } from "./data-rights.ts";
import { type DirectoryNotifier, sendDirectoryNotice } from "./directory-notices.ts";
import { type DomainNotifier, sendDomainNotice } from "./domain-notices.ts";
import { type ExpiryNotifier, sendExpiryNotice } from "./expiry-notices.ts";
import { heldArtifactIds, runHoldRelease } from "./legal-holds.ts";
import { deleteArtifactData, releaseOrphans } from "./maintenance.ts";
import {
  type ModerationNotifier,
  type ReportOutcomeNotifier,
  sendModerationNotice,
  sendReportOutcome,
} from "./moderation-notices.ts";
import { abortSessionMultipart } from "./multipart.ts";
import { type GraceNotifier, sendGraceNotice } from "./plan-grace-notices.ts";
import { applyOwnerPlanRegion } from "./plans.ts";
import { type RetentionNotifier, sendRetentionNotice } from "./retention-notices.ts";
import { type ReviewNotifier, runReviewNotice } from "./review-notices.ts";
import { runAcceptance } from "./suggestion-accept.ts";
import { runChangeListCheck, runSuggestionCarry } from "./suggestion-versions.ts";
import { runThreadIssue, type ThreadIssueDeps } from "./thread-issues.ts";
import { deliverWebhook, type WebhookDeps } from "./webhooks.ts";
import {
  runWorkspacePolicyJob,
  workspaceRegionBucket,
  workspaceRegionDb,
} from "./workspace-policies.ts";
import { advanceWorkspaceDeletion, type DeletionRegions, singleRegion } from "./workspaces.ts";

/** A relayed job that is not done after this long is sent again. */
export const OUTBOX_REDELIVER_MS = 60 * 60_000;
/**
 * Jobs the request itself goes on to do right away become relayable only after this delay, so
 * the queue gets them only when that inline work did not finish.
 */
export const OUTBOX_INLINE_GRACE_MS = 5 * 60_000;
/**
 * How long a head start (`relayNow`) keeps the scheduled relay away from the rows it is sending.
 * When it dies before marking them sent, the relay sends them once this passed.
 */
export const OUTBOX_LEASE_MS = 2 * 60_000;

const IN_CHUNK = 80;

/**
 * Inserts a `purge_artifact` job for every artifact `where` matches, carrying the generation the
 * claim that follows in the same batch gives it. Put it before that claim and give both the same
 * condition on the old state, so the job exists exactly when the claim happens.
 */
export function purgeJobs(db: Db, where: SQL, now: number, availableAt = now) {
  const a = schema.artifacts;
  return db
    .insert(schema.outbox)
    .select(
      sql`select null, 'purge_artifact', '{}', ${availableAt}, null, 0, ${now}, ${a.id}, ${a.lifecycleGeneration} + 1 from ${a} where ${where}`,
    );
}

/** Inserts an `account_deletion` job for `userId` when `condition` holds. */
export function accountDeletionJob(db: Db, userId: string, condition: SQL, now: number) {
  return db
    .insert(schema.outbox)
    .select(
      sql`select null, 'account_deletion', '{}', ${now}, null, 0, ${now}, ${userId}, null where ${condition}`,
    );
}

/** Deletes the finished jobs of one topic and subject, for example once an artifact is purged. */
export function closeJobs(
  db: Db,
  topic: (typeof schema.OUTBOX_TOPICS)[number],
  subject: string,
  condition: SQL,
) {
  return db
    .delete(schema.outbox)
    .where(and(eq(schema.outbox.topic, topic), eq(schema.outbox.subject, subject), condition));
}

export interface RelayResult {
  relayed: number;
}

/**
 * Sends pending jobs to the queue: rows never sent, and rows sent more than
 * `OUTBOX_REDELIVER_MS` ago that are still there (the message was lost, or its retries ran out).
 * A row is marked sent only after the queue accepted it, so a failed send is retried next run.
 */
export async function relayOutbox(
  db: Db,
  queue: Queue<JobMessage>,
  now: number,
  pages = 5,
  /** The region whose database `db` is; its messages name it unless it is the default one. */
  region: Region = "default",
): Promise<RelayResult> {
  const o = schema.outbox;
  let relayed = 0;
  for (let page = 0; page < pages; page += 1) {
    const due = await db
      .select({ id: o.id, topic: o.topic })
      .from(o)
      .where(
        and(
          lte(o.availableAt, now),
          or(isNull(o.dispatchedAt), lte(o.dispatchedAt, now - OUTBOX_REDELIVER_MS)),
        ),
      )
      .orderBy(asc(o.id))
      .limit(IN_CHUNK);
    if (due.length === 0) break;
    await queue.sendBatch(due.map((row) => ({ body: messageOf(row, region) })));
    await db
      .update(o)
      .set({ dispatchedAt: now, attempts: sql`${o.attempts} + 1` })
      .where(
        inArray(
          o.id,
          due.map((row) => row.id),
        ),
      );
    relayed += due.length;
    if (due.length < IN_CHUNK) break;
  }
  return { relayed };
}

/**
 * A head start: sends the due rows `which` selects that were never sent, at most `IN_CHUNK`, right
 * after the write that made them, instead of at the scheduled relay's next minute. The rows stay the
 * source of truth and `relayOutbox` the safety net, so a caller runs this in `waitUntil` and may
 * lose it. The claim is one conditional update that dates `dispatched_at` so that `relayOutbox`
 * takes the row again after `OUTBOX_LEASE_MS`: two head starts never send the same row, a crash
 * before the mark delays it by minutes, never by `OUTBOX_REDELIVER_MS`, and a refused send gives it
 * back at once. The mark holds only while the claim does, so it never touches a row whose job
 * already ran and moved it. `which` must select through an index.
 */
export async function relayNow(
  db: Db,
  queue: Queue<JobMessage>,
  which: SQL,
  now: number,
  region: Region = "default",
): Promise<RelayResult> {
  const o = schema.outbox;
  const lease = now - OUTBOX_REDELIVER_MS + OUTBOX_LEASE_MS;
  const neverSent = and(which, lte(o.availableAt, now), isNull(o.dispatchedAt));
  const claimed = await db
    .update(o)
    .set({ dispatchedAt: lease })
    .where(
      sql`${o.id} in (select ${o.id} from ${o} where ${neverSent} order by ${o.id} limit ${IN_CHUNK})`,
    )
    .returning({ id: o.id, topic: o.topic });
  if (claimed.length === 0) return { relayed: 0 };
  const held = and(
    inArray(
      o.id,
      claimed.map((row) => row.id),
    ),
    eq(o.dispatchedAt, lease),
  );
  try {
    await queue.sendBatch(claimed.map((row) => ({ body: messageOf(row, region) })));
  } catch (error) {
    await db.update(o).set({ dispatchedAt: null }).where(held);
    throw error;
  }
  await db
    .update(o)
    .set({ dispatchedAt: now, attempts: sql`${o.attempts} + 1` })
    .where(held);
  return { relayed: claimed.length };
}

/**
 * The jobs a finished job may hand on at once (`relayFollowUps`): each step does part of the work
 * and names what is left, so a chain always ends. Every other topic waits for the scheduled relay;
 * `packages/services/test/outbox-follow-ups.test.ts` says why for each, and a new topic must be
 * classified there. A topic that can write itself again as due without progress never goes here.
 */
export const FOLLOW_UP_TOPICS = [
  "review_notice",
  "search_index",
  "suggestion_carry",
  "change_list_check",
] as const satisfies readonly JobMessage["topic"][];

/** Whether a job of `topic` may have written one of `FOLLOW_UP_TOPICS` for this moment. */
export const writesFollowUps = (topic: JobMessage["topic"]): boolean =>
  topic === "suggestion_accept" ||
  topic === "draft_publish" ||
  (FOLLOW_UP_TOPICS as readonly string[]).includes(topic);

/**
 * Sends on the follow-up jobs the jobs of one run wrote at `now`, the run's own time, with the
 * guarantees of `relayNow`. Only rows both written and due at that moment count: a row with a
 * deliberate delay keeps it, and one put back after a failure (it keeps when it was first written)
 * waits for the scheduled relay, so a failing job never loops faster than it did.
 */
export async function relayFollowUps(
  db: Db,
  queue: Queue<JobMessage>,
  now: number,
  region: Region = "default",
): Promise<RelayResult> {
  const o = schema.outbox;
  const topics = sql.join(
    FOLLOW_UP_TOPICS.map((topic) => sql`${topic}`),
    sql`, `,
  );
  // `+` keeps the read on the pending index, at this one moment, whatever backlog a topic has.
  const written = sql`+${o.topic} in (${topics}) and ${o.availableAt} = ${now} and ${o.createdAt} = ${now}`;
  return relayNow(db, queue, written, now, region);
}

/** The job of one acceptance attempt (`suggestion_accept`, `draft_publish`), for `relayNow`. */
export function acceptanceJobOf(
  topic: "suggestion_accept" | "draft_publish",
  artifactId: string,
  attemptId: string,
): SQL {
  const o = schema.outbox;
  return sql`${o.topic} = ${topic} and ${o.subject} = ${artifactId} and json_extract(${o.payload}, '$.attemptId') = ${attemptId}`;
}

/** The job that emails the reviewers a new review request named, for `relayNow`. */
export function reviewRequestJobOf(requestId: string): SQL {
  const o = schema.outbox;
  return sql`${o.topic} = 'review_notice' and ${o.subject} = ${requestId}`;
}

/** A row's message, which names its region unless it is the default one. */
const messageOf = (row: Pick<JobMessage, "id" | "topic">, region: Region): JobMessage =>
  region === "default" ? { id: row.id, topic: row.topic } : { ...row, region };

/**
 * - `done`: the job did its work, or found it already done.
 * - `stale`: what the job was about changed meanwhile, so it did nothing.
 * - `pending`: it advanced but is not finished; deliver it again later.
 * - `kept`: the job moved its own row to a later time (the relay sends it again then), or another
 *   run holds it; the row stays and the message is done.
 */
export type JobOutcome = "done" | "stale" | "pending" | "kept";

/** What some jobs need besides D1 and R2; the jobs Worker always passes both. */
export interface JobDeps {
  /** The access log database, for `erase_access_events` and `owner_retention` jobs. */
  access?: AccessDb | undefined;
  /** Sends `expiry_notice` emails. */
  notifier?: ExpiryNotifier | undefined;
  /** Sends `comment_notice` emails. */
  commentNotifier?: CommentNotifier | undefined;
  /** Delivers `webhook_delivery` jobs. */
  webhooks?: WebhookDeps | undefined;
  /** Delivers `audit_stream` jobs (decision 0019): the webhook keys, network and switches. */
  auditStreams?: AuditStreamDeps | undefined;
  /** Cloudflare's custom hostnames, for `delete_custom_hostname` jobs; null while switched off. */
  domains?: DomainDeps | null | undefined;
  /** Sends `domain_notice` emails. */
  domainNotifier?: DomainNotifier | undefined;
  /** Sends `review_notice` emails. */
  reviewNotifier?: ReviewNotifier | undefined;
  /** Sends `directory_notice` emails (decision 0017). */
  directoryNotifier?: DirectoryNotifier | undefined;
  /** Sends `data_rights_request` emails to an artifact's admins (decision 0026). */
  dataRightsNotifier?: DataRightsNotifier | undefined;
  /** Sends `retention_notice` emails (decision 0023). */
  retentionNotifier?: RetentionNotifier | undefined;
  /** Sends `comment_retention_notice` emails (decision 0023). */
  commentRetentionNotifier?: CommentRetentionNotifier | undefined;
  /** Creates issues from threads for `thread_issue` jobs (decision 0018). */
  issues?: ThreadIssueDeps | undefined;
  /** Sends `plan_grace_notice` emails (decision 0022, third delivery). */
  graceNotifier?: GraceNotifier | undefined;
  /** Sends `moderation_notice` emails: statements of reasons (docs/operations.md, "Reports"). */
  moderationNotifier?: ModerationNotifier | undefined;
  /** Sends `report_outcome` emails to reporters. */
  reportOutcomeNotifier?: ReportOutcomeNotifier | undefined;
  /** Every region, for the deletions that reach all of them; only the job's own without it. */
  regions?: DeletionRegions | undefined;
  /**
   * Edit suggestions (decision 0027): whether the switch is on in this Worker and the content
   * domain pages are served on, for `suggestion_accept`, `draft_publish`, `suggestion_carry` and
   * `change_list_check`. Off, those jobs are thrown back and wait, as with a missing binding.
   */
  suggestions?: { enabled: boolean; contentDomain: string } | undefined;
  /** The job's region's documents objects (decision 0026), for the `data_*` jobs. */
  data?: DataObjects | null | undefined;
}

/** Runs one queued job. Safe to run again or concurrently with the same message. */
export async function runJob(
  db: RegionalDb,
  bucket: R2Bucket,
  message: JobMessage,
  now: number,
  deps: JobDeps = {},
): Promise<JobOutcome> {
  const [row] = await db.select().from(schema.outbox).where(eq(schema.outbox.id, message.id));
  // Done by an earlier delivery, by the request itself or by a scheduled scan.
  if (!row) return "done";
  const outcome = await runRow(db, bucket, row, now, deps);
  if (outcome !== "pending" && outcome !== "kept") {
    await db.delete(schema.outbox).where(eq(schema.outbox.id, row.id));
  }
  return outcome;
}

async function runRow(
  db: RegionalDb,
  bucket: R2Bucket,
  row: typeof schema.outbox.$inferSelect,
  now: number,
  {
    access,
    notifier,
    commentNotifier,
    webhooks,
    auditStreams,
    domains,
    domainNotifier,
    reviewNotifier,
    directoryNotifier,
    dataRightsNotifier,
    retentionNotifier,
    commentRetentionNotifier,
    issues,
    graceNotifier,
    moderationNotifier,
    reportOutcomeNotifier,
    regions = singleRegion(db, bucket),
    suggestions,
    data,
  }: JobDeps,
): Promise<JobOutcome> {
  switch (row.topic) {
    case "purge_artifact":
      return purgeClaimed(db, bucket, row.subject ?? "", row.generation ?? -1, now);
    case "account_deletion": {
      const state = await advanceAccountDeletion(regions, row.subject ?? "", now);
      return state === "absent" ? "stale" : state === "finished" ? "done" : "pending";
    }
    case "delete_objects":
      await deleteUnreferencedKeys(db, bucket, DeleteObjectsPayload.parse(row.payload).keys);
      return "done";
    case "release_objects": {
      const ownerId = row.subject ?? "";
      const { hashes } = ReleaseObjectsPayload.parse(row.payload);
      // Candidates only: what another upload or version uses by now is kept.
      const candidates = hashes.map((sha256) => ({ ownerId, sha256 }));
      await releaseOrphans(db, bucket, candidates, now);
      return "done";
    }
    case "abort_multipart":
      return abortSessionMultipart(db, bucket, row.subject ?? "");
    case "erase_access_events": {
      // Thrown, not reported done: the row stays and the job runs again where the binding is.
      if (!access) throw new Error("erase_access_events needs the access log database");
      const { kind } = EraseAccessEventsPayload.parse(row.payload);
      // An account's openings of a held artifact stay until the hold is released.
      const held = kind === "user" ? await heldArtifactIds(db) : [];
      return eraseAccessEvents(access, kind, row.subject ?? "", 10, held);
    }
    case "plan_region":
      return applyOwnerPlanRegion(regions, row.subject ?? "", now);
    case "owner_retention":
      if (!access) throw new Error("owner_retention needs the access log database");
      return applyOwnerRetention(db, access, row.subject ?? "", now);
    case "expiry_notice":
      if (!notifier) throw new Error("expiry_notice needs the notifier");
      return sendExpiryNotice(db, row, now, notifier);
    case "access_history_move":
      if (!access) throw new Error("access_history_move needs the access log database");
      return moveAccessHistory(db, access, row.subject ?? "", now);
    case "workspace_deletion": {
      const state = await advanceWorkspaceDeletion(regions, row.subject ?? "", now);
      return state === "absent" ? "stale" : state === "finished" ? "done" : "pending";
    }
    case "comment_notice":
      if (!commentNotifier) throw new Error("comment_notice needs the comment notifier");
      return sendCommentNotice(db, row, now, commentNotifier);
    case "webhook_delivery":
      // Thrown, not reported done: the row stays and the job runs again where the keys are.
      if (!webhooks || webhooks.keys.length === 0) {
        throw new Error("webhook_delivery needs the webhook keys");
      }
      return deliverWebhook(db, row, now, webhooks);
    case "delete_custom_hostname":
      // Written in the global batch that detached the domain; the row's artifact may be in any
      // region, so it runs with every region (one whose database is missing throws, and the job
      // runs again where it is).
      return runDeleteHostname(domainDbs(regions), domains ?? null, row.subject ?? "");
    case "domain_notice":
      if (!domainNotifier) throw new Error("domain_notice needs the domain notifier");
      return sendDomainNotice(db, row, now, domainNotifier);
    case "search_index":
      return runSearchIndex(db, bucket, row, now);
    case "review_notice":
      if (!reviewNotifier) throw new Error("review_notice needs the review notifier");
      return runReviewNotice(db, row, now, reviewNotifier);
    case "data_rights_request":
      if (!dataRightsNotifier) throw new Error("data_rights_request needs its notifier");
      return sendDataRightsNotice(db, row, now, dataRightsNotifier);
    case "directory_notice":
      if (!directoryNotifier) throw new Error("directory_notice needs the directory notifier");
      return sendDirectoryNotice(db, row, now, directoryNotifier);
    case "workspace_policy":
      // Written in the global batch that saved the policy; it runs on the workspace's region.
      return runWorkspacePolicyJob(db, row, now, (workspaceId) =>
        workspaceRegionDb(regions, workspaceId),
      );
    case "comment_retention_notice":
      if (!commentRetentionNotifier) {
        throw new Error("comment_retention_notice needs the comment retention notifier");
      }
      return sendCommentRetentionNotice(
        db,
        row,
        now,
        commentRetentionNotifier,
        (workspaceId) => workspaceRegionDb(regions, workspaceId),
        (workspaceId) => workspaceRegionBucket(regions, workspaceId),
      );
    case "comment_tombstones":
      // Written in the regional batch that deleted the threads (a separate regional database).
      return writeCommentTombstones(db, row);
    case "retention_notice":
      if (!retentionNotifier) throw new Error("retention_notice needs the retention notifier");
      return sendRetentionNotice(db, row, now, retentionNotifier, (workspaceId) =>
        workspaceRegionDb(regions, workspaceId),
      );
    case "thread_issue":
      // Thrown, not reported done: the row stays and the job runs again where the network is.
      if (!issues) throw new Error("thread_issue needs the integration deps");
      return runThreadIssue(db, row, now, issues);
    case "audit_stream":
      // Without the deps or the key the job ends instead of being redelivered forever; the scan
      // gives the stream a job again once streams are switched on with a key (decision 0019).
      if (!auditStreams || auditStreams.keys.length === 0) return "stale";
      return deliverAuditStream(db, row, now, auditStreams);
    case "plan_grace_notice":
      // Thrown, not reported done: the row stays and the job runs again where both are bound.
      if (!graceNotifier) throw new Error("plan_grace_notice needs the grace notifier");
      if (!access) throw new Error("plan_grace_notice needs the access log database");
      return sendGraceNotice(db, access, row, now, graceNotifier);
    case "moderation_notice":
      // Thrown, not reported done: the row stays and the job runs again where the sender is.
      if (!moderationNotifier) throw new Error("moderation_notice needs the moderation notifier");
      return sendModerationNotice(db, bucket, row, now, moderationNotifier);
    case "legal_hold_release":
      // What a hold deferred (legal-holds.ts); the access log is on the job's own region.
      return runHoldRelease(db, access, row.subject ?? "", now);
    case "report_outcome":
      if (!reportOutcomeNotifier) throw new Error("report_outcome needs the report notifier");
      return sendReportOutcome(db, row, now, reportOutcomeNotifier);
    case "suggestion_accept":
    case "draft_publish":
      // Thrown, not reported done: the row stays and runs again once suggestions are on.
      if (!suggestions?.enabled) throw new Error(`${row.topic} needs suggestions switched on`);
      return runAcceptance(db, bucket, row, now);
    case "suggestion_carry":
      if (!suggestions?.enabled) throw new Error("suggestion_carry needs suggestions switched on");
      return runSuggestionCarry(db, bucket, row, now, suggestions.contentDomain);
    case "change_list_check":
      if (!suggestions?.enabled) throw new Error("change_list_check needs suggestions switched on");
      return runChangeListCheck(db, bucket, row, now, suggestions.contentDomain);
    // Artifact data (decision 0026): each throws without the binding, so the row stays.
    case "data_fence":
      return runDataFence(db, data, row, now);
    case "data_erase":
      return runDataErase(db, bucket, data, row, now);
    case "data_author_erasure":
      return runDataAuthorErasure(db, bucket, data, row, now);
    case "data_reconcile":
      return runDataReconcile(db, bucket, data, row, now);
    case "data_resolve":
      return runDataResolve(db, bucket, data, row, now);
    case "data_export":
      return runDataExport(db, bucket, data, row, now);
    case "data_audit":
      return runDataAudit(db, data, row, now);
    case "data_reset":
      return runDataReset(db, data, row, now);
    case "data_own_erasure":
      return runDataOwnErasure(db, data, row, now);
  }
}

/** Purges an artifact only while it is still in the `purging` state the job was claimed with. */
async function purgeClaimed(
  db: RegionalDb,
  bucket: R2Bucket,
  artifactId: string,
  generation: number,
  now: number,
): Promise<JobOutcome> {
  const [artifact] = await db
    .select({ state: schema.artifacts.state, generation: schema.artifacts.lifecycleGeneration })
    .from(schema.artifacts)
    .where(eq(schema.artifacts.id, artifactId));
  if (!artifact) return "done";
  if (artifact.state !== "purging" || artifact.generation !== generation) return "stale";
  await deleteArtifactData(db, bucket, artifactId, now);
  return "done";
}

/**
 * Deletes R2 objects whose rows a committed batch already deleted. Keys are content addressed,
 * so a key that has a row again (the same bytes uploaded since, or a brand's logo named again)
 * is kept.
 */
async function deleteUnreferencedKeys(db: Db, bucket: R2Bucket, keys: string[]) {
  for (let i = 0; i < keys.length; i += IN_CHUNK) {
    const chunk = keys.slice(i, i + IN_CHUNK);
    const kept = new Set(
      (
        await db
          .select({ key: schema.objects.r2Key })
          .from(schema.objects)
          .where(inArray(schema.objects.r2Key, chunk))
      ).map((row) => row.key),
    );
    // A logo key is kept while a brand names it again (the same logo uploaded since).
    const logos = chunk.filter((key) => key.startsWith("brands/"));
    if (logos.length > 0) {
      const b = schema.ownerBrands;
      const named = sql<string>`'brands/' || ${b.ownerId} || '/' || ${b.logoSha256}`;
      for (const row of await db.select({ key: named }).from(b).where(inArray(named, logos))) {
        kept.add(row.key);
      }
    }
    // A comment attachment's key is kept while a row names it again (a restore, decision 0029).
    const files = chunk.filter(isAttachmentKey);
    if (files.length > 0) {
      const ca = schema.commentAttachments;
      const named = sql<string>`'attachments/' || ${ca.artifactId} || '/' || ${ca.id}`;
      for (const row of await db.select({ key: named }).from(ca).where(inArray(named, files))) {
        kept.add(row.key);
      }
    }
    const gone = chunk.filter((key) => !kept.has(key));
    if (gone.length > 0) await bucket.delete(gone);
  }
}
