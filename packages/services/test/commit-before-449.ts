// `commitPublish` as it was before #449 held the switch to every file of the version, kept word for
// word as the oracle of publish-differential.test.ts. Never import it anywhere else.
import type { AccessMode } from "@portifact/contracts";
import { bothSides, type Db, type RegionalDb, schema } from "@portifact/db";
import {
  type Actor,
  checkRenderedVersion,
  type DocumentType,
  entitlements,
  fail,
  isDocumentType,
  nextExpiry,
  ok,
  policyExpiry,
  type Result,
  uncappedExpiry,
} from "@portifact/domain";
import { and, eq, inArray, type SQL, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { authorizeUploadOn } from "../src/actors.ts";
import { moveApprovalReview } from "../src/approval-reviews.ts";
import { auditEvent } from "../src/audit.ts";
import { searchIndexJob } from "../src/content-search.ts";
import {
  type DocumentRendering,
  renderDocument,
  renderingStatements,
  storeRenderings,
} from "../src/documents.ts";
import { accountSuspension } from "../src/moderation.ts";
import { abortMultipartJob, assembleObject, multipartStates } from "../src/multipart.ts";
import { hex } from "../src/objects.ts";
import { ownerPlanRecord } from "../src/plans.ts";
import {
  type CommitInput,
  type CommittedPublish,
  closeUploadSession,
  type ServerCommit,
} from "../src/publish.ts";
import { jsonValues } from "../src/shapes.ts";
import { suggestionVersionJobs } from "../src/suggestion-versions.ts";
import { markWebhookEvent } from "../src/webhook-activity.ts";

/** Manifest kinds the client uploads; the server writes the others when it renders. */
const UPLOADED_KINDS: ("published" | "source")[] = ["published", "source"];

const missingUpload = () => fail<never>("not_found", "Upload not found.");

const suspendedAccount = () =>
  fail<never>(
    "forbidden",
    "Your account is suspended, so it cannot publish. Contact abuse@portifact.com.",
  );

/**
 * Whether the user may act on an upload of `ownerId`: an upload of an owner the user has no role
 * on answers like a missing one.
 */
async function _authorizeUpload(
  db: RegionalDb,
  userId: string,
  session: { ownerId: string; artifactId: string },
): Promise<Result<Actor>> {
  return authorizeUploadOn(db, userId, session, "publish", missingUpload);
}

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

/** Workers run at most six R2 calls at once; more would only wait inside the runtime. */
const VERIFY_AT_ONCE = 6;

/**
 * Why an uploaded object cannot be committed, or null when its size and SHA-256 are the declared
 * ones. R2 stores the SHA-256 it verified at upload, so the metadata is enough; only an object
 * without one is read, and hashed as a stream.
 */
async function objectProblem(
  bucket: R2Bucket,
  expected: { sha256: string; size: number; r2Key: string },
): Promise<string | null> {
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

  const pending = await db
    .select({
      sha256: schema.objects.sha256,
      size: schema.objects.size,
      r2Key: schema.objects.r2Key,
    })
    .from(schema.objects)
    .innerJoin(
      schema.versionFiles,
      and(
        eq(schema.versionFiles.ownerId, schema.objects.ownerId),
        eq(schema.versionFiles.sha256, schema.objects.sha256),
      ),
    )
    .where(
      and(
        eq(schema.versionFiles.versionId, session.versionId),
        inArray(schema.versionFiles.kind, UPLOADED_KINDS),
        eq(schema.objects.ownerId, ownerId),
        eq(schema.objects.state, "pending"),
      ),
    )
    .groupBy(schema.objects.sha256);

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
  const queue = pending.entries();
  await Promise.all(
    Array.from({ length: VERIFY_AT_ONCE }, async () => {
      // One shared iterator: each worker takes the next object when it is free.
      for (const [index, object] of queue) {
        found[index] ??= await objectProblem(bucket, object);
      }
    }),
  );
  const problems = found.filter((problem) => problem !== null);
  if (problems.length > 0) {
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
    if (await accountSuspension(db, input.userId)) return suspendedAccount();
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

/**
 * Renders the document of a version being committed and stores the rendering as pending
 * objects of that version. The commit batch verifies them and counts their bytes.
 */
async function renderVersion(
  db: Db,
  bucket: R2Bucket,
  input: RenderVersionInput,
): Promise<Result<DocumentRendering>> {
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
  // A rendering always has its page, so there is a first statement.
  if (first) await db.batch([first, ...rest]);
  await storeRenderings(db, bucket, input.ownerId, rendered.value.files);
  return rendered;
}

/** The other uploads of an upload's artifact that are still open, through the owner's index. */
function otherOpenUploads(session: { id: string; ownerId: string; artifactId: string }): SQL {
  const u = schema.uploadSessions;
  return sql`${u.ownerId} = ${session.ownerId} and ${u.state} in ('uploading', 'ready') and ${u.artifactId} = ${session.artifactId} and ${u.id} <> ${session.id}`;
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
