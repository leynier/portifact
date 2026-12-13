// What each page offers to change (decision 0030, second delivery): the forms of the operator
// tool's commands that change state, with the values the page already knows filled in. Backup
// and restore commands are not here and never will be: they stay in the CLI.
import { AbuseReason, PlanName, PlanOverrides } from "@portifact/contracts";
import type { AdminArtifactItem, AdminPlan } from "@portifact/contracts/admin";
import { withDataLimitsLifted } from "@portifact/domain";
import type { SelectOption } from "@portifact/ui";
import type { ActionSpec, FieldSpec } from "./actions.tsx";

const REASONS: SelectOption[] = AbuseReason.options.map((value) => ({ value, label: value }));
const SOURCES: SelectOption[] = [
  { value: "", label: "Decided from the report, if any, else own review" },
  { value: "notice", label: "A notice" },
  { value: "review", label: "Our own review" },
];
const PLANS: SelectOption[] = ["free", "pro", "team", "enterprise"].map((value) => ({
  value,
  label: value,
}));

const abuseReason: FieldSpec = {
  name: "abuseReason",
  label: "Category",
  kind: "select",
  options: REASONS,
};
/** The statement's limits, as the contract's `Facts` and `Ground` take them. */
const FACTS_MAX = 2_000;
const GROUND_MAX = 500;

const facts: FieldSpec = {
  name: "facts",
  label: "Facts",
  kind: "textarea",
  required: true,
  maxLength: FACTS_MAX,
  description:
    "Sent to the person in the statement of reasons: what you relied on, as they will read it.",
};
const ground: FieldSpec = {
  name: "ground",
  label: "Ground",
  kind: "textarea",
  required: true,
  maxLength: GROUND_MAX,
  description: "Sent to the person in the statement of reasons: the law or the rule of the terms.",
};
const source: FieldSpec = { name: "source", label: "Source", kind: "select", options: SOURCES };
const reportId: FieldSpec = { name: "reportId", label: "Report ID (optional)", kind: "text" };
const withhold: FieldSpec = {
  name: "withholdNotice",
  label: "Withhold the notice",
  kind: "checkbox",
  description: "Record the statement without emailing anyone, only where the law requires it.",
};
const dataAuthors: FieldSpec = {
  name: "dataAuthors",
  label: "Data authors (optional)",
  kind: "text",
  description: "Visitor or account IDs, separated by commas, whose artifact data caused it.",
};
const noGrace: FieldSpec = {
  name: "noGrace",
  label: "End every grace hold at once",
  kind: "checkbox",
  description: "For abuse only: what the old plan kept is not held for 60 days.",
};

const restriction = [abuseReason, facts, ground, source, reportId, withhold];
const lifting = [facts, source, withhold];

/** Text fields as given, empty ones left out, with an optional comma-separated list. */
function shaped(values: Record<string, string | boolean>, list?: string) {
  const out: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(values)) {
    if (value === false || (typeof value === "string" && value.trim() === "")) continue;
    if (name === list && typeof value === "string") {
      out[name] = value
        .split(",")
        .map((item) => item.trim())
        .filter((item) => item !== "");
    } else if ((name === "seats" || name === "steps" || name === "hours") && value !== true) {
      out[name] = Number(value);
    } else {
      out[name] = typeof value === "string" ? value.trim() : value;
    }
  }
  return out;
}

/** A stored end as `set-plan --until` takes it: the date alone at midnight UTC, else the instant. */
function untilText(validUntil: number): string {
  const iso = new Date(validUntil).toISOString();
  return iso.endsWith("T00:00:00.000Z") ? iso.slice(0, 10) : iso;
}

/** The stored row as `set-plan` values, or null when it cannot be sent back as it is. */
function storedGrant(plan: AdminPlan, now: number) {
  if (plan.row === null || plan.stored === null) {
    // No row: the owner is on free, with one seat and nothing else.
    return { plan: "free" as const, seats: 1, overrides: null };
  }
  const name = PlanName.safeParse(plan.row);
  const { seats, validUntil, note, overrides } = plan.stored;
  // An ended row cannot be granted again with its own end, and unreadable overrides cannot be
  // merged: both are changed with "Set plan" instead.
  if (!name.success || (validUntil !== null && validUntil <= now)) return null;
  let parsed: PlanOverrides | null = null;
  if (overrides !== null) {
    try {
      const read = PlanOverrides.safeParse(JSON.parse(overrides));
      if (!read.success) return null;
      parsed = read.data;
    } catch {
      return null;
    }
  }
  return {
    plan: name.data,
    seats,
    ...(validUntil === null ? {} : { until: untilText(validUntil) }),
    ...(note === null || note.trim() === "" ? {} : { note }),
    overrides: parsed,
  };
}

