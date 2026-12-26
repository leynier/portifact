// Account usage (plan section 6, "Uso"): the counters the publish admission reads, the events of
// the 24-hour windows and the blocks the domain derives from them. Read-only; every query is
// keyed by the account from the session or token.
import { LIMITS } from "@portifact/contracts";
import { type Db, type RegionalDb, schema } from "@portifact/db";
import {
  type Actor,
  authorize,
  type Block,
  type Entitlements,
  entitlements,
  nextMonthStart,
  ok,
  protectionBlock,
  publicAccessFrom,
  type Result,
  trafficCycle,
  USAGE_WINDOW_MS,
  usageBlocks,
  type WindowEvent,
  windowTotal,
} from "@portifact/domain";
import { and, asc, eq, gt, gte, inArray, sql } from "drizzle-orm";
import { budgetQuery, protectionOf } from "./budget.ts";
import { ownerPlanQuery } from "./plans.ts";
import { trafficQuery } from "./traffic.ts";

export interface Meter {
  used: number;
  limit: number;
}

export interface AccountUsageReport {
  plan: Entitlements;
  activeArtifacts: Meter;
  storage: Meter & { reserved: number };
  publishesLast24h: Meter;
  newFilesLast24h: Meter;
  newBytesLast24h: Meter;
  newObjectsThisMonth: Meter & { resetsAt: number };
  openUploads: Meter;
  trafficThisMonth: { requests: Meter; bytes: Meter; resetsAt: number };
  versionLimits: { publishedBytes: number; files: number; documentBytes: number };
  publicAccessFrom: number;
  blocks: Block[];
}

type WindowKind = "publish" | "new_files" | "new_bytes";

/** Upload states that hold a slot until they are committed, aborted or expire. */
export const OPEN_UPLOAD_STATES: ("uploading" | "verifying" | "ready")[] = [
  "uploading",
  "verifying",
  "ready",
];

function windowQuery(db: Db, ownerId: string, since: number) {
  return db
    .select({
      kind: schema.usageEvents.kind,
      at: schema.usageEvents.at,
      amount: schema.usageEvents.amount,
    })
    .from(schema.usageEvents)
    .where(
      and(
        eq(schema.usageEvents.ownerId, ownerId),
        gte(schema.usageEvents.at, since),
        // Events that counted nothing (a publish with every file already stored) cannot hold
        // a window full, so they are left out.
        gt(schema.usageEvents.amount, 0),
      ),
    )
    .orderBy(asc(schema.usageEvents.at), asc(schema.usageEvents.id));
}

function byKind(rows: { kind: WindowKind; at: number; amount: number }[]) {
  const events: Record<WindowKind, WindowEvent[]> = { publish: [], new_files: [], new_bytes: [] };
  for (const row of rows) events[row.kind].push({ at: row.at, amount: row.amount });
  return events;
}

/**
 * The owner's quotas, current counters, 24-hour windows and what blocks it now, for an admin or
 * editor of the owner. Quotas, traffic and the plan are the owner's (a workspace's, or the
 * user's own); the wait before making anything public is the acting user's account's.
 */
export async function getAccountUsage(
  db: RegionalDb,
  input: { actor: Actor; now: number },
): Promise<Result<AccountUsageReport>> {
  const allowed = authorize(input.actor, "usage");
  if (!allowed.ok) return allowed;
  const ownerId = input.actor.ownerId;
  const { token, userId } = input.actor;
  // Two batches side by side, one per database (they may be separate, decision 0005), so the
  // report waits for one trip.
  const [[[usage], [uploads], eventRows, [served]], [[plan], [budget], users]] = await Promise.all([
    db.batch([
      db
        .select()
        .from(schema.accountUsage)
        .where(eq(schema.accountUsage.ownerId, ownerId))
        .limit(1),
      db
        .select({ first: sql<number | null>`min(${schema.uploadSessions.expiresAt})` })
        .from(schema.uploadSessions)
        .where(
          and(
            eq(schema.uploadSessions.ownerId, ownerId),
            // An expired upload still holds its slot until the maintenance job releases it.
            inArray(schema.uploadSessions.state, OPEN_UPLOAD_STATES),
          ),
        ),
      windowQuery(db, ownerId, input.now - USAGE_WINDOW_MS),
      trafficQuery(db, ownerId, input.now),
    ]),
    db.global.batch([
      ownerPlanQuery(db.global, ownerId),
      budgetQuery(db.global),
      // A service token has no account: its own creation time is its age (decision 0011).
      ...(token
        ? []
        : [
            db.global
              .select({ createdAt: schema.users.createdAt })
              .from(schema.users)
              .where(eq(schema.users.id, userId))
              .limit(1),
          ]),
    ]),
  ]);
  const accountCreatedAt = token ? token.createdAt : users?.[0]?.createdAt.getTime();
  const events = byKind(eventRows);
  const traffic = { requests: served?.requests ?? 0, bytes: served?.bytes ?? 0 };
  const owner = entitlements(plan ?? null, input.now);
  const { limits } = owner;
  const capacity = protectionBlock(protectionOf(budget, input.now).actions);

  // The monthly counter belongs to the month it was last written in, as preparePublish reads it.
  const resetsAt = nextMonthStart(input.now);
  const sameMonth = usage !== undefined && nextMonthStart(usage.monthStartedAt) === resetsAt;
  const snapshot = {
    now: input.now,
    // An account without a user row cannot sign in; treat it as new, which only hides public.
    accountCreatedAt: accountCreatedAt ?? input.now,
    activeArtifacts: usage?.activeArtifacts ?? 0,
    storedBytes: usage?.storedBytes ?? 0,
    reservedBytes: usage?.reservedBytes ?? 0,
    openUploads: usage?.openUploads ?? 0,
    firstUploadExpiry: uploads?.first == null ? null : Number(uploads.first),
    newObjectsThisMonth: sameMonth ? usage.newObjectsThisMonth : 0,
    publishes: events.publish,
    newFiles: events.new_files,
    newBytes: events.new_bytes,
    traffic,
  };

  return ok({
    plan: owner,
    activeArtifacts: { used: snapshot.activeArtifacts, limit: limits.activeArtifacts },
    storage: {
      used: snapshot.storedBytes,
      reserved: snapshot.reservedBytes,
      limit: limits.accountBytes,
    },
    publishesLast24h: { used: windowTotal(events.publish), limit: LIMITS.publishesPer24h },
    newFilesLast24h: { used: windowTotal(events.new_files), limit: LIMITS.newFilesPer24h },
    newBytesLast24h: { used: windowTotal(events.new_bytes), limit: LIMITS.newBytesPer24h },
    newObjectsThisMonth: {
      used: snapshot.newObjectsThisMonth,
      limit: LIMITS.newObjectsPerMonth,
      resetsAt,
    },
    openUploads: { used: snapshot.openUploads, limit: LIMITS.concurrentUploads },
    trafficThisMonth: {
      requests: { used: traffic.requests, limit: limits.requestsPerMonth },
      bytes: { used: traffic.bytes, limit: limits.bytesPerMonth },
      resetsAt: trafficCycle(input.now).resetsAt,
    },
    versionLimits: {
      publishedBytes: limits.artifactBytes,
      files: LIMITS.filesPerVersion,
      documentBytes: LIMITS.documentBytes,
    },
    publicAccessFrom: publicAccessFrom(snapshot.accountCreatedAt),
    // The platform's budget protection comes first: it is why the dashboard shows its notice.
    blocks: capacity ? [capacity, ...usageBlocks(snapshot, limits)] : usageBlocks(snapshot, limits),
  });
}
