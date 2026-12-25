// Sends the objects a publish needs straight to storage through the presigned URLs the API
// returned (plan section 9, "Carga y commit"). Each upload sends exactly the headers it was
// given, because they are part of the signature. URLs that expired, or are about to, are
// replaced through GET /publishes/:id, so a long upload resumes instead of starting over.
//
// A large object comes as a multipart target: each part is a byte range of the file, streamed
// from disk on its own (never the whole file in memory), put to its own URL and then reported
// with the ETag storage answered, so the server knows which parts are done. Parts and objects share
// one run of `runTransfers`, which bounds memory and connections.
import {
  type MultipartUploadTarget,
  PreparedPublish,
  type SingleUploadTarget,
  type UploadPartTarget,
  type UploadTarget,
} from "@portifact/contracts";
import { callApi, withRetries } from "./api.ts";
import { CliError } from "./errors.ts";
import { messages } from "./messages.ts";
import type { Ramp } from "./ramp.ts";
import type { Session } from "./session.ts";
import { type Place, runTransfers, TRANSFER_LIMITS, TransferBudget } from "./transfers.ts";

/** URLs this close to expiry are replaced before use. */
export const URL_EXPIRY_MARGIN_MS = 30_000;

export interface UploadJob {
  session: Session;
  /** The one the session's runtime comes from. */
  ramp: Ramp;
  uploadId: string;
  targets: readonly UploadTarget[];
  /** Local file for each SHA-256, and the artifact path shown in messages. */
  sources: ReadonlyMap<string, { source: string; path: string }>;
  /** An object is complete: its one upload, or all of its parts. */
  onUploaded: (target: UploadTarget) => void;
  /** One part of a multipart object reached storage and was reported. */
  onPart?: (target: MultipartUploadTarget, partNumber: number, bytes: number) => void;
}

/** One request to storage: a whole object, or one part of a multipart object. */
interface Unit {
  sha256: string;
  /** What it counts for in `runTransfers`. */
  bytes: number;
  partNumber?: number;
}

export async function uploadAll(job: UploadJob): Promise<void> {
  const book = new UrlBook(job.session, job.uploadId, job.targets);
  const units: Unit[] = job.targets.flatMap((target) =>
    target.method === "MULTIPART"
      ? target.parts.map((part) => ({
          sha256: target.sha256,
          // A part belongs to a large file, however short the last one is: never a small transfer.
          bytes: Math.max(part.size, TRANSFER_LIMITS.smallBytes),
          partNumber: part.partNumber,
        }))
      : [{ sha256: target.sha256, bytes: target.size }],
  );
  // Parts each object still waits for; an object is done when none are left.
  const remaining = new Map(
    job.targets.map((target) => [
      target.sha256,
      target.method === "MULTIPART" ? target.parts.length : 1,
    ]),
  );
  for (const target of job.targets) {
    if (remaining.get(target.sha256) === 0) job.onUploaded(target);
  }
  job.ramp.expected = units.length;
  await runTransfers(
    units,
    (unit) => unit.bytes,
    async (unit, place) => {
      await uploadUnit(job, book, unit, place);
      const left = (remaining.get(unit.sha256) ?? 1) - 1;
      remaining.set(unit.sha256, left);
      const target = job.targets.find((t) => t.sha256 === unit.sha256) as UploadTarget;
      if (left === 0) job.onUploaded(target);
    },
    new TransferBudget(job.ramp),
  );
}

