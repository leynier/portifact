// The operator's admin panel (decision 0030): its reads and its own log. A second door to what
// the operator tool (apps/jobs/src/operator.ts) reads, never a second implementation of a rule:
// plans come from `getOwnerPlan` (`entitlements`), the budget from `getBudgetState`, suspensions
// and holds from their own readers. Metadata only: nothing here selects an artifact's files, a
// comment's text, an attachment, an artifact data document, a reader's address or who opened an
// artifact (the access log is counted, never listed). Every list is paged by a cursor of the last
// key it examined and reads a bounded window per page (`ADMIN_LIMITS`); global tables are read
// only through the global handle and an owner's data only in its region (decision 0005), never
// joined across them.
import {
  ADMIN_LIMITS,
  type AdminArtifactDetail,
  type AdminArtifactItem,
  type AdminBlockedItem,
  type AdminBudget,
  type AdminDomainItem,
  type AdminEventItem,
  type AdminEventKind,
  type AdminEventOutcome,
  type AdminFindingItem,
  type AdminHoldItem,
  type AdminHome,
  type AdminPlan,
  type AdminReportDetail,
  type AdminReportItem,
  type AdminSuppressionItem,
  type AdminSuspensionItem,
  type AdminUserDetail,
  type AdminUserItem,
  type AdminWorkspaceDetail,
  type AdminWorkspaceItem,
  isWorkspaceId,
} from "@portifact/contracts";
import {
  type AccessDb,
  accessSchema,
  type GlobalDb,
  isRegion,
  type Region,
  type RegionHandles,
  type Regions,
  schema,
} from "@portifact/db";
import {
  adminEventCutoff,
  budgetCycle,
  type CursorKeys,
  dataLimitsUnmetered,
  decodeCursor,
  encodeCursor,
  trafficCycle,
} from "@portifact/domain";
import { and, asc, desc, eq, gt, gte, inArray, isNull, lt, lte, or, sql } from "drizzle-orm";
import { artifactHandles } from "./actors.ts";
import { getBudgetState, listBudgetAlerts } from "./budget.ts";
import { openHold } from "./legal-holds.ts";
import { accountSuspension } from "./moderation.ts";
import { getOwnerPlan, type OwnerPlanState } from "./plans.ts";

export interface AdminPage<T> {
  items: T[];
  next: string | null;
}

const PAGE = ADMIN_LIMITS.pageSize;
const WINDOW = ADMIN_LIMITS.scanWindow;

const num = (value: unknown) => Number(value ?? 0);

/** Where a page ends: after its last item when it is full, otherwise nowhere. */
function pageOf<T>(rows: T[], keys: (row: T) => CursorKeys): AdminPage<T> {
  const items = rows.slice(0, PAGE);
  const last = items.at(-1);
  return {
    items,
    next: rows.length > PAGE && last !== undefined ? encodeCursor(keys(last)) : null,
  };
}

/**
 * A searched page over a window read in key order: at most `WINDOW` rows examined, the matches
 * kept up to `size`. The cursor is the key of the last row examined, so the next page resumes
 * there even when this one found nothing; the list ends when a window comes back short.
 */
function windowPage<T>(
  window: T[],
  matches: (row: T) => boolean,
  keys: (row: T) => CursorKeys,
  size: number = PAGE,
): AdminPage<T> {
  const items: T[] = [];
  let examined: T | undefined;
  for (const row of window) {
    examined = row;
    if (!matches(row)) continue;
    items.push(row);
    if (items.length === size) break;
  }
  const more =
    items.length === size
      ? examined !== window.at(-1) || window.length === WINDOW
      : window.length === WINDOW;
  return { items, next: more && examined !== undefined ? encodeCursor(keys(examined)) : null };
}

/**
 * SQLite's own row key. Lists whose order an index serves only with it (an index's entries end
 * with the rowid) page on it, so `LIMIT` bounds the rows read; it is never derived from content.
 */
const rowid = sql<number>`rowid`;

const contains = (value: string, query: string) =>
  value.toLowerCase().includes(query.toLowerCase());

/* The admin log ------------------------------------------------------------------------------ */

/**
 * Records one of the operator's views or searches, before the panel reads what it shows: a view
 * that cannot be recorded is not served. The search's text is never stored, only its kind.
 */
export async function recordAdminEvent(
  global: GlobalDb,
  input: { actorEmail: string; kind: AdminEventKind; targetId: string | null; now: number },
): Promise<void> {
  await global.insert(schema.adminEvents).values({
    id: `ae_${crypto.randomUUID().replaceAll("-", "")}`,
    at: input.now,
    actorEmail: input.actorEmail,
    kind: input.kind,
    targetId: input.targetId,
  });
}

/** The admin log, newest first. */
export async function listAdminEvents(
  global: GlobalDb,
  cursor: string | null,
): Promise<AdminPage<AdminEventItem>> {
  const e = schema.adminEvents;
  const after = decodeCursor(cursor, ["n", "s"]);
  const rows = await global
    .select({
      id: e.id,
      at: e.at,
      actorEmail: e.actorEmail,
      kind: e.kind,
      targetId: e.targetId,
      reason: e.reason,
      outcome: e.outcome,
    })
    .from(e)
    .where(
      after
        ? or(
            lt(e.at, after[0] as number),
            and(eq(e.at, after[0] as number), lt(e.id, after[1] as string)),
          )
        : undefined,
    )
    .orderBy(desc(e.at), desc(e.id))
    .limit(PAGE + 1);
  return pageOf(rows, (row) => [row.at, row.id]);
}

