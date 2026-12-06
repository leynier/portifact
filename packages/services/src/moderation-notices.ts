// Statements of reasons and report outcomes (docs/operations.md, "Reports"). Every operator
// decision about an artifact, an account or a brand writes a `moderation_decisions` row in the
// batch of the change it explains, on that change's own condition, with a `moderation_notice` job
// unless the operator withheld the email where the law requires silence. The job emails the people
// affected (the account of a personal space, or a workspace's admins, and for an artifact the
// signed-in authors of its data the operator named, resolved through the author journal), records
// each send in `moderation_notice_sends` (the operator's proof), and marks the decision `sent` or
// `no_recipient`. Resolving a report that came with an email writes a `report_outcome` job the same
// way. Both are service notices: no opt-out, refused for suppressed addresses, counted with the
// email budget, and on the sign-in codes' rung (`checkModerationNoticeCapacity`), waiting for the
// next cycle rather than being dropped.
import {
  type AbuseReason,
  type AccountSuspensionView,
  type DecisionSource,
  REPORT_LIMITS,
  STATEMENT_LIMITS,
  type StatementText,
  type SuspensionStatement,
} from "@portifact/contracts";
import type { LocaleCode } from "@portifact/contracts/locales";
import {
  type Db,
  type GlobalDb,
  hitRateLimit,
  type RegionalDb,
  releaseRateLimit,
  schema,
} from "@portifact/db";
import { checkModerationNoticeCapacity, fail, logEvent, ok, type Result } from "@portifact/domain";
import { and, desc, eq, gte, inArray, isNull, type SQL, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { loadSettings } from "./account-settings.ts";
import { ownerRecipients } from "./actors.ts";
import { journalVisitorId } from "./data-rights.ts";
import {
  emailsSentInCycle,
  isEmailSuppressed,
  RecipientSuppressedError,
  recordEmailsSent,
  suppressEmail,
} from "./email.ts";
import type { JobOutcome } from "./outbox.ts";

/** What the operator says about a decision: the facts, the ground, the source, and silence. */
export interface DecisionStatement extends Partial<StatementText> {
  facts: string;
  source: DecisionSource;
  /** True where the law requires silence: the decision is recorded and nobody is emailed. */
  withhold: boolean;
  /**
   * For a decision about an artifact because of its data (decision 0026): the signed-in authors
   * whose documents caused it, by the visitor ID a document carries or by their account. They are
   * recorded with the decision and told by its job, each only while the author journal names them
   * in the artifact. At most `STATEMENT_LIMITS.dataAuthorsMax`.
   */
  dataAuthors?: readonly DataAuthorName[] | undefined;
}

/** How the operator names an author of an artifact's data. */
export type DataAuthorName =
  | { kind: "visitor"; visitorId: string }
  | { kind: "account"; userId: string };

/** What a suspension, a lift or a statement of reasons is about. */
export type RestrictionTarget = "artifact" | "account" | "brand";

/** What a decision may be about: a restriction's target, or a file on a comment (decision 0029). */
export type DecisionTarget = RestrictionTarget | "attachment";

export interface DecisionRecord {
  targetKind: DecisionTarget;
  targetId: string;
  ownerId: string;
  action: "suspend" | "reinstate";
  reason: AbuseReason | null;
  suspensionId: string | null;
  reportId: string | null;
  now: number;
}

export function newDecisionId(): string {
  return `dec_${crypto.randomUUID().replaceAll("-", "")}`;
}

/**
 * The decision row and, unless withheld, its job, both inserted only while `condition` holds:
 * put them in the change's batch before its guarded write, on the old state it read.
 */
export function decisionStatements(
  db: Db,
  id: string,
  record: DecisionRecord,
  statement: DecisionStatement,
  condition: SQL,
): BatchItem<"sqlite">[] {
  const notice = statement.withhold ? "withheld" : "pending";
  // Columns in schema order: id, target kind, target, owner, action, reason, suspension, report,
  // source, facts, ground, notice, recipients, notified, created.
  const decision = db
    .insert(schema.moderationDecisions)
    .select(
      sql`select ${id}, ${record.targetKind}, ${record.targetId}, ${record.ownerId}, ${record.action}, ${record.reason}, ${record.suspensionId}, ${record.reportId}, ${statement.source}, ${statement.facts}, ${statement.ground ?? null}, ${notice}, 0, null, ${record.now} where ${condition}`,
    );
  const authors = dataAuthorStatements(db, id, record, statement.dataAuthors ?? [], condition);
  if (statement.withhold) return [decision, ...authors];
  const payload = JSON.stringify({ decisionId: id });
  // Columns in schema order: id, topic, payload, available, dispatched, attempts, created,
  // subject, generation.
  const job = db
    .insert(schema.outbox)
    .select(
      sql`select null, 'moderation_notice', ${payload}, ${record.now}, null, 0, ${record.now}, ${id}, null where ${condition}`,
    );
  return [decision, ...authors, job];
}

/**
 * The named data authors of a decision, inserted on its condition, so a withheld statement keeps
 * them for `send-statement`. A reinstatement also names the authors the suspension it lifts
 * named, so whoever was told of the restriction is told it ended.
 */
function dataAuthorStatements(
  db: Db,
  id: string,
  record: DecisionRecord,
  named: readonly DataAuthorName[],
  condition: SQL,
): BatchItem<"sqlite">[] {
  if (named.length > STATEMENT_LIMITS.dataAuthorsMax) {
    throw new Error("too many data authors for one decision");
  }
  if (named.length > 0 && record.targetKind !== "artifact") {
    throw new Error("only a decision about an artifact names data authors");
  }
  const inherits =
    record.targetKind === "artifact" &&
    record.action === "reinstate" &&
    record.suspensionId !== null;
  if (named.length === 0 && !inherits) return [];
  const t = schema.moderationDecisionAuthors;
  const d = schema.moderationDecisions;
  const rows = JSON.stringify(
    named.map((author) =>
      author.kind === "visitor"
        ? { kind: "visitor", author: author.visitorId }
        : { kind: "account", author: author.userId },
    ),
  );
  const fromInput = sql`select ${id} as decision_id, json_extract(value, '$.kind') as kind, json_extract(value, '$.author') as author from json_each(${rows})`;
  const fromSuspension = inherits
    ? sql` union select ${id}, ${t.kind}, ${t.author} from ${t} join ${d} on ${d.id} = ${t.decisionId} where ${d.suspensionId} = ${record.suspensionId} and ${d.action} = 'suspend'`
    : sql``;
  // Columns in schema order: decision, kind, author. The union drops a name given twice.
  return [
    db
      .insert(t)
      .select(
        sql`select decision_id, kind, author from (${fromInput}${fromSuspension}) where ${condition}`,
      ),
  ];
}

/** The open restriction a statement is about: its owner, category and suspension. */
async function openRestriction(
  db: RegionalDb,
  targetKind: RestrictionTarget,
  targetId: string,
): Promise<{
  ownerId: string;
  reason: AbuseReason | null;
  suspensionId: string | null;
  since: number;
  open: SQL;
} | null> {
  if (targetKind === "brand") {
    const b = schema.ownerBrands;
    const [brand] = await db
      .select({ suspendedAt: b.suspendedAt, reason: b.suspensionReason })
      .from(b)
      .where(eq(b.ownerId, targetId))
      .limit(1);
    if (!brand || brand.suspendedAt === null) return null;
    return {
      ownerId: targetId,
      reason: brand.reason,
      suspensionId: null,
      since: brand.suspendedAt,
      open: sql`exists (select 1 from ${b} where ${b.ownerId} = ${targetId} and ${b.suspendedAt} = ${brand.suspendedAt})`,
    };
  }
  const s = schema.suspensions;
  const [suspension] = await db
    .select({ id: s.id, reason: s.reason, createdAt: s.createdAt })
    .from(s)
    .where(and(eq(s.kind, targetKind), eq(s.targetId, targetId), isNull(s.liftedAt)))
    .limit(1);
  if (!suspension) return null;
  let ownerId = targetId;
  if (targetKind === "artifact") {
    const [artifact] = await db
      .select({ ownerId: schema.artifacts.ownerId })
      .from(schema.artifacts)
      .where(eq(schema.artifacts.id, targetId))
      .limit(1);
    if (!artifact) return null;
    ownerId = artifact.ownerId;
  }
  return {
    ownerId,
    reason: suspension.reason,
    suspensionId: suspension.id,
    since: suspension.createdAt,
    open: sql`exists (select 1 from ${s} where ${s.id} = ${suspension.id} and ${s.liftedAt} is null)`,
  };
}

/**
 * What `send-statement` would send for a target: null when nothing of it is suspended now (the
 * command refuses), else the open restriction and the withheld statement recorded for it, if
 * any. The one selection both the operator tool's command and the admin panel's preview read, so
 * the preview shows exactly the decision the command sends.
 */
export async function statementToSend(
  db: RegionalDb,
  targetKind: RestrictionTarget,
  targetId: string,
): Promise<{
  restriction: NonNullable<Awaited<ReturnType<typeof openRestriction>>>;
  withheld: typeof schema.moderationDecisions.$inferSelect | null;
} | null> {
  const restriction = await openRestriction(db, targetKind, targetId);
  if (!restriction) return null;
  const d = schema.moderationDecisions;
  const [withheld] = await db
    .select()
    .from(d)
    .where(
      and(
        eq(d.targetKind, targetKind),
        eq(d.targetId, targetId),
        eq(d.action, "suspend"),
        eq(d.notice, "withheld"),
        restriction.suspensionId === null
          ? gte(d.createdAt, restriction.since)
          : eq(d.suspensionId, restriction.suspensionId),
      ),
    )
    .orderBy(desc(d.createdAt))
    .limit(1);
  return { restriction, withheld: withheld ?? null };
}

/** Whether a decision names data authors, who are emailed besides the managers. */
export async function decisionNamesAuthors(db: RegionalDb, decisionId: string): Promise<boolean> {
  const t = schema.moderationDecisionAuthors;
  const [row] = await db
    .select({ decisionId: t.decisionId })
    .from(t)
    .where(eq(t.decisionId, decisionId))
    .limit(1);
  return row !== undefined;
}

/**
 * Whether reinstating an artifact now would email data authors without naming any: its open
 * suspension's statements named some, and a reinstatement inherits them (`dataAuthorStatements`).
 */
export async function openSuspensionNamesAuthors(
  db: RegionalDb,
  artifactId: string,
): Promise<boolean> {
  const t = schema.moderationDecisionAuthors;
  const d = schema.moderationDecisions;
  const s = schema.suspensions;
  const [row] = await db
    .select({ decisionId: t.decisionId })
    .from(t)
    .innerJoin(d, eq(d.id, t.decisionId))
    .innerJoin(s, eq(s.id, d.suspensionId))
    .where(
      and(
        eq(s.kind, "artifact"),
        eq(s.targetId, artifactId),
        isNull(s.liftedAt),
        eq(d.action, "suspend"),
      ),
    )
    .limit(1);
  return row !== undefined;
}

/**
 * Sends the statement of an open suspension once the silence the law required ends (operator
 * tool, `send-statement`): the withheld statement recorded with it, or, with `statement`, a new
 * one recorded now for the same suspension. Either way the `moderation_notice` job writes in the
 * same batch, on the suspension still being open, and the job emails the same people with the
 * same rules as at suspension.
 */
export async function sendSuspensionStatement(
  db: RegionalDb,
  input: {
    targetKind: RestrictionTarget;
    targetId: string;
    statement?: Omit<DecisionStatement, "withhold"> | undefined;
    now: number;
  },
): Promise<Result<{ decisionId: string; recorded: boolean }>> {
  const selected = await statementToSend(db, input.targetKind, input.targetId);
  if (!selected) return fail("invalid_input", "Nothing of that is suspended now.");
  const { restriction, withheld } = selected;
  const d = schema.moderationDecisions;
  if (input.statement) {
    const id = newDecisionId();
    await db.batch(
      decisionStatements(
        db,
        id,
        {
          targetKind: input.targetKind,
          targetId: input.targetId,
          ownerId: restriction.ownerId,
          action: "suspend",
          reason: restriction.reason,
          suspensionId: restriction.suspensionId,
          reportId: null,
          now: input.now,
        },
        { ...input.statement, withhold: false },
        restriction.open,
      ) as unknown as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]],
    );
    const [stored] = await db.select({ id: d.id }).from(d).where(eq(d.id, id)).limit(1);
    if (!stored) return fail("version_conflict", "The suspension changed meanwhile. Try again.");
    return ok({ decisionId: id, recorded: true });
  }
  if (!withheld) {
    return fail(
      "invalid_input",
      "No withheld statement for this suspension; give --facts and --ground.",
    );
  }
  const stillWithheld = sql`exists (select 1 from ${d} where ${d.id} = ${withheld.id} and ${d.notice} = 'withheld')`;
  const payload = JSON.stringify({ decisionId: withheld.id });
  const [, released] = (await db.batch([
    db
      .insert(schema.outbox)
      .select(
        sql`select null, 'moderation_notice', ${payload}, ${input.now}, null, 0, ${input.now}, ${withheld.id}, null where ${stillWithheld} and ${restriction.open}`,
      ),
    db
      .update(d)
      .set({ notice: "pending" })
      .where(and(eq(d.id, withheld.id), eq(d.notice, "withheld"), restriction.open))
      .returning({ id: d.id }),
  ])) as unknown as [unknown, { id: string }[]];
  if (released.length === 0) {
    return fail("version_conflict", "The suspension changed meanwhile. Try again.");
  }
  return ok({ decisionId: withheld.id, recorded: false });
}