/**
 * Lifts or restores artifact data's metered counts with the owner's own `set-plan` command: the
 * plan, seats, end and note as stored, and the stored overrides with only the exemption's keys
 * added or removed. It lowers nothing a grace holds, so it never passes `--no-grace`.
 */
export function dataLimitsSpec(owner: string, plan: AdminPlan, now: number): ActionSpec | null {
  const grant = storedGrant(plan, now);
  if (grant === null) return null;
  const lifted = plan.dataLimitsLifted;
  const { overrides, ...rest } = grant;
  const next = withDataLimitsLifted(overrides, !lifted);
  return {
    action: "set-plan",
    label: lifted ? "Restore data limits" : "Lift data limits",
    description: lifted
      ? "Gives artifact data's daily and per-minute counts back the plan's values. It runs set-plan with the plan, seats, end, note and other overrides kept as they are."
      : "Lifts artifact data's daily and per-minute counts for this owner. Sizes, collections, indexed fields and connections keep the plan's values, and budget protection still applies. It runs set-plan with the plan, seats, end, note and other overrides kept as they are.",
    fields: [],
    fixed: { owner, ...rest, ...(next === null ? {} : { overrides: JSON.stringify(next) }) },
  };
}

/** Set plan's form starts from the stored row, so changing one value keeps the others. */
function setPlanInitial(plan: AdminPlan): Record<string, string> {
  if (plan.row === null || plan.stored === null) return {};
  const { seats, validUntil, note, overrides } = plan.stored;
  return {
    ...(PlanName.safeParse(plan.row).success ? { plan: plan.row } : {}),
    seats: String(seats),
    ...(validUntil === null ? {} : { until: untilText(validUntil) }),
    ...(note === null ? {} : { note }),
    ...(overrides === null ? {} : { overrides }),
  };
}

function planSpecs(owner: string, plan: AdminPlan, now: number): ActionSpec[] {
  const data = dataLimitsSpec(owner, plan, now);
  const specs: ActionSpec[] = [
    {
      action: "set-plan",
      label: "Set plan",
      description:
        "Grants or changes the plan. A lower plan holds what the old one kept for 60 days unless you end the holds.",
      fields: [
        { name: "plan", label: "Plan", kind: "select", options: PLANS },
        { name: "seats", label: "Seats", kind: "number" },
        { name: "until", label: "Valid until (UTC date, optional)", kind: "date" },
        { name: "note", label: "Note on the plan (optional)", kind: "text" },
        {
          name: "overrides",
          label: "Overrides (JSON, optional)",
          kind: "textarea",
          description: '{"limits":{...},"features":{...},"data":{...}}, totals after seats.',
        },
        noGrace,
      ],
      fixed: { owner },
      initial: setPlanInitial(plan),
      shape: (values) => ({ plan: "pro", ...shaped(values) }),
    },
    ...(data === null ? [] : [data]),
    {
      action: "remove-plan",
      label: "Remove plan",
      danger: true,
      description: "Puts the owner on free. What the plan kept is held for 60 days.",
      fields: [noGrace],
      fixed: { owner },
      unavailable: plan.row === null ? "No plan row: the owner is already on free." : undefined,
    },
  ];
  return specs.map((spec) => ({ ...spec, group: "Plan" }));
}

function brandSpecs(ownerId: string): ActionSpec[] {
  const specs: ActionSpec[] = [
    {
      action: "suspend-brand",
      label: "Suspend brand",
      danger: true,
      description: "The viewer shows the default bar instead of the brand.",
      fields: restriction,
      fixed: { ownerId },
      shape: (values) => ({ abuseReason: "spam", ...shaped(values) }),
    },
    {
      action: "reinstate-brand",
      label: "Reinstate brand",
      description: "Shows the brand again.",
      fields: lifting,
      fixed: { ownerId },
      shape: (values) => shaped(values),
    },
    statementSpec("brand", ownerId),
  ];
  return specs.map((spec) => ({ ...spec, group: "Brand" }));
}

