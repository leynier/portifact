// The admin panel's actions (decision 0030, second delivery): which operator command each one
// runs and with which arguments, what the operator must type to confirm it, what the admin log
// names as its target, and whether it can email someone. Pure: the Worker in apps/admin runs the
// command through the operator tool's own `runOperatorCommand`, so the panel never reimplements
// a rule the operator tool or the services apply.
import { ADMIN_LIMITS, type AdminAction, type AdminActionName } from "@portifact/contracts";
import { emailHint } from "./email.ts";

/** An operator command line, already split, as `parseArgs` in the operator tool splits one. */
export interface OperatorInvocation {
  positional: string[];
  options: Map<string, string>;
}

interface ActionRule<A extends AdminAction> {
  /**
   * The keyword the operator types (or pastes) to confirm, naming what the action does, or null
   * when it needs no typed confirmation. A keyword, not the target: the review shows the target,
   * and the keyword makes confirming a deliberate step without retyping a long ID.
   */
  confirm(action: A): string | null;
  /** The admin log's target: an ID, slug, hostname or level, never an address. */
  target(action: A): string | null;
  /** Whether it can email someone, so the panel shows the notice before confirming. */
  notifies(action: A): boolean;
  invocation(action: A): OperatorInvocation;
}

type Rules = { readonly [N in AdminActionName]: ActionRule<Extract<AdminAction, { action: N }>> };

/** Builds the options map, leaving out every value that is not given. */
function options(entries: Record<string, string | number | boolean | undefined>) {
  const map = new Map<string, string>();
  for (const [name, value] of Object.entries(entries)) {
    if (value === undefined || value === false) continue;
    map.set(name, value === true ? "" : String(value));
  }
  return map;
}

const run = (
  positional: string[],
  entries: Record<string, string | number | boolean | undefined> = {},
) => ({ positional, options: options(entries) });

const authors = (list: readonly string[] | undefined) =>
  list && list.length > 0 ? list.join(",") : undefined;

/** A restriction's statement of reasons, as the operator tool's flags. */
const restricting = (a: {
  abuseReason: string;
  facts: string;
  ground: string;
  source?: string | undefined;
  reportId?: string | undefined;
  withholdNotice?: boolean | undefined;
}) => ({
  reason: a.abuseReason,
  facts: a.facts,
  ground: a.ground,
  source: a.source,
  report: a.reportId,
  "withhold-notice": a.withholdNotice,
});

const lifting = (a: {
  facts: string;
  source?: string | undefined;
  withholdNotice?: boolean | undefined;
}) => ({ facts: a.facts, source: a.source, "withhold-notice": a.withholdNotice });