/** An action already recorded under the panel's idempotency key: what it was and how it ended. */
export interface AdminActionRecord {
  id: string;
  kind: AdminEventKind;
  targetId: string | null;
  outcome: AdminEventOutcome | null;
  actorEmail: string;
  /** The fingerprint the key was first used with; a reuse must match it. */
  requestHash: string | null;
  /** The command's answer as logged, for a replay. */
  output: string | null;
}

/**
 * Records an action before the operator command runs, as `pending`, under the panel's
 * idempotency key: no service exposes its batch to the panel, so the event cannot ride the
 * change's own batch, and recording it first leaves a trace even when the command then fails.
 * Answers the existing record instead when the key was used before (a retry, or a concurrent
 * request that won the unique index), so the command runs at most once per key.
 */
export async function beginAdminAction(
  global: GlobalDb,
  input: {
    actorEmail: string;
    kind: AdminEventKind;
    targetId: string | null;
    reason: string;
    key: string;
    /** `actionFingerprint`: the actor and the normalized request this key is bound to. */
    requestHash: string;
    now: number;
  },
): Promise<{ started: true; id: string } | { started: false; existing: AdminActionRecord }> {
  const e = schema.adminEvents;
  const id = `ae_${crypto.randomUUID().replaceAll("-", "")}`;
  const inserted = await global
    .insert(e)
    .values({
      id,
      at: input.now,
      actorEmail: input.actorEmail,
      kind: input.kind,
      targetId: input.targetId,
      reason: input.reason,
      outcome: "pending",
      idempotencyKey: input.key,
      requestHash: input.requestHash,
    })
    .onConflictDoNothing()
    .returning({ id: e.id });
  if (inserted.length > 0) return { started: true, id };
  const [existing] = await global
    .select({
      id: e.id,
      kind: e.kind,
      targetId: e.targetId,
      outcome: e.outcome,
      actorEmail: e.actorEmail,
      requestHash: e.requestHash,
      output: e.output,
    })
    .from(e)
    .where(eq(e.idempotencyKey, input.key))
    .limit(1);
  if (!existing) throw new Error("admin action key conflict without a row");
  return { started: false, existing };
}

/**
 * Records how an action ended and the command's answer (`logOutput`: addresses masked, bounded);
 * only a `pending` event changes, so an outcome is never rewritten.
 */
export async function finishAdminAction(
  global: GlobalDb,
  id: string,
  outcome: Exclude<AdminEventOutcome, "pending">,
  output: string | null = null,
): Promise<void> {
  const e = schema.adminEvents;
  await global
    .update(e)
    .set({ outcome, output })
    .where(and(eq(e.id, id), eq(e.outcome, "pending")));
}

/** Deletes admin log events older than two years, at most a batch per run. */
export async function pruneAdminEvents(
  global: GlobalDb,
  now: number,
  limit: number = ADMIN_LIMITS.logPruneBatch,
): Promise<number> {
  const e = schema.adminEvents;
  const rows = await global
    .delete(e)
    .where(
      sql`${e.id} in (select ${e.id} from ${e} where ${e.at} < ${adminEventCutoff(now)} order by ${e.at} limit ${limit})`,
    )
    .returning({ id: e.id });
  return rows.length;
}

/* Home --------------------------------------------------------------------------------------- */

function budgetView(
  state: NonNullable<Awaited<ReturnType<typeof getBudgetState>>>,
  alerts: Awaited<ReturnType<typeof listBudgetAlerts>>,
): AdminBudget {
  return {
    cycleStart: state.cycleStart,
    measuredAt: state.measuredAt,
    projectedUsd: state.projectedUsd,
    automatic: state.automatic.level,
    effective: state.effective.level,
    actions: [...state.effective.actions],
    overridden: state.effective.overridden,
    override: state.override
      ? { level: state.override.level, until: state.override.until, note: state.override.note }
      : null,
    alerts: alerts.map((alert) => ({
      createdAt: alert.createdAt,
      kind: alert.kind,
      projectedUsd: alert.projectedUsd,
      notified: alert.notifiedAt !== null,
    })),
  };
}

/** The budget as the operator tool's `budget` shows it: the state and this cycle's alerts. */
export async function getAdminBudget(global: GlobalDb, now: number): Promise<AdminBudget | null> {
  const state = await getBudgetState(global, now);
  if (!state) return null;
  const alerts = await listBudgetAlerts(global, { cycleStart: budgetCycle(now).start, limit: 20 });
  return budgetView(state, alerts);
}

