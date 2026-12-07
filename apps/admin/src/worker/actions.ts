// The admin panel's actions (decision 0030, second delivery). Each one runs the operator tool's
// own command (`runOperatorCommand` in apps/jobs/src/operator.ts) with the values of the panel's
// form, so it goes through exactly the services, batches, conditions, outbox jobs, statements of
// reasons and notices the CLI does, and answers the CLI's own text. The panel adds only what a
// browser needs on top:
//
// - `POST` only, from the panel's own page: `Sec-Fetch-Site: same-origin` (checked for all of
//   `/api/`) and the exact `Origin` of admin.portifact.com;
// - a recent sign-in: the Access token's `iat` within the last hour (`recentLogin`), or
//   `login_required`, so the operator signs in again before changing anything;
// - a reason, kept in the admin log with any address masked, and, for an action that harms or
//   notifies someone, the action's keyword typed exactly (`actionConfirmed`);
// - the admin log: no service exposes its batch to the panel, so the event is written `pending`
//   before the command runs and given its outcome after (`beginAdminAction`, `finishAdminAction`);
//   a crash in between leaves the `pending` trace;
// - an idempotency key per attempt, unique in the log and bound to the verified actor and a
//   SHA-256 of the normalized request (`actionFingerprint`), so a retried request never runs the
//   command twice and answers how the first one ended, with its output, while the same key with
//   another request or another operator is refused (`409`).
import {
  AdminAction,
  type AdminActionResult,
  type AdminEventKind,
  type AdminNoticePreview,
} from "@portifact/contracts";
import {
  actionConfirmation,
  actionConfirmed,
  actionFingerprint,
  actionNotifies,
  actionOutcome,
  actionTarget,
  errorLabel,
  logEvent,
  logOutput,
  logReason,
  operatorInvocation,
  recentLogin,
} from "@portifact/domain";
import { runOperatorCommand } from "@portifact/jobs/operator";
import { beginAdminAction, finishAdminAction, recordAdminEvent } from "@portifact/services";
import type { ApiContext } from "./api.ts";
import { previewNotices } from "./notices.ts";

/** The only origin an action may come from. */
export const ADMIN_ORIGIN = "https://admin.portifact.com";

const HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
};

const answer = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: HEADERS });
const refuse = (status: number, code: string, message: string) =>
  answer({ error: { code, message } }, status);

async function actionBody(request: Request): Promise<AdminAction | null> {
  if (!(request.headers.get("content-type") ?? "").startsWith("application/json")) return null;
  let value: unknown;
  try {
    value = await request.json();
  } catch {
    return null;
  }
  const parsed = AdminAction.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** Answers `POST /api/actions` (run one) and `POST /api/actions/preview` (its notices). */
export async function handleActionRequest(
  request: Request,
  context: ApiContext,
  sub: string | undefined,
): Promise<Response> {
  if (sub !== undefined && sub !== "preview") {
    return refuse(404, "not_found", "Not found.");
  }
  if (request.method !== "POST") {
    return refuse(405, "method_not_allowed", "Method not allowed.");
  }
  // Only the panel's own page: no other origin, not even a sibling, can make the browser act.
  if (request.headers.get("origin") !== ADMIN_ORIGIN) {
    return refuse(403, "forbidden", "Forbidden.");
  }
  return sub === "preview" ? preview(request, context) : run(request, context);
}

async function preview(request: Request, context: ApiContext): Promise<Response> {
  const action = await actionBody(request);
  if (!action) return refuse(400, "invalid_input", "Invalid request.");
  const confirm = actionConfirmation(action);
  const target = actionTarget(action);
  if (!actionNotifies(action)) {
    return answer({ notices: [], confirm, target } satisfies AdminNoticePreview);
  }
  // A preview reads names and statements: it is recorded like a view, before it reads.
  await recordAdminEvent(context.regions.global, {
    actorEmail: context.email,
    kind: "preview.notice",
    targetId: target,
    now: context.now,
  });
  const notices = await previewNotices(context.regions, action, context.origins, context.now);
  if (notices === null) return refuse(404, "not_found", "Not found.");
  return answer({ notices, confirm, target } satisfies AdminNoticePreview);
}

async function run(request: Request, context: ApiContext): Promise<Response> {
  if (!recentLogin(context.issuedAt, context.now)) {
    return refuse(
      401,
      "login_required",
      "Actions need a sign-in from the last hour. Sign in again, then repeat the action.",
    );
  }
  const action = await actionBody(request);
  if (!action) return refuse(400, "invalid_input", "Invalid request.");
  if (!actionConfirmed(action)) {
    return refuse(
      400,
      "confirmation_required",
      `Type ${actionConfirmation(action)} exactly to confirm.`,
    );
  }
  const global = context.regions.global;
  const kind = `action.${action.action}` as AdminEventKind;
  const target = actionTarget(action);
  const requestHash = await actionFingerprint(context.email, action);
  const begun = await beginAdminAction(global, {
    actorEmail: context.email,
    kind,
    targetId: target,
    reason: logReason(action.reason),
    key: action.key,
    requestHash,
    now: context.now,
  });
  if (!begun.started) {
    const { existing } = begun;
    // The fingerprint covers the actor and the whole request; the kind and target are checked
    // too, so an event recorded without one is never taken for this request.
    if (
      existing.requestHash !== requestHash ||
      existing.actorEmail !== context.email ||
      existing.kind !== kind ||
      existing.targetId !== target
    ) {
      return refuse(409, "idempotency_conflict", "This key was used for another request.");
    }
    if (existing.outcome === "pending" || existing.outcome === null) {
      return refuse(409, "in_progress", "This action is still running, or it never reported back.");
    }
    return answer({
      outcome: existing.outcome,
      output: existing.output ?? "",
      replayed: true,
    } satisfies AdminActionResult);
  }
  let result: Awaited<ReturnType<typeof runOperatorCommand>>;
  try {
    result = await runOperatorCommand(context.regions, operatorInvocation(action), context.now);
  } catch (error) {
    logEvent("error", "admin_action_failed", { error: errorLabel(error) });
    await finishAdminAction(global, begun.id, "failed");
    return refuse(500, "internal", "The action failed; the admin log records it as failed.");
  }
  const outcome = actionOutcome(result);
  await finishAdminAction(global, begun.id, outcome, logOutput(result.output));
  return answer({ outcome, output: result.output, replayed: false } satisfies AdminActionResult);
}