/** One email of a statement of reasons; the jobs Worker renders it with packages/emails. */
export interface ModerationNotice {
  to: string;
  locale: LocaleCode | null;
  action: "suspend" | "reinstate";
  target: DecisionTarget;
  artifactId: string | null;
  /** The file, for a decision about a comment attachment (decision 0029). */
  attachmentId: string | null;
  /** The artifact's name; the notifier drops it outside the default region (decision 0005). */
  artifactName: string | null;
  /** The workspace's slug, for the dashboard link; null for a personal space or a data author. */
  workspaceSlug: string | null;
  /** A person who manages it, or a signed-in author of the artifact's data the operator named. */
  audience: "manager" | "data_author";
  reason: AbuseReason | null;
  source: DecisionSource;
  facts: string;
  ground: string | null;
  decidedAt: number;
}

export interface ModerationNotifier {
  send(notice: ModerationNotice): Promise<void>;
}

type Skip = "suppressed" | "capacity" | "no_email" | "recipient_cap" | "no_key" | "no_author";

// Only the reason: never the address, the decision's text or the artifact.
function skippedNotice(reason: Skip): void {
  logEvent("log", "moderation_notice_skipped", { reason });
}

function skippedOutcome(reason: Skip): void {
  logEvent("log", "report_outcome_skipped", { reason });
}

