// The notice an action would send (decision 0030, second delivery), shown before the operator
// confirms it: rendered by the same templates in @portifact/emails the jobs Worker sends with
// (apps/jobs/src/notices.ts), from the same inputs the action records. The fixed parts are shown
// in English; each recipient gets them in their own language, while the facts and the ground the
// operator writes travel as written. Nothing here sends anything.
import {
  AbuseReason,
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
  getAdminReport,
  listDecisions,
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
}

const space = (slug: string | null) => (slug ? `?workspace=${encodeURIComponent(slug)}` : "");

/** The statement as the moderation notifier addresses it: the managers' and the data authors'. */
function statementNotices(statement: Statement, origins: NoticeOrigins, now: number) {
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
    decidedAt: now,
  };
  const managers = moderationNoticeEmail({
    ...base,
    dashboardUrl: `${origins.app}${managerPage}${statement.target === "account" ? "" : space(slug)}`,
    audience: "manager",
  });
  const notices: AdminNotice[] = [
    { audience: "managers", subject: managers.subject, text: managers.text },
  ];
  if (statement.target === "artifact") {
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

const abuseReason = (value: string | null | undefined) => {
  const parsed = AbuseReason.safeParse(value);
  return parsed.success ? parsed.data : null;
};

/** The decisions recorded about a target, in the database the operator tool records them in. */
async function decisionsOf(
  regions: Regions,
  kind: "artifact" | "account" | "brand" | "attachment",
  targetId: string,
  artifactId?: string,
) {
  const db =
    artifactId === undefined
      ? regions.get(DEFAULT_REGION).db
      : ((await artifactHandles(regions, artifactId))?.db ?? regions.get(DEFAULT_REGION).db);
  return listDecisions(db, kind, targetId);
}

/** The reason of the latest suspension of a target, which a reinstatement's notice repeats. */
async function suspendedFor(
  regions: Regions,
  kind: "artifact" | "account" | "brand" | "attachment",
  targetId: string,
  artifactId?: string,
): Promise<AbuseReason | null> {
  const decisions = await decisionsOf(regions, kind, targetId, artifactId);
  return abuseReason(decisions.find((decision) => decision.action === "suspend")?.reason);
}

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
          reason: suspend
            ? action.abuseReason
            : await suspendedFor(regions, "artifact", action.artifactId, action.artifactId),
          source: decisionSource(action.source, suspend ? action.reportId : undefined),
          facts: action.facts,
          ground: suspend ? action.ground : null,
          artifact,
          artifactId: action.artifactId,
          ownerSlug: artifact.workspaceSlug,
        },
        origins,
        now,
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
          reason: suspend
            ? action.abuseReason
            : await suspendedFor(regions, "account", action.userId),
          source: decisionSource(action.source, suspend ? action.reportId : undefined),
          facts: action.facts,
          ground: suspend ? action.ground : null,
          artifact: null,
          ownerSlug: null,
        },
        origins,
        now,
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
          reason: suspend
            ? action.abuseReason
            : await suspendedFor(regions, "brand", action.ownerId),
          source: decisionSource(action.source, suspend ? action.reportId : undefined),
          facts: action.facts,
          ground: suspend ? action.ground : null,
          artifact: null,
          ownerSlug: await adminOwnerSlug(global, action.ownerId),
        },
        origins,
        now,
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
          reason: suspend
            ? action.abuseReason
            : await suspendedFor(regions, "attachment", action.attachmentId, action.artifactId),
          source: decisionSource(action.source, suspend ? action.reportId : undefined),
          facts: action.facts,
          ground: suspend ? action.ground : null,
          artifact,
          artifactId: action.artifactId,
          attachmentId: action.attachmentId,
          ownerSlug: artifact.workspaceSlug,
        },
        origins,
        now,
      );
    }
    case "send-statement": {
      const artifactId = action.targetKind === "artifact" ? action.targetId : undefined;
      const artifact = artifactId ? await adminArtifactNoticeFacts(regions, artifactId) : null;
      if (artifactId && !artifact) return null;
      const decisions = await decisionsOf(regions, action.targetKind, action.targetId, artifactId);
      const suspension = decisions.find((decision) => decision.action === "suspend");
      // Without a new statement, the withheld one of the open suspension is the one sent.
      const withheld = decisions.find(
        (decision) => decision.action === "suspend" && decision.notice === "withheld",
      );
      const given = action.statement;
      if (!given && !withheld) return [];
      return statementNotices(
        {
          action: "suspend",
          target: action.targetKind,
          reason: abuseReason(suspension?.reason ?? artifact?.suspensionReason),
          source: given ? decisionSource(given.source, undefined) : (withheld?.source ?? "review"),
          facts: given ? given.facts : (withheld?.facts ?? ""),
          ground: given ? given.ground : (withheld?.ground ?? null),
          artifact,
          artifactId,
          ownerSlug:
            action.targetKind === "brand" ? await adminOwnerSlug(global, action.targetId) : null,
        },
        origins,
        now,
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
