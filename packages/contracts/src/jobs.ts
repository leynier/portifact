// Shapes that cross the jobs Worker's boundaries: messages on the `portifact-jobs` queue, the
// payloads of outbox rows, and the tombstone markers the operator exports before restoring a
// backup and applies after it (docs/operations.md).
import { z } from "zod";
import {
  DataFence,
  DataOwnerId,
  ExportCursor,
  OperationId,
  QuarantineResolution,
  ReviewedQuarantine,
  VisitorId,
} from "./artifact-data.ts";
import { Region } from "./workspaces.ts";

export const OutboxTopic = z.enum([
  "purge_artifact",
  "account_deletion",
  "delete_objects",
  "abort_multipart",
  "erase_access_events",
  "expiry_notice",
  "comment_notice",
  "owner_retention",
  "webhook_delivery",
  "delete_custom_hostname",
  "workspace_deletion",
  "access_history_move",
  "domain_notice",
  "search_index",
  "review_notice",
  "workspace_policy",
  "directory_notice",
  "thread_issue",
  "plan_region",
  "audit_stream",
  "retention_notice",
  "plan_grace_notice",
  "comment_retention_notice",
  "comment_tombstones",
  "moderation_notice",
  "report_outcome",
  "legal_hold_release",
  "suggestion_accept",
  "draft_publish",
  "suggestion_carry",
  "change_list_check",
  "data_fence",
  "data_erase",
  "data_author_erasure",
  "data_reconcile",
  "data_resolve",
  "data_export",
  "data_audit",
  "data_rights_request",
  "data_reset",
  "data_own_erasure",
  "release_objects",
]);
export type OutboxTopic = z.infer<typeof OutboxTopic>;

/**
 * A queue message only points at its outbox row; the row is the job's source of truth. Every
 * control database has its own outbox (decision 0005), so `region` names the database the row is
 * in; a message without it is the default region's, which is also the global database's, so the
 * messages queued before a second region existed keep working.
 */
export const JobMessage = z.strictObject({
  id: z.number().int().positive(),
  topic: OutboxTopic,
  region: Region.optional(),
});
export type JobMessage = z.infer<typeof JobMessage>;

/** Keys one `delete_objects` job may name; a larger release writes several. */
export const DELETE_OBJECTS_KEYS_MAX = 100;
/** Payload of a `delete_objects` job: the R2 keys whose rows its batch deleted. */
export const DeleteObjectsPayload = z.object({
  keys: z.array(z.string().min(1).max(200)).max(DELETE_OBJECTS_KEYS_MAX),
});

/**
 * When the files of a closed first publish are released: its presigned upload links (15 minutes)
 * have expired by then, so no late upload leaves bytes in storage that no row points at.
 */
export const RELEASE_OBJECTS_DELAY_MS = 20 * 60_000;
/** The files one `release_objects` job names; the orphan sweep finds any beyond them. */
export const RELEASE_OBJECTS_MAX = 2_000;
/** Payload of a `release_objects` job: hashes of its subject's files that may have no use left. */
export const ReleaseObjectsPayload = z.strictObject({
  hashes: z
    .array(z.string().regex(/^[0-9a-f]{64}$/))
    .min(1)
    .max(RELEASE_OBJECTS_MAX),
});

/**
 * Payload of an `erase_access_events` job: whether its subject is a purged artifact (its whole
 * access log goes) or a deleted account (its openings of other people's artifacts go).
 */
export const EraseAccessEventsPayload = z.strictObject({
  kind: z.enum(["artifact", "user"]),
});
export type EraseAccessEventsPayload = z.infer<typeof EraseAccessEventsPayload>;

/**
 * Artifacts one expiry notice lists at most: a safety cap on the payload (a queue message) and the
 * email, not a plan limit. An owner with more expiring at once gets the rest, soonest first, in
 * the next notices (one a day while they stay inside the notice window).
 */
export const EXPIRY_NOTICE_ARTIFACTS_MAX = 1_000;

/**
 * Payload of an `expiry_notice` job (its subject is the owner): the artifacts it tells the owner
 * about, each with the expiry it was scheduled for. The job skips an artifact whose expiry changed
 * since (renewed or published again) or that is no longer active.
 */