/**
 * Runs a `moderation_notice` job: emails every person affected who was not emailed yet and marks
 * the decision. A failed send throws, so the job runs again and skips those already sent; a full
 * cycle leaves it `pending` for later.
 */
export async function sendModerationNotice(
  db: RegionalDb,
  bucket: R2Bucket,
  row: typeof schema.outbox.$inferSelect,
  now: number,
  notifier: ModerationNotifier,
): Promise<JobOutcome> {
  const global = db.global;
  const d = schema.moderationDecisions;
  const [decision] = await db
    .select()
    .from(d)
    .where(eq(d.id, row.subject ?? ""))
    .limit(1);
  if (!decision || decision.notice !== "pending") return "stale";
  const s = schema.moderationNoticeSends;
  const already = new Set(
    (await db.select({ userId: s.userId }).from(s).where(eq(s.decisionId, decision.id))).map(
      (sent) => sent.userId,
    ),
  );
  // A file on a comment (decision 0029): the person who attached it is told too, besides the
  // people who manage the artifact.
  const file =
    decision.targetKind === "attachment"
      ? (
          await db
            .select({
              artifactId: schema.commentAttachments.artifactId,
              uploadedBy: schema.commentAttachments.uploadedBy,
            })
            .from(schema.commentAttachments)
            .where(eq(schema.commentAttachments.id, decision.targetId))
            .limit(1)
        )[0]
      : undefined;
  const managers =
    decision.targetKind === "account"
      ? [decision.ownerId]
      : [
          ...new Set([
            ...(await ownerRecipients(global, decision.ownerId)),
            ...(file ? [file.uploadedBy] : []),
          ]),
        ];
  const artifactId =
    decision.targetKind === "artifact" ? decision.targetId : (file?.artifactId ?? null);
  // Someone who both manages the artifact and wrote in its data reads the managers' email.
  const authors =
    decision.targetKind === "artifact"
      ? (await dataAuthorRecipients(db, bucket, decision.id, decision.targetId)).filter(
          (userId) => !managers.includes(userId),
        )
      : [];
  const recipients = [
    ...managers.map((userId) => ({ userId, audience: "manager" as const })),
    ...authors.map((userId) => ({ userId, audience: "data_author" as const })),
  ];
  const artifact =
    artifactId === null
      ? undefined
      : (
          await db
            .select({ name: schema.artifacts.name })
            .from(schema.artifacts)
            .where(eq(schema.artifacts.id, artifactId))
            .limit(1)
        )[0];
  const slug = await workspaceSlug(global, decision.ownerId);
  for (const { userId, audience } of recipients) {
    if (already.has(userId)) continue;
    const [user] = await global
      .select({ email: schema.users.email })
      .from(schema.users)
      .where(eq(schema.users.id, userId))
      .limit(1);
    if (!user) continue;
    if (await isEmailSuppressed(global, user.email, now)) {
      skippedNotice("suppressed");
      continue;
    }
    if (!checkModerationNoticeCapacity(await emailsSentInCycle(global, now)).ok) {
      skippedNotice("capacity");
      return "pending";
    }
    // Claimed before sending, like the other notices: the row is the claim, so two runs that
    // overlap send once, and a failed send gives it back.
    const claimed = await db
      .insert(s)
      .values({ decisionId: decision.id, userId, sentAt: now })
      .onConflictDoNothing()
      .returning({ userId: s.userId });
    if (claimed.length === 0) continue;
    const giveBack = () =>
      db.delete(s).where(and(eq(s.decisionId, decision.id), eq(s.userId, userId)));
    try {
      await notifier.send({
        to: user.email,
        locale: (await loadSettings(global, userId)).locale,
        action: decision.action,
        target: decision.targetKind,
        artifactId,
        attachmentId: decision.targetKind === "attachment" ? decision.targetId : null,
        artifactName: artifact?.name ?? null,
        // A data author is not in the space: their link is their own "Data you shared".
        workspaceSlug: audience === "manager" ? slug : null,
        audience,
        reason: decision.reason,
        source: decision.source,
        facts: decision.facts,
        ground: decision.ground,
        decidedAt: decision.createdAt,
      });
    } catch (error) {
      await giveBack();
      if (error instanceof RecipientSuppressedError) {
        await suppressEmail(global, { email: user.email, reason: "provider", now });
        skippedNotice("suppressed");
        continue;
      }
      throw error;
    }
    await recordEmailsSent(global, now);
    already.add(userId);
  }
  const [count] = await db
    .select({ count: sql<number>`count(*)` })
    .from(s)
    .where(eq(s.decisionId, decision.id));
  const sent = Number(count?.count ?? 0);
  await db
    .update(d)
    .set({ notice: sent > 0 ? "sent" : "no_recipient", recipients: sent, notifiedAt: now })
    .where(and(eq(d.id, decision.id), eq(d.notice, "pending")));
  return "done";
}

