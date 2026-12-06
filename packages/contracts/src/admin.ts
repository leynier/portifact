// The operator's admin panel (decision 0030): the shapes `admin.portifact.com/api/` answers and
// the panel parses, its log's kinds and its bounds. Metadata only: no shape here may carry an
// artifact's files, a comment's text, an attachment, an artifact data document, a reader's
// address or who opened an artifact (the access log is counts). Abuse reports carry the
// reporter's own text, as the operator tool prints it. `@portifact/contracts/admin`.
import { z } from "zod";
import { AccessMode, ArtifactState, ArtifactType } from "./core.ts";
import { PlanName } from "./plans.ts";
import { Region } from "./workspaces.ts";

/** What the admin log records; equal to `ADMIN_EVENT_KINDS` in packages/db (a test checks). */
export const ADMIN_EVENT_KINDS = [
  "view.user",
  "view.workspace",
  "view.artifact",
  "view.report",
  "search.users",
  "search.workspaces",
  "search.artifacts",
] as const;
export const AdminEventKind = z.enum(ADMIN_EVENT_KINDS);
export type AdminEventKind = z.infer<typeof AdminEventKind>;

export const ADMIN_LIMITS = {
  /** Items a list page holds at most. */
  pageSize: 50,
  /**
   * Rows a filtered or searched page examines at most: a search reads this window in key order
   * and filters it, so a query that matches nothing still reads a bounded number of rows; the
   * cursor resumes after the last row examined.
   */
  scanWindow: 500,
  /** Characters of a search. */
  queryMax: 200,
  /** Workspaces, members and artifacts a detail page lists at most. */
  detailItems: 50,
  /** How long the admin log keeps an event: two years. */
  logRetentionDays: 730,
  /** Events the maintenance scan deletes per run. */
  logPruneBatch: 500,
} as const;

/** An opaque position in a list, from `next`; the server validates what it decodes. */
export const AdminCursor = z.string().min(1).max(512);

const page = <T extends z.ZodType>(item: T) =>
  z.object({ items: z.array(item), next: AdminCursor.nullable() });

const ms = z.number().int();

export const AdminPlan = z.object({
  /** The stored row's plan as stored, or null when the owner has none (free). */
  row: z.string().nullable(),
  /** What applies now (`entitlements`): an expired row reads as free. */
  plan: PlanName,
  seats: z.number().int(),
  validUntil: ms.nullable(),
  grantedBy: z.string().nullable(),
  features: z.array(z.string()),
  graceUntil: ms.nullable(),
  usage: z.object({
    activeArtifacts: z.number().int(),
    activeLimit: z.number().int(),
    storedBytes: z.number().int(),
    bytesLimit: z.number().int(),
    comments: z.number().int(),
    commentsLimit: z.number().int(),
  }),
});
export type AdminPlan = z.infer<typeof AdminPlan>;

export const AdminUserItem = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  createdAt: ms,
});
export type AdminUserItem = z.infer<typeof AdminUserItem>;
export const AdminUserPage = page(AdminUserItem);
export type AdminUserPage = z.infer<typeof AdminUserPage>;

export const AdminArtifactItem = z.object({
  id: z.string(),
  name: z.string(),
  type: ArtifactType,
  state: ArtifactState,
  ownerId: z.string(),
  region: Region,
  accessMode: AccessMode,
  /** Bytes of the current version as published; null without one. */
  bytes: z.number().int().nullable(),
  createdAt: ms,
  updatedAt: ms,
  expiresAt: ms.nullable(),
});
export type AdminArtifactItem = z.infer<typeof AdminArtifactItem>;
export const AdminArtifactPage = page(AdminArtifactItem);
export type AdminArtifactPage = z.infer<typeof AdminArtifactPage>;

export const AdminUserDetail = AdminUserItem.extend({
  emailVerified: z.boolean(),
  termsVersion: z.string().nullable(),
  /** Sessions that have not expired. */
  activeSessions: z.number().int(),
  suspension: z.object({ reason: z.string(), since: ms }).nullable(),
  plan: AdminPlan,
  workspaces: z.array(
    z.object({
      id: z.string(),
      slug: z.string(),
      name: z.string(),
      region: Region,
      role: z.string(),
    }),
  ),
  /** The personal space's artifacts, the first page; `artifactsNext` continues the list. */
  artifacts: z.array(AdminArtifactItem),
  artifactsNext: AdminCursor.nullable(),
});
export type AdminUserDetail = z.infer<typeof AdminUserDetail>;