export const ExpiryNoticePayload = z.strictObject({
  artifacts: z
    .array(
      z.strictObject({
        id: z.string().min(1).max(200),
        expiresAt: z.number().int().nonnegative(),
      }),
    )
    .min(1)
    .max(EXPIRY_NOTICE_ARTIFACTS_MAX),
});
export type ExpiryNoticePayload = z.infer<typeof ExpiryNoticePayload>;

/**
 * Threads one comment notice covers at most: a safety cap on the payload (a queue message), not a
 * plan limit. Activity past it stays pending and goes in the recipient's next notice.
 */
export const COMMENT_NOTICE_THREADS_MAX = 200;

/**
 * Payload of a `comment_notice` job (its subject is the recipient's user ID): the threads with new
 * activity and what happened in each. IDs and counts only, never comment text or authors. The job
 * counts only the threads the recipient may still see when it sends.
 */
export const CommentNoticePayload = z.strictObject({
  /** Unique per scheduling; the scan's batch consumes the pending rows only for its own job. */
  claim: z.string().min(1).max(100),
  threads: z
    .array(
      z.strictObject({
        artifactId: z.string().min(1).max(200),
        threadId: z.string().min(1).max(200),
        /** 1 when the thread is new. */
        created: z.number().int().min(0).max(1),
        replies: z.number().int().min(0).max(200),
        /** 1 when the thread was resolved. */
        resolved: z.number().int().min(0).max(1),
      }),
    )
    .min(1)
    .max(COMMENT_NOTICE_THREADS_MAX),
});
export type CommentNoticePayload = z.infer<typeof CommentNoticePayload>;

const reviewNoticeId = z.string().min(1).max(200);

/**
 * Payload of a `review_notice` job (approval reviews, decision 0013, "Emails"). The write's batch
 * adds one `event` job (its subject is the request): who was asked (the reviewers added at
 * `addedAt`) or which final status the version reached. The job fans it out into one `send` job
 * per recipient account (its subject is the account), which sends one email. IDs, a time and a
 * status only: never an address, a name or a note.
 */
export const ReviewNoticePayload = z.union([
  z.strictObject({
    stage: z.literal("event"),
    kind: z.literal("requested"),
    versionId: reviewNoticeId,
    /** The reviewers asked are those added at this time. */
    addedAt: z.number().int().nonnegative(),
  }),
  z.strictObject({
    stage: z.literal("event"),
    kind: z.literal("completed"),
    versionId: reviewNoticeId,
    status: z.enum(["approved", "changes_requested"]),
    /** Whose verdict made it final, when one did: they are not told about their own act. */
    actorId: reviewNoticeId.nullable(),
  }),
  z.strictObject({
    stage: z.literal("send"),
    kind: z.enum(["requested", "completed"]),
    requestId: reviewNoticeId,
    artifactId: reviewNoticeId,
    versionId: reviewNoticeId,
    status: z.enum(["approved", "changes_requested"]).nullable(),
  }),
]);
export type ReviewNoticePayload = z.infer<typeof ReviewNoticePayload>;

/**
 * Payload of a `domain_notice` job (its subject is the owner): the custom domains a plan that
 * ended will stop covering, and when (decision 0006, section 7). Hostnames only.
 */
export const DomainNoticePayload = z.strictObject({
  hostnames: z.array(z.string().min(1).max(253)).min(1).max(100),
  detachAt: z.number().int().nonnegative(),
});
export type DomainNoticePayload = z.infer<typeof DomainNoticePayload>;

/**
 * One purged or deleted artifact or account, a revoked share link, a removed webhook or a removed
 * or lapsed workspace email domain (by row ID), a deleted workspace group or a removed group
 * membership (by row ID, decision 0014) or a removed single sign-on provider (by row ID,
 * decision 0016), a removed issue integration connection (decision 0018) or a removed audit
 * stream (decision 0019), that a restored backup must not bring back.
 */
