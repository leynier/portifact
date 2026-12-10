// Whether an owner is exempt from artifact data's metered counts, and the overrides that add or
// remove the exemption (contracts' `UNMETERED_DATA_LIMITS`). Pure: the admin panel builds the
// `set-plan` command's `--overrides` with `withDataLimitsLifted`, and `entitlements` applies it as
// it applies every override.
import {
  type ArtifactDataLimits,
  PlanOverrides,
  UNMETERED_DATA_COUNT,
  UNMETERED_DATA_KEYS,
  UNMETERED_DATA_LIMITS,
} from "@portifact/contracts";

/** Whether per-artifact limits lift every metered count (an entitlements' `data.perArtifact`). */
export function dataLimitsUnmetered(limits: ArtifactDataLimits): boolean {
  return UNMETERED_DATA_KEYS.every((key) => limits[key] >= UNMETERED_DATA_COUNT);
}

/** Whether stored overrides (any value, as `owner_plans.overrides` holds it) carry the exemption. */
export function overridesLiftDataLimits(overrides: unknown): boolean {
  const parsed = PlanOverrides.safeParse(overrides);
  if (!parsed.success) return false;
  const perArtifact = parsed.data.data?.perArtifact ?? {};
  return UNMETERED_DATA_KEYS.every((key) => (perArtifact[key] ?? 0) >= UNMETERED_DATA_COUNT);
}

/**
 * The overrides with the exemption added (`lifted`) or removed, every other key kept as it was.
 * Removing takes out only the metered counts, so the owner gets the plan's values back; an empty
 * `perArtifact` or `data` is dropped, and nothing left gives null (no overrides).
 */
export function withDataLimitsLifted(
  overrides: PlanOverrides | null,
  lifted: boolean,
): PlanOverrides | null {
  const data: NonNullable<PlanOverrides["data"]> = { ...overrides?.data };
  const perArtifact: NonNullable<NonNullable<PlanOverrides["data"]>["perArtifact"]> = {
    ...data.perArtifact,
  };
  for (const key of UNMETERED_DATA_KEYS) {
    if (lifted) perArtifact[key] = UNMETERED_DATA_LIMITS[key];
    else delete perArtifact[key];
  }
  if (Object.keys(perArtifact).length > 0) data.perArtifact = perArtifact;
  else delete data.perArtifact;
  const next: PlanOverrides = { ...overrides };
  if (Object.keys(data).length > 0) next.data = data;
  else delete next.data;
  return Object.keys(next).length > 0 ? next : null;
}