export const AdminWorkspaceItem = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  region: Region,
  createdAt: ms,
  members: z.number().int(),
});
export type AdminWorkspaceItem = z.infer<typeof AdminWorkspaceItem>;
export const AdminWorkspacePage = page(AdminWorkspaceItem);
export type AdminWorkspacePage = z.infer<typeof AdminWorkspacePage>;

export const AdminWorkspaceDetail = AdminWorkspaceItem.extend({
  createdBy: z.string(),
  /** Members, the first `ADMIN_LIMITS.detailItems` by role; `membersMore` says there are more. */
  memberList: z.array(
    z.object({ userId: z.string(), name: z.string(), email: z.string(), role: z.string() }),
  ),
  membersMore: z.boolean(),
  /** Pending invitations: a count, never the invited addresses. */
  invitations: z.number().int(),
  artifacts: z.number().int(),
  plan: AdminPlan,
});
export type AdminWorkspaceDetail = z.infer<typeof AdminWorkspaceDetail>;

export const AdminArtifactDetail = AdminArtifactItem.extend({
  owner: z.object({
    kind: z.enum(["account", "workspace"]),
    /** The account's email or the workspace's slug; null when it is gone. */
    label: z.string().nullable(),
    name: z.string().nullable(),
  }),
  annotations: z.string(),
  bar: z.boolean(),
  pinned: z.boolean(),
  customHost: z.string().nullable(),
  suspensionReason: z.string().nullable(),
  archivedAt: ms.nullable(),
  purgeAt: ms.nullable(),
  hold: z.object({ since: ms, until: ms.nullable() }).nullable(),
  currentVersion: z
    .object({
      number: z.number().int(),
      publishedBytes: z.number().int(),
      sourceBytes: z.number().int(),
      committedAt: ms.nullable(),
    })
    .nullable(),
  versions: z.number().int(),
  /** Counts only: never a reader's address, a comment, a document or who opened it. */
  counts: z.object({
    readers: z.number().int(),
    shareLinks: z.number().int(),
    threads: z.number().int(),
    messages: z.number().int(),
    /** Openings the access log keeps for it; null where the access log is not bound. */
    openings: z.number().int().nullable(),
    /** Page views the analytics counters keep; null where the access log is not bound. */
    views: z.number().int().nullable(),
  }),
  /** Its document database: null without one; D1 knows its reported size, not a count. */
  data: z.object({ bytes: z.number().int(), writers: z.string() }).nullable(),
});
export type AdminArtifactDetail = z.infer<typeof AdminArtifactDetail>;

export const AdminReportItem = z.object({
  id: z.string(),
  createdAt: ms,
  status: z.enum(["open", "actioned", "dismissed"]),
  artifactId: z.string(),
  reason: z.string(),
  confirmed: z.boolean(),
  /** Whether the reporter left an email; the address itself is never shown. */
  hasEmail: z.boolean(),
});
export type AdminReportItem = z.infer<typeof AdminReportItem>;
export const AdminReportPage = page(AdminReportItem);
export type AdminReportPage = z.infer<typeof AdminReportPage>;

export const AdminReportDetail = AdminReportItem.extend({
  /** The reporter's own text: untrusted, shown as plain text. */
  address: z.string().nullable(),
  reporterName: z.string().nullable(),
  details: z.string().nullable(),
  locale: z.string().nullable(),
  resolvedAt: ms.nullable(),
  outcomeNotice: z.string().nullable(),
});
export type AdminReportDetail = z.infer<typeof AdminReportDetail>;

export const AdminSuspensionItem = z.object({
  id: z.string(),
  region: Region,
  kind: z.enum(["artifact", "account"]),
  targetId: z.string(),
  reason: z.string(),
  reportId: z.string().nullable(),
  /** The account suspension an artifact's belongs to. */
  parentId: z.string().nullable(),
  createdAt: ms,
});
export type AdminSuspensionItem = z.infer<typeof AdminSuspensionItem>;
export const AdminSuspensionPage = page(AdminSuspensionItem);

