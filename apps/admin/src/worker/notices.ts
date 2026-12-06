// The notice an action would send (decision 0030, second delivery), shown before the operator
// confirms it: rendered by the same templates in @portifact/emails the jobs Worker sends with
// (apps/jobs/src/notices.ts), from the same inputs the action records. The fixed parts are shown
// in English; each recipient gets them in their own language, while the facts and the ground the
// operator writes travel as written. Nothing here sends anything.
import {
  type AbuseReason,
  type AdminAction,
  type AdminNotice,
  DEFAULT_REGION,
  type DecisionSource,
} from "@portifact/contracts";
import { isLocale } from "@portifact/contracts/locales";
import type { Regions } from "@portifact/db";
import { decisionSource, noticeNames } from "@portifact/domain";
import {
  dataRightsNoticeEmail,
  type ModerationAction,
  type ModerationTarget,
  moderationNoticeEmail,
  reportOutcomeEmail,
} from "@portifact/emails";
import {
  type AdminArtifactNoticeFacts,
  adminArtifactNoticeFacts,
  adminOwnerSlug,
  adminRightsRequestFacts,
  artifactHandles,
  decisionNamesAuthors,
  getAdminReport,
  openSuspensionNamesAuthors,
  statementToSend,
} from "@portifact/services";

export interface NoticeOrigins {
  /** The dashboard, `https://app.portifact.com`. */
  app: string;
  /** The artifacts' domain, `portifact.dev`. */
  content: string;
}

/** What one statement of reasons says, before it is addressed to anyone. */
interface Statement {
  action: ModerationAction;
  target: ModerationTarget;
  reason: AbuseReason | null;
  source: DecisionSource;
  facts: string;
  ground: string | null;
  artifact: AdminArtifactNoticeFacts | null;
  artifactId?: string | undefined;
  attachmentId?: string | undefined;
  /** The owner's workspace slug, for the dashboard link of a brand. */
  ownerSlug: string | null;
  /** Whether the decision names data authors, the only ones the jobs Worker emails besides. */
  dataAuthors: boolean;
  /** When the decision was (or would be) made, as the email dates it. */
  decidedAt: number;
}

const space = (slug: string | null) => (slug ? `?workspace=${encodeURIComponent(slug)}` : "");

/**
 * The statement as the moderation notifier (`sendModerationNotice`) addresses it: the managers,
 * with the person who attached a file for an attachment, and the data authors only when the
 * decision names some.
 */
function statementNotices(statement: Statement, origins: NoticeOrigins) {
  const region = statement.artifact?.region ?? DEFAULT_REGION;
  const managerPage =
    statement.target === "artifact" || statement.target === "attachment"
      ? `/artifacts/${encodeURIComponent(statement.artifactId ?? "")}`
      : statement.target === "brand"
        ? "/branding"
        : "/settings";
  const slug = statement.artifact?.workspaceSlug ?? statement.ownerSlug;
  const base = {
    action: statement.action,
    target: statement.target,
    artifactId: statement.artifactId,
    attachmentId: statement.attachmentId,
    artifactName: statement.artifact && noticeNames(region) ? statement.artifact.name : null,
    reason: statement.reason,
    source: statement.source,
    facts: statement.facts,
    ground: statement.ground,
    decidedAt: statement.decidedAt,
  };
  const managers = moderationNoticeEmail({
    ...base,
    dashboardUrl: `${origins.app}${managerPage}${statement.target === "account" ? "" : space(slug)}`,
    audience: "manager",
  });
  const notices: AdminNotice[] = [
    {
      audience: statement.target === "attachment" ? "managers_and_uploader" : "managers",
      subject: managers.subject,
      text: managers.text,
    },
  ];
  if (statement.target === "artifact" && statement.dataAuthors) {
    // Sent only to the signed-in data authors the decision names (`moderation_decision_authors`).
    const authors = moderationNoticeEmail({
      ...base,
      dashboardUrl: `${origins.app}/shared-data`,
      audience: "data_author",
    });
    notices.push({ audience: "data_authors", subject: authors.subject, text: authors.text });
  }
  return notices;
}

/** The database the operator tool reads a target's decisions in: its artifact's region, else the default. */
async function decisionsDb(regions: Regions, artifactId: string | undefined) {
  const handles = artifactId === undefined ? undefined : await artifactHandles(regions, artifactId);
  return (handles ?? regions.get(DEFAULT_REGION)).db;
}

const named = (authors: readonly string[] | undefined) => (authors?.length ?? 0) > 0;

/**
 * The emails an action would send, or null when its target does not exist. An action that sends
 * nothing (a withheld notice, a report without an email) answers an empty list.
 */
