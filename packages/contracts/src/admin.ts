// The operator's admin panel (decision 0030): the shapes `admin.portifact.com/api/` answers and
// the panel parses, its log's kinds and its bounds. Metadata only: no shape here may carry an
// artifact's files, a comment's text, an attachment, an artifact data document, a reader's
// address or who opened an artifact (the access log is counts). Abuse reports carry the
// reporter's own text, as the operator tool prints it. `@portifact/contracts/admin`.
import { z } from "zod";
import { AccessMode, ArtifactState, ArtifactType } from "./core.ts";
import { AbuseReason, DecisionSource } from "./moderation-core.ts";
import { PlanName } from "./plans.ts";
import { ScimTokenId } from "./scim.ts";
import { ServiceTokenId } from "./service-tokens.ts";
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
  /** The panel rendered the notice an action would send, before the operator confirmed it. */
  "preview.notice",
  "action.set-plan",
  "action.remove-plan",
  "action.suspend-artifact",
  "action.reinstate-artifact",
  "action.suspend-account",
  "action.reinstate-account",
  "action.suspend-brand",
  "action.reinstate-brand",
  "action.send-statement",
  "action.withhold-attachment",
  "action.reinstate-attachment",
  "action.remove-attachment",
  "action.hold-artifact",
  "action.release-hold",
  "action.resolve-report",
  "action.workspace-create",
  "action.workspace-delete",
  "action.lift-email-suppression",
  "action.revoke-service-token",
  "action.revoke-scim-token",
  "action.detach-domain",
  "action.block-domain",
  "action.unblock-domain",
  "action.budget-override",
  "action.data-rights-resolve",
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
  /**
   * An action needs a Cloudflare Access token issued at most this long ago (its `iat`); reading
   * keeps the whole 8-hour Access session. An older one is refused with `login_required`.
   */
  actionLoginMaxAgeMs: 60 * 60_000,
  /** Characters of an action's reason, kept in the admin log. */
  reasonMax: 500,
  /** Characters of an action's operator output kept in the admin log, for a replay. */
  outputMax: 4_000,
} as const;

/** How an action ended: `pending` while it runs, or when it never reported back. */
export const ADMIN_EVENT_OUTCOMES = ["pending", "done", "refused", "failed"] as const;
export const AdminEventOutcome = z.enum(ADMIN_EVENT_OUTCOMES);
export type AdminEventOutcome = z.infer<typeof AdminEventOutcome>;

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
  /**
   * The stored row's own values, which a change that keeps the plan sends back to `set-plan`
   * (an expired row's too, unlike `seats` and `validUntil`, which say what applies now); null
   * without a row. `overrides` is the stored JSON, or null without any.
   */
  stored: z
    .object({
      seats: z.number().int(),
      validUntil: ms.nullable(),
      note: z.string().nullable(),
      overrides: z.string().nullable(),
    })
    .nullable(),
  /** Whether artifact data's metered counts are lifted for the owner now (`dataLimitsUnmetered`). */
  dataLimitsLifted: z.boolean(),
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
  /** An action's reason as the operator wrote it, any address masked; null otherwise. */
  reason: z.string().nullable(),
  /** An action's outcome; null for views, searches and previews. */
  outcome: AdminEventOutcome.nullable(),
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
/**
 * `/api/me`: who is signed in, when Access issued the token (milliseconds) and until when it may
 * act (`actionLoginMaxAgeMs` after that), so the panel can say when a new sign-in is needed.
 */
export const AdminWhoAmI = z.object({
  email: z.string(),
  signedInAt: z.number().int(),
  canActUntil: z.number().int(),
});
export type AdminWhoAmI = z.infer<typeof AdminWhoAmI>;

/** The one body every refusal and failure of the panel answers with. */
export const AdminError = z.object({ error: z.object({ code: z.string(), message: z.string() }) });

/* Actions (decision 0030, second delivery) ---------------------------------------------------- */

/** An ID in an action: never an address, so the log never stores one. */
const Id = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);
/** A domain name, as the operator tool takes it. */
const HostName = z
  .string()
  .regex(/^[A-Za-z0-9.-]{1,253}$/)
  .refine((value) => value.includes("."));
/** The operator's own text: one bounded field, checked again by the operator tool. */
const Text = (max: number) => z.string().trim().min(1).max(max);
const Facts = Text(2_000);
const Ground = Text(500);
/** A UTC date or timestamp, as the operator tool's `--until` reads it. */
const UtcDate = z.string().regex(/^\d{4}-\d{2}-\d{2}(T[\d:.]+Z)?$/);
/** Data authors by visitor or account ID; emails are left to the operator tool. */
const DataAuthors = z.array(Id).max(50).optional();

/** What every action carries besides its own fields. */
const common = {
  /** The panel's key for this attempt: a retry with the same key never runs it again. */
  key: z.string().regex(/^[A-Za-z0-9_-]{16,100}$/),
  /** Why, for the admin log. Any address in it is masked before it is stored. */
  reason: Text(ADMIN_LIMITS.reasonMax),
  /** What the operator typed to confirm: the action's keyword (`actionConfirmation`), exactly. */
  confirm: z.string().max(253).optional(),
};