export const AdminHoldItem = z.object({
  id: z.string(),
  region: Region,
  artifactId: z.string(),
  ownerId: z.string(),
  reason: z.string(),
  createdAt: ms,
  releaseAt: ms.nullable(),
  releasedAt: ms.nullable(),
});
export type AdminHoldItem = z.infer<typeof AdminHoldItem>;
export const AdminHoldPage = page(AdminHoldItem);

export const AdminFindingItem = z.object({
  region: Region,
  kind: z.string(),
  r2Key: z.string(),
  detail: z.string().nullable(),
  firstSeenAt: ms,
  lastSeenAt: ms,
});
export type AdminFindingItem = z.infer<typeof AdminFindingItem>;
export const AdminFindingPage = page(AdminFindingItem);

export const AdminSuppressionItem = z.object({
  id: z.string(),
  hint: z.string(),
  reason: z.string(),
  createdAt: ms,
  updatedAt: ms,
  expiresAt: ms,
});
export type AdminSuppressionItem = z.infer<typeof AdminSuppressionItem>;
export const AdminSuppressionPage = page(AdminSuppressionItem);

export const AdminDomainItem = z.object({
  hostname: z.string(),
  ownerId: z.string(),
  artifactId: z.string(),
  region: Region,
  state: z.string(),
  problem: z.string().nullable(),
  verifiedAt: ms,
  checkedAt: ms,
  missedChecks: z.number().int(),
});
export type AdminDomainItem = z.infer<typeof AdminDomainItem>;
export const AdminDomainPage = page(AdminDomainItem);

export const AdminBlockedItem = z.object({
  name: z.string(),
  note: z.string().nullable(),
  createdAt: ms,
});
export type AdminBlockedItem = z.infer<typeof AdminBlockedItem>;
export const AdminBlockedPage = page(AdminBlockedItem);

export const AdminEventItem = z.object({
  id: z.string(),
  at: ms,
  actorEmail: z.string(),
  kind: AdminEventKind,
  targetId: z.string().nullable(),
});
export type AdminEventItem = z.infer<typeof AdminEventItem>;
export const AdminEventPage = page(AdminEventItem);

export const AdminBudget = z.object({
  cycleStart: ms,
  measuredAt: ms,
  projectedUsd: z.number(),
  automatic: z.string(),
  effective: z.string(),
  actions: z.array(z.string()),
  overridden: z.boolean(),
  override: z
    .object({ level: z.string(), until: ms.nullable(), note: z.string().nullable() })
    .nullable(),
  alerts: z.array(
    z.object({
      createdAt: ms,
      kind: z.string(),
      projectedUsd: z.number(),
      notified: z.boolean(),
    }),
  ),
});
export type AdminBudget = z.infer<typeof AdminBudget>;

/** `/api/budget`: the budget, or null until the jobs Worker's budget run stored one. */
export const AdminBudgetAnswer = z.object({ budget: AdminBudget.nullable() });

export const AdminHome = z.object({
  accounts: z.number().int(),
  workspaces: z.number().int(),
  activeArtifacts: z.number().int(),
  storedBytes: z.number().int(),
  traffic: z.object({ cycleStart: ms, requests: z.number().int(), bytes: z.number().int() }),
  /** Per region, the same three figures. */
  regions: z.array(
    z.object({
      region: Region,
      activeArtifacts: z.number().int(),
      storedBytes: z.number().int(),
      requests: z.number().int(),
      bytes: z.number().int(),
    }),
  ),
  /** Null until the jobs Worker's budget run has stored a state. */
  budget: AdminBudget.nullable(),
});
export type AdminHome = z.infer<typeof AdminHome>;

/** A searchable list's request: the search (never recorded) and where to continue. */
export const AdminSearchBody = z.strictObject({
  query: z.string().max(ADMIN_LIMITS.queryMax).nullable().optional(),
  cursor: AdminCursor.nullable().optional(),
});
export type AdminSearchBody = z.infer<typeof AdminSearchBody>;

/** An ID or slug in a detail page's path: never an address, so the log never stores one. */
export const AdminTargetId = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);

/** Who the panel answers: the verified Access email. */
export const AdminWhoAmI = z.object({ email: z.string() });

/** The one body every refusal and failure of the panel answers with. */
export const AdminError = z.object({ error: z.object({ code: z.string(), message: z.string() }) });