export const TombstoneMarker = z.strictObject({
  kind: z.enum([
    "artifact",
    "account",
    "share_link",
    "workspace",
    "webhook",
    "service_token",
    "workspace_domain",
    "workspace_group",
    "workspace_group_member",
    "workspace_sso",
    "scim_token",
    "scim_user",
    "workspace_invitation",
    "workspace_member",
    "integration_connection",
    "audit_stream",
    "comment_thread",
    "github_trust_rule",
    "comment_message",
    "workspace_member_left",
    "notice_opt_out",
    "comment_notice_mute",
    "session",
    "oauth_token",
    "oauth_grant",
    "suggestion_withdrawn",
    "suggestion_rejected",
    "edit_draft",
    "data_grant",
    "comment_attachment",
  ]),
  id: z.string().min(1).max(200),
  deletedAt: z.number().int().nonnegative(),
});
export type TombstoneMarker = z.infer<typeof TombstoneMarker>;

/**
 * A legal hold, as `export-tombstones` writes it next to the markers (one JSON line each) and
 * `apply-tombstones` puts back before anything else, so a restore never loses a hold, never
 * brings back one that was released, and never lets a re-applied deletion take a held artifact.
 */
export const LegalHoldLine = z.strictObject({
  legalHold: z.strictObject({
    id: z.string().regex(/^hold_[0-9a-f]{32}$/),
    artifactId: z.string().min(1).max(200),
    ownerId: z.string().min(1).max(200),
    ownerEmail: z.string().max(254).nullable(),
    reason: z.string().min(1).max(40),
    ground: z.string().min(1).max(500),
    createdAt: z.number().int().nonnegative(),
    releaseAt: z.number().int().nonnegative().nullable(),
    releasedAt: z.number().int().nonnegative().nullable(),
  }),
});
export type LegalHoldLine = z.infer<typeof LegalHoldLine>;

/**
 * Payload of a `suggestion_accept` or `draft_publish` job (decision 0027, "Producing the new
 * version"): the attempt it runs and the content domain the plan resolved link destinations
 * against, so the job rebuilds the plan the person confirmed. Its subject is the artifact.
 */
export const AcceptancePayload = z.strictObject({
  attemptId: z.string().min(1).max(64),
  contentDomain: z.string().min(1).max(253),
});
export type AcceptancePayload = z.infer<typeof AcceptancePayload>;

/**
 * Payload of a `suggestion_carry` or `change_list_check` job: the version that became current
 * (the job does nothing once another one is), and for a check, the item it resumes after. Its
 * subject is the artifact.
 */
export const VersionJobPayload = z.strictObject({
  versionId: z.string().min(1).max(64),
  after: z.string().max(64).optional(),
});
export type VersionJobPayload = z.infer<typeof VersionJobPayload>;
// Artifact data jobs (decision 0026, delivery 4). Each carries what its envelope needs from the
// batch that wrote it (`artifact_data` and the artifact's owner), because that batch may also
// delete the rows it read (a purge). The subject is the artifact.

const DataCount = z.number().int().nonnegative();

/**
 * Payload of a `data_fence` job: a hold, its release or a transfer, told to the artifact's object
 * under the owner the object knows (the old one for a transfer) and the epoch the batch raised.
 */
export const DataFencePayload = z.strictObject({
  ownerId: DataOwnerId,
  generation: DataCount,
  epoch: DataCount,
  fence: DataFence,
  /**
   * A corrective's claim (`holdCorrective`): the batch that writes the job raises D1's epoch only
   * when this row, with this unique value, was written in it.
   */
  claim: OperationId.optional(),
});
export type DataFencePayload = z.infer<typeof DataFencePayload>;

/**
 * Payload of a `data_erase` job: the whole erase a purge requires (an account's or workspace's
 * deletion purges its artifacts the same way). Why the artifact went (`RequiredErase`) is read
 * when the job runs, from the owner's deletion row or tombstone.
 */
export const DataErasePayload = z.strictObject({
  ownerId: DataOwnerId,
  generation: DataCount,
  epoch: DataCount,
  /**
   * The erase ID this job prepares, written into the row before its first prepare, so a retry
   * after a crash finishes the same erase (and recognizes it committed) instead of starting another.
   */
  eraseId: OperationId.optional(),
  /**
   * The wait after a cancelled or refused erase ID: the job prepares its new ID only from this
   * time on, whenever it is delivered (a queued redelivery included), and keeps itself until then.
   */
  notBefore: DataCount.optional(),
});
export type DataErasePayload = z.infer<typeof DataErasePayload>;

