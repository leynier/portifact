import { AdminEventPage } from "@portifact/contracts/admin";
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
import { Fact, Id, OutcomeBadge, PagedList, usePaged } from "../parts.tsx";
import { Link } from "../router.tsx";

const TARGETS: Record<string, string> = {
  "view.user": "/users/",
  "view.workspace": "/workspaces/",
  "view.artifact": "/artifacts/",
  "view.report": "/moderation/reports/",
};

export function LogScreen() {
  const paged = usePaged("log", (cursor) =>
    getJson(listPath("/api/log", { cursor }), AdminEventPage),
  );
  return (
    <>
      <PageHeader
        title="Admin log"
        description="Every detail page opened, every search, every notice previewed and every action taken here, kept two years. Searches are recorded by kind only; an action keeps its reason, with addresses masked, and how it ended."
      />
      <PagedList
        paged={paged}
        label="the admin log"
        empty="Nothing recorded yet."
        emptyHint="Opening a detail page, searching or acting adds an entry here."
      >
        {(items) => (
          <Table caption="Admin log" stacked>
            <TableHead>
              <TableRow>
                <TableHeaderCell>When</TableHeaderCell>
                <TableHeaderCell>Who</TableHeaderCell>
                <TableHeaderCell>What</TableHeaderCell>
                <TableHeaderCell>Target</TableHeaderCell>
                <TableHeaderCell>Outcome</TableHeaderCell>
                <TableHeaderCell>Reason</TableHeaderCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {items.map((event) => {
                const base = TARGETS[event.kind];
                return (
                  <TableRow key={event.id}>
                    <TableCell label="When">
                      <span className="whitespace-nowrap">{date(event.at)}</span>
                    </TableCell>
                    <TableCell label="Who">{event.actorEmail}</TableCell>
                    <TableCell label="What" stack="inline">
                      <Fact>{event.kind}</Fact>
                    </TableCell>
                    <TableCell label="Target">
                      {event.targetId === null ? (
                        "None"
                      ) : base ? (
                        <Link to={`${base}${event.targetId}`}>
                          <Id>{event.targetId}</Id>
                        </Link>
                      ) : (
                        <Id>{event.targetId}</Id>
                      )}
                    </TableCell>
                    <TableCell label="Outcome" stack="inline">
                      {event.outcome === null ? "None" : <OutcomeBadge outcome={event.outcome} />}
                    </TableCell>
                    <TableCell label="Reason">
                      <span className="break-words">{event.reason ?? "None"}</span>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </PagedList>
    </>
  );
}
