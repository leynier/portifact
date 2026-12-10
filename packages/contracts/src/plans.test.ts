import { describe, expect, it } from "vitest";
import { ErrorCode } from "./core.ts";
import { ACCESS_LOG, ANNOTATION_LIMITS, LIMITS, TRAFFIC_LIMITS } from "./limits.ts";
import {
  AUDIT_RETENTION_BOUNDS,
  AVAILABLE_PLAN_FEATURES,
  DataPlanLimits,
  GRACE_END_REASONS,
  GRACE_LIMITS,
  GRACE_NOTICE_LEAD_MS,
  GRACE_NOTICE_MOMENTS,
  GRACE_START_REASONS,
  GraceLimits,
  GraceNoticeMark,
  GraceNoticeMarks,
  GraceNoticePayload,
  GraceSlot,
  GraceSlots,
  lowestPlanWith,
  MAX_DATE_MS,
  OwnerPlanExport,
  PLAN_FEATURE_LABELS,
  PLAN_FEATURES,
  PLAN_GRACE_DAYS,
  PLAN_GRACE_MAX_SLOTS,
  PLAN_GRACE_MS,
  PLAN_LABELS,
  PLAN_NAMES,
  PLAN_PRICES,
  PLAN_REQUEST_EMAIL,
  PLANS,
  type PlanFeature,
  PlanLimits,
  PlanOverrides,
  PlanView,
  planFeatureAvailable,
  planFeatureStatus,
  planRequestHref,
  planRequiredMessage,
  RETENTION_LIMIT_MAX,
} from "./plans.ts";
import { ERROR_STATUS } from "./publishing.ts";

describe("PLANS", () => {
  it("keeps free on today's constants", () => {
    expect(PLANS.free.limits).toEqual({
      activeArtifacts: LIMITS.activeArtifacts,
      artifactBytes: LIMITS.artifactBytes,
      accountBytes: LIMITS.accountBytes,
      requestsPerMonth: TRAFFIC_LIMITS.requestsPerMonth,
      bytesPerMonth: TRAFFIC_LIMITS.bytesPerMonth,
      annotationMessages: ANNOTATION_LIMITS.messagesPerOwner,
      annotationBytes: ANNOTATION_LIMITS.bytesPerOwner,
      archiveMonths: LIMITS.archiveMonths,
      retainedPreviousVersions: LIMITS.retainedPreviousVersions,
      previousVersionRetentionDays: LIMITS.previousVersionRetentionDays,
      accessLogRetentionDays: ACCESS_LOG.retentionDays,
      customDomains: 0,
      auditRetentionDays: 90,
    });
  });

  it("validates every plan's limits and lists features in PLAN_FEATURES order", () => {
    for (const plan of Object.values(PLANS)) {
      expect(PlanLimits.parse(plan.limits)).toEqual(plan.limits);
      expect([...plan.features]).toEqual(PLAN_FEATURES.filter((f) => plan.features.includes(f)));
    }
    expect(PLANS.pro.perSeat).toEqual([]);
  });

  it("keeps every plan's per-artifact size within the boundaries' file cap", () => {
    for (const plan of Object.values(PLANS)) {
      expect(plan.limits.artifactBytes).toBeLessThanOrEqual(LIMITS.fileBytesCap);
    }
    expect(
      PlanOverrides.safeParse({ limits: { artifactBytes: LIMITS.fileBytesCap } }).success,
    ).toBe(true);
    expect(
      PlanOverrides.safeParse({ limits: { artifactBytes: LIMITS.fileBytesCap + 1 } }).success,
    ).toBe(false);
    expect(PLANS.team.perSeat).toEqual(PLANS.enterprise.perSeat);
  });
});

