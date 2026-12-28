// Request and response helpers shared by the /api/v1 route modules.
import {
  AnnotationThreadView,
  ERROR_STATUS,
  type ErrorCode,
  type ErrorDetail,
  IdempotencyKey,
  type OAuthScope,
  type OpenUploadsDetails,
  WorkspaceParam,
} from "@portifact/contracts";
import type { RegionalDb } from "@portifact/db";
import type { Result } from "@portifact/domain";
import {
  type AnnotationActor,
  hashRequest,
  idempotentThreadWrite,
  runIdempotent,
  type StoredResponse,
} from "@portifact/services";
import type { Context } from "hono";
import type { z } from "zod";
import type { Env } from "../env.ts";

export type ApiContext = Context<{ Bindings: Env }>;

/** Runs a handler for the dashboard session or a `credentials:manage` CLI token. */
export type AccountGuarded = (
  handler: (c: ApiContext, caller: { userId: string; via: string }) => Promise<Response>,
) => (c: ApiContext) => Promise<Response>;

/** Runs a handler for the calling user once the token or session allows `scope`. */
export type Guarded = (
  scope: OAuthScope,
  handler: (c: ApiContext, userId: string) => Promise<Response>,
) => (c: ApiContext) => Promise<Response>;

export function failure(
  code: ErrorCode,
  message: string,
  details?: OpenUploadsDetails,
): StoredResponse {
  const error = details ? { code, message, details } : { code, message };
  return { status: ERROR_STATUS[code], body: { error } };
}

/** The `details` of a refused publish: only an `open_uploads` refusal has them. */
export function refusalDetails(refusal: {
  detail?: ErrorDetail;
  newestUploadSeconds?: number;
}): OpenUploadsDetails | undefined {
  if (refusal.detail !== "open_uploads") return undefined;
  return { reason: refusal.detail, newestUploadSeconds: refusal.newestUploadSeconds ?? 0 };
}

export function error(c: ApiContext, code: ErrorCode, message: string) {
  const { status, body } = failure(code, message);
  return c.json(body, status as 400);
}

export function iso(ms: number): string {
  return new Date(ms).toISOString();
}

/**
 * The body as text, or null when it is larger than `maxBytes`: refused by its `Content-Length`
 * before reading, and for a body without one, read only up to `maxBytes` and one byte more, so
 * an endpoint without credentials never buffers more than its cap.
 */
async function boundedText(request: Request, maxBytes: number): Promise<string | null> {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) return null;
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > maxBytes) return null;
      chunks.push(chunk.value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

/**
 * Reads and validates a JSON body. With `maxBytes`, a larger body is refused before parsing, by
 * its `Content-Length` first and without reading more than the cap.
 */
export async function readJson<T extends z.ZodType>(
  c: ApiContext,
  schema: T,
  maxBytes?: number,
): Promise<{ ok: true; value: z.infer<T> } | { ok: false; response: Response }> {
  if (!c.req.header("content-type")?.includes("application/json")) {
    return { ok: false, response: error(c, "invalid_input", "Send a JSON body.") };
  }
  let raw: unknown;
  try {
    const text =
      maxBytes === undefined ? await c.req.text() : await boundedText(c.req.raw, maxBytes);
    if (text === null) {
      return {
        ok: false,
        response: error(c, "invalid_input", `The body can be at most ${maxBytes} bytes.`),
      };
    }
    raw = JSON.parse(text);
  } catch {
    return { ok: false, response: error(c, "invalid_input", "The body is not valid JSON.") };
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const where = issue?.path.length ? `${issue.path.join(".")}: ` : "";
    return {
      ok: false,
      response: error(c, "invalid_input", `${where}${issue?.message ?? "Invalid input."}`),
    };
  }
  return { ok: true, value: parsed.data };
}

/**
 * Runs `work` once per `Idempotency-Key` for the user: a retry with the same key and request
 * gets the stored response. `request` must identify the whole request, path included. The record
 * holds the response, so it lives in `db`, the database the operation writes (the owner's region,
 * decision 0005): an EU artifact's comment never rests in the default database, even for a day.
 */
export async function idempotent(
  c: ApiContext,
  input: { db: RegionalDb; userId: string; operation: string; request: unknown; now: number },
  work: () => Promise<StoredResponse>,
): Promise<Response> {
  const key = IdempotencyKey.safeParse(c.req.header("idempotency-key"));
  if (!key.success) {
    return error(c, "invalid_input", "Send an Idempotency-Key header (8 to 128 characters).");
  }
  const outcome = await runIdempotent(
    input.db,
    {
      actorId: input.userId,
      key: key.data,
      operation: input.operation,
      requestHash: await hashRequest(input.request),
      now: input.now,
    },
    work,
  );
  if (outcome.kind === "mismatch") {
    return error(c, "invalid_input", "This Idempotency-Key was used for a different request.");
  }
  if (outcome.kind === "in_progress") {
    return error(c, "version_conflict", "A request with this Idempotency-Key is still running.");
  }
  return c.json(outcome.response.body, outcome.response.status as 201);
}

/**
 * `idempotent` for a write that answers a thread (creating one, replying): the record keeps only
 * the thread's ID, and a retry reads the thread again as the caller, so it never returns a
 * comment deleted since or one the caller no longer sees (`idempotentThreadWrite`).
 */
export async function idempotentThread(
  c: ApiContext,
  input: { db: RegionalDb; userId: string; operation: string; request: unknown; now: number },
  reader: AnnotationActor,
  write: () => Promise<Result<AnnotationThreadView>>,
): Promise<Response> {
  const key = IdempotencyKey.safeParse(c.req.header("idempotency-key"));
  if (!key.success) {
    return error(c, "invalid_input", "Send an Idempotency-Key header (8 to 128 characters).");
  }
  const outcome = await idempotentThreadWrite(
    input.db,
    {
      actorId: input.userId,
      key: key.data,
      operation: input.operation,
      requestHash: await hashRequest(input.request),
      now: input.now,
    },
    reader,
    write,
  );
  if (outcome.kind === "mismatch") {
    return error(c, "invalid_input", "This Idempotency-Key was used for a different request.");
  }
  if (outcome.kind === "in_progress") {
    return error(c, "version_conflict", "A request with this Idempotency-Key is still running.");
  }
  if (!outcome.result.ok) return error(c, outcome.result.code, outcome.result.message);
  return c.json(AnnotationThreadView.parse(outcome.result.value), 201);
}

/**
 * The space an owner-scoped route acts on (`?workspace=<slug>`; absent for the personal space).
 * Routes that name an artifact take none: the artifact's owner decides.
 */
export function workspaceParam(c: ApiContext):
  | { ok: true; slug: string | undefined }
  | {
      ok: false;
    } {
  const raw = c.req.query("workspace");
  if (raw === undefined || raw === "") return { ok: true, slug: undefined };
  const parsed = WorkspaceParam.safeParse(raw);
  return parsed.success ? { ok: true, slug: parsed.data } : { ok: false };
}
