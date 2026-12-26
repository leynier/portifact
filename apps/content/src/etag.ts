// `If-None-Match` on a published file. The Worker sends a strong ETag, but the edge weakens it
// (`W/"…"`) when it compresses the response, and that is what the browser sends back.

/** A whole `If-None-Match` list (RFC 9110, sections 5.6.1.2, 8.8.3): empty elements are allowed. */
const ENTITY_TAGS = /^[ \t,]*(?:(?:W\/)?"[!#-~\u0080-\uffff]*"[ \t]*(?:,[ \t,]*|$))*$/;

/**
 * Whether `If-None-Match` names the current file, by the weak comparison RFC 9110 asks of it
 * (section 13.1.2): `*` or any listed tag, `W/` or not. A malformed header matches nothing, so
 * the file is sent. `etag` is the file's quoted strong tag.
 */
export function matchesIfNoneMatch(header: string | null, etag: string): boolean {
  if (header === null) return false;
  if (header === "*") return true;
  return ENTITY_TAGS.test(header) && header.match(/"[^"]*"/g)?.includes(etag) === true;
}