describe("artifact data in PLANS", () => {
  it("holds limits every documents object accepts, growing from Free to Team", () => {
    for (const plan of PLAN_NAMES) {
      expect(DataPlanLimits.parse(PLANS[plan].data), plan).toEqual(PLANS[plan].data);
    }
    const sizes = PLAN_NAMES.map((plan) => PLANS[plan].data.perArtifact.bytesPerArtifact);
    expect(sizes).toEqual([5_000_000, 25_000_000, 50_000_000, 50_000_000]);
    expect(PLAN_NAMES.map((plan) => PLANS[plan].data.artifacts)).toEqual([1, 10, 50, 50]);
    // The addendum of 2026-12-10 raised growth ten times delivery 8's values.
    expect(PLAN_NAMES.map((plan) => PLANS[plan].data.perArtifact.rowsWrittenPerDay)).toEqual([
      50_000, 15_000, 20_000, 20_000,
    ]);
    // Export keeps delivery 8's values (40 times its growth).
    expect(PLAN_NAMES.map((plan) => PLANS[plan].data.perArtifact.exportRowsPerDay)).toEqual([
      200_000, 60_000, 80_000, 80_000,
    ]);
    for (const plan of PLAN_NAMES) {
      const limits = PLANS[plan].data.perArtifact;
      // Decision 0026's arithmetic: cleanup equals growth.
      expect(limits.cleanupRowsPerDay, plan).toBe(limits.rowsWrittenPerDay);
    }
  });

  it("is not a plan limit: the usage body released CLIs parse stays the same", () => {
    expect(Object.keys(PlanLimits.shape)).not.toContain("data");
    expect(
      PlanView.safeParse({
        name: "free",
        validUntil: null,
        seats: 1,
        limits: PLANS.free.limits,
        features: [],
      }).success,
    ).toBe(true);
  });

  it("accepts data overrides only within what an object can hold", () => {
    expect(PlanOverrides.safeParse({ data: { artifacts: 500 } }).success).toBe(true);
    expect(
      PlanOverrides.safeParse({ data: { perArtifact: { bytesPerArtifact: 1_000_000_000 } } })
        .success,
    ).toBe(true);
    expect(
      PlanOverrides.safeParse({ data: { perArtifact: { bytesPerArtifact: 1e12 } } }).success,
    ).toBe(false);
    expect(PlanOverrides.safeParse({ data: { artifacts: -1 } }).success).toBe(false);
    expect(PlanOverrides.safeParse({ data: { rows: 1 } }).success).toBe(false);
  });
});

describe("PlanOverrides", () => {
  it("accepts partial limits and feature switches", () => {
    expect(
      PlanOverrides.safeParse({ limits: { activeArtifacts: 10 }, features: { sso: false } })
        .success,
    ).toBe(true);
    expect(PlanOverrides.safeParse({}).success).toBe(true);
  });

  it.each([
    { limits: { unknown: 1 } },
    { limits: { activeArtifacts: -1 } },
    { features: { teleport: true } },
    { features: { sso: 1 } },
    { extra: true },
  ])("refuses %j", (value) => {
    expect(PlanOverrides.safeParse(value).success).toBe(false);
  });
});

describe("PlanView", () => {
  it("needs at least one seat and an ISO end or null", () => {
    const view = {
      name: "pro",
      validUntil: null,
      seats: 1,
      limits: PLANS.pro.limits,
      features: [...PLANS.pro.features],
    };
    expect(PlanView.safeParse(view).success).toBe(true);
    expect(PlanView.safeParse({ ...view, seats: 0 }).success).toBe(false);
    expect(PlanView.safeParse({ ...view, validUntil: "soon" }).success).toBe(false);
    expect(PlanView.safeParse({ ...view, name: "gold" }).success).toBe(false);
  });
});

