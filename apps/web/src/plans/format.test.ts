import { compileMessage } from "@lingui/message-utils/compileMessage";
import { LOCALE_CODES } from "@portifact/contracts/locales";
import {
  lowestPlanWith,
  PLAN_FEATURE_LABELS,
  PLAN_FEATURES,
  PLAN_LABELS,
  PLAN_NAMES,
  PLANS,
  planFeatureAvailable,
} from "@portifact/contracts/plans";
import { describe, expect, it } from "vitest";
import {
  fill,
  formatPlanBytes,
  formatPlanData,
  formatPlanDays,
  formatPlanLimit,
  formatPlanPrice,
  PLAN_LIMIT_ROWS,
  planAddedFeatures,
  planComparison,
  planRequest,
  planSummary,
  previousPlan,
} from "./format.ts";
import { PLAN_TEXT } from "./i18n/catalogs.ts";
import { planTextEn } from "./i18n/en.ts";

const en = planTextEn;

describe("fill", () => {
  it("replaces known arguments and keeps unknown ones", () => {
    expect(fill("{a} and {b}", { a: "x" })).toBe("x and {b}");
  });
});

describe("formatPlanBytes", () => {
  it("uses decimal units up to terabytes", () => {
    expect(formatPlanBytes(250_000_000, "en")).toBe("250 MB");
    expect(formatPlanBytes(2_500_000_000, "en")).toBe("2.5 GB");
    expect(formatPlanBytes(1_000_000_000_000, "en")).toBe("1 TB");
    expect(formatPlanBytes(1_500, "en")).toBe("1.5 kB");
    expect(formatPlanBytes(12, "en")).toBe("12 bytes");
  });

  it("formats with the page's language", () => {
    // Some languages put a no-break space before the unit.
    const plain = (value: string) => value.replace(/\s/g, " ");
    expect(plain(formatPlanBytes(2_500_000_000, "es"))).toBe("2,5 GB");
    expect(plain(formatPlanBytes(2_500_000_000, "de"))).toBe("2,5 GB");
  });
});

describe("formatPlanDays", () => {
  it("shows whole years as years and the rest as days", () => {
    expect(formatPlanDays(365, "en")).toBe("1 year");
    expect(formatPlanDays(730, "en")).toBe("2 years");
    expect(formatPlanDays(30, "en")).toBe("30 days");
    expect(formatPlanDays(0, "en")).toBe("0 days");
    expect(formatPlanDays(30, "es")).toBe("30 días");
  });
});

describe("formatPlanLimit", () => {
  it("formats each kind of limit", () => {
    const { limits } = PLANS.pro;
    expect(formatPlanLimit("activeArtifacts", limits, [], "en", en)).toBe("500");
    expect(formatPlanLimit("requestsPerMonth", limits, [], "en", en)).toBe("2,000,000");
    expect(formatPlanLimit("bytesPerMonth", limits, [], "en", en)).toBe("250 GB");
    expect(formatPlanLimit("archiveMonths", limits, [], "en", en)).toBe("12 months");
    expect(formatPlanLimit("previousVersions", limits, [], "en", en)).toBe("50 for 90 days");
    expect(formatPlanLimit("accessLogRetentionDays", limits, [], "en", en)).toBe("1 year");
    expect(formatPlanLimit("annotationMessages", limits, [], "en", en)).toBe("25,000");
  });

  it("marks per-seat limits as per seat", () => {
    const { limits, perSeat } = PLANS.team;
    expect(formatPlanLimit("accountBytes", limits, perSeat, "en", en)).toBe("30 GB per seat");
    expect(formatPlanLimit("requestsPerMonth", limits, perSeat, "en", en)).toBe(
      "3,000,000 per seat",
    );
    expect(formatPlanLimit("annotationMessages", limits, perSeat, "en", en)).toBe(
      "25,000 per seat",
    );
    expect(formatPlanLimit("activeArtifacts", limits, perSeat, "en", en)).toBe("2,000");
    expect(formatPlanLimit("bytesPerMonth", limits, perSeat, "en", en)).toBe("1 TB");
  });
});