/** Totals for the home page: one aggregate per table and region. */
export async function getAdminHome(regions: Regions, now: number): Promise<AdminHome> {
  const global = regions.global;
  const [accounts] = await global.select({ count: sql<number>`count(*)` }).from(schema.users);
  const [workspaces] = await global
    .select({ count: sql<number>`count(*)` })
    .from(schema.workspaces);
  const cycleStart = trafficCycle(now).start;
  const perRegion: AdminHome["regions"] = [];
  for (const handles of regions.all()) {
    const db = handles.db;
    const [active] = await db
      .select({ count: sql<number>`count(*)` })
      .from(schema.artifacts)
      .where(eq(schema.artifacts.state, "active"));
    const [stored] = await db
      .select({ bytes: sql<number>`coalesce(sum(${schema.accountUsage.storedBytes}), 0)` })
      .from(schema.accountUsage);
    const [traffic] = await db
      .select({
        requests: sql<number>`coalesce(sum(${schema.trafficCounters.requests}), 0)`,
        bytes: sql<number>`coalesce(sum(${schema.trafficCounters.bytes}), 0)`,
      })
      .from(schema.trafficCounters)
      .where(eq(schema.trafficCounters.cycleStart, cycleStart));
    perRegion.push({
      region: handles.region,
      activeArtifacts: num(active?.count),
      storedBytes: num(stored?.bytes),
      requests: num(traffic?.requests),
      bytes: num(traffic?.bytes),
    });
  }
  const sum = (key: "activeArtifacts" | "storedBytes" | "requests" | "bytes") =>
    perRegion.reduce((total, region) => total + region[key], 0);
  return {
    accounts: num(accounts?.count),
    workspaces: num(workspaces?.count),
    activeArtifacts: sum("activeArtifacts"),
    storedBytes: sum("storedBytes"),
    traffic: { cycleStart, requests: sum("requests"), bytes: sum("bytes") },
    regions: perRegion,
    budget: await getAdminBudget(global, now),
  };
}

/* Plans -------------------------------------------------------------------------------------- */

function planView(state: OwnerPlanState): AdminPlan {
  const { row, entitlements: e, account, annotations } = state;
  return {
    row: row?.plan ?? null,
    plan: e.plan,
    seats: e.seats,
    validUntil: e.validUntil,
    grantedBy: row?.grantedBy ?? null,
    features: [...e.features],
    graceUntil: e.grace?.until ?? null,
    stored:
      row === null
        ? null
        : {
            seats: row.seats,
            validUntil: row.validUntil,
            note: row.note,
            overrides: row.overrides === null ? null : JSON.stringify(row.overrides),
          },
    dataLimitsLifted: dataLimitsUnmetered(e.data.perArtifact),
    usage: {
      activeArtifacts: account?.activeArtifacts ?? 0,
      activeLimit: e.limits.activeArtifacts,
      storedBytes: (account?.storedBytes ?? 0) + (account?.reservedBytes ?? 0),
      bytesLimit: e.limits.accountBytes,
      comments: annotations?.messages ?? 0,
      commentsLimit: e.limits.annotationMessages,
    },
  };
}

/* Users -------------------------------------------------------------------------------------- */

const userColumns = {
  id: schema.users.id,
  name: schema.users.name,
  email: schema.users.email,
  createdAt: sql<number>`${schema.users.createdAt}`,
};

function userItem(row: { id: string; name: string; email: string; createdAt: unknown }) {
  return { id: row.id, name: row.name, email: row.email, createdAt: num(row.createdAt) };
}

/**
 * Accounts in ID order, or those whose ID, email or name contains `query`. A search's first page
 * starts with the exact match by ID or email, found by index wherever it is, in a slot of its own;
 * every page leaves it out of the window, so it is listed once.
 */
export async function listAdminUsers(
  global: GlobalDb,
  input: { query: string | null; cursor: string | null },
): Promise<AdminPage<AdminUserItem>> {
  const u = schema.users;
  const after = decodeCursor(input.cursor, ["s"])?.[0] as string | undefined;
  const from = after === undefined ? undefined : gt(u.id, after);
  if (input.query === null) {
    const rows = await global
      .select(userColumns)
      .from(u)
      .where(from)
      .orderBy(asc(u.id))
      .limit(PAGE + 1);
    return pageOf(rows.map(userItem), (row) => [row.id]);
  }
  const query = input.query;
  const [exact] = await global
    .select(userColumns)
    .from(u)
    .where(or(eq(u.id, query), eq(u.email, query.toLowerCase())))
    .limit(1);
  const first = after === undefined && exact !== undefined;
  const window = (
    await global.select(userColumns).from(u).where(from).orderBy(asc(u.id)).limit(WINDOW)
  ).map(userItem);
  const page = windowPage(
    window,
    (row) =>
      row.id !== exact?.id &&
      (contains(row.id, query) || contains(row.email, query) || contains(row.name, query)),
    (row) => [row.id],
    first ? PAGE - 1 : PAGE,
  );
  if (first) page.items.unshift(userItem(exact));
  return page;
}

/** One account's metadata, plan, usage, workspaces, personal artifacts and live session count. */
export async function getAdminUser(
  regions: Regions,
  userId: string,
  now: number,
): Promise<AdminUserDetail | null> {
  const global = regions.global;
  const [row] = await global
    .select({
      ...userColumns,
      emailVerified: schema.users.emailVerified,
      termsVersion: schema.users.termsVersion,
    })
    .from(schema.users)
    .where(eq(schema.users.id, userId))
    .limit(1);
  if (!row) return null;
  const [sessions] = await global
    .select({ count: sql<number>`count(*)` })
    .from(schema.sessions)
    .where(and(eq(schema.sessions.userId, userId), gt(schema.sessions.expiresAt, new Date(now))));
  const m = schema.workspaceMembers;
  const w = schema.workspaces;
  const workspaces = await global
    .select({ id: w.id, slug: w.slug, name: w.name, region: w.region, role: m.role })
    .from(m)
    .innerJoin(w, eq(w.id, m.workspaceId))
    .where(eq(m.userId, userId))
    .orderBy(asc(w.slug))
    .limit(ADMIN_LIMITS.detailItems);
  // A personal space lives in the default region (decision 0005).
  const personal = regions.get("default");
  const suspension = await accountSuspension(personal.db, userId);
  const artifacts = await listAdminArtifacts(regions, {
    ownerId: userId,
    state: null,
    region: "default",
    cursor: null,
  });
  return {
    ...userItem(row),
    emailVerified: row.emailVerified,
    termsVersion: row.termsVersion,
    activeSessions: num(sessions?.count),
    suspension: suspension ? { reason: suspension.reason, since: suspension.createdAt } : null,
    plan: planView(await getOwnerPlan(personal.db, userId, now)),
    workspaces: workspaces.map((ws) => ({ ...ws, region: regionOf(ws.region) })),
    artifacts: artifacts.items,
    artifactsNext: artifacts.next,
  };
}