/**
 * The accounts a decision's named data authors resolve to: each one the author journal names in
 * the artifact, by the visitor ID named (found through the artifact's grants, then checked in the
 * journal) or as the account named. Anonymous writers have no account and resolve to nobody, and
 * so does an author whose entry is retired (their account is being deleted).
 */
async function dataAuthorRecipients(
  db: RegionalDb,
  bucket: R2Bucket,
  decisionId: string,
  artifactId: string,
): Promise<string[]> {
  const t = schema.moderationDecisionAuthors;
  const named = await db
    .select({ kind: t.kind, author: t.author })
    .from(t)
    .where(eq(t.decisionId, decisionId));
  if (named.length === 0) return [];
  const visitors = named.filter((n) => n.kind === "visitor").map((n) => n.author);
  const g = schema.dataGrants;
  const candidates =
    visitors.length === 0
      ? []
      : await db
          .selectDistinct({ userId: g.userId, visitorId: g.visitorId })
          .from(g)
          .where(and(eq(g.artifactId, artifactId), inArray(g.visitorId, visitors)));
  const found: string[] = [];
  const claims = [
    ...candidates.map((c) => ({ userId: c.userId, visitorId: c.visitorId as string | null })),
    ...named
      .filter((n) => n.kind === "account")
      .map((n) => ({ userId: n.author, visitorId: null })),
  ];
  for (const claim of claims) {
    if (found.includes(claim.userId)) continue;
    const journal = await journalVisitorId(bucket, claim.userId, artifactId);
    if (journal === null) continue;
    if (claim.visitorId !== null && journal !== claim.visitorId) continue;
    found.push(claim.userId);
  }
  if (found.length < named.length) skippedNotice("no_author");
  return found;
}

