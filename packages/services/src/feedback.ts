// A space's open feedback (premium plan T9): the open threads of every artifact of one owner that
// the caller sees, newest activity first, in one query per page. There is no privileged path:
// `feedbackReach` (domain) turns the per-artifact rules (access, the artifact's state and comment
// mode, the comment scope) into conditions on the artifact and thread rows, so the listing holds
// exactly the threads the per-artifact list (`listAnnotations` with the current version and the
// `open` state) would show the caller on each artifact. Threads outside them are never listed,
// counted or used for a cursor.
//
// The page is read with `annotation_threads_owner_state_updated_idx` (owner, state, updated_at,
// id), joined to each thread's artifact by its primary key, so a page reads the owner's open
// threads in order until it is full and never sorts them all.
import {
  type ActivityPage,
  type FeedbackArtifact,
  isServiceTokenId,
  isWorkspaceId,
} from "@portifact/contracts";
import { type RegionalDb, schema } from "@portifact/db";
import type { AnnotationRole } from "@portifact/domain";
import {
  type Actor,
  actsForOwner,
  decodeFeedbackCursor,
  encodeFeedbackCursor,
  type FeedbackReach,
  fail,
  feedbackReach,
  ok,
  type Result,
  requireFeature,
} from "@portifact/domain";
import { and, desc, eq, getTableColumns, gt, inArray, lt, or, type SQL, sql } from "drizzle-orm";
import { ownerSide } from "./actors.ts";
import { notHeldSql } from "./legal-holds.ts";
import { ownerEntitlements } from "./plans.ts";
import { type ThreadRow, threadViews } from "./thread-views.ts";
import { policyDomains } from "./workspace-domains.ts";
import { groupScopeSql, viewerGroupIds } from "./workspace-groups.ts";

export interface FeedbackInput {
  /** The caller acting on the space (from `resolveOwnerScope`). */
  actor: Actor;
  cursor?: string | undefined;
  limit: number;
  /** Only threads with activity after this time (milliseconds). */
  since?: number | undefined;
  /** Only threads the caller wrote in, or on artifacts the caller published. */
  mine?: boolean | undefined;
  now: number;
}

export interface FeedbackEntry {
  artifact: Omit<FeedbackArtifact, "url"> & { customHost: string | null };
  thread: Awaited<ReturnType<typeof threadViews>>[number];
  counts: { messages: number; artifactOpenThreads: number };
}

export interface FeedbackResult {
  role: AnnotationRole;
  items: FeedbackEntry[];
  nextCursor: string | null;
}

const th = schema.annotationThreads;
const t = schema.artifacts;
const r = schema.artifactReaders;
const ag = schema.artifactGroups;
const m = schema.annotationMessages;

interface Caller {
  userId: string;
  verifiedEmail: string | null;
  reach: FeedbackReach;
  ownerSide: readonly string[];
}

/** Values of fixed enums, written into the SQL as literals so they bind no parameter. */
function literals(values: readonly string[]): SQL {
  return sql.raw(values.map((value) => `'${value.replaceAll("'", "''")}'`).join(", "));
}

/** The artifact's state as the rules see it: an active artifact past its expiry is archived. */
function effectiveStateSql(now: number): SQL {
  return sql`case when ${t.state} = 'active' and ${t.expiresAt} is not null and ${t.expiresAt} <= ${now} then 'archived' else ${t.state} end`;
}