export async function previewNotices(
  regions: Regions,
  action: AdminAction,
  origins: NoticeOrigins,
  now: number,
): Promise<AdminNotice[] | null> {
  const global = regions.global;
  switch (action.action) {
    case "suspend-artifact":
    case "reinstate-artifact": {
      if (action.withholdNotice) return [];
      const artifact = await adminArtifactNoticeFacts(regions, action.artifactId);
      if (!artifact) return null;
      const suspend = action.action === "suspend-artifact";
      return statementNotices(
        {
          action: suspend ? "suspend" : "reinstate",
          target: "artifact",
          // A reinstatement is recorded without a category, and its email shows none.
          reason: suspend ? action.abuseReason : null,
          source: decisionSource(action.source, suspend ? action.reportId : undefined),
          facts: action.facts,
          ground: suspend ? action.ground : null,
          artifact,
          artifactId: action.artifactId,
          ownerSlug: artifact.workspaceSlug,
          // A reinstatement also tells the authors the suspension it lifts named.
          dataAuthors:
            named(action.dataAuthors) ||
            (!suspend &&
              (await openSuspensionNamesAuthors(
                await decisionsDb(regions, action.artifactId),
                action.artifactId,
              ))),
          decidedAt: now,
        },
        origins,
      );
    }
    case "suspend-account":
    case "reinstate-account": {
      if (action.withholdNotice) return [];
      const suspend = action.action === "suspend-account";
      return statementNotices(
        {
          action: suspend ? "suspend" : "reinstate",
          target: "account",
          reason: suspend ? action.abuseReason : null,
          source: decisionSource(action.source, suspend ? action.reportId : undefined),
          facts: action.facts,
          ground: suspend ? action.ground : null,
          artifact: null,
          ownerSlug: null,
          dataAuthors: false,
          decidedAt: now,
        },
        origins,
      );
    }
    case "suspend-brand":
    case "reinstate-brand": {
      if (action.withholdNotice) return [];
      const suspend = action.action === "suspend-brand";
      return statementNotices(
        {
          action: suspend ? "suspend" : "reinstate",
          target: "brand",
          reason: suspend ? action.abuseReason : null,
          source: decisionSource(action.source, suspend ? action.reportId : undefined),
          facts: action.facts,
          ground: suspend ? action.ground : null,
          artifact: null,
          ownerSlug: await adminOwnerSlug(global, action.ownerId),
          dataAuthors: false,
          decidedAt: now,
        },
        origins,
      );
    }
    case "withhold-attachment":
    case "reinstate-attachment": {
      if (action.withholdNotice) return [];
      const artifact = await adminArtifactNoticeFacts(regions, action.artifactId);
      if (!artifact) return null;
      const suspend = action.action === "withhold-attachment";
      return statementNotices(
        {
          action: suspend ? "suspend" : "reinstate",
          target: "attachment",
          reason: suspend ? action.abuseReason : null,
          source: decisionSource(action.source, suspend ? action.reportId : undefined),
          facts: action.facts,
          ground: suspend ? action.ground : null,
          artifact,
          artifactId: action.artifactId,
          attachmentId: action.attachmentId,
          ownerSlug: artifact.workspaceSlug,
          dataAuthors: false,
          decidedAt: now,
        },
        origins,
      );
    }
    case "send-statement": {
      const artifactId = action.targetKind === "artifact" ? action.targetId : undefined;
      const artifact = artifactId ? await adminArtifactNoticeFacts(regions, artifactId) : null;
      if (artifactId && !artifact) return null;
      // Exactly the command's own selection: the open suspension and its withheld statement.
      const db = await decisionsDb(regions, artifactId);
      const selected = await statementToSend(db, action.targetKind, action.targetId);
      if (!selected) return [];
      const { restriction, withheld } = selected;
      const given = action.statement;
      const ownerSlug =
        action.targetKind === "brand" ? await adminOwnerSlug(global, action.targetId) : null;
      const base = {
        action: "suspend" as const,
        target: action.targetKind,
        artifact,
        artifactId,
        ownerSlug,
      };
      if (given) {
        return statementNotices(
          {
            ...base,
            reason: restriction.reason,
            source: decisionSource(given.source, undefined),
            facts: given.facts,
            ground: given.ground,
            dataAuthors: named(action.dataAuthors),
            decidedAt: now,
          },
          origins,
        );
      }
      if (!withheld) return [];
      // The withheld decision as it was recorded: its own category, source, text and date.
      return statementNotices(
        {
          ...base,
          reason: withheld.reason,
          source: withheld.source,
          facts: withheld.facts,
          ground: withheld.ground,
          dataAuthors: await decisionNamesAuthors(db, withheld.id),
          decidedAt: withheld.createdAt,
        },
        origins,
      );
    }
    case "resolve-report": {
      const report = await getAdminReport(global, action.reportId);
      if (!report) return null;
      // A report without an email, a withheld outcome or one resolved before tells nobody.
      if (action.withholdNotice || !report.hasEmail || report.status !== "open") return [];
      const email = reportOutcomeEmail({
        outcome: action.status,
        artifactOrigin: `https://${report.artifactId}.${origins.content}`,
        reportedAt: report.createdAt,
        locale: isLocale(report.locale) ? report.locale : undefined,
      });
      return [{ audience: "reporter", subject: email.subject, text: email.text }];
    }
    case "data-rights-resolve": {
      if (!action.retry) return [];
      const request = await adminRightsRequestFacts(regions, action.region, action.requestId);
      if (!request) return null;
      const email = dataRightsNoticeEmail({
        kind: request.kind,
        artifactName: request.artifact && noticeNames(action.region) ? request.artifact.name : null,
        visitorId: request.visitorId,
        dataUrl: `${origins.app}/artifacts/${encodeURIComponent(request.artifactId)}${space(request.artifact?.workspaceSlug ?? null)}`,
      });
      return [{ audience: "managers", subject: email.subject, text: email.text }];
    }
    default:
      return [];
  }
}