async function workspaceSlug(global: GlobalDb, ownerId: string): Promise<string | null> {
  const [row] = await global
    .select({ slug: schema.workspaces.slug })
    .from(schema.workspaces)
    .where(eq(schema.workspaces.id, ownerId))
    .limit(1);
  return row?.slug ?? null;
}

/**
 * The statement of reasons the managers of a suspended artifact see next to the category: the
 * latest decision behind its open suspension (or its account's), unless it was withheld.
 */
export async function suspensionStatement(
  db: Db,
  artifactId: string,
): Promise<SuspensionStatement | null> {
  const s = schema.suspensions;
  const [open] = await db
    .select({ id: s.id, parentId: s.parentId })
    .from(s)
    .where(and(eq(s.kind, "artifact"), eq(s.targetId, artifactId), isNull(s.liftedAt)))
    .limit(1);
  if (!open) return null;
  const d = schema.moderationDecisions;
  const ids = open.parentId ? [open.id, open.parentId] : [open.id];
  const [decision] = await db
    .select()
    .from(d)
    .where(and(inArray(d.suspensionId, ids), eq(d.action, "suspend")))
    .orderBy(desc(d.createdAt))
    .limit(1);
  return shownStatement(decision);
}

/** A decision as the people affected see it, or null when it was withheld or has no ground. */
function shownStatement(
  decision: typeof schema.moderationDecisions.$inferSelect | undefined,
): SuspensionStatement | null {
  if (!decision || decision.notice === "withheld" || decision.ground === null) return null;
  return {
    facts: decision.facts,
    ground: decision.ground,
    source: decision.source,
    decidedAt: new Date(decision.createdAt).toISOString(),
  };
}