const RULES: Rules = {
  "set-plan": {
    confirm: () => "plan",
    target: (a) => a.owner,
    notifies: () => false,
    invocation: (a) =>
      run(["set-plan", a.owner, a.plan], {
        seats: a.seats,
        until: a.until,
        note: a.note,
        overrides: a.overrides,
        "no-grace": a.noGrace,
      }),
  },
  "remove-plan": {
    confirm: () => "remove",
    target: (a) => a.owner,
    notifies: () => false,
    invocation: (a) => run(["remove-plan", a.owner], { "no-grace": a.noGrace }),
  },
  "suspend-artifact": {
    confirm: () => "suspend",
    target: (a) => a.artifactId,
    notifies: (a) => !a.withholdNotice,
    invocation: (a) =>
      run(["suspend-artifact", a.artifactId], {
        ...restricting(a),
        note: a.note,
        "data-author": authors(a.dataAuthors),
      }),
  },
  "reinstate-artifact": {
    confirm: () => "reinstate",
    target: (a) => a.artifactId,
    notifies: (a) => !a.withholdNotice,
    invocation: (a) =>
      run(["reinstate-artifact", a.artifactId], {
        ...lifting(a),
        "data-author": authors(a.dataAuthors),
      }),
  },
  "suspend-account": {
    confirm: () => "suspend",
    target: (a) => a.userId,
    notifies: (a) => !a.withholdNotice,
    invocation: (a) => run(["suspend-account", a.userId], { ...restricting(a), note: a.note }),
  },
  "reinstate-account": {
    confirm: () => "reinstate",
    target: (a) => a.userId,
    notifies: (a) => !a.withholdNotice,
    invocation: (a) => run(["reinstate-account", a.userId], lifting(a)),
  },
  "suspend-brand": {
    confirm: () => "suspend",
    target: (a) => a.ownerId,
    notifies: (a) => !a.withholdNotice,
    invocation: (a) => run(["suspend-brand", a.ownerId], restricting(a)),
  },
  "reinstate-brand": {
    confirm: () => "reinstate",
    target: (a) => a.ownerId,
    notifies: (a) => !a.withholdNotice,
    invocation: (a) => run(["reinstate-brand", a.ownerId], lifting(a)),
  },
  "send-statement": {
    confirm: () => "send",
    target: (a) => a.targetId,
    notifies: () => true,
    invocation: (a) =>
      run(["send-statement", a.targetKind, a.targetId], {
        facts: a.statement?.facts,
        ground: a.statement?.ground,
        source: a.statement?.source,
        "data-author": authors(a.dataAuthors),
      }),
  },
  "withhold-attachment": {
    confirm: () => "withhold",
    target: (a) => `${a.artifactId}/${a.attachmentId}`,
    notifies: (a) => !a.withholdNotice,
    invocation: (a) => run(["withhold-attachment", a.artifactId, a.attachmentId], restricting(a)),
  },
  "reinstate-attachment": {
    confirm: () => "reinstate",
    target: (a) => `${a.artifactId}/${a.attachmentId}`,
    notifies: (a) => !a.withholdNotice,
    invocation: (a) => run(["reinstate-attachment", a.artifactId, a.attachmentId], lifting(a)),
  },
  "remove-attachment": {
    confirm: () => "remove",
    target: (a) => `${a.artifactId}/${a.attachmentId}`,
    notifies: () => false,
    invocation: (a) => run(["remove-attachment", a.artifactId, a.attachmentId]),
  },
  "hold-artifact": {
    confirm: () => "hold",
    target: (a) => a.artifactId,
    notifies: () => false,
    invocation: (a) => run(["hold-artifact", a.artifactId], { ground: a.ground, until: a.until }),
  },
  "release-hold": {
    confirm: () => "release",
    target: (a) => a.artifactId,
    notifies: () => false,
    invocation: (a) => run(["release-hold", a.artifactId]),
  },
  "resolve-report": {
    confirm: () => "resolve",
    target: (a) => a.reportId,
    notifies: (a) => !a.withholdNotice,
    invocation: (a) =>
      run(["resolve-report", a.reportId, a.status], { "withhold-notice": a.withholdNotice }),
  },
  "workspace-create": {
    confirm: () => null,
    target: (a) => a.slug,
    notifies: () => false,
    invocation: (a) =>
      run(["workspace-create", a.slug], {
        name: a.name,
        admin: a.adminUserId,
        region: a.region,
        plan: a.plan,
        seats: a.seats,
        until: a.until,
        note: a.note,
      }),
  },
  "workspace-delete": {
    confirm: () => "delete",
    target: (a) => a.slug,
    notifies: () => false,
    // The operator tool asks for the slug once more; the panel confirmed with its keyword first.
    invocation: (a) => run(["workspace-delete", a.slug], { confirm: a.slug }),
  },
  "lift-email-suppression": {
    confirm: () => null,
    // The address is the operator tool's input, never the log's.
    target: () => null,
    notifies: () => false,
    invocation: (a) => run(["lift-email-suppression", a.email]),
  },
  "revoke-service-token": {
    confirm: () => "revoke",
    target: (a) => a.tokenId,
    notifies: () => false,
    invocation: (a) => run(["revoke-service-token", a.tokenId]),
  },
  "revoke-scim-token": {
    confirm: () => "revoke",
    target: (a) => a.tokenId,
    notifies: () => false,
    invocation: (a) => run(["revoke-scim-token", a.tokenId]),
  },
  "detach-domain": {
    confirm: () => "detach",
    target: (a) => a.hostname,
    notifies: () => false,
    invocation: (a) => run(["detach-domain", a.hostname]),
  },
  "block-domain": {
    confirm: () => "block",
    target: (a) => a.name,
    notifies: () => false,
    // The block list's note is the reason the operator gave.
    invocation: (a) => run(["block-domain", a.name], { note: a.reason }),
  },
  "unblock-domain": {
    confirm: () => null,
    target: (a) => a.name,
    notifies: () => false,
    invocation: (a) => run(["unblock-domain", a.name]),
  },
  "budget-override": {
    confirm: () => "override",
    target: (a) => a.level,
    notifies: () => false,
    invocation: (a) =>
      a.level === "clear"
        ? run(["budget-override", "clear"])
        : run(["budget-override", a.level], { note: a.reason, steps: a.steps, hours: a.hours }),
  },
  "data-rights-resolve": {
    confirm: () => "resolve",
    target: (a) => a.requestId,
    notifies: (a) => a.retry === true,
    invocation: (a) =>
      run(["data-rights-resolve", a.requestId], { region: a.region, retry: a.retry }),
  },
};