describe("plan_required", () => {
  it("is a documented error code answered with 403", () => {
    expect(ErrorCode.safeParse("plan_required").success).toBe(true);
    expect(ERROR_STATUS.plan_required).toBe(403);
  });

  it("names every plan for people", () => {
    expect(PLAN_LABELS).toEqual({
      free: "Free",
      pro: "Pro",
      team: "Team",
      enterprise: "Enterprise",
    });
  });

  it("keeps enterprise granting every feature, so each one has a lowest plan", () => {
    expect([...PLANS.enterprise.features]).toEqual([...PLAN_FEATURES]);
    expect(Object.keys(PLAN_FEATURE_LABELS).sort()).toEqual([...PLAN_FEATURES].sort());
  });

  it("derives the lowest plan with each feature from PLANS", () => {
    for (const feature of PLAN_FEATURES) {
      const lowest = lowestPlanWith(feature);
      expect(PLANS[lowest].features).toContain(feature);
      for (const cheaper of PLAN_NAMES.slice(0, PLAN_NAMES.indexOf(lowest))) {
        expect(PLANS[cheaper].features).not.toContain(feature);
      }
    }
  });

  it("names the feature in plain words and the plan that includes it", () => {
    expect(Object.fromEntries(PLAN_FEATURES.map((f) => [f, planRequiredMessage(f)]))).toEqual({
      pin: "Pinning artifacts is part of the Pro plan.",
      versionDiff: "Comparing versions is part of the Pro plan.",
      shareLinks: "Sharing with links is part of the Pro plan.",
      commentNotices: "Getting comment notices by email is part of the Pro plan.",
      webhooks: "Sending webhooks is part of the Pro plan.",
      customDomains: "Using a custom domain is part of the Pro plan.",
      analytics: "Seeing artifact analytics is part of the Pro plan.",
      branding: "Branding the Portifact bar is part of the Pro plan.",
      workspaces: "Using workspaces is part of the Team plan.",
      serviceTokens: "Using service tokens is part of the Team plan.",
      reviews: "Requesting reviews is part of the Team plan.",
      integrations: "Connecting integrations is part of the Team plan.",
      contentSearch: "Searching artifact contents is part of the Team plan.",
      audit: "Reading the audit log is part of the Team plan.",
      sso: "Signing in with SSO is part of the Enterprise plan.",
      scim: "Provisioning members with SCIM is part of the Enterprise plan.",
      auditExport: "Exporting the audit log is part of the Enterprise plan.",
      policies: "Setting workspace policies is part of the Enterprise plan.",
      euResidency: "Keeping data in the EU is part of the Enterprise plan.",
    });
  });
});

describe("audit retention overrides", () => {
  const parse = (days: unknown) =>
    PlanOverrides.safeParse({ limits: { auditRetentionDays: days } }).success;

  it("accepts 30 days to seven years and refuses anything outside or fractional", () => {
    expect(AUDIT_RETENTION_BOUNDS).toEqual({ minDays: 30, maxDays: 2557 });
    expect(parse(30)).toBe(true);
    expect(parse(365)).toBe(true);
    expect(parse(2557)).toBe(true);
    expect(parse(29)).toBe(false);
    expect(parse(2558)).toBe(false);
    expect(parse(0)).toBe(false);
    expect(parse(90.5)).toBe(false);
    expect(parse("365")).toBe(false);
  });
});

describe("plan offers", () => {
  it("lists the features available today, in PLAN_FEATURES order", () => {
    expect([...AVAILABLE_PLAN_FEATURES]).toEqual([
      "pin",
      "versionDiff",
      "shareLinks",
      "commentNotices",
      "webhooks",
      "customDomains",
      "analytics",
      "branding",
      "workspaces",
      "serviceTokens",
      "reviews",
      "contentSearch",
      "audit",
      "auditExport",
      "policies",
      "euResidency",
    ]);
    expect([...AVAILABLE_PLAN_FEATURES]).toEqual(
      PLAN_FEATURES.filter((feature) => planFeatureAvailable(feature)),
    );
  });

  it("keeps integrations, single sign-on and SCIM coming soon", () => {
    for (const feature of ["integrations", "sso", "scim"]) {
      expect(planFeatureAvailable(feature as PlanFeature), feature).toBe(false);
    }
  });

  it("splits each plan's features into available and coming soon", () => {
    expect(planFeatureStatus("free")).toEqual({ available: [], comingSoon: [] });
    expect(planFeatureStatus("pro")).toEqual({
      available: [
        "pin",
        "versionDiff",
        "shareLinks",
        "commentNotices",
        "webhooks",
        "customDomains",
        "analytics",
        "branding",
      ],
      comingSoon: [],
    });
    // Custom domains switched on in production on 2026-12-06 (decision 0006).
    expect(planFeatureAvailable("customDomains")).toBe(true);
    expect(planFeatureStatus("team").available).toContain("workspaces");
    // Approval reviews shipped (decision 0013): included in Team, no longer coming soon.
    expect(planFeatureStatus("team").available).toContain("reviews");
    expect(planFeatureStatus("team").comingSoon).not.toContain("reviews");
    for (const plan of PLAN_NAMES) {
      const { available, comingSoon } = planFeatureStatus(plan);
      expect([...available, ...comingSoon].sort()).toEqual([...PLANS[plan].features].sort());
    }
  });

  it("prices each plan in US dollars, Team per seat and Enterprise by contract", () => {
    expect(PLAN_PRICES).toEqual({
      free: { usdPerMonth: 0, perSeat: false },
      pro: { usdPerMonth: 2, perSeat: false },
      team: { usdPerMonth: 5, perSeat: true },
      enterprise: { usdPerMonth: null, perSeat: false },
    });
    expect(Object.keys(PLAN_PRICES)).toEqual([...PLAN_NAMES]);
  });

  it("requests a plan by email with a subject naming it", () => {
    expect(planRequestHref("pro")).toBe(
      "mailto:hello@portifact.com?subject=Portifact%20Pro%20plan%20request",
    );
    expect(planRequestHref("enterprise")).toContain("Enterprise");
    expect(PLAN_REQUEST_EMAIL).toBe("hello@portifact.com");
  });
});