/**
 * The statement behind a brand's current suspension: the latest suspend decision about it made
 * since it was suspended, unless withheld. Brands are regional, like their decisions.
 */
export async function brandSuspensionStatement(
  db: Db,
  ownerId: string,
  suspendedAt: number,
): Promise<SuspensionStatement | null> {
  const d = schema.moderationDecisions;
  const [decision] = await db
    .select()
    .from(d)
    .where(
      and(
        eq(d.targetKind, "brand"),
        eq(d.targetId, ownerId),
        eq(d.action, "suspend"),
        gte(d.createdAt, suspendedAt),
      ),
    )
    .orderBy(desc(d.createdAt))
    .limit(1);
  return shownStatement(decision);
}

/**
 * The signed-in account's suspension for its Settings page: the open account suspension (in the
 * default region, where accounts are) and the statement behind it.
 */
export async function accountSuspensionView(
  db: Db,
  userId: string,
): Promise<AccountSuspensionView> {
  const s = schema.suspensions;
  const [open] = await db
    .select({ id: s.id, reason: s.reason })
    .from(s)
    .where(and(eq(s.kind, "account"), eq(s.targetId, userId), isNull(s.liftedAt)))
    .limit(1);
  if (!open) return { suspended: false, reason: null, statement: null };
  const d = schema.moderationDecisions;
  const [decision] = await db
    .select()
    .from(d)
    .where(and(eq(d.suspensionId, open.id), eq(d.action, "suspend")))
    .orderBy(desc(d.createdAt))
    .limit(1);
  return { suspended: true, reason: open.reason, statement: shownStatement(decision) };
}

/** The decisions about one target, newest first, for the operator tool. */
export async function listDecisions(db: Db, targetKind: DecisionTarget, targetId: string) {
  const d = schema.moderationDecisions;
  const decisions = await db
    .select()
    .from(d)
    .where(and(eq(d.targetKind, targetKind), eq(d.targetId, targetId)))
    .orderBy(desc(d.createdAt));
  const s = schema.moderationNoticeSends;
  const sends =
    decisions.length === 0
      ? []
      : await db
          .select()
          .from(s)
          .where(
            inArray(
              s.decisionId,
              decisions.map((decision) => decision.id),
            ),
          );
  const t = schema.moderationDecisionAuthors;
  const authors =
    decisions.length === 0
      ? []
      : await db
          .select()
          .from(t)
          .where(
            inArray(
              t.decisionId,
              decisions.map((decision) => decision.id),
            ),
          );
  return decisions.map((decision) => ({
    ...decision,
    dataAuthors: authors
      .filter((author) => author.decisionId === decision.id)
      .map(({ kind, author }) => ({ kind, author })),
    sends: sends.filter((send) => send.decisionId === decision.id),
  }));
}