function rule<A extends AdminAction>(action: A): ActionRule<A> {
  return RULES[action.action] as unknown as ActionRule<A>;
}

/** The operator command an action runs, with its arguments split as the operator tool splits. */
export function operatorInvocation(action: AdminAction): OperatorInvocation {
  return rule(action).invocation(action);
}

/** What the operator must type to confirm the action, or null when it needs none. */
export function actionConfirmation(action: AdminAction): string | null {
  return rule(action).confirm(action);
}

/** Whether what the operator typed confirms the action: exactly, case and all. */
export function actionConfirmed(action: AdminAction): boolean {
  const expected = actionConfirmation(action);
  return expected === null || action.confirm === expected;
}

/** The admin log's target of an action. */
export function actionTarget(action: AdminAction): string | null {
  return rule(action).target(action);
}

/** Whether the action can email someone, so its notice is shown before it is confirmed. */
export function actionNotifies(action: AdminAction): boolean {
  return rule(action).notifies(action);
}

/** Whether an Access token issued at `issuedAt` is recent enough to act (reading needs less). */
export function recentLogin(issuedAt: number, now: number): boolean {
  return now - issuedAt <= ADMIN_LIMITS.actionLoginMaxAgeMs;
}

/**
 * An address in free text. Neither part crosses a URL delimiter (`?&=/#`), a separator (`,;`) or
 * whitespace, so `mailto:a@x.com?cc=b@y.com` is two addresses, each masked, and never one match
 * that swallows the second address's local part and leaves it whole.
 */
const ADDRESS = /[^\s@<>"'(),;:[\]?&=/#]+@[^\s@<>"'(),;:[\]?&=/#]+/g;

/** Text with every address replaced by its hint (`a***@example.com`). */
function maskAddresses(text: string): string {
  return text.replace(ADDRESS, (address) => emailHint(address));
}

/**
 * An action's reason as the admin log keeps it: one line, any address replaced by its hint
 * (`a***@example.com`), so the log never holds a full address even when the operator typed one.
 */
export function logReason(reason: string): string {
  return maskAddresses(reason.replace(/\s+/g, " ").trim()).slice(0, ADMIN_LIMITS.reasonMax);
}

/**
 * The operator tool's answer as the admin log keeps it, so a replay can show it again: any
 * address masked (`lift-email-suppression` echoes one) and bounded.
 */
export function logOutput(output: string): string {
  return maskAddresses(output).slice(0, ADMIN_LIMITS.outputMax);
}

/**
 * How an operator command's result reads in the admin log: a nonzero exit is `refused`, unless
 * the command had already changed something (`changed`), which is `failed`.
 */
export function actionOutcome(result: {
  exitCode: number;
  changed?: boolean | undefined;
}): "done" | "refused" | "failed" {
  if (result.exitCode === 0) return "done";
  return result.changed ? "failed" : "refused";
}

/**
 * What an idempotency key is bound to: the verified actor and the normalized request (the
 * operator command it runs, with its options in name order, and the reason as logged). A reused
 * key whose fingerprint differs is another request and is refused, never answered as the first.
 */
export async function actionFingerprint(actorEmail: string, action: AdminAction): Promise<string> {
  const { positional, options } = operatorInvocation(action);
  const canonical = JSON.stringify([
    actorEmail.toLowerCase(),
    positional,
    [...options].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
    action.reason.replace(/\s+/g, " ").trim(),
  ]);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