const action = <A extends string, S extends z.ZodRawShape>(name: A, shape: S) =>
  z.strictObject({ action: z.literal(name), ...common, ...shape });

const restriction = {
  abuseReason: AbuseReason,
  facts: Facts,
  ground: Ground,
  source: DecisionSource.optional(),
  reportId: Id.optional(),
  withholdNotice: z.boolean().optional(),
};
const lifting = {
  facts: Facts,
  source: DecisionSource.optional(),
  withholdNotice: z.boolean().optional(),
};

export const AdminAction = z.discriminatedUnion("action", [
  action("set-plan", {
    owner: Id,
    plan: PlanName,
    seats: z.number().int().min(1).max(100_000).optional(),
    until: UtcDate.optional(),
    note: Text(500).optional(),
    /** `{"limits":{...},"features":{...}}`, as the operator tool's `--overrides`. */
    overrides: z.string().max(4_000).optional(),
    noGrace: z.boolean().optional(),
  }),
  action("remove-plan", { owner: Id, noGrace: z.boolean().optional() }),
  action("suspend-artifact", {
    artifactId: Id,
    ...restriction,
    note: Text(500).optional(),
    dataAuthors: DataAuthors,
  }),
  action("reinstate-artifact", { artifactId: Id, ...lifting, dataAuthors: DataAuthors }),
  action("suspend-account", { userId: Id, ...restriction, note: Text(500).optional() }),
  action("reinstate-account", { userId: Id, ...lifting }),
  action("suspend-brand", { ownerId: Id, ...restriction }),
  action("reinstate-brand", { ownerId: Id, ...lifting }),
  action("send-statement", {
    targetKind: z.enum(["artifact", "account", "brand"]),
    targetId: Id,
    /** A new statement; without it, the withheld one of the open suspension is sent. */
    statement: z
      .strictObject({ facts: Facts, ground: Ground, source: DecisionSource.optional() })
      .optional(),
    dataAuthors: DataAuthors,
  }),
  action("withhold-attachment", { artifactId: Id, attachmentId: Id, ...restriction }),
  action("reinstate-attachment", { artifactId: Id, attachmentId: Id, ...lifting }),
  action("remove-attachment", { artifactId: Id, attachmentId: Id }),
  action("hold-artifact", { artifactId: Id, ground: Ground, until: UtcDate.optional() }),
  action("release-hold", { artifactId: Id }),
  action("resolve-report", {
    reportId: Id,
    status: z.enum(["actioned", "dismissed"]),
    withholdNotice: z.boolean().optional(),
  }),
  action("workspace-create", {
    slug: Id,
    name: Text(100),
    adminUserId: Id,
    region: Region.optional(),
    plan: z.enum(["team", "enterprise"]).optional(),
    seats: z.number().int().min(1).max(100_000).optional(),
    until: UtcDate.optional(),
    note: Text(500).optional(),
  }),
  action("workspace-delete", { slug: Id }),
  action("lift-email-suppression", { email: z.string().trim().min(3).max(254).includes("@") }),
  // The token's ID, never its secret: a pasted secret fails here, before the admin log stores it.
  action("revoke-service-token", { tokenId: ServiceTokenId }),
  action("revoke-scim-token", { tokenId: ScimTokenId }),
  action("detach-domain", { hostname: HostName }),
  action("block-domain", { name: HostName }),
  action("unblock-domain", { name: HostName }),
  action("budget-override", {
    /** A budget level, or `clear` to end the override. */
    level: z.string().regex(/^[a-z0-9]{1,20}$/),
    steps: z.number().int().min(1).max(10).optional(),
    hours: z.number().positive().max(744).optional(),
  }),
  action("data-rights-resolve", {
    requestId: Id,
    region: Region,
    retry: z.boolean().optional(),
  }),
]);
export type AdminAction = z.infer<typeof AdminAction>;
export type AdminActionName = AdminAction["action"];

/** What an action answers: how it ended and the operator tool's own output. */
export const AdminActionResult = z.object({
  outcome: AdminEventOutcome,
  /** The operator tool's text, as `bun run --cwd apps/jobs operator` prints it; empty on a replay. */
  output: z.string(),
  /** True when this key already ran: the command was not run again. */
  replayed: z.boolean(),
});
export type AdminActionResult = z.infer<typeof AdminActionResult>;

/** One email an action would send, rendered from the same template the jobs Worker uses. */
export const AdminNotice = z.object({
  /**
   * Who gets it: the people who manage the target (and, for a comment attachment, the person who
   * attached it, never named by address), the data authors the decision names, or the reporter.
   */
  audience: z.enum(["managers", "managers_and_uploader", "data_authors", "reporter"]),
  subject: z.string(),
  text: z.string(),
});
export type AdminNotice = z.infer<typeof AdminNotice>;

/**
 * `/api/actions/preview`: the notices an action would send (empty when it sends none), the
 * keyword the operator must type to confirm it (null when it needs no typed confirmation) and
 * the target the admin log will name, so the review shows what the action acts on.
 */
export const AdminNoticePreview = z.object({
  notices: z.array(AdminNotice),
  confirm: z.string().nullable(),
  target: z.string().nullable(),
});
export type AdminNoticePreview = z.infer<typeof AdminNoticePreview>;