/** One email telling a reporter the outcome. */
export interface ReportOutcomeNotice {
  to: string;
  locale: LocaleCode | null;
  outcome: "actioned" | "dismissed";
  /** The reported artifact, named in the email only by its own origin. */
  artifactId: string;
  reportedAt: number;
}

export interface ReportOutcomeNotifier {
  send(notice: ReportOutcomeNotice): Promise<void>;
}

/** The job for a report's outcome, inserted only while `condition` holds (global outbox). */
export function reportOutcomeJob(global: GlobalDb, reportId: string, condition: SQL, now: number) {
  const payload = JSON.stringify({ reportId });
  return global
    .insert(schema.outbox)
    .select(
      sql`select null, 'report_outcome', ${payload}, ${now}, null, 0, ${now}, ${reportId}, null where ${condition}`,
    );
}

/**
 * Runs a `report_outcome` job: emails the reporter the decision once and records it. A report
 * whose email was erased since (its account was deleted) is marked `undeliverable`.
 */
export async function sendReportOutcome(
  db: RegionalDb,
  row: typeof schema.outbox.$inferSelect,
  now: number,
  notifier: ReportOutcomeNotifier,
): Promise<JobOutcome> {
  const global = db.global;
  const r = schema.abuseReports;
  const [report] = await global
    .select()
    .from(r)
    .where(eq(r.id, row.subject ?? ""))
    .limit(1);
  if (!report || report.outcomeNotice !== "pending") return "stale";
  if (report.status === "open") return "stale";
  const undeliverable = async (reason: Skip) => {
    skippedOutcome(reason);
    await global
      .update(r)
      .set({ outcomeNotice: "undeliverable" })
      .where(and(eq(r.id, report.id), eq(r.outcomeNotice, "pending")));
    return "done" as const;
  };
  if (!report.reporterEmail) return undeliverable("no_email");
  const to = report.reporterEmail;
  if (await isEmailSuppressed(global, to, now)) return undeliverable("suppressed");
  if (!checkModerationNoticeCapacity(await emailsSentInCycle(global, now)).ok) {
    skippedOutcome("capacity");
    return "pending";
  }
  // Claimed before sending, like the other notices: two runs that overlap send once.
  const claimed = await global
    .update(r)
    .set({ outcomeNotifiedAt: now })
    .where(and(eq(r.id, report.id), eq(r.outcomeNotice, "pending"), isNull(r.outcomeNotifiedAt)))
    .returning({ id: r.id });
  if (claimed.length === 0) return "done";
  const giveBack = () =>
    global
      .update(r)
      .set({ outcomeNotifiedAt: null })
      .where(and(eq(r.id, report.id), eq(r.outcomeNotice, "pending")));
  // The address is not verified: one address gets at most a few outcomes a day.
  const limit = REPORT_LIMITS.outcomeEmailsPerRecipient;
  const windowMs = limit.windowSeconds * 1000;
  // Keyed by the report's keyed hash of the address (the sign-in limits' `keyedHash`), never
  // a plain hash anyone with the database could test; a report from before it had none.
  if (!report.reporterEmailKey) {
    await giveBack();
    return undeliverable("no_key");
  }
  const key = `report-outcome:${report.reporterEmailKey}`;
  const hit = await hitRateLimit(global.$client, key, windowMs, now);
  if (hit.count > limit.max) {
    await giveBack();
    return undeliverable("recipient_cap");
  }
  try {
    await notifier.send({
      to,
      locale: (report.locale as LocaleCode | null) ?? null,
      outcome: report.status,
      artifactId: report.artifactId,
      reportedAt: report.createdAt,
    });
  } catch (error) {
    await giveBack();
    await releaseRateLimit(global.$client, key, windowMs, hit.resetAt);
    if (error instanceof RecipientSuppressedError) {
      await suppressEmail(global, { email: to, reason: "provider", now });
      return undeliverable("suppressed");
    }
    throw error;
  }
  await global
    .update(r)
    .set({ outcomeNotice: "sent" })
    .where(and(eq(r.id, report.id), eq(r.outcomeNotice, "pending")));
  await recordEmailsSent(global, now);
  return "done";
}
