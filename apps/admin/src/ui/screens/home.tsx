import {
  AdminDomainPage,
  AdminFindingPage,
  AdminHome,
  AdminReportPage,
} from "@portifact/contracts/admin";
import {
  buttonClasses,
  PageHeader,
  Panel,
  StatGrid,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
  TableRowHeader,
} from "@portifact/ui";
import { getJson, listPath } from "../api.ts";
import { bytes, count, date } from "../format.ts";
import { Columns, Failure, Loader, Stack, useLoad } from "../parts.tsx";
import { Link } from "../router.tsx";
import { BudgetPanel } from "./operations.tsx";

/** A first page's count: "50+" when the list goes on, since only the first page was read. */
export function capped(found: number, more: boolean): string {
  return more ? `${count(found)}+` : count(found);
}

/**
 * What needs the operator, read from the first page of lists the panel already has (reports,
 * storage findings, domains): no new kind of read, and nothing recorded in the admin log.
 */
function NeedsAttention() {
  const loaded = useLoad("attention", async () => {
    const [reports, findings, domains] = await Promise.all([
      getJson(listPath("/api/reports", { status: "open" }), AdminReportPage),
      getJson("/api/findings", AdminFindingPage),
      getJson("/api/domains", AdminDomainPage),
    ]);
    const troubled = domains.items.filter((domain) => domain.problem !== null).length;
    return {
      reports: capped(reports.items.length, reports.next !== null),
      findings: capped(findings.items.length, findings.next !== null),
      // A later page may hold more domains with a problem.
      domains: capped(troubled, domains.next !== null),
    };
  });
  if (loaded.state === "error") return <Failure message={loaded.message} onRetry={loaded.retry} />;
  const value = (
    pick: (counts: { reports: string; findings: string; domains: string }) => string,
  ) => (loaded.state === "done" ? pick(loaded.value) : "Loading");
  return (
    <section aria-labelledby="needs-attention" className="flex flex-col gap-3">
      <h2 id="needs-attention" className="text-base font-semibold tracking-tight sm:text-lg">
        Needs attention
      </h2>
      <StatGrid
        columns={3}
        items={[
          {
            label: "Open reports",
            value: value((counts) => counts.reports),
            detail: <Link to="/moderation">See reports</Link>,
          },
          {
            label: "Storage findings",
            value: value((counts) => counts.findings),
            detail: <Link to="/operations">See findings</Link>,
          },
          {
            label: "Domains with a problem",
            value: value((counts) => counts.domains),
            detail: <Link to="/operations">See domains</Link>,
          },
        ]}
      />
    </section>
  );
}

export function HomeScreen() {
  const loaded = useLoad("home", () => getJson("/api/home", AdminHome));
  return (
    <>
      <PageHeader
        title="Overview"
        description="Track usage across regions and check how this month’s projected cost affects the service."
        actions={
          <>
            <Link to="/operations" className={buttonClasses()}>
              View operations
            </Link>
            <Link to="/moderation" className={buttonClasses({ intent: "primary" })}>
              Review reports
            </Link>
          </>
        }
      />
      <div className="mb-6">
        <NeedsAttention />
      </div>
      <Loader loaded={loaded} label="the overview">
        {(home) => {
          const since = `Since ${date(home.traffic.cycleStart)}`;
          return (
            <Stack>
              <StatGrid
                columns={6}
                items={[
                  { label: "Accounts", value: count(home.accounts) },
                  { label: "Workspaces", value: count(home.workspaces) },
                  { label: "Active artifacts", value: count(home.activeArtifacts) },
                  { label: "Storage", value: bytes(home.storedBytes) },
                  {
                    label: "Requests this month",
                    value: count(home.traffic.requests),
                    detail: since,
                  },
                  { label: "Traffic this month", value: bytes(home.traffic.bytes), detail: since },
                ]}
              />
              <Columns>
                <Panel
                  title="By region"
                  description="Current storage and active artifacts, alongside requests and traffic this month."
                  flush
                >
                  <Table caption="Totals by region" variant="flush" stacked>
                    <TableHead>
                      <TableRow>
                        <TableHeaderCell>Region</TableHeaderCell>
                        <TableHeaderCell>Active artifacts</TableHeaderCell>
                        <TableHeaderCell>Storage</TableHeaderCell>
                        <TableHeaderCell>Requests</TableHeaderCell>
                        <TableHeaderCell>Traffic</TableHeaderCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {home.regions.map((region) => (
                        <TableRow key={region.region}>
                          <TableRowHeader>{region.region}</TableRowHeader>
                          <TableCell label="Active artifacts">
                            <span className="tabular-nums">{count(region.activeArtifacts)}</span>
                          </TableCell>
                          <TableCell label="Storage">
                            <span className="tabular-nums">{bytes(region.storedBytes)}</span>
                          </TableCell>
                          <TableCell label="Requests">
                            <span className="tabular-nums">{count(region.requests)}</span>
                          </TableCell>
                          <TableCell label="Traffic">
                            <span className="tabular-nums">{bytes(region.bytes)}</span>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </Panel>
                <BudgetPanel budget={home.budget} />
              </Columns>
            </Stack>
          );
        }}
      </Loader>
    </>
  );
}