/* Workspaces --------------------------------------------------------------------------------- */

const regionOf = (value: string): Region => (isRegion(value) ? value : "default");

function workspaceColumns() {
  const w = schema.workspaces;
  return {
    id: w.id,
    slug: w.slug,
    name: w.name,
    region: w.region,
    createdAt: w.createdAt,
    members: sql<number>`(select count(*) from ${schema.workspaceMembers} where ${schema.workspaceMembers.workspaceId} = ${w.id})`,
  };
}

function workspaceItem(row: {
  id: string;
  slug: string;
  name: string;
  region: string;
  createdAt: number;
  members: number;
}): AdminWorkspaceItem {
  return { ...row, region: regionOf(row.region), members: num(row.members) };
}

/**
 * Workspaces in ID order, or those whose ID, slug or name contains `query`; the exact match by ID
 * or slug as for accounts, first and once.
 */
export async function listAdminWorkspaces(
  global: GlobalDb,
  input: { query: string | null; cursor: string | null },
): Promise<AdminPage<AdminWorkspaceItem>> {
  const w = schema.workspaces;
  const after = decodeCursor(input.cursor, ["s"])?.[0] as string | undefined;
  const from = after === undefined ? undefined : gt(w.id, after);
  if (input.query === null) {
    const rows = await global
      .select(workspaceColumns())
      .from(w)
      .where(from)
      .orderBy(asc(w.id))
      .limit(PAGE + 1);
    return pageOf(rows.map(workspaceItem), (row) => [row.id]);
  }
  const query = input.query;
  const [exact] = await global
    .select({ id: w.id })
    .from(w)
    .where(or(eq(w.id, query), eq(w.slug, query.toLowerCase())))
    .limit(1);
  const first = after === undefined && exact !== undefined;
  // Members are counted for the matches only, after the window is filtered.
  const window = await global
    .select({ id: w.id, slug: w.slug, name: w.name })
    .from(w)
    .where(from)
    .orderBy(asc(w.id))
    .limit(WINDOW);
  const page = windowPage(
    window,
    (row) =>
      row.id !== exact?.id &&
      (contains(row.id, query) || contains(row.slug, query) || contains(row.name, query)),
    (row) => [row.id],
    first ? PAGE - 1 : PAGE,
  );
  const ids = page.items.map((row) => row.id);
  if (first) ids.unshift(exact.id);
  if (ids.length === 0) return { items: [], next: page.next };
  const rows = await global.select(workspaceColumns()).from(w).where(inArray(w.id, ids));
  const byId = new Map(rows.map((row) => [row.id, workspaceItem(row)]));
  return {
    items: ids.flatMap((id) => {
      const item = byId.get(id);
      return item ? [item] : [];
    }),
    next: page.next,
  };
}

/** One workspace by ID or slug: members (first page), counts and plan; never invited addresses. */
export async function getAdminWorkspace(
  regions: Regions,
  key: string,
  now: number,
): Promise<AdminWorkspaceDetail | null> {
  const global = regions.global;
  const w = schema.workspaces;
  const [row] = await global
    .select({ ...workspaceColumns(), createdBy: w.createdBy })
    .from(w)
    .where(isWorkspaceId(key) ? eq(w.id, key) : eq(w.slug, key))
    .limit(1);
  if (!row) return null;
  const m = schema.workspaceMembers;
  const u = schema.users;
  const members = await global
    .select({ userId: m.userId, name: u.name, email: u.email, role: m.role })
    .from(m)
    .innerJoin(u, eq(u.id, m.userId))
    .where(eq(m.workspaceId, row.id))
    .orderBy(asc(m.role), asc(m.userId))
    .limit(ADMIN_LIMITS.detailItems + 1);
  const inv = schema.workspaceInvitations;
  const [invitations] = await global
    .select({ count: sql<number>`count(*)` })
    .from(inv)
    .where(and(eq(inv.workspaceId, row.id), gt(inv.expiresAt, now)));
  const region = regionOf(row.region);
  const db = regions.get(region).db;
  const [artifacts] = await db
    .select({ count: sql<number>`count(*)` })
    .from(schema.artifacts)
    .where(eq(schema.artifacts.ownerId, row.id));
  return {
    ...workspaceItem(row),
    createdBy: row.createdBy,
    memberList: members.slice(0, ADMIN_LIMITS.detailItems),
    membersMore: members.length > ADMIN_LIMITS.detailItems,
    invitations: num(invitations?.count),
    artifacts: num(artifacts?.count),
    plan: planView(await getOwnerPlan(db, row.id, now)),
  };
}

