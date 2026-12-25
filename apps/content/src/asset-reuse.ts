// Which files a browser may use again for a minute without asking (docs/security.md, "Reusing a
// public page's files"). Everything else is `no-cache`: asked for again on every view.

/**
 * The whole permission: this browser alone, for a minute from the last answer, 200 or 304. Every
 * answer reads the artifact's state first, so the last one a page can hold is the last before a
 * suspension. Never add `stale-while-revalidate` or `immutable`: both let a browser go past it.
 */
export const ASSET_REUSE = "private, max-age=60";

/** What a page loads to draw itself; never a document, a frame, a download or a `fetch`. */
const PAGE_PARTS = new Set(["script", "style", "font", "image"]);

/**
 * The part of a name bundlers fill with a hash of the content: `index-BxYz12_a.js`,
 * `main.a1b2c3d4.min.css`. Vite, Rollup, esbuild, Parcel and Bun write eight characters after a
 * name; longer ones are hexadecimal and may be the whole name.
 */
const SHORT = /[^/][-._]([A-Za-z0-9_-]{8})(?:\.(?:min|chunk|module|bundle))?\.[a-z0-9]+$/;
const LONG = /(?:^|[-._/])([0-9a-f]{9,64})(?:\.(?:min|chunk|module|bundle))?\.[a-z0-9]+$/;

/**
 * Whether a file's name carries a content hash, so that other bytes come with another name. It
 * is a guess from the name alone, strict on purpose: a hash it misses is only asked for again,
 * as every file is, while a name someone typed could be reused for a minute after it changed.
 * So digits, small letters and capitals must alternate more than in words, numbers, dates and
 * sizes: `section2`, `iPhone13`, `2026nov5` and `1024x768` are refused.
 */
export function hasContentHash(path: string): boolean {
  const token = LONG.exec(path)?.[1] ?? SHORT.exec(path)?.[1];
  if (token === undefined || !/\d/.test(token)) return false;
  const [lower, upper] = [/[a-z]/.test(token), /[A-Z]/.test(token)];
  if (/[-_]/.test(token) && !(lower && upper)) return false;
  const runs = token.match(/\d+|[a-z]+|[A-Z]+|[-_]+/g)?.length ?? 0;
  // Names people type mix cases (`iPhone13`) but are seldom capitals and digits alone.
  if (lower && upper) return runs >= 5;
  return runs >= (lower ? 4 : 3);
}

/**
 * Whether the artifact's own page is loading a hashed file that is not itself a page. The caller
 * has already checked that the artifact is public and the request is not a review session's.
 */
export function reusableAsset(request: Request, path: string): boolean {
  return (
    request.method === "GET" &&
    request.headers.get("Sec-Fetch-Site") === "same-origin" &&
    PAGE_PARTS.has(request.headers.get("Sec-Fetch-Dest") ?? "") &&
    !request.headers.has("Range") &&
    hasContentHash(path)
  );
}