describe("formatPlanPrice", () => {
  it("prices in US dollars with the page's language", () => {
    expect(formatPlanPrice("free", "en", en)).toEqual({ amount: "$0", unit: "per month" });
    expect(formatPlanPrice("pro", "en", en)).toEqual({ amount: "$2", unit: "per month" });
    expect(formatPlanPrice("team", "en", en)).toEqual({
      amount: "$5",
      unit: "per seat per month",
    });
    expect(formatPlanPrice("enterprise", "en", en)).toEqual({ amount: "Contact us", unit: "" });
    for (const locale of LOCALE_CODES) {
      const { amount } = formatPlanPrice("pro", locale, PLAN_TEXT[locale]);
      expect(amount, locale).toMatch(/2/);
      expect(amount, locale).toMatch(/\$|US/);
    }
  });
});

describe("previousPlan and planAddedFeatures", () => {
  it("build each plan on the one before it", () => {
    expect(PLAN_NAMES.map(previousPlan)).toEqual([null, "free", "pro", "team"]);
  });

  it("hold every feature of the previous plan, so 'everything in' is true", () => {
    for (const plan of PLAN_NAMES) {
      const base = previousPlan(plan);
      if (base === null) continue;
      for (const feature of PLANS[base].features) {
        expect(PLANS[plan].features, `${plan} has ${feature} of ${base}`).toContain(feature);
      }
    }
  });

  it("list every feature exactly once, under the lowest plan that has it", () => {
    const listed = PLAN_NAMES.flatMap((plan) =>
      planAddedFeatures(plan).map((feature) => ({ plan, feature })),
    );
    expect(listed.map((entry) => entry.feature).sort()).toEqual([...PLAN_FEATURES].sort());
    for (const { plan, feature } of listed) {
      expect(lowestPlanWith(feature), feature).toBe(plan);
      const base = previousPlan(plan);
      expect(base === null ? [] : PLANS[base].features, feature).not.toContain(feature);
    }
  });

  it("give each plan what it adds over the previous one", () => {
    for (const plan of PLAN_NAMES) {
      const base = previousPlan(plan);
      const before = base === null ? [] : PLANS[base].features;
      expect(planAddedFeatures(plan), plan).toEqual(
        PLANS[plan].features.filter((feature) => !before.includes(feature)),
      );
    }
    expect(planAddedFeatures("free")).toEqual([]);
  });
});

