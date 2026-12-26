// `Range` and `If-Range` on a published file (RFC 9110, sections 13.1.5 and 14.2). The Worker
// decides them from the size and tag it already has and asks R2 for explicit bytes: R2 ignores
// `If-Range`, throws for a range outside the object and reports a range for whole reads too.

/** The bytes to send of a file: a part of it, the whole file, or none because no byte matches. */
export type RangeDecision = { offset: number; length: number } | "whole" | "unsatisfiable";

const ONE_RANGE = /^bytes=[ \t]*(?:(\d+)-(\d*)|-(\d+))[ \t]*$/i;

/**
 * What a `GET` asks of a file of `size` bytes whose quoted strong tag is `etag`. Several ranges,
 * other units and malformed headers are ignored, as the RFC allows, so the whole file is sent.
 */
export function requestedRange(headers: Headers, etag: string, size: number): RangeDecision {
  const range = ONE_RANGE.exec(headers.get("Range") ?? "");
  // No part of an empty file can be named in `Content-Range`, so a range on one is ignored.
  if (range === null || size === 0) return "whole";
  // Only the exact strong tag proves the client holds bytes of this file. A weak tag (the edge
  // weakens what it compresses) never does, nor a date: responses carry no `Last-Modified`.
  const condition = headers.get("If-Range");
  if (condition !== null && condition !== etag) return "whole";

  const [, first, last, suffix] = range;
  if (suffix !== undefined) {
    const length = Math.min(Number(suffix), size);
    return length === 0 ? "unsatisfiable" : { offset: size - length, length };
  }
  const offset = Number(first);
  const end = last ? Number(last) : Number.POSITIVE_INFINITY;
  if (end < offset) return "whole";
  if (offset >= size) return "unsatisfiable";
  return { offset, length: Math.min(end, size - 1) - offset + 1 };
}