function statementSpec(targetKind: "artifact" | "account" | "brand", targetId: string): ActionSpec {
  return {
    action: "send-statement",
    label: targetKind === "brand" ? "Send brand statement" : "Send statement",
    description:
      "Sends the withheld statement of the open suspension, or, with facts and a ground, records and sends a new one.",
    fields: [
      { ...facts, required: false },
      { ...ground, required: false },
      source,
      ...(targetKind === "artifact" ? [dataAuthors] : []),
    ],
    fixed: { targetKind, targetId },
    shape: (values) => {
      const given = shaped(values, "dataAuthors");
      const { facts: f, ground: g, source: s, ...rest } = given;
      return f === undefined && g === undefined
        ? rest
        : { ...rest, statement: { facts: f, ground: g, ...(s ? { source: s } : {}) } };
    },
  };
}

/** What the account's page knows about its state. */
export interface UserState {
  id: string;
  plan: AdminPlan;
  suspended: boolean;
}

export function userSpecs(user: UserState, now = Date.now()): ActionSpec[] {
  const userId = user.id;
  const notSuspended = user.suspended ? undefined : "The account is not suspended.";
  const moderation: ActionSpec[] = [
    {
      action: "suspend-account",
      label: "Suspend account",
      danger: true,
      unavailable: user.suspended ? "The account is already suspended." : undefined,
      description:
        "The account can no longer publish and its artifacts are suspended with it. It can still sign in, export and delete.",
      fields: [...restriction, { name: "note", label: "Internal note (optional)", kind: "text" }],
      fixed: { userId },
      shape: (values) => ({ abuseReason: "spam", ...shaped(values) }),
    },
    {
      action: "reinstate-account",
      label: "Reinstate account",
      description: "Lifts the suspension; artifacts with a legal hold stay suspended.",
      fields: lifting,
      fixed: { userId },
      shape: (values) => shaped(values),
      unavailable: notSuspended,
    },
    { ...statementSpec("account", userId), unavailable: notSuspended },
  ];
  return [
    ...moderation.map((spec) => ({ ...spec, group: "Moderation" })),
    ...planSpecs(userId, user.plan, now),
    ...brandSpecs(userId),
  ];
}

const tokenSpecs = (fixed: Record<string, unknown> = {}): ActionSpec[] => [
  {
    action: "revoke-service-token",
    label: "Revoke service token",
    danger: true,
    description: "By its ID (st_…), never its secret. Its next request is refused.",
    fields: [{ name: "tokenId", label: "Service token ID", kind: "text", required: true }],
    fixed,
  },
  {
    action: "revoke-scim-token",
    label: "Revoke SCIM token",
    danger: true,
    description: "By its ID (sc_…), never its secret. The directory's next request is refused.",
    fields: [{ name: "tokenId", label: "SCIM token ID", kind: "text", required: true }],
    fixed,
  },
];

export function workspaceSpecs(
  workspaceId: string,
  slug: string,
  plan: AdminPlan,
  now = Date.now(),
): ActionSpec[] {
  return [
    ...planSpecs(workspaceId, plan, now),
    ...brandSpecs(workspaceId),
    ...tokenSpecs().map((spec) => ({ ...spec, group: "Tokens" })),
    {
      group: "Workspace",
      action: "workspace-delete",
      label: "Delete workspace",
      danger: true,
      description:
        "Removes its memberships and invitations and claims its artifacts for purging. It cannot be undone.",
      fields: [],
      fixed: { slug },
    },
  ];
}

export const createWorkspaceSpec: ActionSpec = {
  action: "workspace-create",
  label: "Create workspace",
  description: "Creates a workspace with its first admin and, optionally, its plan.",
  fields: [
    { name: "slug", label: "Slug", kind: "text", required: true },
    { name: "name", label: "Name", kind: "text", required: true },
    { name: "adminUserId", label: "First admin's account ID", kind: "text", required: true },
    {
      name: "region",
      label: "Region",
      kind: "select",
      options: [
        { value: "", label: "default" },
        { value: "eu", label: "eu (Enterprise customers only)" },
      ],
    },
    {
      name: "plan",
      label: "Plan",
      kind: "select",
      options: [
        { value: "", label: "None (free)" },
        { value: "team", label: "team" },
        { value: "enterprise", label: "enterprise" },
      ],
    },
    { name: "seats", label: "Seats", kind: "number" },
    { name: "until", label: "Valid until (UTC date, optional)", kind: "date" },
    { name: "note", label: "Note on the plan (optional)", kind: "text" },
  ],
  fixed: {},
  shape: (values) => shaped(values),
  next: (values) =>
    typeof values.slug === "string" && values.slug.trim() !== ""
      ? {
          to: `/workspaces/${encodeURIComponent(values.slug.trim().toLowerCase())}`,
          label: "Open the workspace",
        }
      : null,
};

