// An owner exempt from artifact data's metered counts: the operator lifts them for one account or
// workspace through the plan's overrides (`overrides.data.perArtifact`), from the admin panel's
// "Lift data limits" action, which runs `set-plan` with the owner's current plan and these values
// merged into its overrides. Only `entitlements` applies them, like any other override.
import type { ArtifactDataLimits } from "./artifact-data.ts";

/**
 * The value an exempt owner gets for each metered count. Finite on purpose: every per-artifact
 * limit must validate in `ArtifactDataLimits` and travel in every command to the documents object,
 * whose counters add charges to the day's total before comparing it; a trillion rows is beyond
 * anything an artifact can reach in a day or a minute, and a total plus any charge stays far below
 * `Number.MAX_SAFE_INTEGER`, so no sum ever loses precision.
 */
export const UNMETERED_DATA_COUNT = 1_000_000_000_000;

/**
 * The metered per-day and per-minute counts the exemption lifts. The platform's safety caps
 * (bytes per artifact, document size, documents per collection, collections, indexed fields,
 * connections, the rights class) stay at the plan's values, and budget protection still applies.
 */
export const UNMETERED_DATA_KEYS = [
  "rowsReadPerDay",
  "rowsWrittenPerDay",
  "cleanupRowsPerDay",
  "exportRowsPerDay",
  "liveMessagesPerDay",
  "writesPerAuthorPerMinute",
  "deletesPerAuthorPerMinute",
  "readsPerCallerPerMinute",
] as const satisfies readonly (keyof ArtifactDataLimits)[];
export type UnmeteredDataKey = (typeof UNMETERED_DATA_KEYS)[number];

/** The exemption as per-artifact overrides (`overrides.data.perArtifact`). */
export const UNMETERED_DATA_LIMITS: Readonly<Pick<ArtifactDataLimits, UnmeteredDataKey>> =
  Object.freeze(
    Object.fromEntries(UNMETERED_DATA_KEYS.map((key) => [key, UNMETERED_DATA_COUNT])) as Pick<
      ArtifactDataLimits,
      UnmeteredDataKey
    >,
  );
