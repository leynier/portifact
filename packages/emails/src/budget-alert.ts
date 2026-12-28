// The alert the jobs Worker sends the operator (docs/operations.md): what the budget crossed, what
// protection applies, the maintenance scans that failed, the accounts whose held data is about to
// go unannounced and the command that shows more.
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
  /** Accounts and workspaces (opaque IDs) whose held data goes without its last warning. */
  unannouncedHolds?: { ownerId: string; until: string }[];
}

export const BUDGET_COMMAND = "bun run --cwd apps/jobs operator budget";

const SCANS_HELP =
  "The other scans still ran and each of these is tried again every 15 minutes. One that is listed again tomorrow is still broken: look for maintenance_scan_failed in the logs of portifact-jobs.";

const HOLDS_HELP =
  "What these accounts and workspaces kept from an earlier plan is deleted on that date, although the last warning never reached them: the graceNotices scan could not schedule it, or the email provider did not accept it (a suppressed address counts). Repair that before then and the warning still goes out, or grant them a plan with the operator tool to keep it (operator plan <id> shows the hold).";

/** One part of the email that is about the maintenance and not about spend. */
interface Section {
  title: string;
  items: string[];
  help: string;
  /** What the subject says of it. */
  summary: string;
}

const counted = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function maintenanceSections(input: BudgetAlertInput): Section[] {
  const scans = input.failedScans ?? [];
  const holds = input.unannouncedHolds ?? [];
  return [
    {
      title: "Held data that goes without its last warning",
      items: holds.map(({ ownerId, until }) => `${ownerId}, on ${until}`),
      help: HOLDS_HELP,
      summary: `${counted(holds.length, "hold ends", "holds end")} unannounced`,
    },
    {
      title: "Maintenance scans that failed",
      items: scans.map(
        ({ scan, region, at }) => `${scan} (${region}), first at ${new Date(at).toISOString()}`,
      ),
      help: SCANS_HELP,
      summary: `${counted(scans.length, "scan", "scans")} failed`,
    },
  ].filter((section) => section.items.length > 0);
}

const usd = (value: number) => `US$${value.toFixed(2)}`;

export function budgetAlertEmail(input: BudgetAlertInput): EmailContent {
  const projected = usd(input.projectedUsd);
  const protection = input.actions.length > 0 ? input.actions.join(", ") : "none";
  const alerts = input.alerts.map(
    (alert) =>
      `${alert.kind} at ${usd(alert.projectedUsd)} (${new Date(alert.createdAt).toISOString()})`,
  );
  const sections = maintenanceSections(input);
  const maintenance = sections.map((section) => section.summary).join(", ");
  // A budget that crossed something comes first; the maintenance is then listed below it.
  const onlyMaintenance = sections.length > 0 && alerts.length === 0;
  const subject = onlyMaintenance
    ? `Portifact maintenance: ${maintenance}`
    : `Portifact budget: projected ${projected} this cycle (${input.level})`;

  const alertBlocks: Block[] =
    alerts.length > 0
      ? [
          { kind: "paragraph", content: [{ strong: "New alerts" }] },
          { kind: "list", items: alerts },
        ]
      : [];
  const sectionBlocks = sections.flatMap((section): Block[] => [
    { kind: "paragraph", content: [{ strong: section.title }] },
    { kind: "list", items: section.items },
    { kind: "paragraph", content: [section.help] },
  ]);

  const html = renderEmail({
    title: subject,
    preheader: onlyMaintenance
      ? (sections[0] as Section).help
      : `Level ${input.level}. Protection in effect: ${protection}.`,
    heading: onlyMaintenance ? `Maintenance: ${maintenance}` : `Projected spend: ${projected}`,
    blocks: [
      ...(onlyMaintenance ? sectionBlocks : []),
      {
        kind: "paragraph",
        content: [
          onlyMaintenance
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
      ...(onlyMaintenance ? [] : sectionBlocks),
      { kind: "paragraph", content: ["Details and the override:"] },
      { kind: "command", value: BUDGET_COMMAND },
    ],
    footer: "You receive budget alerts because this address is the jobs Worker's BUDGET_ALERT_TO.",
  });

  const sectionText = sections.flatMap((section) => [
    `${section.title}:`,
    ...section.items.map((line) => `- ${line}`),
    section.help,
    "",
  ]);

  const text = [
    ...sectionText,
    `Projected spend this cycle: ${projected}.`,
    `Level: ${input.level}.`,
    `Protection in effect: ${protection}.`,
    "",
    ...(onlyMaintenance ? [] : ["New alerts:", ...alerts.map((line) => `- ${line}`), ""]),
    `Details and override: ${BUDGET_COMMAND}`,
  ].join("\n");

  return { subject, text, html };
}