/** What the artifact's page knows about its state. */
export interface ArtifactState {
  id: string;
  state: AdminArtifactItem["state"];
  held: boolean;
}

/** Suspending an artifact, from its page or from a report (with the report's ID and source). */
export function suspendArtifactSpec(
  artifactId: string,
  options: { label?: string; initial?: Record<string, string> } = {},
): ActionSpec {
  return {
    action: "suspend-artifact",
    label: options.label ?? "Suspend artifact",
    danger: true,
    description: "It stops being served, and every share link to it ends.",
    fields: [
      ...restriction,
      { name: "note", label: "Internal note (optional)", kind: "text" },
      dataAuthors,
    ],
    fixed: { artifactId },
    ...(options.initial ? { initial: options.initial } : {}),
    shape: (values) => ({ abuseReason: "spam", ...shaped(values, "dataAuthors") }),
  };
}

export function artifactSpecs(artifact: ArtifactState): ActionSpec[] {
  const artifactId = artifact.id;
  const suspended = artifact.state === "suspended";
  const notSuspended = suspended ? undefined : "The artifact is not suspended.";
  const file: FieldSpec = {
    name: "attachmentId",
    label: "Attachment ID",
    kind: "text",
    required: true,
  };
  const moderation: ActionSpec[] = [
    {
      ...suspendArtifactSpec(artifactId),
      unavailable: suspended ? "The artifact is already suspended." : undefined,
    },
    {
      action: "reinstate-artifact",
      label: "Reinstate artifact",
      description: "Serves it again; the data authors the suspension named are told too.",
      fields: [...lifting, dataAuthors],
      fixed: { artifactId },
      shape: (values) => shaped(values, "dataAuthors"),
      unavailable:
        notSuspended ??
        (artifact.held ? "A legal hold keeps it suspended: release the hold first." : undefined),
    },
    { ...statementSpec("artifact", artifactId), unavailable: notSuspended },
  ];
  const holds: ActionSpec[] = [
    {
      action: "hold-artifact",
      label: artifact.held ? "Move the hold's release" : "Place legal hold",
      danger: true,
      description:
        "A suspended artifact only. Nothing deletes, moves or serves it until the hold is released; with a hold already open, a new date only moves its release.",
      fields: [
        {
          name: "ground",
          label: "Ground",
          kind: "textarea",
          required: true,
          maxLength: GROUND_MAX,
          description: "The authority's order or the law. Never shown in the panel afterwards.",
        },
        { name: "until", label: "Release on (UTC date, optional)", kind: "date" },
      ],
      fixed: { artifactId },
      unavailable: suspended ? undefined : "Suspend it first: holds apply to suspended artifacts.",
    },
    {
      action: "release-hold",
      label: "Release legal hold",
      danger: true,
      description: "It stays suspended; a deletion that waited goes on at its next run.",
      fields: [],
      fixed: { artifactId },
      unavailable: artifact.held ? undefined : "There is no legal hold.",
    },
  ];
  // Releasing comes first while a hold is open, as the one most likely wanted.
  const orderedHolds = artifact.held ? [holds[1], holds[0]] : holds;
  const attachments: ActionSpec[] = [
    {
      action: "withhold-attachment",
      label: "Withhold attachment",
      danger: true,
      description: "Nobody views or downloads the file; its uploader and the managers are told.",
      fields: [file, ...restriction],
      fixed: { artifactId },
      shape: (values) => ({ abuseReason: "spam", ...shaped(values) }),
    },
    {
      action: "reinstate-attachment",
      label: "Reinstate attachment",
      description: "Shows the withheld file again.",
      fields: [file, ...lifting],
      fixed: { artifactId },
      shape: (values) => shaped(values),
    },
    {
      action: "remove-attachment",
      label: "Remove attachment",
      danger: true,
      description: "Deletes a withheld file for good once its 14 days are over.",
      fields: [file],
      fixed: { artifactId },
    },
  ];
  return [
    ...moderation.map((spec) => ({ ...spec, group: "Moderation" })),
    ...orderedHolds.flatMap((spec) => (spec ? [{ ...spec, group: "Legal hold" }] : [])),
    ...attachments.map((spec) => ({ ...spec, group: "Attachments" })),
  ];
}