/* Artifacts ---------------------------------------------------------------------------------- */

type ArtifactState = AdminArtifactItem["state"];

const artifactColumns = {
  id: schema.artifacts.id,
  name: schema.artifacts.name,
  type: schema.artifacts.type,
  state: schema.artifacts.state,
  ownerId: schema.artifacts.ownerId,
  accessMode: schema.artifacts.accessMode,
  currentVersionId: schema.artifacts.currentVersionId,
  createdAt: schema.artifacts.createdAt,
  updatedAt: schema.artifacts.updatedAt,
  expiresAt: schema.artifacts.expiresAt,
};
type ArtifactRow = {
  id: string;
  name: string;
  type: AdminArtifactItem["type"];
  state: ArtifactState;
  ownerId: string;
  accessMode: AdminArtifactItem["accessMode"];
  currentVersionId: string | null;
  createdAt: number;
  updatedAt: number;
  expiresAt: number | null;
};

/** The page's rows as items, with each current version's size from one bounded read. */
async function artifactItems(
  handles: RegionHandles,
  rows: ArtifactRow[],
): Promise<AdminArtifactItem[]> {
  const versionIds = rows.flatMap((row) => (row.currentVersionId ? [row.currentVersionId] : []));
  const sizes = new Map<string, number>();
  if (versionIds.length > 0) {
    const v = schema.versions;
    for (const version of await handles.db
      .select({ id: v.id, bytes: v.publishedBytes })
      .from(v)
      .where(inArray(v.id, versionIds))) {
      sizes.set(version.id, version.bytes);
    }
  }
  return rows.map(({ currentVersionId, ...row }) => ({
    ...row,
    region: handles.region,
    bytes: currentVersionId ? (sizes.get(currentVersionId) ?? null) : null,
  }));
}

/**
 * Artifacts in each region in ID order, the regions one after the other, filtered by state, owner
 * and region. With an owner the list follows `artifacts_owner_state_idx`, by state and then rowid,
 * so the read stops at a page; a state alone filters a window.
 */
export async function listAdminArtifacts(
  regions: Regions,
  input: {
    state: ArtifactState | null;
    ownerId: string | null;
    region: Region | null;
    cursor: string | null;
  },
): Promise<AdminPage<AdminArtifactItem>> {
  const all = regions.all();
  const byOwner = input.ownerId !== null;
  const after = decodeCursor(input.cursor, byOwner ? ["n", "s", "n"] : ["n", "s"]);
  const startRegion = after ? (after[0] as number) : 0;
  if (startRegion < 0 || startRegion >= all.length) return { items: [], next: null };
  const a = schema.artifacts;
  for (let index = startRegion; index < all.length; index += 1) {
    const handles = all[index] as RegionHandles;
    if (input.region !== null && handles.region !== input.region) continue;
    const resume = after && index === startRegion ? after : null;
    const from = resume ? gt(a.id, resume[1] as string) : undefined;
    const keys = (row: { id: string }): CursorKeys => [index, row.id];
    let page: AdminPage<ArtifactRow>;
    if (input.ownerId !== null) {
      // The range on `state` lets the index start at the cursor instead of reading up to it.
      const rows = await handles.db
        .select({ ...artifactColumns, rowid })
        .from(a)
        .where(
          and(
            eq(a.ownerId, input.ownerId),
            input.state === null ? undefined : eq(a.state, input.state),
            resume
              ? and(
                  gte(a.state, resume[1] as ArtifactState),
                  or(gt(a.state, resume[1] as ArtifactState), sql`rowid > ${resume[2] as number}`),
                )
              : undefined,
          ),
        )
        .orderBy(asc(a.state), asc(rowid))
        .limit(PAGE + 1);
      const owned = pageOf(rows, (row) => [index, row.state, row.rowid]);
      page = { items: owned.items.map(({ rowid: _, ...row }) => row), next: owned.next };
    } else if (input.state === null) {
      page = pageOf(
        await handles.db
          .select(artifactColumns)
          .from(a)
          .where(from)
          .orderBy(asc(a.id))
          .limit(PAGE + 1),
        keys,
      );
    } else {
      const state = input.state;
      const window = await handles.db
        .select(artifactColumns)
        .from(a)
        .where(from)
        .orderBy(asc(a.id))
        .limit(WINDOW);
      page = windowPage(window, (row) => row.state === state, keys);
    }
    const items = await artifactItems(handles, page.items);
    // A region that ended hands over to the next one the filter allows.
    const nextRegion = all.findIndex(
      (other, i) => i > index && (input.region === null || other.region === input.region),
    );
    const handOver: CursorKeys = byOwner ? [nextRegion, "", 0] : [nextRegion, ""];
    const next = page.next ?? (nextRegion === -1 ? null : encodeCursor(handOver));
    if (items.length > 0 || page.next !== null || nextRegion === -1) return { items, next };
  }
  return { items: [], next: null };
}