/** Conditions every listed thread meets, whatever the page. */
function visibleThreads(caller: Caller, input: FeedbackInput, activity = false): SQL {
  const { reach } = caller;
  const owner = input.actor.ownerId;
  const pairs = reach.readable.map(
    ({ state, mode }) => sql`(${literals([state])}, ${literals([mode])})`,
  );
  const readable =
    pairs.length === 0
      ? sql`0`
      : sql`(${effectiveStateSql(input.now)}, ${t.annotations}) in (values ${sql.join(pairs, sql`, `)})`;
  return and(
    eq(th.ownerId, owner),
    activity ? undefined : eq(th.state, "open"),
    eq(t.ownerId, owner),
    // Visitors see only the current version's threads; the listing is the current version's for
    // everyone, like the per-artifact list's default.
    activity && reach.role === "owner"
      ? or(
          eq(th.versionId, t.currentVersionId),
          inArray(th.suggestionState, ["accepted", "rejected"]),
        )
      : eq(th.versionId, t.currentVersionId),
    readable,
    accessCondition(caller),
    scopeCondition(caller),
    input.since === undefined ? undefined : gt(th.updatedAt, input.since),
    input.mine ? mineCondition(caller.userId) : undefined,
    // Nobody but the operator reads a held artifact's comments (legal-holds.ts).
    notHeldSql(),
  ) as SQL;
}

/** The artifact's access policy admits the caller (`canRead`). */
function accessCondition(caller: Caller): SQL | undefined {
  const { reach, verifiedEmail } = caller;
  if (reach.openModes === null) return undefined;
  const open =
    reach.openModes.length === 0 ? sql`0` : sql`${t.accessMode} in (${literals(reach.openModes)})`;
  const listed: SQL[] = [];
  if (reach.readerList && verifiedEmail !== null) {
    listed.push(
      sql`exists (select 1 from ${r} where ${r.artifactId} = ${t.id} and ${r.email} = ${verifiedEmail})`,
    );
  }
  // A group the artifact lists and the caller belongs to (decision 0014).
  if (reach.groupList) {
    listed.push(
      sql`exists (select 1 from ${ag} where ${ag.artifactId} = ${t.id} and ${inArray(ag.groupId, [...reach.groups])})`,
    );
  }
  if (listed.length === 0) return open;
  return sql`(${open} or (${t.accessMode} = 'restricted' and (${sql.join(listed, sql` or `)})))`;
}

/**
 * The thread is in the caller's comment scope (`commentScope`, `threadInScope`): they or the owner
 * started it, or their exception on the reader list (by verified address), else the widest scope
 * of the listed groups they belong to, else the artifact's setting, shows them every thread. The
 * same rule as the per-artifact `scopeGuard`.
 */
function scopeCondition(caller: Caller): SQL | undefined {
  const { reach, verifiedEmail } = caller;
  if (reach.role === "owner") return undefined;
  const setting = sql`case ${t.commentVisibility} when 'everyone' then ${literals([reach.scopeOf.everyone])} else ${literals([reach.scopeOf.owner])} end`;
  const reader =
    verifiedEmail === null
      ? sql`null`
      : sql`(select ${r.commentVisibility} from ${r} where ${r.artifactId} = ${t.id} and ${r.email} = ${verifiedEmail})`;
  const scope = sql`coalesce(${reader}, ${groupScopeSql(t.id, reach.groups, setting)}, ${setting})`;
  return or(inArray(th.authorId, [caller.userId, ...caller.ownerSide]), sql`${scope} = 'all'`);
}

/**
 * Threads the caller started or replied to, or on artifacts the caller published. The threads they
 * wrote in are listed once per statement: asked thread by thread, SQLite reads every message the
 * caller ever wrote, or every message of the thread, for each open thread.
 */
function mineCondition(userId: string): SQL {
  return sql`(${th.authorId} = ${userId} or ${t.createdBy} = ${userId} or ${th.id} in (select ${m.threadId} from ${m} where ${m.authorId} = ${userId} and ${m.state} <> 'deleted'))`;
}

/** The caller's verified address, which the reader list and its exceptions match. */
async function verifiedEmailOf(db: RegionalDb, userId: string): Promise<string | null> {
  const [user] = await db.global
    .select({ email: schema.users.email, emailVerified: schema.users.emailVerified })
    .from(schema.users)
    .where(eq(schema.users.id, userId))
    .limit(1);
  return user?.emailVerified ? user.email.toLowerCase() : null;
}

/**
 * The open threads of the actor's space that the caller sees. A personal space needs no plan; a
 * workspace needs `workspaces` in the workspace's plan. A service token reads no comments
 * (decision 0011), so it gets an empty page, as every per-artifact list answers it like a missing
 * artifact.
 */