describe("plan grace", () => {
  const slot = {
    plan: "pro",
    reason: "lowered",
    from: 1,
    until: 2,
    limits: {
      archiveMonths: 12,
      retainedPreviousVersions: 50,
      previousVersionRetentionDays: 90,
      accessLogRetentionDays: 365,
      auditRetentionDays: 90,
    },
    features: ["pin"],
  };

  it("lasts 60 days and holds only the limits that decide what is kept", () => {
    expect(PLAN_GRACE_DAYS).toBe(60);
    expect([...GRACE_LIMITS].sort()).toEqual(Object.keys(GraceLimits.shape).sort());
    for (const key of GRACE_LIMITS) expect(PlanLimits.shape[key]).toBeDefined();
    expect(GRACE_LIMITS).not.toContain("activeArtifacts");
    expect(GRACE_LIMITS).not.toContain("accountBytes");
  });

  it("validates a stored hold strictly, and at most the slot limit of them", () => {
    expect(GraceSlot.parse(slot)).toEqual(slot);
    expect(GraceSlot.safeParse({ ...slot, expiry: 5 }).success).toBe(true);
    expect(GraceSlot.safeParse({ ...slot, reason: "renewed" }).success).toBe(false);
    expect(GraceSlot.safeParse({ ...slot, extra: 1 }).success).toBe(false);
    expect(
      GraceSlot.safeParse({ ...slot, limits: { ...slot.limits, activeArtifacts: 1 } }).success,
    ).toBe(false);
    expect(GraceSlots.safeParse(Array(PLAN_GRACE_MAX_SLOTS).fill(slot)).success).toBe(true);
    expect(GraceSlots.safeParse(Array(PLAN_GRACE_MAX_SLOTS + 1).fill(slot)).success).toBe(false);
    expect(GRACE_START_REASONS).toEqual(["lowered", "removed", "expired", "unreadable"]);
    expect(GRACE_END_REASONS).toEqual(["renewed", "operator", "expired", "folded"]);
  });

  it("bounds a slot: valid dates, at most the grace length, limits within the maximum", () => {
    const now = 1_800_000_000_000;
    const bounded = { ...slot, from: now, until: now + PLAN_GRACE_MS };
    expect(GraceSlot.safeParse(bounded).success).toBe(true);
    expect(GraceSlot.safeParse({ ...bounded, until: now + PLAN_GRACE_MS + 1 }).success).toBe(false);
    expect(GraceSlot.safeParse({ ...bounded, until: now - 1 }).success).toBe(false);
    expect(GraceSlot.safeParse({ ...bounded, from: 9e15, until: 9e15 }).success).toBe(false);
    expect(MAX_DATE_MS).toBe(8.64e15);
    for (const key of Object.keys(RETENTION_LIMIT_MAX) as (keyof typeof RETENTION_LIMIT_MAX)[]) {
      const at = { ...bounded, limits: { ...slot.limits, [key]: RETENTION_LIMIT_MAX[key] } };
      expect(GraceSlot.safeParse(at).success).toBe(true);
      const over = { ...bounded, limits: { ...slot.limits, [key]: RETENTION_LIMIT_MAX[key] + 1 } };
      expect(GraceSlot.safeParse(over).success).toBe(false);
      // Overrides are held to the same bounds, so a hold of a valid plan always fits.
      expect(
        PlanOverrides.safeParse({ limits: { [key]: RETENTION_LIMIT_MAX[key] + 1 } }).success,
      ).toBe(false);
      for (const plan of PLAN_NAMES) {
        expect(PLANS[plan].limits[key]).toBeLessThanOrEqual(RETENTION_LIMIT_MAX[key]);
      }
    }
    expect(GraceSlot.safeParse({ ...bounded, folded: 3 }).success).toBe(true);
    expect(GraceSlot.safeParse({ ...bounded, folded: 1 }).success).toBe(false);
  });

  it("marks a hold's grace emails by its dates, at most one per live hold", () => {
    const mark = { from: 1, until: 2, moment: "two_weeks" };
    expect(GRACE_NOTICE_MOMENTS).toEqual(["start", "two_weeks", "three_days"]);
    expect(GRACE_NOTICE_LEAD_MS).toEqual({
      two_weeks: 14 * 86_400_000,
      three_days: 3 * 86_400_000,
    });
    expect(GraceNoticeMark.parse(mark)).toEqual(mark);
    expect(GraceNoticeMark.parse({ ...mark, claim: "c1" })).toEqual({ ...mark, claim: "c1" });
    expect(GraceNoticeMark.safeParse({ ...mark, claim: "" }).success).toBe(false);
    expect(GraceNoticePayload.parse({ ...mark, claim: "c1" })).toEqual({ ...mark, claim: "c1" });
    // A job always carries the token of the scan that wrote it.
    expect(GraceNoticePayload.safeParse(mark).success).toBe(false);
    expect(GraceNoticeMark.safeParse({ ...mark, moment: "later" }).success).toBe(false);
    expect(GraceNoticeMark.safeParse({ ...mark, extra: 1 }).success).toBe(false);
    expect(GraceNoticeMark.safeParse({ ...mark, from: -1 }).success).toBe(false);
    expect(GraceNoticeMark.safeParse({ ...mark, until: MAX_DATE_MS + 1 }).success).toBe(false);
    expect(GraceNoticeMarks.safeParse(Array(PLAN_GRACE_MAX_SLOTS).fill(mark)).success).toBe(true);
    expect(GraceNoticeMarks.safeParse(Array(PLAN_GRACE_MAX_SLOTS + 1).fill(mark)).success).toBe(
      false,
    );
    const exported = {
      ownerId: "u1",
      plan: "pro",
      seats: 1,
      validUntil: null,
      overrides: null,
      grantedBy: "op",
      note: null,
    };
    expect(OwnerPlanExport.safeParse(exported).success).toBe(true);
    expect(OwnerPlanExport.parse({ ...exported, graceNotices: [mark] }).graceNotices).toEqual([
      mark,
    ]);
    expect(
      OwnerPlanExport.safeParse({ ...exported, graceNotices: [{ ...mark, moment: "x" }] }).success,
    ).toBe(false);
  });

  it("is part of the plan view and the export, and optional for older servers and files", () => {
    const view = {
      name: "free",
      validUntil: null,
      seats: 1,
      limits: PLANS.free.limits,
      features: [],
    };
    expect(PlanView.safeParse(view).success).toBe(true);
    const grace = {
      until: "2027-01-01T00:00:00.000Z",
      plan: "pro",
      limits: slot.limits,
      features: ["pin"],
    };
    expect(PlanView.parse({ ...view, grace }).grace).toEqual(grace);
    expect(PlanView.safeParse({ ...view, grace: { ...grace, until: "soon" } }).success).toBe(false);
    const exported = {
      ownerId: "u_a",
      plan: "free",
      seats: 1,
      validUntil: null,
      overrides: null,
      grantedBy: "operator",
      note: null,
    };
    expect(OwnerPlanExport.safeParse(exported).success).toBe(true);
    expect(OwnerPlanExport.parse({ ...exported, grace: [slot] }).grace).toEqual([slot]);
    expect(OwnerPlanExport.safeParse({ ...exported, grace: [{ plan: "pro" }] }).success).toBe(
      false,
    );
  });
});