/** One artifact's metadata and counts, in the region the directory names. */
export async function getAdminArtifact(
  regions: Regions,
  artifactId: string,
  now: number,
): Promise<AdminArtifactDetail | null> {
  const handles = await artifactHandles(regions, artifactId);
  if (!handles) return null;
  const db = handles.db;
  const a = schema.artifacts;
  const [row] = await db
    .select({
      ...artifactColumns,
      annotations: a.annotations,
      bar: a.bar,
      pinned: a.pinned,
      customHost: a.customHost,
      suspensionReason: a.suspensionReason,
      archivedAt: a.archivedAt,
      purgeAt: a.purgeAt,
    })
    .from(a)
    .where(eq(a.id, artifactId))
    .limit(1);
  if (!row) return null;
  const [item] = await artifactItems(handles, [row]);
  const v = schema.versions;
  const [current] = row.currentVersionId
    ? await db
        .select({
          number: v.number,
          publishedBytes: v.publishedBytes,
          sourceBytes: v.sourceBytes,
          committedAt: v.committedAt,
        })
        .from(v)
        .where(eq(v.id, row.currentVersionId))
        .limit(1)
    : [];
  const count = async (query: Promise<{ count: number }[]>) => num((await query)[0]?.count);
  const counted = sql<number>`count(*)`;
  const t = schema.annotationThreads;
  const data = await db
    .select({ bytes: schema.artifactData.documentsBytes, writers: schema.artifactData.writers })
    .from(schema.artifactData)
    .where(eq(schema.artifactData.artifactId, artifactId))
    .limit(1);
  const hold = await openHold(db, artifactId);
  return {
    ...(item as AdminArtifactItem),
    owner: await ownerLabel(regions.global, row.ownerId),
    annotations: row.annotations,
    bar: row.bar,
    pinned: row.pinned,
    customHost: row.customHost,
    suspensionReason: row.suspensionReason,
    archivedAt: row.archivedAt,
    purgeAt: row.purgeAt,
    hold: hold ? { since: hold.createdAt, until: hold.releaseAt } : null,
    currentVersion: current ?? null,
    versions: await count(
      db
        .select({ count: counted })
        .from(v)
        .where(and(eq(v.artifactId, artifactId), eq(v.state, "committed"))),
    ),
    counts: {
      readers: await count(
        db
          .select({ count: counted })
          .from(schema.artifactReaders)
          .where(eq(schema.artifactReaders.artifactId, artifactId)),
      ),
      shareLinks: await count(
        db
          .select({ count: counted })
          .from(schema.shareLinks)
          .where(eq(schema.shareLinks.artifactId, artifactId)),
      ),
      threads: await count(
        db.select({ count: counted }).from(t).where(eq(t.artifactId, artifactId)),
      ),
      messages: await count(
        db
          .select({ count: counted })
          .from(schema.annotationMessages)
          .innerJoin(t, eq(t.id, schema.annotationMessages.threadId))
          .where(eq(t.artifactId, artifactId)),
      ),
      ...(await accessCounts(handles.accessDb, artifactId, now)),
    },
    data: data[0] ? { bytes: data[0].bytes, writers: data[0].writers } : null,
  };
}

/** How many openings and page views the access database keeps for an artifact: counts only. */
async function accessCounts(
  accessDb: AccessDb | undefined,
  artifactId: string,
  now: number,
): Promise<{ openings: number | null; views: number | null }> {
  if (!accessDb) return { openings: null, views: null };
  const e = accessSchema.accessEvents;
  const [openings] = await accessDb
    .select({ count: sql<number>`count(*)` })
    .from(e)
    .where(and(eq(e.artifactId, artifactId), or(isNull(e.expiresAt), gt(e.expiresAt, now))));
  const views = accessSchema.artifactViews;
  const [viewed] = await accessDb
    .select({ count: sql<number>`coalesce(sum(${views.views}), 0)` })
    .from(views)
    .where(and(eq(views.artifactId, artifactId), gt(views.expiresAt, now)));
  return { openings: num(openings?.count), views: num(viewed?.count) };
}

/** An owner as the panel names it: the account's email or the workspace's slug, and its name. */
async function ownerLabel(
  global: GlobalDb,
  ownerId: string,
): Promise<AdminArtifactDetail["owner"]> {
  if (isWorkspaceId(ownerId)) {
    const [ws] = await global
      .select({ label: schema.workspaces.slug, name: schema.workspaces.name })
      .from(schema.workspaces)
      .where(eq(schema.workspaces.id, ownerId))
      .limit(1);
    return { kind: "workspace", label: ws?.label ?? null, name: ws?.name ?? null };
  }
  const [user] = await global
    .select({ label: schema.users.email, name: schema.users.name })
    .from(schema.users)
    .where(eq(schema.users.id, ownerId))
    .limit(1);
  return { kind: "account", label: user?.label ?? null, name: user?.name ?? null };
}

/* Moderation --------------------------------------------------------------------------------- */

type ReportRow = typeof schema.abuseReports.$inferSelect;

function reportItem(row: ReportRow): AdminReportItem {
  return {
    id: row.id,
    createdAt: row.createdAt,
    status: row.status,
    artifactId: row.artifactId,
    reason: row.reason,
    confirmed: row.confirmed,
    hasEmail: row.reporterEmail !== null,
  };
}

/**
 * Abuse reports, newest first, of one status or all. Each status is read through
 * `abuse_reports_status_idx` in its own order (time, then rowid), at most a page each, and all
 * statuses are merged in memory, so no read sorts or scans the table.
 */