export async function listOpenFeedback(
  db: RegionalDb,
  input: FeedbackInput,
): Promise<Result<FeedbackResult>> {
  const after = input.cursor === undefined ? undefined : decodeFeedbackCursor(input.cursor);
  if (input.cursor !== undefined && !after) return fail("invalid_input", "Invalid cursor.");
  if (isServiceTokenId(input.actor.userId))
    return ok({ role: "participant", items: [], nextCursor: null });
  const authorized = await feedbackCaller(db, input);
  if (!authorized.ok) return authorized;
  const caller = authorized.value;
  const userId = caller.userId;
  const visible = visibleThreads(caller, input);

  const rows = await db
    .select({
      thread: getTableColumns(th),
      artifact: {
        id: t.id,
        name: t.name,
        type: t.type,
        customHost: t.customHost,
        currentVersionId: t.currentVersionId,
      },
    })
    .from(th)
    .innerJoin(t, eq(t.id, th.artifactId))
    .where(
      and(
        visible,
        after
          ? or(
              lt(th.updatedAt, after.updatedAt),
              and(eq(th.updatedAt, after.updatedAt), lt(th.id, after.threadId)),
            )
          : undefined,
      ),
    )
    .orderBy(desc(th.updatedAt), desc(th.id))
    .limit(input.limit + 1);
  const page = rows.slice(0, input.limit);
  if (page.length === 0) return ok({ role: caller.reach.role, items: [], nextCursor: null });

  const artifacts = new Map(page.map((row) => [row.artifact.id, row.artifact]));
  const views = await threadViews(
    db,
    {
      role: caller.reach.role,
      ownerSide: caller.ownerSide,
      currentVersionOf: (artifactId) => artifacts.get(artifactId)?.currentVersionId ?? null,
    },
    userId,
    page.map((row) => row.thread as ThreadRow),
  );
  const perArtifact = await db
    .select({ artifactId: th.artifactId, count: sql<number>`count(*)` })
    .from(th)
    .innerJoin(t, eq(t.id, th.artifactId))
    .where(and(visible, inArray(th.artifactId, [...artifacts.keys()])))
    .groupBy(th.artifactId);
  const counts = new Map(perArtifact.map((row) => [row.artifactId, Number(row.count)]));

  const items = page.map((row, index): FeedbackEntry => {
    const view = views[index] as FeedbackEntry["thread"];
    return {
      artifact: {
        id: row.artifact.id,
        name: row.artifact.name,
        type: row.artifact.type,
        customHost: row.artifact.customHost,
      },
      thread: view,
      counts: {
        messages: view.messages.filter((message) => message.state !== "deleted").length,
        artifactOpenThreads: counts.get(row.artifact.id) ?? 0,
      },
    };
  });
  const last = page.at(-1);
  return ok({
    role: caller.reach.role,
    items,
    nextCursor:
      rows.length > input.limit && last
        ? encodeFeedbackCursor({ updatedAt: last.thread.updatedAt, threadId: last.thread.id })
        : null,
  });
}

async function feedbackCaller(db: RegionalDb, input: FeedbackInput): Promise<Result<Caller>> {
  const owner = input.actor.ownerId;
  const entitlements = await ownerEntitlements(db.global, owner, input.now);
  if (isWorkspaceId(owner)) {
    const gate = requireFeature(entitlements, "workspaces");
    if (!gate.ok) return gate;
  }
  const userId = input.actor.userId;

  const verifiedEmail = await verifiedEmailOf(db, userId);
  const verifiedEmails = verifiedEmail === null ? [] : [verifiedEmail];
  const domains = await policyDomains(db.global, {
    mode: "domain",
    ownerId: owner,
    actor: input.actor,
    verifiedEmails,
    entitlements,
  });
  // The caller's groups in the workspace (one global read), which grant only while the plan
  // includes `workspaces`, like on each artifact (`viewerGroups`).
  const groupsAvailable = requireFeature(entitlements, "workspaces").ok;
  const groupIds =
    isWorkspaceId(owner) && groupsAvailable && !actsForOwner(input.actor, owner)
      ? [...(await viewerGroupIds(db.global, owner, userId))]
      : [];
  const caller: Caller = {
    userId,
    verifiedEmail,
    reach: feedbackReach(input.actor, { userId, verifiedEmails }, domains, {
      featureAvailable: groupsAvailable,
      ids: groupIds,
    }),
    ownerSide: await ownerSide(db.global, owner),
  };
  return ok(caller);
}