async function uploadUnit(job: UploadJob, book: UrlBook, unit: Unit, place: Place): Promise<void> {
  const { runtime } = job.session;
  const local = job.sources.get(unit.sha256);
  if (!local) throw new CliError("server_error", messages.errors.server(job.session.server.origin));
  let renewed = false;
  for (;;) {
    const request = book.get(unit);
    // The server no longer needs it: stored meanwhile, or the part was already reported.
    if (!request) return;
    if (!renewed && Date.parse(request.expiresAt) - runtime.now() <= URL_EXPIRY_MARGIN_MS) {
      renewed = true;
      await book.renew(request);
      continue;
    }

    let response: Response | undefined;
    try {
      response = await place.request(async ({ signal, headers }) => {
        const answer = await runtime.fetch(request.url, {
          method: request.method,
          headers: { ...request.headers, ...headers },
          body:
            "partNumber" in request
              ? runtime.fileBody(local.source, {
                  start: request.offset,
                  end: request.offset + request.size,
                })
              : runtime.fileBody(local.source),
          duplex: "half",
          redirect: "manual",
          signal,
        } as RequestInit);
        await answer.body?.cancel();
        return answer;
      }, true);
    } catch {
      response = undefined;
    }
    if (response?.ok) {
      if ("partNumber" in request) await reportPart(job, book, unit, request, response, local.path);
      return;
    }

    // Storage answers 403 to an expired signature: get a fresh URL once and try again.
    if (response?.status === 403 && !renewed) {
      place.doubt();
      renewed = true;
      await book.renew(request);
      continue;
    }
    if (await place.retry(response?.status ?? 0)) continue;
    throw new CliError("upload_failed", messages.errors.uploadFailed(local.path));
  }
}

/** Tells the API a part is stored, with its ETag, so the commit can assemble the object. */
async function reportPart(
  job: UploadJob,
  book: UrlBook,
  unit: Unit,
  part: UploadPartTarget,
  response: Response,
  path: string,
): Promise<void> {
  const etag = response.headers.get("etag");
  if (!etag) throw new CliError("upload_failed", messages.errors.uploadFailed(path));
  await withRetries(job.session, () =>
    callApi(job.session, {
      method: "POST",
      // It writes the same row again.
      repeat: true,
      path: `/publishes/${encodeURIComponent(job.uploadId)}/parts`,
      body: { sha256: unit.sha256, partNumber: part.partNumber, etag },
    }),
  );
  const target = book.target(unit.sha256);
  if (target?.method === "MULTIPART") job.onPart?.(target, part.partNumber, part.size);
}

/** The current URL of each pending object and part, renewed for every worker at once. */
class UrlBook {
  private readonly current: Map<string, UploadTarget>;
  private renewing: Promise<void> | undefined;

  constructor(
    private readonly session: Session,
    private readonly uploadId: string,
    targets: readonly UploadTarget[],
  ) {
    this.current = new Map(targets.map((target) => [target.sha256, target]));
  }

  target(sha256: string): UploadTarget | undefined {
    return this.current.get(sha256);
  }

  /** Undefined once the server no longer needs the object or the part. */
  get(unit: Unit): SingleUploadTarget | UploadPartTarget | undefined {
    const target = this.current.get(unit.sha256);
    if (!target) return undefined;
    if (unit.partNumber === undefined) return target.method === "PUT" ? target : undefined;
    if (target.method !== "MULTIPART") return undefined;
    return target.parts.find((part) => part.partNumber === unit.partNumber);
  }

  /** Replaces the URLs, unless another worker already replaced the one the caller used. */
  async renew(used: SingleUploadTarget | UploadPartTarget): Promise<void> {
    if (this.renewing) return this.renewing;
    if (![...this.current.values()].some((target) => target === used || owns(target, used))) {
      return;
    }
    this.renewing = this.fetchFresh().finally(() => {
      this.renewing = undefined;
    });
    return this.renewing;
  }

  private async fetchFresh(): Promise<void> {
    const fresh = await withRetries(this.session, () =>
      callApi(this.session, {
        method: "GET",
        path: `/publishes/${encodeURIComponent(this.uploadId)}`,
        schema: PreparedPublish,
      }),
    );
    const pending = new Map(fresh.uploads.map((target) => [target.sha256, target]));
    for (const sha256 of [...this.current.keys()]) {
      const target = pending.get(sha256);
      if (target) this.current.set(sha256, target);
      else this.current.delete(sha256);
    }
  }
}

function owns(target: UploadTarget, part: SingleUploadTarget | UploadPartTarget): boolean {
  return target.method === "MULTIPART" && target.parts.some((candidate) => candidate === part);
}
