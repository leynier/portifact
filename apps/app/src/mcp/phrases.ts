// Sentences the tools' text answers share, so every tool says the same thing about who can open
// an artifact and when it expires. Agents that read only the text get the facts the structured
// content holds, never a raw `null`.
import type { AccessMode, CommittedPublish } from "@portifact/contracts";

const ACCESS: Record<AccessMode, string> = {
  public: "public: anyone with the link can open it",
  authenticated: "authenticated: anyone signed in to Portifact can open it",
  restricted: "private: only its owner and the readers or groups listed on it can open it",
  workspace: "workspace: every member of its workspace can open it",
  domain:
    "domain: its workspace's members and people signed in with an address at the workspace's verified email domains can open it",
};

/** Who can open an artifact in this access mode, as "<mode>: <who>". */
export function accessPhrase(mode: AccessMode): string {
  return ACCESS[mode];
}

/**
 * When an artifact expires, as a sentence with its own leading space: pinned with no expiry, a
 * date, or nothing for an artifact that is not active (archived, suspended or being purged).
 */
export function expirySentence(view: {
  expiresAt: string | null;
  pinned?: boolean;
  state?: string;
}): string {
  if (view.state !== undefined && view.state !== "active") return "";
  if (view.expiresAt !== null) return ` It expires ${view.expiresAt}.`;
  // A publish answer has no pinned field: an active artifact without an expiry is pinned.
  return view.pinned === false ? "" : " It is pinned, with no expiry.";
}

/** The text answer of a publish (publish_document, commit_upload). */
export function publishSentence(body: CommittedPublish): string {
  // A replayed answer stored before these fields existed: say so instead of guessing.
  if (body.accessMode === undefined || body.created === undefined) {
    return `Published version ${body.versionNumber} of ${body.artifactId} at ${body.url}.${expirySentence(body)} Call get_artifact to confirm who can open it before telling the user.`;
  }
  const head = body.created
    ? `Created artifact ${body.artifactId} at ${body.url} (${accessPhrase(body.accessMode)}).`
    : `Published version ${body.versionNumber} of ${body.artifactId} at ${body.url}; access unchanged (${accessPhrase(body.accessMode)}).`;
  return `${head}${expirySentence(body)} Tell the user who can open it; change access only if they ask.`;
}

/**
 * The last sentence of a paged answer, with its own leading space: which tool to call with which
 * parameter for the next page, and the filters to keep; nothing on the last page.
 */
export function moreSentence(
  tool: string,
  param: string,
  value: string | number | null | undefined,
  keep?: string,
): string {
  if (value === null || value === undefined || value === "") return "";
  const shown = typeof value === "number" ? String(value) : `"${value}"`;
  return ` More: call ${tool} with ${param} ${shown}${keep ? ` and ${keep}` : ""}.`;
}