/**
 * Payload of a `data_author_erasure` job: a deleted account's documents in one artifact, by the
 * visitor ID its retired journal entry holds. The envelope is read from `artifact_data` when the
 * job runs: the artifact outlives the account.
 */
export const DataAuthorErasurePayload = z.strictObject({
  userId: z.string().min(1).max(200),
  visitorId: VisitorId,
});
export type DataAuthorErasurePayload = z.infer<typeof DataAuthorErasurePayload>;

/**
 * Payload of a `data_own_erasure` job: a person's erasure of what they saved in one artifact, by
 * the visitor ID the journal names them by and the request (`write_id`) that started this run.
 */
export const DataOwnErasurePayload = z.strictObject({
  visitorId: VisitorId,
  writeId: z.string().min(16).max(64),
  /** The request's time: the object erases only what was saved or edited at or before it. */
  before: z.number().int().nonnegative(),
  /** Where the next chunk's edit scan starts; absent from the beginning. */
  editsAfter: z.object({ collection: z.string(), id: z.string() }).nullable().optional(),
});
export type DataOwnErasurePayload = z.infer<typeof DataOwnErasurePayload>;

/**
 * Payload of a `data_reconcile` job (one per region, written by the operator after a restore):
 * where the walk of the region's inventory and then of its journal resumes.
 */
export const DataReconcilePayload = z.strictObject({
  phase: z.enum(["inventory", "journal"]),
  cursor: z.string().max(1024).nullable(),
});
export type DataReconcilePayload = z.infer<typeof DataReconcilePayload>;

/**
 * Payload of a `data_resolve` job: the operator's resolution of one quarantine, with its ID and
 * the state the operator reviewed (`data-findings`), so a delayed row or a stale review conflicts.
 */
export const DataResolvePayload = z.strictObject({
  decision: QuarantineResolution,
  resolutionId: OperationId,
  expected: ReviewedQuarantine,
});
export type DataResolvePayload = z.infer<typeof DataResolvePayload>;

/**
 * Payload of a `data_export` job: the operator's export of an artifact's data to the region's
 * bucket, one page per run, under `key` with the page number appended.
 */
export const DataExportPayload = z.strictObject({
  key: z.string().regex(/^system\/data-exports\/[A-Za-z0-9_.:-]{1,200}$/),
  after: ExportCursor.nullable(),
  page: DataCount,
});
export type DataExportPayload = z.infer<typeof DataExportPayload>;

/**
 * Payload of a `data_audit` job (decision 0026, "Audit with durable states"), written before an
 * owner-side mutation reaches the object: the envelope the mutation carried, who made it and its
 * operation ID. The job settles the operation with the object and records its audit event, or
 * records it aborted so a late arrival cannot commit. `subject` is the artifact.
 */
export const DataAuditPayload = z.strictObject({
  ownerId: DataOwnerId,
  generation: DataCount,
  epoch: DataCount,
  /**
   * The acting user or service token, as the audit event names it, or `system:erasure` for an
   * author erasure chunk (recorded with the system as actor).
   */
  actor: z.string().min(1).max(128),
  opId: OperationId,
});
export type DataAuditPayload = z.infer<typeof DataAuditPayload>;

/**
 * Payload of a `data_reset` job: the owner's erase of all an artifact's data (decision 0026),
 * written in the batch of its D1 claim and run by the request itself, the job finishing a reset a
 * crash left prepared. The erase ID is the claim's operation ID.
 */
export const DataResetPayload = z.strictObject({
  ownerId: DataOwnerId,
  generation: DataCount,
  epoch: DataCount,
  actor: z.string().min(1).max(128),
  eraseId: OperationId,
});
export type DataResetPayload = z.infer<typeof DataResetPayload>;

/**
 * What an owner's erase claim bound at confirmation (`data_operations.target`): the owner,
 * generation and epoch it was authorized for, and `done`, the generation it reached once D1
 * followed it.
 */
export const DataResetTarget = z.object({
  ownerId: DataOwnerId,
  generation: DataCount,
  epoch: DataCount,
  done: DataCount.optional(),
});
export type DataResetTarget = z.infer<typeof DataResetTarget>;
