// The `/api/v1` response shapes, built from service results. MCP returns exactly what the API
// returns for the same operation; the parity tests in test/mcp-parity.test.ts hold both to it.
import {
  type ApprovalSummary,
  ArtifactListItem,
  ArtifactSummary,
  CommittedPublish,
  FeedbackPage,
  LifecycleResult,
  type OwnerView,
  type SuspensionStatement,
  UNTRUSTED_ANNOTATIONS_NOTICE,
} from "@portifact/contracts";
import type {
  ArtifactRow,
  CommittedPublish as CommittedVersion,
  FeedbackResult,
  LifecycleOutcome,
  ListedArtifact,
} from "@portifact/services";
import { customDomainsServing } from "@portifact/services";
import type { Env } from "../env.ts";

/** An artifact's summary, with where it lives (`ownerView` in the services). */
export function artifactSummary(
  env: Env,
  row: ArtifactRow & { review?: ApprovalSummary; statement?: SuspensionStatement | null },
  owner: OwnerView,
): ArtifactSummary {
  return ArtifactSummary.parse({
    id: row.id,
    name: row.name,
    type: row.type,
    state: row.state,
    accessMode: row.accessMode,
    annotations: row.annotations,
    currentVersionId: row.currentVersionId,
    url: artifactUrl(env, row),
    owner,
    expiresAt: isoOrNull(row.expiresAt),
    archivedAt: isoOrNull(row.archivedAt),
    purgeAt: isoOrNull(row.purgeAt),
    pinned: row.pinned,
    key: row.externalKey,
    ...(row.state === "suspended" && row.suspensionReason
      ? {
          suspension: {
            reason: row.suspensionReason,
            // Only the single artifact's view reads the statement of reasons (`getArtifact`).
            ...(row.statement !== undefined ? { statement: row.statement } : {}),
          },
        }
      : {}),
    ...(servedHost(env, row) ? { customHost: servedHost(env, row) } : {}),
    // Built once here for the API and MCP (decision 0013): status and counts, never names.
    ...(row.review ? { review: row.review } : {}),
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  });
}

/** An artifact of the list, with its activity; `GET /api/v1/artifacts` and `list_artifacts`. */
export function artifactListItem(
  env: Env,
  row: ListedArtifact,
  owner: OwnerView,
): ArtifactListItem {
  const { activity } = row;
  return ArtifactListItem.parse({
    ...artifactSummary(env, row, owner),
    activity: {
      versions: activity.versions,
      currentBytes: activity.currentBytes,
      openThreads: activity.openThreads,
      lastAnnotationAt: isoOrNull(activity.lastAnnotationAt),
    },
  });
}

/** A page of a space's open feedback; `GET /api/v1/feedback` and `list_open_feedback`. */
export function feedbackPage(env: Env, value: FeedbackResult, owner: OwnerView): FeedbackPage {
  return FeedbackPage.parse({
    notice: UNTRUSTED_ANNOTATIONS_NOTICE,
    owner,
    role: value.role,
    items: value.items.map(({ artifact, thread, counts }) => ({
      artifact: {
        id: artifact.id,
        name: artifact.name,
        type: artifact.type,
        url: artifactUrl(env, artifact),
      },
      thread,
      counts,
    })),
    nextCursor: value.nextCursor,
  });
}

export function committedPublish(env: Env, value: CommittedVersion): CommittedPublish {
  return CommittedPublish.parse({
    artifactId: value.artifactId,
    versionId: value.versionId,
    versionNumber: value.versionNumber,
    url: contentUrl(env, value.artifactId),
    expiresAt: isoOrNull(value.expiresAt),
    accessMode: value.accessMode,
    created: value.created,
  });
}

export function lifecycleResult(value: LifecycleOutcome): LifecycleResult {
  return LifecycleResult.parse({
    state: value.state,
    expiresAt: isoOrNull(value.expiresAt),
    purgeAt: isoOrNull(value.purgeAt),
    pinned: value.pinned,
  });
}

/** The custom host the artifact is served on: none while this deployment does not serve them. */
function servedHost(env: Env, row: { customHost: string | null }): string | null {
  return customDomainsServing(env) ? row.customHost : null;
}

/** The address people should use: the active custom host, otherwise the `.dev` origin. */
function artifactUrl(env: Env, row: { id: string; customHost: string | null }): string {
  const host = servedHost(env, row);
  return host ? `https://${host}/` : contentUrl(env, row.id);
}

function contentUrl(env: Env, artifactId: string): string {
  return `https://${artifactId}.${env.CONTENT_DOMAIN}/`;
}

function iso(ms: number): string {
  return new Date(ms).toISOString();
}

function isoOrNull(ms: number | null): string | null {
  return ms === null ? null : iso(ms);
}
