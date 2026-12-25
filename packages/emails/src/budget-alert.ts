// The alert the jobs Worker sends the operator (docs/operations.md): what the budget crossed, what
// protection applies, the maintenance scans that failed and the command that shows more.
import { type Block, renderEmail } from "./layout.ts";
import type { EmailContent } from "./message.ts";

export interface BudgetAlertInput {
  alerts: { kind: string; projectedUsd: number; createdAt: number }[];
  projectedUsd: number;
  level: string;
  /** Protection steps in effect; empty when none. */
  actions: string[];
  /** Maintenance scans that failed, with when the alert was recorded. */
  failedScans?: { scan: string; region: string; at: number }[];
}

export const BUDGET_COMMAND = "bun run --cwd apps/jobs operator budget";

const SCANS_HELP =
  "The other scans still ran and each of these is tried again every 15 minutes. One that is listed again tomorrow is still broken: look for maintenance_scan_failed in the logs of portifact-jobs.";

const usd = (value: number) => `US$${value.toFixed(2)}`;

export function budgetAlertEmail(input: BudgetAlertInput): EmailContent {
  const projected = usd(input.projectedUsd);
  const protection = input.actions.length > 0 ? input.actions.join(", ") : "none";
  const alerts = input.alerts.map(
    (alert) =>
      `${alert.kind} at ${usd(alert.projectedUsd)} (${new Date(alert.createdAt).toISOString()})`,
  );
  const scans = (input.failedScans ?? []).map(
    ({ scan, region, at }) => `${scan} (${region}), first at ${new Date(at).toISOString()}`,
  );
  const broken = `${scans.length} ${scans.length === 1 ? "scan" : "scans"} failed`;
  // A budget that crossed something comes first; the scans are then listed below it.
  const onlyScans = scans.length > 0 && alerts.length === 0;
  const subject = onlyScans
    ? `Portifact maintenance: ${broken}`
    : `Portifact budget: projected ${projected} this cycle (${input.level})`;

  const alertBlocks: Block[] =
    alerts.length > 0
      ? [
          { kind: "paragraph", content: [{ strong: "New alerts" }] },
          { kind: "list", items: alerts },
        ]
      : [];
  const scanBlocks: Block[] =
    scans.length > 0
      ? [
          { kind: "paragraph", content: [{ strong: "Maintenance scans that failed" }] },
          { kind: "list", items: scans },
          { kind: "paragraph", content: [SCANS_HELP] },
        ]
      : [];

  const html = renderEmail({
    title: subject,
    preheader: onlyScans
      ? SCANS_HELP
      : `Level ${input.level}. Protection in effect: ${protection}.`,
    heading: onlyScans ? `Maintenance: ${broken}` : `Projected spend: ${projected}`,
    blocks: [
      ...(onlyScans ? scanBlocks : []),
      {
        kind: "paragraph",
        content: [
          onlyScans
            ? "The budget this cycle:"
            : "The budget run recorded new alerts for this cycle.",
        ],
      },
      {
        kind: "facts",
        rows: [
          { label: "Projected this cycle", value: projected },
          { label: "Level", value: input.level },
          { label: "Protection in effect", value: protection },
        ],
      },
      ...alertBlocks,
      ...(onlyScans ? [] : scanBlocks),
      { kind: "paragraph", content: ["Details and the override:"] },
      { kind: "command", value: BUDGET_COMMAND },
    ],
    footer: "You receive budget alerts because this address is the jobs Worker's BUDGET_ALERT_TO.",
  });

  const scanText =
    scans.length > 0
      ? ["Maintenance scans that failed:", ...scans.map((line) => `- ${line}`), SCANS_HELP, ""]
      : [];

  const text = [
    ...scanText,
    `Projected spend this cycle: ${projected}.`,
    `Level: ${input.level}.`,
    `Protection in effect: ${protection}.`,
    "",
    ...(onlyScans ? [] : ["New alerts:", ...alerts.map((line) => `- ${line}`), ""]),
    `Details and override: ${BUDGET_COMMAND}`,
  ].join("\n");

  return { subject, text, html };
}
