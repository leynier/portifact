// The remote MCP endpoint, /mcp on app.portifact.com (plan section 6): Streamable HTTP without
// sessions, served by the official SDK for the 2026-07-28 revision, with the stateless 2025-era
// fallback for older clients. Every request passes the same token check as /api/v1, with the
// scope of the tool it calls, before the SDK sees it; MCP has no privileged path.
import type { Executor } from "@cloudflare/codemode";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { LIMITS, type Region } from "@portifact/contracts";
import type { MultipartConfig } from "@portifact/domain";
import type { DomainDeps } from "@portifact/services";
import { type Context, Hono } from "hono";
import type { Presigner } from "../api/presign.ts";
import { MCP_DISCOVERY_SCOPES } from "../auth/config.ts";
import type { FetchLike } from "../auth/deps.ts";
import {
  authorizeResourceRequest,
  type Introspect,
  type ProtectedResource,
  protectedResourceMetadataUrl,
} from "../auth/resource.ts";
import type { Env } from "../env.ts";
import { humanCheck } from "../turnstile.ts";
import {
  CODE_TOOL,
  CODE_TOOL_SCOPE,
  codeCallScopes,
  codeModeEnabled,
  createCodeModeServer,
  sandboxExecutor,
} from "./code-mode.ts";
import { createPortifactServer, TOOL_SCOPES, type ToolContext } from "./tools.ts";

export interface McpDeps {
  introspect(env: Env): Introspect;
  resource(env: Env): ProtectedResource;
  /** The presigner of a region's bucket; the default region's without one. */
  presigner(env: Env, region?: Region): Presigner;
  /** Turnstile's siteverify transport, for the human check of new comments. */
  siteverify(env: Env): FetchLike;
  /** Threshold and part size of multipart uploads, as for the API; undefined for the defaults. */
  multipart?(env: Env): MultipartConfig | undefined;
  /** Cloudflare's custom hostnames and DNS; null while custom domains are switched off. */
  domains(env: Env): DomainDeps | null;
  /** Code mode's sandbox; Dynamic Workers without one (tests may inject another executor). */
  codeExecutor?(loader: WorkerLoader): Executor;
  now(): number;
}

/**
 * Inline content may grow when JSON-escaped; this leaves room for it and the envelope while
 * refusing anything an inline publish could never need.
 */
export const MAX_REQUEST_BYTES = 4 * LIMITS.inlineMcpBytes;

export function mcpRoutes(deps: McpDeps) {
  const app = new Hono<{ Bindings: Env }>();

  const serve = async (c: Context<{ Bindings: Env }>, mode: "standard" | "code") => {
    const body = c.req.method === "POST" ? await c.req.text() : null;
    const resource = deps.resource(c.env);
    const decision = await authorizeResourceRequest(
      deps.introspect(c.env),
      c.req.raw,
      resource,
      mode === "code" ? codeModeScopes(body) : requiredScopes(body),
    );
    if (!decision.ok) return decision.response;

    const { principal } = decision;
    const context: ToolContext = {
      env: c.env,
      userId: principal.userId,
      now: deps.now,
      presigner: (region) => deps.presigner(c.env, region),
      multipart: deps.multipart?.(c.env),
      domains: deps.domains(c.env),
      humanCheck: humanCheck(c.env, deps.siteverify(c.env), c.req.raw, undefined),
      termsAccepted: decision.termsAccepted,
      defer: (task) => c.executionCtx.waitUntil(task),
    };
    const handler = createMcpHandler(
      () =>
        mode === "code" && codeModeEnabled(c.env)
          ? createCodeModeServer(context, {
              executor: (deps.codeExecutor ?? sandboxExecutor)(c.env.LOADER),
              scopes: principal.scopes,
            })
          : createPortifactServer(context),
      { legacy: "stateless", maxRequestBodySize: MAX_REQUEST_BYTES },
    );
    const request = new Request(c.req.raw.url, {
      method: c.req.method,
      headers: c.req.raw.headers,
      body,
    });
    const response = await handler.fetch(request, {
      authInfo: {
        // The tools never need the raw token, so it does not travel further than the check.
        token: "",
        clientId: principal.clientId,
        scopes: principal.scopes,
        resource: new URL(resource.identifier),
        resourceMetadataUrl: protectedResourceMetadataUrl(resource),
      },
    });
    const headers = new Headers(response.headers);
    if (!headers.has("Cache-Control")) headers.set("Cache-Control", "no-store");
    return new Response(response.body, { status: response.status, headers });
  };

  app.all("/mcp", (c) => serve(c, "standard"));
  // Code mode (a pilot): the same resource and token, describe_operations and run_code. Without the switch and
  // the sandbox's binding it does not exist, exactly as before it was built.
  app.all("/mcp/code", (c) => (codeModeEnabled(c.env) ? serve(c, "code") : c.notFound()));

  return app;
}

/**
 * The scopes a request needs: the tool's scope for a tool call, as the API route for the same
 * operation requires, and the read scope for anything else (discovery, listing tools). An
 * unparsable body gets the read scope; the SDK then rejects it.
 */
export function requiredScopes(body: string | null): readonly string[] {
  let message: unknown;
  try {
    message = body === null ? null : JSON.parse(body);
  } catch {
    return MCP_DISCOVERY_SCOPES;
  }
  const scopes = new Set<string>();
  for (const item of Array.isArray(message) ? message : [message]) {
    const name = toolName(item);
    const scope = name === undefined ? undefined : TOOL_SCOPES.get(name);
    if (scope) scopes.add(scope);
  }
  return scopes.size > 0 ? [...scopes] : MCP_DISCOVERY_SCOPES;
}

/**
 * The scopes a code mode request needs: for a run_code call, its own scope and the scopes the
 * call lists for the functions its code calls, so a client asks the user for missing ones before
 * anything runs; the read scope for anything else. The script's calls are checked again one by one
 * against the token (code-mode.ts, `callTool`).
 */
export function codeModeScopes(body: string | null): readonly string[] {
  let message: unknown;
  try {
    message = body === null ? null : JSON.parse(body);
  } catch {
    return MCP_DISCOVERY_SCOPES;
  }
  const scopes = new Set<string>();
  for (const item of Array.isArray(message) ? message : [message]) {
    if (toolName(item) !== CODE_TOOL) continue;
    scopes.add(CODE_TOOL_SCOPE);
    const params = (item as { params: Record<string, unknown> }).params;
    for (const scope of codeCallScopes(params.arguments)) scopes.add(scope);
  }
  return scopes.size > 0 ? [...scopes] : MCP_DISCOVERY_SCOPES;
}

function toolName(message: unknown): string | undefined {
  if (!isRecord(message) || message.method !== "tools/call" || !isRecord(message.params)) {
    return undefined;
  }
  return typeof message.params.name === "string" ? message.params.name : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
