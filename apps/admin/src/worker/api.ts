// The admin panel's JSON API (decision 0030): thin over the admin services in
// @portifact/services and, for actions, over the operator tool's own command runner. Each detail
// page and each search records its admin log event first, then reads; an event that cannot be
// recorded fails the request, so no view goes unrecorded. Lists whose search is free text
// (accounts, workspaces) take it in a POST body, so it never appears in a URL; nothing records it.
// Actions (`POST /api/actions`, ./actions.ts) need the panel's exact origin, a recent sign-in, a
// reason and, when they harm or notify someone, the action's keyword typed.
import {
  ADMIN_LIMITS,
  type AdminEventKind,
  AdminSearchBody,
  AdminTargetId,
  ArtifactState,
  Region,
} from "@portifact/contracts";
import type { AdminWhoAmI } from "@portifact/contracts/admin";
import type { Regions } from "@portifact/db";
import { adminQuery } from "@portifact/domain";
import {
  getAdminArtifact,
  getAdminBudget,
  getAdminHome,
  getAdminReport,
  getAdminUser,
  getAdminWorkspace,
  listAdminArtifacts,
  listAdminBlocked,
  listAdminDomains,
  listAdminEvents,
  listAdminFindings,
  listAdminHolds,
  listAdminReports,
  listAdminSuppressions,
  listAdminSuspensions,
  listAdminUsers,
  listAdminWorkspaces,
  recordAdminEvent,
} from "@portifact/services";
import { handleActionRequest } from "./actions.ts";
import type { NoticeOrigins } from "./notices.ts";

export interface ApiContext {
  regions: Regions;
  /** The verified Access email: who the log names. */
  email: string;
  /** When Access issued the operator's token: actions need a recent one. */
  issuedAt: number;
  /** Where the links of a notice preview point. */
  origins: NoticeOrigins;
  now: number;
}

const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
};

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

export function apiError(status: number, code: string, message: string): Response {
  return json({ error: { code, message } }, status);
}

const notFound = () => apiError(404, "not_found", "Not found.");
const invalid = () => apiError(400, "invalid_input", "Invalid request.");

/** A detail page's ID from the path, or null for anything that is not one. */
function target(segment: string | undefined): string | null {
  const parsed = AdminTargetId.safeParse(segment);
  return parsed.success ? parsed.data : null;
}

async function record(context: ApiContext, kind: AdminEventKind, targetId: string | null) {
  await recordAdminEvent(context.regions.global, {
    actorEmail: context.email,
    kind,
    targetId,
    now: context.now,
  });
}

async function searchBody(request: Request) {
  if (!(request.headers.get("content-type") ?? "").startsWith("application/json")) return null;
  let value: unknown;
  try {
    value = await request.json();
  } catch {
    return null;
  }
  const parsed = AdminSearchBody.safeParse(value);
  if (!parsed.success) return null;
  return { query: adminQuery(parsed.data.query), cursor: parsed.data.cursor ?? null };
}

/** Answers one `/api/` request for a verified operator. */
export async function handleApi(request: Request, context: ApiContext): Promise<Response> {
  const url = new URL(request.url);
  const [, , resource, id, ...rest] = url.pathname.split("/");
  if (rest.length > 0) return notFound();
  const cursor = url.searchParams.get("cursor");
  const { regions, now } = context;
  const global = regions.global;
  const method = request.method;

  if (resource === "actions") return handleActionRequest(request, context, id);
  if (
    method === "POST" &&
    id === undefined &&
    (resource === "users" || resource === "workspaces")
  ) {
    const body = await searchBody(request);
    if (!body) return invalid();
    if (resource === "users") {
      if (body.query !== null) await record(context, "search.users", null);
      return json(await listAdminUsers(global, body));
    }
    if (body.query !== null) await record(context, "search.workspaces", null);
    return json(await listAdminWorkspaces(global, body));
  }
  if (method !== "GET") return apiError(405, "method_not_allowed", "Method not allowed.");

  if (id !== undefined) {
    const key = target(id);
    if (key === null) return notFound();
    switch (resource) {
      case "users": {
        await record(context, "view.user", key);
        const detail = await getAdminUser(regions, key, now);
        return detail ? json(detail) : notFound();
      }
      case "workspaces": {
        await record(context, "view.workspace", key);
        const detail = await getAdminWorkspace(regions, key, now);
        return detail ? json(detail) : notFound();
      }
      case "artifacts": {
        await record(context, "view.artifact", key);
        const detail = await getAdminArtifact(regions, key, now);
        return detail ? json(detail) : notFound();
      }
      case "reports": {
        await record(context, "view.report", key);
        const detail = await getAdminReport(global, key);
        return detail ? json(detail) : notFound();
      }
      default:
        return notFound();
    }
  }

  switch (resource) {
    case "me":
      return json({
        email: context.email,
        signedInAt: context.issuedAt,
        canActUntil: context.issuedAt + ADMIN_LIMITS.actionLoginMaxAgeMs,
      } satisfies AdminWhoAmI);
    case "home":
      return json(await getAdminHome(regions, now));
    case "budget":
      return json({ budget: await getAdminBudget(global, now) });
    case "artifacts": {
      const state = optional(ArtifactState, url.searchParams.get("state"));
      const region = optional(Region, url.searchParams.get("region"));
      const ownerParam = url.searchParams.get("owner");
      const owner = ownerParam === null || ownerParam === "" ? null : target(ownerParam);
      if (state === undefined || region === undefined) return invalid();
      if (ownerParam !== null && ownerParam !== "" && owner === null) return invalid();
      if (owner !== null) await record(context, "search.artifacts", null);
      return json(await listAdminArtifacts(regions, { state, region, ownerId: owner, cursor }));
    }
    case "reports": {
      const status = url.searchParams.get("status");
      if (status !== null && !["open", "actioned", "dismissed"].includes(status)) return invalid();
      return json(
        await listAdminReports(global, {
          status: status as "open" | "actioned" | "dismissed" | null,
          cursor,
        }),
      );
    }
    case "suspensions":
      return json(await listAdminSuspensions(regions, cursor));
    case "holds":
      return json(
        await listAdminHolds(regions, { all: url.searchParams.get("all") === "1", cursor }),
      );
    case "findings":
      return json(await listAdminFindings(regions, cursor));
    case "suppressions":
      return json(await listAdminSuppressions(global, { now, cursor }));
    case "domains":
      return json(await listAdminDomains(global, cursor));
    case "blocked":
      return json(await listAdminBlocked(global, cursor));
    case "log":
      return json(await listAdminEvents(global, cursor));
    default:
      return notFound();
  }
}

/**
 * An optional enum parameter: null when absent or empty, the value when valid, undefined when it
 * is not one of the enum's values.
 */
function optional<T>(
  schema: { safeParse(value: unknown): { success: true; data: T } | { success: false } },
  value: string | null,
): T | null | undefined {
  if (value === null || value === "") return null;
  const parsed = schema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}