export async function listAdminReports(
  global: GlobalDb,
  input: { status: AdminReportItem["status"] | null; cursor: string | null },
): Promise<AdminPage<AdminReportItem>> {
  const r = schema.abuseReports;
  const after = decodeCursor(input.cursor, ["n", "n"]);
  const statuses = input.status === null ? r.status.enumValues : [input.status];
  const read = (status: AdminReportItem["status"]) =>
    global
      .select({ row: r, rowid })
      .from(r)
      .where(
        and(
          eq(r.status, status),
          after
            ? and(
                lte(r.createdAt, after[0] as number),
                or(lt(r.createdAt, after[0] as number), sql`rowid < ${after[1] as number}`),
              )
            : undefined,
        ),
      )
      .orderBy(desc(r.createdAt), desc(rowid))
      .limit(PAGE + 1);
  const rows = (await Promise.all(statuses.map(read)))
    .flat()
    .sort((x, y) => y.row.createdAt - x.row.createdAt || y.rowid - x.rowid);
  const page = pageOf(rows, (entry) => [entry.row.createdAt, entry.rowid]);
  return { items: page.items.map((entry) => reportItem(entry.row)), next: page.next };
}

/**
 * One report with the reporter's own text, as the operator tool's `report` prints it; the
 * reporter's email is never shown, only whether there is one.
 */
export async function getAdminReport(
  global: GlobalDb,
  reportId: string,
): Promise<AdminReportDetail | null> {
  const [row] = await global
    .select()
    .from(schema.abuseReports)
    .where(eq(schema.abuseReports.id, reportId))
    .limit(1);
  if (!row) return null;
  return {
    ...reportItem(row),
    address: row.address,
    reporterName: row.reporterName,
    details: row.details,
    locale: row.locale,
    resolvedAt: row.resolvedAt,
    outcomeNotice: row.outcomeNotice,
  };
}

/**
 * A list over every region in turn, each read in key order from the region's own database: the
 * cursor holds the region's place and the keys of the last row.
 */
async function regionalPage<T>(
  regions: Regions,
  cursor: string | null,
  shape: readonly ("s" | "n")[],
  read: (handles: RegionHandles, after: (string | number)[] | null) => Promise<T[]>,
  keys: (row: T) => (string | number)[],
): Promise<AdminPage<T & { region: Region }>> {
  const all = regions.all();
  const after = decodeCursor(cursor, ["n", ...shape]);
  const start = after ? (after[0] as number) : 0;
  if (start < 0 || start >= all.length) return { items: [], next: null };
  for (let index = start; index < all.length; index += 1) {
    const handles = all[index] as RegionHandles;
    const rows = await read(handles, after && index === start ? after.slice(1) : null);
    const page = pageOf(rows, (row) => [index, ...keys(row)]);
    const items = page.items.map((row) => ({ ...row, region: handles.region }));
    const next =
      page.next ??
      (index + 1 < all.length
        ? encodeCursor([index + 1, ...shape.map((k) => (k === "n" ? 0 : ""))])
        : null);
    if (items.length > 0 || page.next !== null || index + 1 === all.length) return { items, next };
  }
  return { items: [], next: null };
}

/** Open suspensions of artifacts and accounts, region by region. */
export async function listAdminSuspensions(
  regions: Regions,
  cursor: string | null,
): Promise<AdminPage<AdminSuspensionItem>> {
  const s = schema.suspensions;
  return regionalPage(
    regions,
    cursor,
    ["s"],
    (handles, after) =>
      handles.db
        .select({
          id: s.id,
          kind: s.kind,
          targetId: s.targetId,
          reason: s.reason,
          reportId: s.reportId,
          parentId: s.parentId,
          createdAt: s.createdAt,
        })
        .from(s)
        .where(and(isNull(s.liftedAt), after ? gt(s.id, after[0] as string) : undefined))
        .orderBy(asc(s.id))
        .limit(PAGE + 1),
    (row) => [row.id],
  );
}

/** Legal holds, open ones or all, region by region; the ground and addresses stay out. */
export async function listAdminHolds(
  regions: Regions,
  input: { all: boolean; cursor: string | null },
): Promise<AdminPage<AdminHoldItem>> {
  const h = schema.legalHolds;
  return regionalPage(
    regions,
    input.cursor,
    ["s"],
    (handles, after) =>
      handles.db
        .select({
          id: h.id,
          artifactId: h.artifactId,
          ownerId: h.ownerId,
          reason: h.reason,
          createdAt: h.createdAt,
          releaseAt: h.releaseAt,
          releasedAt: h.releasedAt,
        })
        .from(h)
        .where(
          and(
            input.all ? undefined : isNull(h.releasedAt),
            after ? gt(h.id, after[0] as string) : undefined,
          ),
        )
        .orderBy(asc(h.id))
        .limit(PAGE + 1),
    (row) => [row.id],
  );
}

/* Operations --------------------------------------------------------------------------------- */

/** The storage reconciliation's findings, region by region. */
export async function listAdminFindings(
  regions: Regions,
  cursor: string | null,
): Promise<AdminPage<AdminFindingItem>> {
  const f = schema.storageFindings;
  return regionalPage(
    regions,
    cursor,
    ["s", "s"],
    (handles, after) =>
      handles.db
        .select()
        .from(f)
        .where(
          after
            ? or(
                // The kinds are an enum; a cursor's text only ever compares with them.
                gt(f.kind, after[0] as "orphan"),
                and(eq(f.kind, after[0] as "orphan"), gt(f.r2Key, after[1] as string)),
              )
            : undefined,
        )
        .orderBy(asc(f.kind), asc(f.r2Key))
        .limit(PAGE + 1),
    (row) => [row.kind, row.r2Key],
  );
}

