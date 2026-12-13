import { type AdminEventKind, AdminEventPage } from "@portifact/contracts/admin";
import {
  PageHeader,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
} from "@portifact/ui";
import { getJson, listPath } from "../api.ts";
import { date } from "../format.ts";
import { Fact, Id, OutcomeBadge, ownerPath, PagedList, usePaged } from "../parts.tsx";
import { Link } from "../router.tsx";

const artifactPath = (id: string) => `/artifacts/${encodeURIComponent(id)}`;
const by = (base: string) => (id: string) => `${base}${encodeURIComponent(id)}`;

/**
 * The page of an event's target, by its kind: what was viewed, or what an action changed. A
 * statement's target may be an artifact, an account or a brand, and a deleted workspace has no
 * page, so those stay plain text.
 */
const TARGETS: Partial<Record<AdminEventKind, (id: string) => string>> = {
  "view.user": by("/users/"),
  "view.workspace": by("/workspaces/"),
  "view.artifact": artifactPath,
  "view.report": by("/moderation/reports/"),
  "action.set-plan": ownerPath,
  "action.remove-plan": ownerPath,
  "action.suspend-brand": ownerPath,
  "action.reinstate-brand": ownerPath,
  "action.suspend-artifact": artifactPath,
  "action.reinstate-artifact": artifactPath,
  "action.hold-artifact": artifactPath,
  "action.release-hold": artifactPath,
  // An attachment's target is `<artifact>/<attachment>`: the artifact's page.
  "action.withhold-attachment": (id) => artifactPath(id.split("/")[0] ?? id),
  "action.reinstate-attachment": (id) => artifactPath(id.split("/")[0] ?? id),
  "action.remove-attachment": (id) => artifactPath(id.split("/")[0] ?? id),
  "action.suspend-account": by("/users/"),
  "action.reinstate-account": by("/users/"),
  "action.resolve-report": by("/moderation/reports/"),
  "action.workspace-create": by("/workspaces/"),
};

/** The page of an event's target, or null when it has none. */
export function targetPath(kind: AdminEventKind, targetId: string): string | null {
  return TARGETS[kind]?.(targetId) ?? null;
}

export function LogScreen() {
  const paged = usePaged("log", (cursor) =>
    getJson(listPath("/api/log", { cursor }), AdminEventPage),
  );
  return (
    <>
      <PageHeader
        title="Admin log"
        description="Review two years of page views, searches, notice previews and actions. Searches show only the type. Actions include the outcome and reason, with addresses masked."
      />
      <PagedList
        paged={paged}
        label="the admin log"
        empty="Nothing recorded yet."
        emptyHint="Opening a detail page, searching or acting adds an entry here."
      >
        {(items) => {
          // A single operator's page says who once, in the description, instead of on every row.
          const people = new Set(items.map((event) => event.actorEmail));
          const who = people.size > 1;
          return (
            <>
              {who ? null : (
                <p className="text-sm text-text-muted">Every entry shown is by {[...people][0]}.</p>
              )}
              <Table caption="Admin log" stacked>
                <TableHead>
                  <TableRow>
                    <TableHeaderCell>When</TableHeaderCell>
                    {who ? <TableHeaderCell>Who</TableHeaderCell> : null}
                    <TableHeaderCell>What</TableHeaderCell>
                    <TableHeaderCell>Target</TableHeaderCell>
                    <TableHeaderCell>Outcome</TableHeaderCell>
                    <TableHeaderCell>Reason</TableHeaderCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {items.map((event) => {
                    const path =
                      event.targetId === null ? null : targetPath(event.kind, event.targetId);
                    return (
                      <TableRow key={event.id}>
                        <TableCell label="When">
                          <span className="whitespace-nowrap">{date(event.at)}</span>
                        </TableCell>
                        {who ? <TableCell label="Who">{event.actorEmail}</TableCell> : null}
                        <TableCell label="What" stack="inline">
                          <Fact>{event.kind}</Fact>
                        </TableCell>
                        <TableCell label="Target">
                          {event.targetId === null ? (
                            "None"
                          ) : path ? (
                            <Link to={path}>
                              <Id>{event.targetId}</Id>
                            </Link>
                          ) : (
                            <Id>{event.targetId}</Id>
                          )}
                        </TableCell>
                        <TableCell label="Outcome" stack="inline">
                          {event.outcome === null ? (
                            "None"
                          ) : (
                            <OutcomeBadge outcome={event.outcome} />
                          )}
                        </TableCell>
                        <TableCell label="Reason">
                          <span className="break-words">{event.reason ?? "None"}</span>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </>
          );
        }}
      </PagedList>
    </>
  );
}
