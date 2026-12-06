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
import { PagedList, usePaged } from "../parts.tsx";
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
      <PagedList paged={paged} label="the admin log" empty="Nothing recorded yet.">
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
                    <TableCell label="When">{date(event.at)}</TableCell>
                    <TableCell label="Who">{event.actorEmail}</TableCell>
                    <TableCell label="What">{event.kind}</TableCell>
                    <TableCell label="Target">
                      {event.targetId === null ? (
                        "None"
                      ) : base ? (
                        <Link to={`${base}${event.targetId}`}>{event.targetId}</Link>
                      ) : (
                        event.targetId
                      )}
                    </TableCell>
                    <TableCell label="Outcome">{event.outcome ?? "None"}</TableCell>
                    <TableCell label="Reason">{event.reason ?? "None"}</TableCell>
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
