// The budget run of the scheduled Worker (plan section 12): measure the cycle's usage, record the
// automatic protection and the alerts it earns, and email the operator when that is configured.
// Collector and notifier are injected so every path is tested with fakes.
import type { Regions } from "@portifact/db";
import {
  budgetCycle,
  errorLabel,
  holdOfAlert,
  logEvent,
  logSummary,
  type PlatformMetrics,
  scanOfAlert,
} from "@portifact/domain";
import { budgetAlertEmail } from "@portifact/emails";
import {
  type AnalyticsStatus,
  type BudgetAlert,
  markBudgetAlertsNotified,
  measurePlatformUsage,
  pendingBudgetAlerts,
  recordBudgetMeasurement,
  recordEmailsSent,
} from "@portifact/services";
import type { AnalyticsCollector } from "./analytics.ts";

export interface BudgetEmail {
  subject: string;
  text: string;
  html: string;
}

export interface BudgetNotifier {
  send(email: BudgetEmail): Promise<void>;
}

export interface NotifierEnv {
  /** A `send_email` binding; with BUDGET_ALERT_TO and BUDGET_ALERT_FROM it turns on alert emails. */
  BUDGET_EMAIL?: SendEmail | undefined;
  BUDGET_ALERT_TO?: string | undefined;
  BUDGET_ALERT_FROM?: string | undefined;
}

/** Emails through Cloudflare Email Service when fully configured, otherwise null (a no-op). */
export function notifierFromEnv(env: NotifierEnv): BudgetNotifier | null {
  const binding = env.BUDGET_EMAIL;
  const to = env.BUDGET_ALERT_TO?.trim();
  const from = env.BUDGET_ALERT_FROM?.trim();
  if (!binding || !to || !from) return null;
  return {
    async send(email) {
      await binding.send({ from: { email: from, name: "Portifact budget" }, to, ...email });
    },
  };
}

export interface BudgetDeps {
  analytics: AnalyticsCollector | null;
  notifier: BudgetNotifier | null;
}

export interface BudgetRunResult {
  level: string;
  projectedUsd: number;
  actions: string[];
  analytics: AnalyticsStatus;
  newAlerts: string[];
  notified: number;
}

/**
 * The alert email (packages/emails): what was crossed, what protection applies, which maintenance
 * scans failed, whose held data goes unannounced and how to look closer.
 */
export function alertEmail(
  alerts: BudgetAlert[],
  result: { projectedUsd: number; level: string; actions: string[] },
): BudgetEmail {
  const failedScans = alerts.flatMap((alert) => {
    const failed = scanOfAlert(alert.kind);
    return failed ? [{ ...failed, at: alert.createdAt }] : [];
  });
  const unannouncedHolds = alerts.flatMap((alert) => holdOfAlert(alert.kind) ?? []);
  const crossed = alerts.filter(
    (alert) => scanOfAlert(alert.kind) === null && holdOfAlert(alert.kind) === null,
  );
  return budgetAlertEmail({
    alerts: crossed,
    projectedUsd: result.projectedUsd,
    level: result.level,
    actions: result.actions,
    failedScans,
    unannouncedHolds,
  });
}

/** One budget run. Analytics failures fall back to D1 and carried-forward counters. */
export async function runBudget(
  regions: Regions,
  now: number,
  deps: BudgetDeps,
): Promise<BudgetRunResult> {
  const cycle = budgetCycle(now);
  const db = regions.global;
  let measured: Partial<PlatformMetrics> = {};
  let analytics: AnalyticsStatus = "off";
  if (deps.analytics) {
    try {
      measured = await deps.analytics.collect({ start: cycle.start, end: now });
      analytics = "ok";
    } catch (error) {
      analytics = "failed";
      // Only the error's label: its message is free text (`errorLabel`, decision 0005).
      logEvent("error", "budget_analytics_failed", { error: errorLabel(error) });
    }
  }
  // After the analytics, so D1 scans its objects only for what they did not measure.
  const metrics = await measurePlatformUsage(regions, now, measured);
  const recorded = await recordBudgetMeasurement(db, { metrics, analytics, now });
  const result: BudgetRunResult = {
    level: recorded.effective.level,
    projectedUsd: recorded.assessment.projectedUsd,
    actions: recorded.effective.actions,
    analytics,
    newAlerts: recorded.newAlerts.map((alert) => alert.kind),
    notified: 0,
  };
  if (recorded.newAlerts.length > 0 || recorded.changed) {
    logSummary("warn", "budget_alert", result);
  }
  if (deps.notifier) {
    const pending = await pendingBudgetAlerts(db, cycle.start);
    if (pending.length > 0) {
      try {
        await deps.notifier.send(alertEmail(pending, result));
        await markBudgetAlertsNotified(
          db,
          pending.map((alert) => alert.id),
          now,
        );
        result.notified = pending.length;
        // Counted after the mark, so a failed count never sends the same alerts twice.
        await recordEmailsSent(db, now);
      } catch {
        // Left pending: the next run tries again. The provider error may echo the message.
        logEvent("error", "budget_email_failed", { alerts: pending.length });
      }
    }
  }
  return result;
}