describe("planSummary", () => {
  it("lists what a plan adds: the features that work today, the rest as coming soon", () => {
    const pro = planSummary("pro", "en", en);
    expect(pro.name).toBe("Pro");
    expect(pro.includedLabel).toBe("Everything in Free, plus:");
    expect(pro.included).toEqual([
      PLAN_FEATURE_LABELS.pin,
      PLAN_FEATURE_LABELS.versionDiff,
      PLAN_FEATURE_LABELS.shareLinks,
      PLAN_FEATURE_LABELS.commentNotices,
      PLAN_FEATURE_LABELS.webhooks,
      PLAN_FEATURE_LABELS.customDomains,
      PLAN_FEATURE_LABELS.analytics,
      PLAN_FEATURE_LABELS.branding,
    ]);
    // Custom domains switched on in production on 2026-12-06 (decision 0006).
    expect(pro.comingSoon).toEqual([]);
    const team = planSummary("team", "en", en);
    expect(team.includedLabel).toBe("Everything in Pro, plus:");
    expect(team.included).toContain(PLAN_FEATURE_LABELS.workspaces);
    expect(team.included).not.toContain(PLAN_FEATURE_LABELS.pin);
    expect(team.comingSoon).toEqual([PLAN_FEATURE_LABELS.integrations]);
    const enterprise = planSummary("enterprise", "en", en);
    expect(enterprise.includedLabel).toBe("Everything in Team, plus:");
    expect(enterprise.comingSoon).toContain(PLAN_FEATURE_LABELS.sso);
    expect(enterprise.included).toContain(PLAN_FEATURE_LABELS.euResidency);
    expect(enterprise.included).not.toContain(PLAN_FEATURE_LABELS.workspaces);
  });

  it("names every feature once across the paid plans, marked by whether it works today", () => {
    const shown = PLAN_NAMES.filter((plan) => previousPlan(plan) !== null).flatMap((plan) => {
      const summary = planSummary(plan, "en", en);
      return [
        ...summary.included.map((name) => ({ name, soon: false })),
        ...summary.comingSoon.map((name) => ({ name, soon: true })),
      ];
    });
    expect(shown).toHaveLength(PLAN_FEATURES.length);
    for (const feature of PLAN_FEATURES) {
      expect(shown.filter((entry) => entry.name === PLAN_FEATURE_LABELS[feature])).toEqual([
        { name: PLAN_FEATURE_LABELS[feature], soon: !planFeatureAvailable(feature) },
      ]);
    }
  });

  it("describes Free by what every account can do", () => {
    const free = planSummary("free", "en", en);
    expect(free.includedLabel).toBe(en["plans.included"]);
    expect(free.included).toEqual([en["plans.includedFree"]]);
    expect(free.comingSoon).toEqual([]);
  });

  it("names the previous plan in every language", () => {
    for (const code of LOCALE_CODES) {
      const text = PLAN_TEXT[code];
      for (const plan of PLAN_NAMES) {
        const base = previousPlan(plan);
        const { includedLabel } = planSummary(plan, code, text);
        if (base === null) {
          expect(includedLabel, code).toBe(text["plans.included"]);
          continue;
        }
        expect(includedLabel, `${code} ${plan}`).toBe(
          fill(text["plans.everythingIn"], { plan: PLAN_LABELS[base] }),
        );
        expect(includedLabel, `${code} ${plan}`).toContain(PLAN_LABELS[base]);
        expect(includedLabel, `${code} ${plan}`).not.toContain("{");
      }
    }
  });
});

describe("planComparison", () => {
  it("has one row per limit and one cell per plan", () => {
    const rows = planComparison("en", en);
    expect(rows.map((row) => row.row)).toEqual([...PLAN_LIMIT_ROWS, "artifactData"]);
    for (const row of rows) {
      expect(row.cells.map((cell) => cell.plan)).toEqual(["free", "pro", "team", "enterprise"]);
    }
  });

  it("shows artifact data from PLANS as included", () => {
    const data = planComparison("en", en).at(-1);
    expect(data?.label).toBe("Artifacts with app data");
    expect(data?.cells.map((cell) => cell.value)).toEqual([
      "1 × 5 MB",
      "10 × 25 MB",
      "50 × 50 MB",
      "50 × 50 MB",
    ]);
    expect(formatPlanData("pro", "de", PLAN_TEXT.de)).toBe("10 × 25 MB");
  });
});

describe("planRequest", () => {
  it("is a mailto link named for the plan", () => {
    expect(planRequest("team", en)).toEqual({
      href: "mailto:hello@portifact.com?subject=Portifact%20Team%20plan%20request",
      label: "Request access",
      accessibleName: "Request access to the Team plan",
    });
  });
});

const argumentsOf = (message: string) => [...message.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);

describe.each(LOCALE_CODES)("the %s plan text", (code) => {
  const text = PLAN_TEXT[code];

  it("has every English key, with the same arguments, valid as ICU and without dashes", () => {
    expect(Object.keys(text).sort()).toEqual(Object.keys(en).sort());
    for (const [key, message] of Object.entries(text)) {
      expect(message.trim(), key).not.toBe("");
      expect(message, key).not.toMatch(/[–—]/);
      expect(argumentsOf(message).sort(), key).toEqual(
        argumentsOf(en[key as keyof typeof en]).sort(),
      );
      expect(() => compileMessage(message), key).not.toThrow();
    }
  });

  it("keeps the request's accessible name starting with its visible label", () => {
    const { label, accessibleName } = planRequest("pro", text);
    // Label in name: speech users say what they see.
    expect(accessibleName.toLowerCase()).toContain(label.toLowerCase());
  });
});