/** Only the latest activity per thread/request. Recheck live access on every refresh. */
export async function readActivity(
  db: RegionalDb,
  actor: Actor,
  now: number,
): Promise<Result<ActivityPage>> {
  const input = { actor, now, limit: 50 };
  const access = await feedbackCaller(db, input);
  if (!access.ok) return access;
  const caller = access.value;
  const seen = schema.inboxReads;
  const [read] = await db.global
    .select({ at: seen.readAt })
    .from(seen)
    .where(and(eq(seen.userId, actor.userId), eq(seen.spaceId, actor.ownerId)))
    .limit(1);
  // One bounded read per thread state, because the index orders by activity only within a state;
  // together they hold the newest 50. A batch keeps them one round trip on one snapshot, and its
  // rows are keyed by column name, so the two `id` columns need aliases.
  const latest = (state: SQL) =>
    db
      .select({
        artifactId: sql<string>`${t.id}`.as("activity_artifact_id"),
        name: t.name,
        threadId: sql<string>`${th.id}`.as("activity_thread_id"),
        path: th.path,
        at: th.updatedAt,
        state: th.suggestionState,
        count: th.messageCount,
      })
      .from(th)
      .innerJoin(t, eq(t.id, th.artifactId))
      .where(
        and(
          sql`${th.state} = ${state}`,
          visibleThreads(caller, input, true),
          eq(t.state, "active"),
          sql`${effectiveStateSql(now)} = 'active'`,
        ),
      )
      .orderBy(desc(th.updatedAt), desc(th.id))
      .limit(50);
  const [open, resolved] = await db.batch([
    latest(literals(["open"])),
    latest(literals(["resolved"])),
  ]);
  const threads = [...open, ...resolved]
    .sort((a, b) => b.at - a.at || (a.threadId < b.threadId ? 1 : -1))
    .slice(0, 50);
  const items: ActivityPage["items"] = threads.map(({ state, count, ...item }) => ({
    ...item,
    kind:
      state === "accepted" || state === "rejected" || state === "pending"
        ? state
        : count > 1
          ? "reply"
          : "comment",
  }));
  const request = schema.reviewRequests;
  const reviewer = schema.reviewReviewers;
  if (caller.verifiedEmail) {
    const requests = await db
      .select({ artifactId: t.id, name: t.name, at: request.updatedAt })
      .from(reviewer)
      .innerJoin(request, eq(request.id, reviewer.requestId))
      .innerJoin(t, eq(t.id, request.artifactId))
      .where(
        and(
          eq(reviewer.email, caller.verifiedEmail),
          sql`${reviewer.droppedAt} is null and ${request.cancelledAt} is null`,
          eq(t.ownerId, actor.ownerId),
          eq(request.versionId, t.currentVersionId),
          sql`${effectiveStateSql(now)} = 'active'`,
          notHeldSql(),
          accessCondition(caller),
        ),
      )
      .orderBy(desc(request.updatedAt))
      .limit(50);
    for (const entry of requests) items.push({ ...entry, kind: "review" });
  }
  return ok({
    asOf: now,
    readAt: read?.at ?? 0,
    items: items.sort((a, b) => b.at - a.at).slice(0, 50),
  });
}

export async function markActivityRead(db: RegionalDb, actor: Actor, readAt: number) {
  const table = schema.inboxReads;
  await db.global
    .insert(table)
    .values({ userId: actor.userId, spaceId: actor.ownerId, readAt })
    .onConflictDoUpdate({
      target: [table.userId, table.spaceId],
      set: { readAt: sql`max(${table.readAt},${readAt})` },
    });
}