/**
 * Suppressions in effect, the soonest to end first, by the masked hint the table keeps. The
 * address is stored only as an unsalted hash, which would confirm a guessed address, so nothing
 * derived from it leaves: the list pages on `email_suppressions_expires_idx` (expiry, then rowid).
 */
export async function listAdminSuppressions(
  global: GlobalDb,
  input: { now: number; cursor: string | null },
): Promise<AdminPage<AdminSuppressionItem>> {
  const s = schema.emailSuppressions;
  const after = decodeCursor(input.cursor, ["n", "n"]);
  const rows = await global
    .select({
      hint: s.hint,
      reason: s.reason,
      createdAt: s.createdAt,
      updatedAt: s.updatedAt,
      expiresAt: s.expiresAt,
      rowid,
    })
    .from(s)
    .where(
      and(
        gt(s.expiresAt, input.now),
        after
          ? and(
              gte(s.expiresAt, after[0] as number),
              or(gt(s.expiresAt, after[0] as number), sql`rowid > ${after[1] as number}`),
            )
          : undefined,
      ),
    )
    .orderBy(asc(s.expiresAt), asc(rowid))
    .limit(PAGE + 1);
  const page = pageOf(rows, (row) => [row.expiresAt, row.rowid]);
  return { items: page.items.map(({ rowid: _, ...item }) => item), next: page.next };
}

/** Custom domains by hostname, every state; the TXT token stays out. */
export async function listAdminDomains(
  global: GlobalDb,
  cursor: string | null,
): Promise<AdminPage<AdminDomainItem>> {
  const d = schema.customDomains;
  const after = decodeCursor(cursor, ["s"]);
  const rows = await global
    .select({
      hostname: d.hostname,
      ownerId: d.ownerId,
      artifactId: d.artifactId,
      region: d.region,
      state: d.state,
      problem: d.problem,
      verifiedAt: d.verifiedAt,
      checkedAt: d.checkedAt,
      missedChecks: d.missedChecks,
    })
    .from(d)
    .where(after ? gt(d.hostname, after[0] as string) : undefined)
    .orderBy(asc(d.hostname))
    .limit(PAGE + 1);
  return pageOf(
    rows.map((row) => ({ ...row, region: regionOf(row.region) })),
    (row) => [row.hostname],
  );
}

/** The operator's block list of custom domain names, by name. */
export async function listAdminBlocked(
  global: GlobalDb,
  cursor: string | null,
): Promise<AdminPage<AdminBlockedItem>> {
  const b = schema.blockedHostnames;
  const after = decodeCursor(cursor, ["s"]);
  const rows = await global
    .select()
    .from(b)
    .where(after ? gt(b.name, after[0] as string) : undefined)
    .orderBy(asc(b.name))
    .limit(PAGE + 1);
  return pageOf(rows, (row) => [row.name]);
}

/* Notice previews ---------------------------------------------------------------------------- */

/** What a notice about an artifact names: its region, name, owner and the owner's space. */
export interface AdminArtifactNoticeFacts {
  region: Region;
  name: string;
  ownerId: string;
  workspaceSlug: string | null;
  suspensionReason: string | null;
}

/** The slug of a workspace owner, or null for a personal space or a workspace that is gone. */
export async function adminOwnerSlug(global: GlobalDb, ownerId: string): Promise<string | null> {
  if (!isWorkspaceId(ownerId)) return null;
  const [row] = await global
    .select({ slug: schema.workspaces.slug })
    .from(schema.workspaces)
    .where(eq(schema.workspaces.id, ownerId))
    .limit(1);
  return row?.slug ?? null;
}

/** The facts the admin panel's notice preview needs about an artifact, or null when it is gone. */
export async function adminArtifactNoticeFacts(
  regions: Regions,
  artifactId: string,
): Promise<AdminArtifactNoticeFacts | null> {
  // As the operator tool finds an artifact: its region from the directory, else the default one.
  const handles = (await artifactHandles(regions, artifactId)) ?? regions.get("default");
  const a = schema.artifacts;
  const [row] = await handles.db
    .select({ name: a.name, ownerId: a.ownerId, suspensionReason: a.suspensionReason })
    .from(a)
    .where(eq(a.id, artifactId))
    .limit(1);
  if (!row) return null;
  return {
    region: handles.region,
    name: row.name,
    ownerId: row.ownerId,
    workspaceSlug: await adminOwnerSlug(regions.global, row.ownerId),
    suspensionReason: row.suspensionReason,
  };
}

/** A data rights request as its notice names it: the kind, the visitor and the artifact. */
export async function adminRightsRequestFacts(
  regions: Regions,
  region: Region,
  requestId: string,
): Promise<{
  kind: "access" | "erasure";
  visitorId: string;
  artifact: AdminArtifactNoticeFacts | null;
  artifactId: string;
} | null> {
  if (!regions.all().some((handles) => handles.region === region)) return null;
  const r = schema.dataRightsRequests;
  const [row] = await regions
    .get(region)
    .db.select({ kind: r.kind, visitorId: r.visitorId, artifactId: r.artifactId })
    .from(r)
    .where(eq(r.id, requestId))
    .limit(1);
  if (!row) return null;
  return {
    kind: row.kind as "access" | "erasure",
    visitorId: row.visitorId,
    artifactId: row.artifactId,
    artifact: await adminArtifactNoticeFacts(regions, row.artifactId),
  };
}
