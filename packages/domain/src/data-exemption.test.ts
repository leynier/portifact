import {
  ArtifactDataLimits,
  PLAN_NAMES,
  PLANS,
  PlanOverrides,
  UNMETERED_DATA_COUNT,
  UNMETERED_DATA_KEYS,
  UNMETERED_DATA_LIMITS,
} from "@portifact/contracts";
import { describe, expect, it } from "vitest";
import {
  dataLimitsUnmetered,
  overridesLiftDataLimits,
  withDataLimitsLifted,
} from "./data-exemption.ts";
import { entitlements } from "./plans.ts";

const NOW = Date.parse("2026-12-09T12:00:00Z");
const CAPS = [
  "bytesPerArtifact",
  "documentBytes",
  "documentsPerCollection",
  "collections",
  "indexedFields",
  "rightsRowsPerDay",
  "connectionsPerArtifact",
  "connectionsPerAuthor",
  "connectsPerAuthorPerMinute",
] as const;

describe("the data limits exemption", () => {
  it("lifts exactly the metered counts, each the same finite value", () => {
    expect(Object.keys(UNMETERED_DATA_LIMITS).sort()).toEqual([...UNMETERED_DATA_KEYS].sort());
    for (const key of UNMETERED_DATA_KEYS)
      expect(UNMETERED_DATA_LIMITS[key]).toBe(UNMETERED_DATA_COUNT);
    expect(Number.isSafeInteger(UNMETERED_DATA_COUNT * 1000)).toBe(true);
    // Every key the exemption leaves out is a safety cap the plan keeps.
    const all = Object.keys(ArtifactDataLimits.shape);
    expect(
      all.filter((key) => !(UNMETERED_DATA_KEYS as readonly string[]).includes(key)).sort(),
    ).toEqual([...CAPS].sort());
  });

  it("validates as plan overrides and as per-artifact limits", () => {
    const overrides = withDataLimitsLifted(null, true);
    expect(PlanOverrides.safeParse(overrides).success).toBe(true);
    for (const plan of PLAN_NAMES) {
      const limits = { ...PLANS[plan].data.perArtifact, ...UNMETERED_DATA_LIMITS };
      expect(ArtifactDataLimits.safeParse(limits).success, plan).toBe(true);
    }
  });

  it("gives an exempt owner unmetered counts and keeps the plan's caps", () => {
    for (const plan of PLAN_NAMES) {
      const record = {
        plan,
        seats: 3,
        validUntil: null,
        overrides: withDataLimitsLifted(null, true),
      };
      const exempt = entitlements(record, NOW).data;
      const metered = entitlements({ ...record, overrides: null }, NOW).data;
      expect(dataLimitsUnmetered(exempt.perArtifact), plan).toBe(true);
      expect(dataLimitsUnmetered(metered.perArtifact), plan).toBe(false);
      for (const key of UNMETERED_DATA_KEYS) {
        expect(exempt.perArtifact[key], `${plan} ${key}`).toBe(UNMETERED_DATA_COUNT);
      }
      for (const key of CAPS) {
        expect(exempt.perArtifact[key], `${plan} ${key}`).toBe(PLANS[plan].data.perArtifact[key]);
      }
      expect(exempt.artifacts).toBe(PLANS[plan].data.artifacts);
    }
  });

  it("is lost with the plan when the plan ends", () => {
    const record = {
      plan: "team" as const,
      seats: 1,
      validUntil: NOW - 1,
      overrides: withDataLimitsLifted(null, true),
    };
    expect(dataLimitsUnmetered(entitlements(record, NOW).data.perArtifact)).toBe(false);
  });

  it("adds and removes only its own keys", () => {
    const before: PlanOverrides = {
      limits: { activeArtifacts: 500 },
      features: { webhooks: true },
      data: { artifacts: 20, perArtifact: { collections: 5, rowsReadPerDay: 7 } },
    };
    const lifted = withDataLimitsLifted(before, true);
    expect(lifted).toEqual({
      limits: { activeArtifacts: 500 },
      features: { webhooks: true },
      data: { artifacts: 20, perArtifact: { collections: 5, ...UNMETERED_DATA_LIMITS } },
    });
    expect(overridesLiftDataLimits(lifted)).toBe(true);
    expect(before.data?.perArtifact).toEqual({ collections: 5, rowsReadPerDay: 7 });
    const restored = withDataLimitsLifted(lifted, false);
    expect(restored).toEqual({
      limits: { activeArtifacts: 500 },
      features: { webhooks: true },
      data: { artifacts: 20, perArtifact: { collections: 5 } },
    });
    expect(overridesLiftDataLimits(restored)).toBe(false);
  });

  it("drops what becomes empty, down to no overrides at all", () => {
    expect(withDataLimitsLifted(withDataLimitsLifted(null, true), false)).toBeNull();
    expect(withDataLimitsLifted({ data: { artifacts: 3, perArtifact: {} } }, false)).toEqual({
      data: { artifacts: 3 },
    });
    expect(withDataLimitsLifted({ features: { pin: true } }, false)).toEqual({
      features: { pin: true },
    });
    expect(withDataLimitsLifted(null, false)).toBeNull();
  });

  it("reads stored overrides that lack any metered key, or are invalid, as not exempt", () => {
    expect(overridesLiftDataLimits(null)).toBe(false);
    expect(overridesLiftDataLimits("nonsense")).toBe(false);
    expect(
      overridesLiftDataLimits({ data: { perArtifact: { rowsReadPerDay: UNMETERED_DATA_COUNT } } }),
    ).toBe(false);
    const perArtifact = { ...UNMETERED_DATA_LIMITS, readsPerCallerPerMinute: 300 };
    expect(overridesLiftDataLimits({ data: { perArtifact } })).toBe(false);
    expect(dataLimitsUnmetered({ ...PLANS.pro.data.perArtifact, ...perArtifact })).toBe(false);
  });
});
