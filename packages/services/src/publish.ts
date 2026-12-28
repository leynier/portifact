// Publishing use cases: prepare an upload (validate, deduplicate, admit and reserve) and commit
// it (verify the uploaded bytes, then switch the current version atomically). Adapters (API,
// MCP, CLI flows) call these; they never reimplement the rules.
import {
  type AccessMode,
  type ArtifactType,
  LIMITS,
  PublishKey,
  RELEASE_OBJECTS_DELAY_MS,
  RELEASE_OBJECTS_MAX,
} from "@portifact/contracts";
import { bothSides, type Db, type RegionalDb, schema } from "@portifact/db";
import {
  type Actor,
  authorize,
  checkDocumentManifest,
  checkPublish,
  checkPublishCapacity,
  checkPublishKeyReach,
  checkRenderedVersion,
  checkSourceOrigin,
  DEFAULT_MULTIPART,
  DOCUMENT_CONTENT_TYPES,
  type DocumentType,
  entitlements,
  fail,
  isDocumentType,
  type MultipartConfig,
  nextExpiry,
  ok,
  policyExpiry,
  type Result,
  type SourceOriginInput,
  uncappedExpiry,
  validateManifestPaths,
} from "@portifact/domain";
import { and, eq, gte, inArray, isNull, or, type SQL, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { newArtifactDefaults } from "./account-settings.ts";
import { actorOn, authorizeOn, authorizeUploadOn } from "./actors.ts";
import { moveApprovalReview } from "./approval-reviews.ts";
import { auditEvent } from "./audit.ts";
import { platformProtection } from "./budget.ts";
import { searchIndexJob } from "./content-search.ts";
import { claimNewArtifactId } from "./directory.ts";
import {
  type DocumentRendering,
  renderDocument,
  renderingStatements,
  storeRenderings,
} from "./documents.ts";
import { accountSuspension } from "./moderation.ts";
import {
  abortMultipartJob,
  abortOpened,
  assembleObject,
  type MultipartState,
  multipartStates,
  openMultipartUploads,
} from "./multipart.ts";
import { hex, objectKey } from "./objects.ts";
import { ownerEntitlements, ownerPlanRecord } from "./plans.ts";
import { jsonColumn, jsonRows, jsonValues } from "./shapes.ts";
import { suggestionVersionJobs } from "./suggestion-versions.ts";
import { OPEN_UPLOAD_STATES } from "./usage.ts";
import { markWebhookEvent } from "./webhook-activity.ts";

export { objectKey } from "./objects.ts";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const UPLOAD_TTL_MS = 24 * HOUR_MS;
const SHA256 = /^[0-9a-f]{64}$/;
/** D1 allows at most 100 bound parameters per statement. */
const LOOKUP_CHUNK = 90;
/** Manifest kinds the client uploads; the server writes the others when it renders. */
const UPLOADED_KINDS: ("published" | "source")[] = ["published", "source"];

export interface ManifestEntry {
  path: string;
  kind: "published" | "source";
  sha256: string;
  size: number;
  contentType: string;
}

export interface PrepareInput {
  /** The signed-in user; their role on the owner decides whether they may publish. */
  userId: string;
  /**
   * The owner a new artifact is created for; the user's personal space when omitted. Ignored
   * with `artifactId`, whose owner it is.
   */
  targetOwnerId?: string | undefined;
  /** Existing artifact to update; omitted to create a new one. */
  artifactId?: string;
  type: ArtifactType;
  name: string;
  entrypoint: string;
  /** The version the client based its changes on (`null` for a new artifact). */
  baseVersionId: string | null;
  files: ManifestEntry[];
  /** Declared git origin of the source files; owner-only metadata of the version. */
  sourceOrigin?: SourceOriginInput | undefined;
  /**
   * A stable publish key (decision 0011): the owner's artifact with this key is updated (from its
   * current version), or a new one is created with it. Not with `artifactId`.
   */
  key?: string | undefined;
  /**
   * The version and upload IDs of a server publish (decision 0027, `publishFromPlan`): keyed by
   * the acceptance attempt, so a retried job finds the version it prepared. Never from a client.
   */
  serverIds?: { versionId: string; sessionId: string } | undefined;
  now: number;
}

export interface PendingUpload {
  sha256: string;
  size: number;
  r2Key: string;
  /** Set when the object is uploaded in parts; the parts go to its staging key. */
  multipart?: MultipartState;
}

/** A client that uploads large objects in parts, and the storage that opens the uploads. */
export interface MultipartOption {
  bucket: R2Bucket;
  config?: MultipartConfig;
}

export interface PreparedUpload {
  artifactId: string;
  versionId: string;
  versionNumber: number;
  sessionId: string;
  expiresAt: number;
  /** Objects the client must upload; the rest are already stored for this account. */
  uploads: PendingUpload[];
}

function newId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replaceAll("-", "")}`;
}

/** Validates the manifest and normalizes its paths, separately for published files and sources. */
export function validateManifest(
  input: Pick<PrepareInput, "files" | "entrypoint">,
): Result<ManifestEntry[]> {
  if (input.files.length === 0) return fail("invalid_input", "The manifest has no files.");
  if (input.files.length > LIMITS.filesPerVersion) {
    return fail("quota_exceeded", `A version can hold at most ${LIMITS.filesPerVersion} files.`);
  }
  const normalized: ManifestEntry[] = [];
  for (const kind of ["published", "source"] as const) {
    const entries = input.files.filter((file) => file.kind === kind);
    const paths = validateManifestPaths(entries.map((file) => file.path));
    if (!paths.ok) return paths;
    entries.forEach((entry, index) => {
      normalized.push({ ...entry, path: paths.value[index] as string });
    });
  }
  for (const file of normalized) {
    if (!SHA256.test(file.sha256)) return fail("invalid_input", `${file.path}: invalid SHA-256.`);
    if (!Number.isSafeInteger(file.size) || file.size < 0) {
      return fail("invalid_input", `${file.path}: invalid size.`);
    }
    if (file.contentType.length === 0 || file.contentType.length > 255) {
      return fail("invalid_input", `${file.path}: invalid content type.`);
    }
  }
  const entrypoint = validateManifestPaths([input.entrypoint]);
  if (
    !entrypoint.ok ||
    !normalized.some((file) => file.kind === "published" && file.path === entrypoint.value[0])
  ) {
    return fail("invalid_input", "The entrypoint must be one of the published files.");
  }
  return ok(normalized);
}

/** The entrypoint's normalized path; `validateManifest` has already accepted it. */
function normalizedEntrypoint(raw: string): string {
  const result = validateManifestPaths([raw]);
  return result.ok ? (result.value[0] ?? raw) : raw;
}

/**
 * Checks a document manifest and stores its original with the document's MIME type, whatever
 * the client sent, so the download can never be served as HTML.
 */
function documentManifest(
  type: DocumentType,
  entrypoint: string,
  files: ManifestEntry[],
): Result<ManifestEntry[]> {
  const checked = checkDocumentManifest(type, entrypoint, files);
  if (!checked.ok) return checked;
  return ok(
    files.map((file) =>
      file.kind === "published" && file.path === entrypoint
        ? { ...file, contentType: DOCUMENT_CONTENT_TYPES[type] }
        : file,
    ),
  );
}

async function existingObjects(db: Db, ownerId: string, hashes: string[]): Promise<Set<string>> {
  const found = new Set<string>();
  for (let i = 0; i < hashes.length; i += LOOKUP_CHUNK) {
    const chunk = hashes.slice(i, i + LOOKUP_CHUNK);
    const rows = await db
      .select({ sha256: schema.objects.sha256 })
      .from(schema.objects)
      .where(
        and(
          eq(schema.objects.ownerId, ownerId),
          inArray(schema.objects.sha256, chunk),
          // Only bytes already verified count as stored. A pending object from another open
          // upload may never arrive, so this publish gets its own upload target for it.
          eq(schema.objects.state, "verified"),
        ),
      );
    for (const row of rows) found.add(row.sha256);
  }
  return found;
}

/** Sum of an account's usage events of one kind since `since`, for the 24-hour limits. */
export async function windowSum(
  db: Db,
  ownerId: string,
  kind: "publish" | "new_files" | "new_bytes",
  since: number,
) {
  const [row] = await db
    .select({ total: sql<number>`coalesce(sum(${schema.usageEvents.amount}), 0)` })
    .from(schema.usageEvents)
    .where(
      and(
        eq(schema.usageEvents.ownerId, ownerId),
        eq(schema.usageEvents.kind, kind),
        gte(schema.usageEvents.at, since),
      ),
    );
  return Number(row?.total ?? 0);
}

function monthStart(now: number): number {
  const date = new Date(now);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
}

/** Validates, deduplicates and admits a publish, then reserves its capacity in one transaction. */
export async function preparePublish(
  db: RegionalDb,
  input: PrepareInput,
  multipart?: MultipartOption,
  /** Draws new artifact IDs; only tests replace it. */
  drawArtifactId?: () => string,
  /** Set on the second try of a keyed publish that lost the race to create the artifact. */
  keyRetry = false,
): Promise<Result<PreparedUpload>> {
  if (input.key !== undefined) {
    if (input.artifactId) {
      return fail("invalid_input", "Send an artifact ID or a key, not both.");
    }
    if (!PublishKey.safeParse(input.key).success) {
      return fail(
        "invalid_input",
        "A key is 1 to 128 letters, digits, dots, underscores, slashes or hyphens, starting with a letter or digit.",
      );
    }
  }
  const validated = validateManifest(input);
  if (!validated.ok) return validated;
  const entrypoint = normalizedEntrypoint(input.entrypoint);
  const manifest = isDocumentType(input.type)
    ? documentManifest(input.type, entrypoint, validated.value)
    : validated;
  if (!manifest.ok) return manifest;
  if (input.sourceOrigin) {
    const sources = manifest.value.filter((file) => file.kind === "source").length;
    const origin = checkSourceOrigin(input.sourceOrigin, sources);
    if (!origin.ok) return origin;
  }
  const name = input.name.trim();
  if (name.length === 0 || name.length > 200)
    return fail("invalid_input", "Name must be 1 to 200 characters.");
  if (await accountSuspension(db, input.userId)) return suspendedAccount();

  let artifactId = input.artifactId;
  let versionNumber = 1;
  let actor: Actor;
  if (artifactId) {
    const [artifact] = await db
      .select()
      .from(schema.artifacts)
      .where(eq(schema.artifacts.id, artifactId))
      .limit(1);
    // An artifact of an owner the user has no role on looks the same as a missing one.
    if (!artifact) return missingArtifact();
    const allowed = await authorizeOn(db, input.userId, artifact, "update", missingArtifact);
    if (!allowed.ok) return allowed;
    actor = allowed.value;
    if (artifact.type !== input.type) {
      return fail(
        "invalid_input",
        "The artifact type cannot change; publish a new artifact instead.",
      );
    }
    if (artifact.state !== "active" && artifact.state !== "draft") {
      return fail("artifact_archived", "Restore the artifact before publishing to it.");
    }
    // Without a base the conflict below would be misleading: say what is missing instead. An
    // artifact with no current version yet (a draft) is still published to without one.
    if (input.baseVersionId === null && artifact.currentVersionId !== null) {
      return fail(
        "invalid_input",
        "baseVersionId is required to update an artifact: pass its currentVersionId from get_artifact, or publish with key instead.",
      );
    }
    if (artifact.currentVersionId !== input.baseVersionId) {
      return fail(
        "version_conflict",
        "The artifact changed since your last read. Fetch it and try again.",
      );
    }
    const [last] = await db
      .select({ number: sql<number>`coalesce(max(${schema.versions.number}), 0)` })
      .from(schema.versions)
      .where(eq(schema.versions.artifactId, artifactId));
    versionNumber = Number(last?.number ?? 0) + 1;
  } else {
    const resolved = await actorOn(db.global, input.userId, input.targetOwnerId ?? input.userId);
    if (!resolved.ok) return resolved;
    const allowed = authorize(resolved.value, "publish");
    if (!allowed.ok) return allowed;
    actor = allowed.value;
    const reach = checkPublishKeyReach(actor.token, input.key);
    if (!reach.ok) return reach;
    if (input.key !== undefined) {
      const keyed = await artifactByKey(db, actor.ownerId, input.key);
      // The key names an artifact already: this publish is its next version.
      if (keyed) {
        return preparePublish(
          db,
          {
            ...input,
            key: undefined,
            artifactId: keyed.id,
            baseVersionId: keyed.currentVersionId,
          },
          multipart,
          drawArtifactId,
          true,
        );
      }
    }
  }
  // Quotas, storage and the plan are the owner's: a workspace's, or the user's own.
  const ownerId = actor.ownerId;
  const createsArtifact = !artifactId;
  // Budget protection (plan section 12): the brake stops new artifacts, the first step every upload.
  const capacity = checkPublishCapacity(
    (await platformProtection(db.global, input.now)).actions,
    createsArtifact,
  );
  if (!capacity.ok) return capacity;

  const unique = new Map<string, number>();
  for (const file of manifest.value) unique.set(file.sha256, file.size);
  const stored = await existingObjects(db, ownerId, [...unique.keys()]);
  const uploads: PendingUpload[] = [...unique]
    .filter(([sha256]) => !stored.has(sha256))
    .map(([sha256, size]) => ({ sha256, size, r2Key: objectKey(ownerId, sha256) }));

  const [usageRow] = await db
    .select()
    .from(schema.accountUsage)
    .where(eq(schema.accountUsage.ownerId, ownerId))
    .limit(1);
  const since = input.now - DAY_MS;
  const sameMonth = usageRow && usageRow.monthStartedAt === monthStart(input.now);
  const newBytes = uploads.reduce((sum, upload) => sum + upload.size, 0);
  const owner = await ownerEntitlements(db.global, ownerId, input.now);
  const admission = checkPublish(
    {
      activeArtifacts: usageRow?.activeArtifacts ?? 0,
      storedBytes: (usageRow?.storedBytes ?? 0) + (usageRow?.reservedBytes ?? 0),
      publishesLast24h: await windowSum(db, ownerId, "publish", since),
      openUploads: usageRow?.openUploads ?? 0,
      newFilesLast24h: await windowSum(db, ownerId, "new_files", since),
      newBytesLast24h: await windowSum(db, ownerId, "new_bytes", since),
      newObjectsThisMonth: sameMonth ? usageRow.newObjectsThisMonth : 0,
    },
    {
      createsArtifact,
      versionBytes: manifest.value
        .filter((file) => file.kind === "published")
        .reduce((sum, file) => sum + file.size, 0),
      files: manifest.value.length,
      newBytes,
      newFiles: uploads.length,
    },
    owner.limits,
  );
  if (!admission.ok) {
    return admission.detail === "open_uploads"
      ? openUploadsRefusal(db, ownerId, input.now, admission.message)
      : admission;
  }

  // A new artifact starts with the owner's defaults (access, comments, the bar); updates keep
  // the artifact's own policy.
  const policy = createsArtifact
    ? await newArtifactDefaults(db.global, actor, input.now, owner)
    : null;
  if (!artifactId) {
    // The ID is claimed in the global directory before the regional batch (decision 0005).
    const claimed = await claimNewArtifactId(
      db.global,
      actor.region,
      input.now,
      drawArtifactId,
      actor.ownerId,
    );
    // An owner being deleted answers like one that no longer exists.
    if (claimed === "owner_deleting") return fail("not_found", "Not found.");
    if (!claimed) return fail("version_conflict", "Try again.");
    artifactId = claimed;
  }
  const versionId = input.serverIds?.versionId ?? newId("ver");
  const sessionId = input.serverIds?.sessionId ?? newId("upl");
  const expiresAt = input.now + UPLOAD_TTL_MS;
  const reservation = admission.value;
  const publishedBytes = manifest.value
    .filter((file) => file.kind === "published")
    .reduce((sum, file) => sum + file.size, 0);

  const multipartRows = multipart
    ? await openMultipartUploads(multipart.bucket, {
        ownerId,
        sessionId,
        objects: uploads,
        config: multipart.config ?? DEFAULT_MULTIPART,
        now: input.now,
      })
    : [];

  try {
    await db.batch([
      db
        .insert(schema.accountUsage)
        .values({ ownerId: ownerId, monthStartedAt: monthStart(input.now) })
        .onConflictDoNothing(),
      db
        .update(schema.accountUsage)
        .set({
          // CHECK constraints reject this update if a concurrent admission took the capacity.
          activeArtifacts: sql`${schema.accountUsage.activeArtifacts} + ${reservation.activeSlots}`,
          reservedBytes: sql`${schema.accountUsage.reservedBytes} + ${reservation.bytes}`,
          openUploads: sql`${schema.accountUsage.openUploads} + 1`,
          newObjectsThisMonth: sameMonth ? sql`${schema.accountUsage.newObjectsThisMonth}` : sql`0`,
          monthStartedAt: monthStart(input.now),
          updatedAt: input.now,
        })
        .where(eq(schema.accountUsage.ownerId, ownerId)),
      ...(policy
        ? [
            db.insert(schema.artifacts).values({
              id: artifactId,
              ownerId,
              type: input.type,
              name,
              ...policy,
              externalKey: input.key ?? null,
              createdBy: input.userId,
              createdAt: input.now,
              updatedAt: input.now,
            }),
          ]
        : []),
      db.insert(schema.versions).values({
        id: versionId,
        artifactId,
        number: versionNumber,
        authorId: input.userId,
        entrypoint,
        publishedBytes,
        sourceBytes: manifest.value
          .filter((file) => file.kind === "source")
          .reduce((sum, file) => sum + file.size, 0),
        createdAt: input.now,
      }),
      // Files, objects and multipart uploads go as JSON: a version may hold far more of them than
      // D1 binds parameters. Every select lists the table's columns in schema order.
      ...jsonRows(
        manifest.value.map((file) => [
          file.kind,
          file.path,
          file.sha256,
          file.size,
          file.contentType,
        ]),
      ).map((rows) =>
        db
          .insert(schema.versionFiles)
          .select(
            sql`select ${versionId}, ${jsonColumn(0)}, ${jsonColumn(1)}, ${ownerId}, ${jsonColumn(2)}, ${jsonColumn(3)}, ${jsonColumn(4)} from ${rows}`,
          ),
      ),
      ...(input.sourceOrigin
        ? [
            db.insert(schema.sourceOrigins).values({
              versionId,
              commit: input.sourceOrigin.commit,
              branch: input.sourceOrigin.branch,
              remote: input.sourceOrigin.remote,
              dirty: input.sourceOrigin.dirty,
            }),
          ]
        : []),
      ...jsonRows(uploads.map((upload) => [upload.sha256, upload.size, upload.r2Key])).map((rows) =>
        db
          .insert(schema.objects)
          // `where true` keeps SQLite from reading the conflict clause as a join.
          .select(
            sql`select ${ownerId}, ${jsonColumn(0)}, ${jsonColumn(1)}, ${jsonColumn(2)}, 'pending', ${input.now} from ${rows} where true`,
          )
          .onConflictDoNothing(),
      ),
      db.insert(schema.uploadSessions).values({
        id: sessionId,
        ownerId,
        artifactId,
        versionId,
        baseVersionId: input.baseVersionId,
        reservedSlots: reservation.activeSlots,
        reservedBytes: reservation.bytes,
        reservedFiles: reservation.files,
        expiresAt,
        createdAt: input.now,
      }),
      ...jsonRows(
        multipartRows.map((row) => [
          row.sha256,
          row.r2Key,
          row.uploadId,
          row.partSize,
          row.partCount,
        ]),
      ).map((rows) =>
        db
          .insert(schema.multipartUploads)
          .select(
            sql`select ${sessionId}, ${jsonColumn(0)}, ${ownerId}, ${jsonColumn(1)}, ${jsonColumn(2)}, ${jsonColumn(3)}, ${jsonColumn(4)}, ${input.now} from ${rows}`,
          ),
      ),
    ]);
  } catch (error) {
    if (multipart) await abortOpened(multipart.bucket, multipartRows);
    // A concurrent first publish with the same key created the artifact: publish to it instead.
    if (input.key !== undefined && !keyRetry && causeIncludes(error, "artifacts.external_key")) {
      return preparePublish(db, input, multipart, drawArtifactId, true);
    }
    if (constraintFailed(error, "UNIQUE")) {
      return fail("version_conflict", "Another publish to this artifact started first. Try again.");
    }
    // The random ID belonged to a purged artifact (tombstoned IDs are refused by a trigger).
    if (causeIncludes(error, "artifact_id_tombstoned")) {
      return fail("version_conflict", "Try again.");
    }
    // CHECK constraints guard slots and bytes; a trigger guards the open uploads.
    const message = "Your account reached a limit while preparing this publish.";
    if (causeIncludes(error, "account_usage_open_uploads_limit")) {
      return openUploadsRefusal(db, ownerId, input.now, message);
    }
    if (constraintFailed(error, "CHECK")) return fail("quota_exceeded", message);
    throw error;
  }

  const planned = new Map(
    multipartRows.map((row) => [
      row.sha256,
      {
        uploadId: row.uploadId,
        key: row.r2Key,
        partSize: row.partSize,
        partCount: row.partCount,
        doneParts: [],
      } satisfies MultipartState,
    ]),
  );
  return ok({
    artifactId,
    versionId,
    versionNumber,
    sessionId,
    expiresAt,
    uploads: withMultipart(uploads, planned),
  });
}

/** The refusal of a publish while the owner has as many uploads open as it may. */
async function openUploadsRefusal(
  db: Db,
  ownerId: string,
  now: number,
  message: string,
): Promise<Result<never>> {
  const u = schema.uploadSessions;
  const [open] = await db
    .select({ count: sql<number>`count(*)`, newest: sql<number | null>`max(${u.createdAt})` })
    .from(u)
    .where(and(eq(u.ownerId, ownerId), inArray(u.state, OPEN_UPLOAD_STATES)));
  // One may have closed since the refusal: a slot is free now, however old the others are.
  const full = Number(open?.count ?? 0) >= LIMITS.concurrentUploads;
  const newest = full ? Number(open?.newest ?? now) : now;
  return {
    ok: false,
    code: "quota_exceeded",
    message,
    detail: "open_uploads",
    newestUploadSeconds: Math.max(0, Math.floor((now - newest) / 1000)),
  };
}

/** The owner's artifact holding a publish key: deleted and purging artifacts hold none. */
export async function artifactByKey(
  db: Db,
  ownerId: string,
  key: string,
): Promise<{ id: string; currentVersionId: string | null } | undefined> {
  const a = schema.artifacts;
  const [row] = await db
    .select({ id: a.id, currentVersionId: a.currentVersionId })
    .from(a)
    .where(
      and(
        eq(a.ownerId, ownerId),
        eq(a.externalKey, key),
        sql`${a.state} not in ('purging', 'deleted')`,
      ),
    )
    .limit(1);
  return row;
}

function withMultipart(
  uploads: PendingUpload[],
  states: Map<string, MultipartState>,
): PendingUpload[] {
  return uploads.map((upload) => {
    const state = states.get(upload.sha256);
    return state ? { ...upload, multipart: state } : upload;
  });
}

export interface CommitInput {
  /** The signed-in user; an admin or editor of the upload's owner may commit or cancel it. */
  userId: string;
  sessionId: string;
  now: number;
}

const missingUpload = () => fail<never>("not_found", "Upload not found.");
const missingArtifact = () => fail<never>("not_found", "Artifact not found.");
const suspendedAccount = () =>
  fail<never>(
    "forbidden",
    "Your account is suspended, so it cannot publish. Contact abuse@portifact.com.",
  );

/**
 * Whether the user may act on an upload of `ownerId`: an upload of an owner the user has no role
 * on answers like a missing one.
 */
async function authorizeUpload(
  db: RegionalDb,
  userId: string,
  session: { ownerId: string; artifactId: string },
): Promise<Result<Actor>> {
  return authorizeUploadOn(db, userId, session, "publish", missingUpload);
}

/**
 * What a server publish adds to the commit (decision 0027, "The acceptance claim"): the claim is
 * the batch's first statement, the switch runs only while `held` holds after it, and `completion`
 * (the change-list items, the suggestion's or draft's completion and its audit event) runs on the
 * switch like every other write of the batch.
 */
export interface ServerCommit {
  /**
   * The handle the commit batch runs on: `bothSides` when the region's database is the global
   * one, so the claim can name the accepting person's membership; the regional handle otherwise.
   */
  handle: Db;
  claim: BatchItem<"sqlite">;
  held: SQL;
  completion: (switched: SQL) => BatchItem<"sqlite">[];
  via: "suggestion" | "draft";
  /**
   * With a separate regional database, the accepting person's role read again from the global
   * one after every asynchronous step of the commit and right before its batch (fail closed); a
   * refusal closes the upload and answers `forbidden`. Absent with one database, where the claim
   * names the membership inside the batch.
   */
  stillActs?: () => Promise<boolean>;
  /** The SHA-256s the plan committed to for a document's rendering and block map; null else. */
  renderedSha256: string | null;
  blockMapSha256: string | null;
}

export interface CommittedPublish {
  artifactId: string;
  versionId: string;
  versionNumber: number;
  /** Null while the artifact is pinned. */
  expiresAt: number | null;
  /** Who can open it now: a publish never changes it, so a new artifact shows its defaults. */
  accessMode: AccessMode;
  /** Whether this publish created the artifact (its first version), not updated one. */
  created: boolean;
}

/** Workers run at most six R2 calls at once; more would only wait inside the runtime. */
const VERIFY_AT_ONCE = 6;

/**
 * Why an uploaded object cannot be committed, or null when its size and SHA-256 are the declared
 * ones. R2 stores the SHA-256 it verified at upload, so the metadata is enough; only an object
 * without one is read, and hashed as a stream.
 */
async function objectProblem(bucket: R2Bucket, expected: PendingFile): Promise<string | null> {
  const { sha256, size, r2Key } = expected;
  const wrongSize = (actual: number) => `${sha256} has ${actual} bytes, expected ${size}`;
  const head = await bucket.head(r2Key);
  if (!head) return `${sha256} is missing`;
  if (head.size !== size) return wrongSize(head.size);
  let actual = head.checksums.sha256;
  if (!actual) {
    const object = await bucket.get(r2Key);
    if (!object) return `${sha256} is missing`;
    // The object may have been replaced since the head.
    if (object.size !== size) {
      await object.body.cancel();
      return wrongSize(object.size);
    }
    const digest = new crypto.DigestStream("SHA-256");
    await object.body.pipeTo(digest);
    actual = await digest.digest;
  }
  return hex(actual) === sha256 ? null : `${sha256} does not match its hash`;
}

/**
 * Files a page of a listing must settle to be worth asking for. R2 prices a listing like a write,
 * 12.5 heads, so at twice that it is cheaper with the heads that run beside it.
 */
const LISTING_PAYS = 25;

type PendingFile = { sha256: string; size: number; r2Key: string };

/** Whether a listed object is the declared file: its size and the SHA-256 R2 verified, both there. */
function isDeclared(object: R2Object | undefined, { sha256, size }: PendingFile): boolean {
  const actual = object?.checksums.sha256;
  return actual !== undefined && object?.size === size && hex(actual) === sha256;
}

/**
 * Fills `found` with the problem of every file that has none yet. Many files are also looked up
 * in a listing of the owner's objects, up to 1,000 a call, which only ever settles a file that is
 * right: any other file, and every refusal, is left to `objectProblem`. Nobody knows how many
 * other objects the owner has, so the listing takes one of the six calls, from the first key,
 * while heads go on from the last: one that is slow, fails, carries no checksums or finds few of
 * the files is given up after a page and holds nothing back.
 */
async function checkStored(
  bucket: R2Bucket,
  ownerId: string,
  /** In the order of their hashes, as `unverifiedFiles` groups them. */
  files: PendingFile[],
  found: (string | null)[],
): Promise<void> {
  let waiting = [...files.entries()].filter(([index]) => found[index] === null);
  const heads = async () => {
    for (let next = waiting.pop(); next; next = waiting.pop()) {
      const [index, file] = next;
      found[index] = await objectProblem(bucket, file);
    }
  };
  const listing = async () => {
    let cursor: string | undefined;
    while (waiting.length >= LISTING_PAYS) {
      const page = await bucket.list({
        prefix: objectKey(ownerId, ""),
        ...(cursor ? { cursor } : {}),
      });
      const listed = new Map(page.objects.map((object) => [object.key, object]));
      const before = waiting.length;
      waiting = waiting.filter(([, file]) => !isDeclared(listed.get(file.r2Key), file));
      if (!page.truncated || before - waiting.length < LISTING_PAYS) return;
      cursor = page.cursor;
    }
  };
  const others = Promise.all(Array.from({ length: VERIFY_AT_ONCE - 1 }, heads));
  // The listing's call becomes one more for heads once it ends, or once they need no help.
  const last = Promise.race([listing().catch(() => {}), others]).then(heads);
  await Promise.all([others, last]);
}

/**
 * How long a commit distrusts the bytes of a file whose key a storage delete still names. Every
 * delete first reads that no row has the key (`releaseOrphans`, `deleteUnreferencedKeys`), so one
 * decided before the file's row existed is over long before this, and a later one keeps the key.
 * The job itself may stay for hours while storage fails; the wait must not.
 */
const LEAVING_MS = 5 * 60_000;

interface UploadedFile {
  sha256: string;
  size: number;
  /** Null when the owner has no row for the file: it was released before the prepare named it. */
  r2Key: string | null;
  /** 1 while a delete of these bytes from R2, decided before the row existed, may still land. */
  leaving: number;
}

/**
 * The files of an upload that are not stored and verified yet. A release writes its
 * `delete_objects` job with the rows it deletes and closes it once the bytes are gone, so a file
 * uploaded again meanwhile cannot be trusted while such a job names its key, for `LEAVING_MS` at
 * most. Any owner's job counts: a transferred artifact's rows keep the key they were stored under.
 */
function unverifiedFiles(
  db: Db,
  session: { versionId: string; ownerId: string },
  now: number,
): Promise<UploadedFile[]> {
  const [vf, o, job] = [schema.versionFiles, schema.objects, schema.outbox];
  return db
    .select({
      sha256: vf.sha256,
      size: sql<number>`coalesce(${o.size}, ${vf.size})`,
      r2Key: o.r2Key,
      leaving: sql<number>`coalesce(${o.createdAt} > ${now - LEAVING_MS} and ${o.r2Key} in (select "gone"."value" from ${job}, json_each(${job.payload}, '$.keys') as "gone" where ${job.topic} = 'delete_objects'), 0)`,
    })
    .from(vf)
    .leftJoin(o, and(eq(o.ownerId, session.ownerId), eq(o.sha256, vf.sha256)))
    .where(
      and(
        eq(vf.versionId, session.versionId),
        inArray(vf.kind, UPLOADED_KINDS),
        or(isNull(o.sha256), eq(o.state, "pending")),
      ),
    )
    .groupBy(vf.sha256);
}

/**
 * Asks for the files of an open upload that have no row any more: they become pending, reserved
 * like the ones it was prepared with, so its status lists them and the client can send them.
 * Counted only by the call that adds the rows.
 */
async function reclaimFiles(
  db: Db,
  session: { id: string; ownerId: string },
  lost: { sha256: string; size: number }[],
  now: number,
): Promise<Result<never>> {
  const [o, us, au] = [schema.objects, schema.uploadSessions, schema.accountUsage];
  const { id, ownerId } = session;
  const rows = JSON.stringify(
    lost.map(({ sha256, size }) => [sha256, size, objectKey(ownerId, sha256)]),
  );
  const source = sql`from json_each(${rows}) where not exists (select 1 from ${o} where ${o.ownerId} = ${ownerId} and ${o.sha256} = ${jsonColumn(0)}) and exists (select 1 from ${us} where ${us.id} = ${id} and ${us.state} in ('uploading', 'ready'))`;
  const bytes = sql`(select coalesce(sum(${jsonColumn(1)}), 0) ${source})`;
  try {
    await db.batch([
      db
        .update(au)
        .set({ reservedBytes: sql`${au.reservedBytes} + ${bytes}`, updatedAt: now })
        .where(eq(au.ownerId, ownerId)),
      db
        .update(us)
        .set({
          reservedBytes: sql`${us.reservedBytes} + ${bytes}`,
          reservedFiles: sql`${us.reservedFiles} + (select count(*) ${source})`,
        })
        .where(eq(us.id, id)),
      db
        .insert(o)
        .select(
          sql`select ${ownerId}, ${jsonColumn(0)}, ${jsonColumn(1)}, ${jsonColumn(2)}, 'pending', ${now} ${source}`,
        ),
    ]);
  } catch (error) {
    if (!constraintFailed(error, "CHECK")) throw error;
    await closeUploadSession(db, { ownerId, sessionId: id, now }, "failed");
    return fail("quota_exceeded", "Your account reached a limit while preparing this publish.");
  }
  const names = lost.map(({ sha256 }) => `${sha256} is missing`);
  return fail("upload_incomplete", `Some files are missing or invalid: ${names.join("; ")}.`);
}

/**
 * Verifies the uploaded objects and makes the version current. The switch is conditional on
 * the base version, and every other write is conditioned on that switch having happened, so a
 * concurrent publish produces a clean `version_conflict` with nothing half-applied.
 */
export async function commitPublish(
  db: RegionalDb,
  bucket: R2Bucket,
  input: CommitInput,
  /** Only for a server publish (`publishFromPlan`); a client commit never passes it. */
  server?: ServerCommit,
): Promise<Result<CommittedPublish>> {
  const su = schema.suspensions;
  const suspended = sql<number>`exists (select 1 from ${su} where ${su.kind} = 'account' and ${su.targetId} = ${input.userId} and ${su.liftedAt} is null)`;
  const [loaded] = await db
    .select({ session: schema.uploadSessions, suspended })
    .from(schema.uploadSessions)
    .where(eq(schema.uploadSessions.id, input.sessionId))
    .limit(1);
  if (!loaded) return missingUpload();
  const session = loaded.session;
  const allowed = await authorizeUpload(db, input.userId, session);
  if (!allowed.ok) return allowed;
  const ownerId = session.ownerId;
  if (session.state === "committed") {
    const [version] = await db
      .select()
      .from(schema.versions)
      .where(eq(schema.versions.id, session.versionId))
      .limit(1);
    const [artifact] = await db
      .select({ expiresAt: schema.artifacts.expiresAt, accessMode: schema.artifacts.accessMode })
      .from(schema.artifacts)
      .where(eq(schema.artifacts.id, session.artifactId))
      .limit(1);
    // Retrying a successful commit returns the same result instead of failing.
    return ok({
      artifactId: session.artifactId,
      versionId: session.versionId,
      versionNumber: version?.number ?? 0,
      expiresAt: artifact?.expiresAt ?? null,
      accessMode: artifact?.accessMode ?? "restricted",
      created: session.baseVersionId === null,
    });
  }
  if (session.state !== "uploading" && session.state !== "ready") {
    return fail("upload_incomplete", `This upload is ${session.state}; start a new one.`);
  }
  if (input.now >= session.expiresAt)
    return fail("upload_incomplete", "This upload expired; start a new one.");
  // The account may have been suspended since it prepared the upload, which stays open: a
  // reinstated account can still finish it within its 24 hours.
  if (Number(loaded.suspended) === 1) return suspendedAccount();

  const pending: PendingFile[] = [];
  const lost: UploadedFile[] = [];
  let leaving = false;
  for (const file of await unverifiedFiles(db, session, input.now)) {
    if (file.r2Key === null) lost.push(file);
    else pending.push({ ...file, r2Key: file.r2Key });
    leaving ||= file.leaving === 1;
  }
  if (lost.length > 0) return reclaimFiles(db, session, lost, input.now);
  // Asked before the bytes are checked: with no delete owed now, none can land after the check.
  if (leaving) return bytesLeaving();

  const multipart = await multipartStates(db, session.id);
  // By position in `pending`, so the message lists the problems in the same order every time.
  const found: (string | null)[] = pending.map(() => null);
  // Assembling streams a whole large object several times: one at a time.
  for (const [index, object] of pending.entries()) {
    const state = multipart.get(object.sha256);
    if (state) {
      found[index] = await assembleObject(db, bucket, {
        sessionId: session.id,
        sha256: object.sha256,
        size: object.size,
        r2Key: object.r2Key,
        state,
      });
    }
  }
  await checkStored(bucket, ownerId, pending, found);
  const problems = found.filter((problem) => problem !== null);
  if (problems.length > 0) {
    const done = await alreadyCommitted(db, bucket, input);
    if (done) return done;
    return fail("upload_incomplete", `Some files are missing or invalid: ${problems.join("; ")}.`);
  }

  const [version] = await db
    .select({
      number: schema.versions.number,
      entrypoint: schema.versions.entrypoint,
      publishedBytes: schema.versions.publishedBytes,
    })
    .from(schema.versions)
    .where(eq(schema.versions.id, session.versionId))
    .limit(1);
  // The owner's plan, so the webhook events below cost no read: with the artifact when the
  // region's database is the global one, as it always did; otherwise read from the global
  // database alongside the artifact (decision 0005), the same number of calls.
  const both = bothSides(db);
  const p = schema.ownerPlans;
  const [[artifact], plan] = both
    ? await both
        .select({
          type: schema.artifacts.type,
          name: schema.artifacts.name,
          plan: {
            plan: p.plan,
            seats: p.seats,
            validUntil: p.validUntil,
            overrides: p.overrides,
            grace: p.grace,
          },
        })
        .from(schema.artifacts)
        .leftJoin(p, eq(p.ownerId, schema.artifacts.ownerId))
        .where(eq(schema.artifacts.id, session.artifactId))
        .limit(1)
        .then((rows) => [rows, rows[0]?.plan ?? null] as const)
    : await Promise.all([
        db
          .select({ type: schema.artifacts.type, name: schema.artifacts.name })
          .from(schema.artifacts)
          .where(eq(schema.artifacts.id, session.artifactId))
          .limit(1),
        ownerPlanRecord(db.global, ownerId),
      ]);
  const owner = entitlements(plan, input.now);
  const sessionOpen = sql`exists (select 1 from ${schema.uploadSessions} where ${schema.uploadSessions.id} = ${session.id} and ${schema.uploadSessions.state} in ('uploading', 'ready'))`;
  let rendering: DocumentRendering | null = null;
  if (version && artifact && isDocumentType(artifact.type)) {
    const rendered = await renderVersion(db, bucket, {
      ownerId,
      versionId: session.versionId,
      type: artifact.type,
      name: artifact.name,
      entrypoint: version.entrypoint,
      publishedBytes: version.publishedBytes,
      artifactBytes: owner.limits.artifactBytes,
      guard: sessionOpen,
      now: input.now,
    });
    if (rendered === null) return bytesLeaving();
    if (!rendered.ok) {
      // The same bytes would fail again, so the upload cannot succeed; release it now.
      await closeUploadSession(db, { ownerId, sessionId: session.id, now: input.now }, "failed");
      return rendered;
    }
    rendering = rendered.value;
    // A server publish writes exactly the rendering its plan committed to (decision 0027).
    const blockMap = rendering.files.find((file) => file.kind === "block_map");
    if (
      server &&
      (rendering.files[0]?.sha256 !== server.renderedSha256 ||
        (blockMap?.sha256 ?? null) !== server.blockMapSha256)
    ) {
      await closeUploadSession(db, { ownerId, sessionId: session.id, now: input.now }, "failed");
      return {
        ok: false,
        code: "version_conflict",
        message: "The plan changed. Review it again.",
        detail: "plan_changed",
      };
    }
  }
  const renderedHashes = rendering?.files.map((file) => file.sha256) ?? [];
  // A workspace's maximum life (decision 0023) caps it; a publish starts a new life, so the cap
  // is computed from now with the policy that came with the actor: no read for it.
  const planExpiry = nextExpiry(new Date(input.now)).getTime();
  const expiresAt = policyExpiry(allowed.value.policy, planExpiry, input.now, input.now);
  const uncappedExpiresAt = uncappedExpiry(planExpiry, expiresAt);
  // Every write after the switch applies only if this commit performed it: the artifact now
  // points at this version and the session is still open. The session is closed last, so a
  // concurrent or repeated commit of the same session cannot apply the effects twice.
  const switched = sql`(exists (select 1 from ${schema.artifacts} where ${schema.artifacts.id} = ${session.artifactId} and ${schema.artifacts.currentVersionId} = ${session.versionId}) and ${sessionOpen})`;
  const verified = pending.map((object) => object.sha256);
  // Every file of the version has its object, verified before or by this commit.
  const [vf, o, us] = [schema.versionFiles, schema.objects, schema.uploadSessions];
  const complete = sql`not exists (select 1 from ${vf} where ${vf.versionId} = ${session.versionId} and not exists (select 1 from ${o} where ${o.ownerId} = ${vf.ownerId} and ${o.sha256} = ${vf.sha256} and (${o.state} = 'verified' or ${o.sha256} in ${jsonValues([...verified, ...renderedHashes])})))`;
  // And the upload is still open, with the reservation this commit is about to count.
  const asRead = sql`exists (select 1 from ${us} where ${us.id} = ${session.id} and ${us.state} in ('uploading', 'ready') and ${us.reservedBytes} = ${session.reservedBytes})`;

  // A server publish runs its batch on the handle its claim was built on.
  const w: Db = server?.handle ?? db;
  const statements: BatchItem<"sqlite">[] = [
    ...(server ? [server.claim] : []),
    w
      .update(schema.artifacts)
      .set({
        currentVersionId: session.versionId,
        state: "active",
        // A pinned artifact stays pinned through a publish: it keeps no expiry.
        expiresAt: sql`case when ${schema.artifacts.pinned} then null else ${expiresAt} end`,
        uncappedExpiresAt: sql`case when ${schema.artifacts.pinned} then null else ${uncappedExpiresAt} end`,
        archivedAt: null,
        purgeAt: null,
        lifecycleGeneration: sql`${schema.artifacts.lifecycleGeneration} + 1`,
        updatedAt: input.now,
      })
      .where(
        and(
          eq(schema.artifacts.id, session.artifactId),
          eq(schema.artifacts.ownerId, ownerId),
          inArray(schema.artifacts.state, ["draft", "active"]),
          session.baseVersionId === null
            ? sql`${schema.artifacts.currentVersionId} is null`
            : eq(schema.artifacts.currentVersionId, session.baseVersionId),
          // A suspension that lands after the check above: whichever batch is second sees the other.
          sql`not ${suspended}`,
          server?.held ?? sql`1`,
          complete,
          asRead,
        ),
      )
      .returning({ pinned: schema.artifacts.pinned, accessMode: schema.artifacts.accessMode }),
    w
      .update(schema.versions)
      .set({
        state: "committed",
        committedAt: input.now,
        rendererVersion: rendering?.rendererVersion ?? null,
      })
      .where(and(eq(schema.versions.id, session.versionId), switched)),
    ...(session.baseVersionId
      ? [
          w
            .update(schema.versions)
            // A previous version from now on, kept by the owner's plan (`retainedVersionSql`).
            .set({ supersededAt: input.now })
            .where(and(eq(schema.versions.id, session.baseVersionId), switched)),
        ]
      : []),
    ...(verified.length > 0
      ? [
          w
            .update(schema.objects)
            .set({ state: "verified" })
            .where(
              and(
                eq(schema.objects.ownerId, ownerId),
                sql`${schema.objects.sha256} in ${jsonValues(verified)}`,
                switched,
              ),
            ),
        ]
      : []),
    // Renderings are new bytes the reservation could not know about. They count once, when
    // their object becomes verified; the CHECK constraint refuses them past the account limit.
    ...(renderedHashes.length > 0
      ? [
          w
            .update(schema.accountUsage)
            .set({
              storedBytes: sql`${schema.accountUsage.storedBytes} + (select coalesce(sum(${schema.objects.size}), 0) from ${schema.objects} where ${schema.objects.ownerId} = ${ownerId} and ${inArray(schema.objects.sha256, renderedHashes)} and ${schema.objects.state} = 'pending')`,
            })
            .where(and(eq(schema.accountUsage.ownerId, ownerId), switched)),
          w
            .update(schema.objects)
            .set({ state: "verified" })
            .where(
              and(
                eq(schema.objects.ownerId, ownerId),
                inArray(schema.objects.sha256, renderedHashes),
                switched,
              ),
            ),
        ]
      : []),
    w
      .update(schema.accountUsage)
      .set({
        reservedBytes: sql`${schema.accountUsage.reservedBytes} - ${session.reservedBytes}`,
        storedBytes: sql`${schema.accountUsage.storedBytes} + ${session.reservedBytes}`,
        openUploads: sql`${schema.accountUsage.openUploads} - 1`,
        newObjectsThisMonth: sql`${schema.accountUsage.newObjectsThisMonth} + ${session.reservedFiles}`,
        updatedAt: input.now,
      })
      .where(and(eq(schema.accountUsage.ownerId, ownerId), switched)),
    // The first version turns the reserved slot into the active artifact's, whichever upload
    // reserved it: another one still open (a second publish with the same key) has none to give back.
    ...(session.baseVersionId === null
      ? [
          w
            .update(schema.uploadSessions)
            .set({ reservedSlots: 0 })
            .where(
              and(
                otherOpenUploads({ id: session.id, artifactId: session.artifactId, ownerId }),
                switched,
              ),
            ),
        ]
      : []),
    w
      .insert(schema.usageEvents)
      .select(sql`select null, ${ownerId}, 'publish', 1, ${input.now} where ${switched}`),
    ...markWebhookEvent(w, {
      entitlements: owner,
      ownerId,
      artifactId: session.artifactId,
      type: "artifact.published",
      // Only an admin or editor of the owner publishes, so the publisher acts for the owner.
      actorId: input.userId,
      version: version?.number,
      now: input.now,
      condition: switched,
    }),
    w
      .insert(schema.usageEvents)
      .select(
        sql`select null, ${ownerId}, 'new_files', ${session.reservedFiles}, ${input.now} where ${switched}`,
      ),
    w
      .insert(schema.usageEvents)
      .select(
        sql`select null, ${ownerId}, 'new_bytes', ${session.reservedBytes}, ${input.now} where ${switched}`,
      ),
    w
      .insert(schema.lifecycleEvents)
      .select(
        sql`select null, ${session.artifactId}, ${input.userId}, 'system', 'published', null, ${input.now} where ${switched}`,
      ),
    auditEvent(
      w,
      {
        ownerId,
        kind: "artifact.published",
        actor: { type: "user", id: input.userId },
        targetId: session.artifactId,
        artifactId: session.artifactId,
        detail: {
          version: version?.number ?? 1,
          first: session.baseVersionId === null,
          ...(server ? { via: server.via } : {}),
        },
        now: input.now,
      },
      switched,
    ),
    // An open approval review follows the new version with no verdicts (decision 0013).
    moveApprovalReview(w, {
      artifactId: session.artifactId,
      versionId: session.versionId,
      switched,
      now: input.now,
    }),
    abortMultipartJob(w, session.id, switched, input.now),
    // The new version's text, for content search (decision 0012), read from R2 by a job.
    ...searchIndexJob(w, {
      entitlements: owner,
      artifactId: session.artifactId,
      versionId: session.versionId,
      condition: switched,
      now: input.now,
    }),
    // Pending suggestions are carried and open items checked against the new version (0027).
    ...suggestionVersionJobs(w, {
      artifactId: session.artifactId,
      versionId: session.versionId,
      condition: switched,
      now: input.now,
    }),
    ...(server ? server.completion(switched) : []),
    w
      .update(schema.uploadSessions)
      .set({ state: "committed" })
      .where(and(eq(schema.uploadSessions.id, session.id), switched)),
  ];
  if (server?.stillActs && !(await server.stillActs())) {
    await closeUploadSession(db, { ownerId, sessionId: session.id, now: input.now }, "failed");
    return fail("forbidden", "You no longer act for this artifact's owner.");
  }
  const batch = w.batch(statements as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]]);
  // A CHECK failure means the renderings do not fit the account; anything else is unexpected.
  const outcome = await batch.catch((error: unknown) => {
    if (constraintFailed(error, "CHECK")) return null;
    throw error;
  });
  if (outcome === null) {
    await closeUploadSession(db, { ownerId, sessionId: session.id, now: input.now }, "failed");
    return fail("quota_exceeded", "With its rendered page, this publish exceeds your storage.");
  }
  const switchResult = outcome[server ? 1 : 0] as {
    pinned: boolean;
    accessMode: AccessMode;
  }[];

  if (switchResult.length === 0) {
    // A server publish answers for its own claim, which its batch may have taken already.
    const done = await alreadyCommitted(db, bucket, input, server ? undefined : session);
    if (done) return done;
    if (await accountSuspension(db, input.userId)) return suspendedAccount();
    const gone = (await unverifiedFiles(db, session, input.now)).filter(
      (file) => file.r2Key === null,
    );
    if (gone.length > 0) return reclaimFiles(db, session, gone, input.now);
    await closeUploadSession(db, { ownerId, sessionId: session.id, now: input.now }, "failed");
    return fail(
      "version_conflict",
      "Another publish changed this artifact first. Fetch it and try again.",
    );
  }
  return ok({
    artifactId: session.artifactId,
    versionId: session.versionId,
    versionNumber: version?.number ?? 0,
    expiresAt: switchResult[0]?.pinned ? null : expiresAt,
    accessMode: switchResult[0]?.accessMode ?? "restricted",
    created: session.baseVersionId === null,
  });
}

/**
 * What a commit that could not finish answers when another commit of the same upload did
 * meanwhile (a client that sent it again after losing the connection): exactly what repeating it
 * afterwards answers, authorized again. With the session as this commit `read` it, one whose
 * reservation grew since (another commit asked for a lost file, `reclaimFiles`) is committed again
 * from the start: nothing conflicts. Null when neither is the case.
 */
async function alreadyCommitted(
  db: RegionalDb,
  bucket: R2Bucket,
  input: CommitInput,
  read?: { reservedBytes: number },
): Promise<Result<CommittedPublish> | null> {
  const [session] = await db
    .select({
      state: schema.uploadSessions.state,
      reservedBytes: schema.uploadSessions.reservedBytes,
    })
    .from(schema.uploadSessions)
    .where(eq(schema.uploadSessions.id, input.sessionId))
    .limit(1);
  const open = session?.state === "uploading" || session?.state === "ready";
  const grew = open && read !== undefined && session.reservedBytes !== read.reservedBytes;
  return session?.state === "committed" || grew ? commitPublish(db, bucket, input) : null;
}

interface RenderVersionInput {
  ownerId: string;
  versionId: string;
  type: DocumentType;
  name: string;
  entrypoint: string;
  publishedBytes: number;
  /** The owner's per-artifact size (their plan), which the rendering counts toward. */
  artifactBytes: number;
  guard: SQL;
  now: number;
}

/** The upload stays open: the same commit works once the delete is done, or after `LEAVING_MS`. */
function bytesLeaving(): Result<never> {
  return fail(
    "upload_incomplete",
    "An earlier copy of these files is still being deleted from storage. Try again in a few minutes.",
  );
}

/**
 * Renders the document of a version being committed and stores the rendering as pending
 * objects of that version. The commit batch verifies them and counts their bytes. Null when an
 * earlier copy of those bytes is still being deleted from storage.
 */
async function renderVersion(
  db: Db,
  bucket: R2Bucket,
  input: RenderVersionInput,
): Promise<Result<DocumentRendering> | null> {
  const [source] = await db
    .select({ sha256: schema.objects.sha256, r2Key: schema.objects.r2Key })
    .from(schema.versionFiles)
    .innerJoin(
      schema.objects,
      and(
        eq(schema.objects.ownerId, schema.versionFiles.ownerId),
        eq(schema.objects.sha256, schema.versionFiles.sha256),
      ),
    )
    .where(
      and(
        eq(schema.versionFiles.versionId, input.versionId),
        eq(schema.versionFiles.kind, "published"),
        eq(schema.versionFiles.path, input.entrypoint),
      ),
    )
    .limit(1);
  if (!source) return fail("upload_incomplete", "The document's source is missing.");
  const rendered = await renderDocument(bucket, {
    type: input.type,
    name: input.name,
    sourceKey: source.r2Key,
    sourceSha256: source.sha256,
  });
  if (!rendered.ok) return rendered;
  const fits = checkRenderedVersion(input.publishedBytes, rendered.value.bytes, {
    artifactBytes: input.artifactBytes,
  });
  if (!fits.ok) return fits;
  // Rows first: the version references the objects before their bytes exist, so the orphan
  // sweep never deletes them, and a failed commit leaves them to the abandoned-version cleanup.
  const [first, ...rest] = renderingStatements(db, {
    ownerId: input.ownerId,
    versionId: input.versionId,
    entrypoint: input.entrypoint,
    files: rendered.value.files,
    state: "pending",
    guard: input.guard,
    now: input.now,
  });
  const keys = JSON.stringify(
    rendered.value.files.map((file) => [file.sha256, objectKey(input.ownerId, file.sha256)]),
  );
  const [job, o] = [schema.outbox, schema.objects];
  // A rendering always has its page, so there is a first statement.
  if (first) {
    // The same question as `unverifiedFiles`, asked before the bytes are written.
    const [leaving] = await db.batch([
      db
        .select({ id: job.id })
        .from(job)
        .where(
          and(
            eq(job.topic, "delete_objects"),
            sql`exists (select 1 from json_each(${job.payload}, '$.keys') as "gone", json_each(${keys}) as "file" where "gone"."value" = json_extract("file"."value", '$[1]') and not exists (select 1 from ${o} where ${o.ownerId} = ${input.ownerId} and ${o.sha256} = json_extract("file"."value", '$[0]') and ${o.createdAt} <= ${input.now - LEAVING_MS}))`,
          ),
        )
        .limit(1),
      first,
      ...rest,
    ]);
    if (leaving.length > 0) return null;
  }
  await storeRenderings(db, bucket, input.ownerId, rendered.value.files);
  return rendered;
}

/**
 * An open upload as `preparePublish` returned it, with only the objects still pending, so a
 * client can resume after its upload URLs expired.
 */
export async function uploadProgress(
  db: RegionalDb,
  input: { userId: string; sessionId: string; now: number },
): Promise<Result<PreparedUpload>> {
  const [session] = await db
    .select({
      artifactId: schema.uploadSessions.artifactId,
      versionId: schema.uploadSessions.versionId,
      state: schema.uploadSessions.state,
      expiresAt: schema.uploadSessions.expiresAt,
      ownerId: schema.uploadSessions.ownerId,
      versionNumber: schema.versions.number,
    })
    .from(schema.uploadSessions)
    .innerJoin(schema.versions, eq(schema.versions.id, schema.uploadSessions.versionId))
    .where(eq(schema.uploadSessions.id, input.sessionId))
    .limit(1);
  if (!session) return missingUpload();
  const allowed = await authorizeUpload(db, input.userId, session);
  if (!allowed.ok) return allowed;
  if (
    (session.state !== "uploading" && session.state !== "ready") ||
    input.now >= session.expiresAt
  ) {
    return fail("upload_incomplete", `This upload is no longer open; start a new one.`);
  }
  const uploads = await db
    .select({
      sha256: schema.objects.sha256,
      size: schema.objects.size,
      r2Key: schema.objects.r2Key,
    })
    .from(schema.objects)
    .innerJoin(
      schema.versionFiles,
      and(
        // `+` keeps SQLite on the version's files: by owner it would read every file they have.
        sql`+${schema.versionFiles.ownerId} = ${schema.objects.ownerId}`,
        eq(schema.versionFiles.sha256, schema.objects.sha256),
      ),
    )
    .where(
      and(
        eq(schema.versionFiles.versionId, session.versionId),
        inArray(schema.versionFiles.kind, UPLOADED_KINDS),
        eq(schema.objects.ownerId, session.ownerId),
        eq(schema.objects.state, "pending"),
      ),
    )
    .groupBy(schema.objects.sha256);
  return ok({
    artifactId: session.artifactId,
    versionId: session.versionId,
    versionNumber: session.versionNumber,
    sessionId: input.sessionId,
    expiresAt: session.expiresAt,
    uploads: withMultipart(uploads, await multipartStates(db, input.sessionId)),
  });
}

/** Cancels an open upload for the user and releases its reservations. Idempotent. */
export async function abortPublish(db: RegionalDb, input: CommitInput): Promise<Result<true>> {
  const [session] = await db
    .select({
      ownerId: schema.uploadSessions.ownerId,
      artifactId: schema.uploadSessions.artifactId,
    })
    .from(schema.uploadSessions)
    .where(eq(schema.uploadSessions.id, input.sessionId))
    .limit(1);
  if (!session) return missingUpload();
  const allowed = await authorizeUpload(db, input.userId, session);
  if (!allowed.ok) return allowed;
  return closeUploadSession(
    db,
    { ownerId: session.ownerId, sessionId: input.sessionId, now: input.now },
    "aborted",
  );
}

/** The other uploads of an upload's artifact that are still open, through the owner's index. */
function otherOpenUploads(session: { id: string; ownerId: string; artifactId: string }): SQL {
  const u = schema.uploadSessions;
  return sql`${u.ownerId} = ${session.ownerId} and ${u.state} in ('uploading', 'ready') and ${u.artifactId} = ${session.artifactId} and ${u.id} <> ${session.id}`;
}

/**
 * Closes an open upload of `ownerId` and releases its reservations, with no role check: for the
 * services' own flows (a failed commit, an expired upload). A new artifact's slot goes to another
 * upload of it that is still open, and is given back only with the last one. Idempotent.
 */
export async function closeUploadSession(
  db: Db,
  input: { ownerId: string; sessionId: string; now: number },
  finalState: "aborted" | "failed" | "expired",
): Promise<Result<true>> {
  const [session] = await db
    .select()
    .from(schema.uploadSessions)
    .where(eq(schema.uploadSessions.id, input.sessionId))
    .limit(1);
  if (!session || session.ownerId !== input.ownerId) return missingUpload();
  if (session.state !== "uploading" && session.state !== "ready") return ok(true);

  // The release reads the reservation from the session only while it is still open, and the
  // session is closed in the same transaction, so concurrent aborts release it exactly once.
  const open = sql`${schema.uploadSessions.id} = ${session.id} and ${schema.uploadSessions.state} in ('uploading', 'ready')`;
  const slots = sql`coalesce((select ${schema.uploadSessions.reservedSlots} from ${schema.uploadSessions} where ${open}), 0)`;
  const others = otherOpenUploads(session);
  // A new artifact that never got a version disappears with its only upload.
  const abandoned = and(
    eq(schema.artifacts.id, session.artifactId),
    eq(schema.artifacts.state, "draft"),
    sql`${schema.artifacts.currentVersionId} is null`,
    sql`not exists (select 1 from ${schema.uploadSessions} where ${schema.uploadSessions.artifactId} = ${session.artifactId} and ${schema.uploadSessions.state} in ('uploading', 'ready'))`,
  );
  const vf = schema.versionFiles;
  await db.batch([
    db
      .update(schema.accountUsage)
      .set({
        activeArtifacts: sql`${schema.accountUsage.activeArtifacts} - case when exists (select 1 from ${schema.uploadSessions} where ${others}) then 0 else ${slots} end`,
        reservedBytes: sql`${schema.accountUsage.reservedBytes} - coalesce((select ${schema.uploadSessions.reservedBytes} from ${schema.uploadSessions} where ${open}), 0)`,
        openUploads: sql`${schema.accountUsage.openUploads} - (select count(*) from ${schema.uploadSessions} where ${open})`,
        updatedAt: input.now,
      })
      .where(eq(schema.accountUsage.ownerId, input.ownerId)),
    // Before this upload closes, while its reservation still reads as open.
    db
      .update(schema.uploadSessions)
      .set({ reservedSlots: sql`${schema.uploadSessions.reservedSlots} + ${slots}` })
      .where(
        sql`${schema.uploadSessions.id} = (select ${schema.uploadSessions.id} from ${schema.uploadSessions} where ${others} limit 1)`,
      ),
    abortMultipartJob(
      db,
      session.id,
      sql`exists (select 1 from ${schema.uploadSessions} where ${open})`,
      input.now,
    ),
    db.update(schema.uploadSessions).set({ state: finalState }).where(open),
    // Its manifests go with it, so its files are named here for a job to release (`outbox.ts`).
    // By version only: with the owner too, SQLite reads every file the owner has.
    db
      .insert(schema.outbox)
      .select(
        sql`select null, 'release_objects', json_object('hashes', json_group_array(sha256)), ${input.now + RELEASE_OBJECTS_DELAY_MS}, null, 0, ${input.now}, ${session.ownerId}, null from (select distinct ${vf.sha256} as sha256 from ${vf} where ${vf.versionId} in (select ${schema.versions.id} from ${schema.versions} inner join ${schema.artifacts} on ${schema.artifacts.id} = ${schema.versions.artifactId} where ${abandoned}) limit ${RELEASE_OBJECTS_MAX}) having count(*) > 0`,
      ),
    db.delete(schema.artifacts).where(abandoned),
  ]);
  return ok(true);
}

function constraintFailed(error: unknown, kind: "UNIQUE" | "CHECK"): boolean {
  return causeIncludes(error, `${kind} constraint failed`);
}

function causeIncludes(error: unknown, text: string): boolean {
  for (let e: unknown = error; e instanceof Error; e = e.cause) {
    if (e.message.includes(text)) return true;
  }
  return false;
}