/** What the report's page knows: its ID, status and the artifact it names. */
export interface ReportState {
  id: string;
  status: "open" | "actioned" | "dismissed";
  artifactId: string;
  reason: string;
}

export function reportSpecs(report: ReportState): ActionSpec[] {
  const reportId = report.id;
  return [
    {
      ...suspendArtifactSpec(report.artifactId, {
        label: "Suspend reported artifact",
        // A report is a notice; its category starts the form when it is one the command takes.
        initial: {
          reportId,
          source: "notice",
          ...(AbuseReason.safeParse(report.reason).success ? { abuseReason: report.reason } : {}),
        },
      }),
      unavailable: report.status === "open" ? undefined : `The report is already ${report.status}.`,
    },
    {
      action: "resolve-report",
      label: "Resolve report",
      description: "Marks it actioned or dismissed; a reporter who left an email is told.",
      fields: [
        {
          name: "status",
          label: "Outcome",
          kind: "select",
          options: [
            { value: "actioned", label: "Actioned" },
            { value: "dismissed", label: "Dismissed" },
          ],
        },
        withhold,
      ],
      fixed: { reportId },
      shape: (values) => ({ status: "actioned", ...shaped(values) }),
      unavailable: report.status === "open" ? undefined : `The report is already ${report.status}.`,
    },
  ];
}

export const operationSpecs: ActionSpec[] = [
  {
    action: "budget-override",
    label: "Override budget protection",
    danger: true,
    description:
      "Sets the protection level by hand, or clear to go back to the automatic one. The reason is the override's note.",
    fields: [
      {
        name: "level",
        label: "Level",
        kind: "select",
        options: ["none", "alert25", "alert50", "slow75", "protect100", "clear"].map((value) => ({
          value,
          label: value,
        })),
      },
      { name: "steps", label: "Steps (protect100 only)", kind: "number" },
      { name: "hours", label: "Hours (optional)", kind: "number" },
    ],
    fixed: {},
    shape: (values) => ({ level: "none", ...shaped(values) }),
  },
  {
    action: "lift-email-suppression",
    label: "Lift email suppression",
    description:
      "Type the address the person gave you. The admin log never stores it; the list shows only its hint.",
    fields: [{ name: "email", label: "Email address", kind: "text", required: true }],
    fixed: {},
  },
  {
    action: "detach-domain",
    label: "Detach custom domain",
    danger: true,
    description: "It stops serving, and the queue deletes its Cloudflare hostname.",
    fields: [{ name: "hostname", label: "Hostname", kind: "text", required: true }],
    fixed: {},
  },
  {
    action: "block-domain",
    label: "Block domain",
    danger: true,
    description:
      "Blocks the name and every name under it, detaching the domains it covers. The reason is the block's note.",
    fields: [{ name: "name", label: "Name", kind: "text", required: true }],
    fixed: {},
  },
  {
    action: "unblock-domain",
    label: "Unblock domain",
    description: "Detached domains stay detached.",
    fields: [{ name: "name", label: "Name", kind: "text", required: true }],
    fixed: {},
  },
  {
    action: "data-rights-resolve",
    label: "Resolve rights request",
    description:
      "Marks a rights request handled another way, or with retry emails the managers again once a suppression is lifted.",
    fields: [
      { name: "requestId", label: "Request ID", kind: "text", required: true },
      {
        name: "region",
        label: "Region",
        kind: "select",
        options: [
          { value: "default", label: "default" },
          { value: "eu", label: "eu" },
        ],
      },
      { name: "retry", label: "Email the managers again", kind: "checkbox" },
    ],
    fixed: {},
    shape: (values) => ({ region: "default", ...shaped(values) }),
  },
  ...tokenSpecs(),
];
