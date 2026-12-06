import {
  AdminBlockedPage,
  type AdminBudget,
  AdminBudgetAnswer,
  AdminDomainPage,
  AdminFindingPage,
  AdminSuppressionPage,
} from "@portifact/contracts/admin";
import {
  DetailList,
  PageHeader,
  Panel,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
} from "@portifact/ui";
import { operationSpecs } from "../action-specs.ts";
import { ActionBar } from "../actions.tsx";
import { getJson, listPath } from "../api.ts";
import { count, date, usd } from "../format.ts";
import { Loader, PagedList, useLoad, usePaged } from "../parts.tsx";
import { Link } from "../router.tsx";

export function BudgetPanel({ budget }: { budget: AdminBudget | null }) {
  return (
    <Panel title="Budget">
      {budget === null ? (
        <p className="text-sm text-text-muted">No budget state yet: the jobs Worker has not run.</p>
      ) : (
        <DetailList
          framed={false}
          items={[
            { term: "Cycle", detail: date(budget.cycleStart) },
            {
              term: "Measured",
              detail: budget.measuredAt > 0 ? date(budget.measuredAt) : "Never",
            },
            { term: "Projected", detail: usd(budget.projectedUsd) },
            { term: "Automatic level", detail: budget.automatic },
            {
              term: "Effective level",
              detail: `${budget.effective}${budget.overridden ? " (override)" : ""}`,
            },
            {
              term: "Protection",
              detail: budget.actions.length > 0 ? budget.actions.join(", ") : "None",
            },
            {
              term: "Override",
              detail: budget.override
                ? `${budget.override.level}, ${budget.override.until === null ? "until cleared" : `until ${date(budget.override.until)}`}${budget.override.note ? `: ${budget.override.note}` : ""}`
                : "None",
            },
            {
              term: "Alerts this cycle",
              detail:
                budget.alerts.length === 0
                  ? "None"
                  : budget.alerts
                      .map(
                        (alert) =>
                          `${date(alert.createdAt)} ${alert.kind} ${usd(alert.projectedUsd)}${alert.notified ? "" : " (not emailed)"}`,
                      )
                      .join("; "),
            },
          ]}
        />
      )}
    </Panel>
  );
}

export function OperationsScreen() {
  const budget = useLoad("budget", () => getJson("/api/budget", AdminBudgetAnswer));
  const findings = usePaged("findings", (cursor) =>
    getJson(listPath("/api/findings", { cursor }), AdminFindingPage),
  );
  const suppressions = usePaged("suppressions", (cursor) =>
    getJson(listPath("/api/suppressions", { cursor }), AdminSuppressionPage),
  );
  const domains = usePaged("domains", (cursor) =>
    getJson(listPath("/api/domains", { cursor }), AdminDomainPage),
  );
  const blocked = usePaged("blocked", (cursor) =>
    getJson(listPath("/api/blocked", { cursor }), AdminBlockedPage),
  );
  return (
    <>
      <PageHeader
        title="Operations"
        description="The budget, the storage reconciliation, email suppressions and custom domains."
      />
      <div className="flex flex-col gap-6">
        <Panel title="Actions">
          <ActionBar specs={operationSpecs} />
        </Panel>
        <Loader loaded={budget} label="the budget">
          {(answer) => <BudgetPanel budget={answer.budget} />}
        </Loader>
        <Panel title="Storage findings">
          <PagedList paged={findings} label="storage findings" empty="No storage findings.">
            {(items) => (
              <Table caption="Findings" variant="flush" stacked>
                <TableHead>
                  <TableRow>
                    <TableHeaderCell>Kind</TableHeaderCell>
                    <TableHeaderCell>Key</TableHeaderCell>
                    <TableHeaderCell>Region</TableHeaderCell>
                    <TableHeaderCell>First seen</TableHeaderCell>
                    <TableHeaderCell>Last seen</TableHeaderCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {items.map((item) => (
                    <TableRow key={`${item.region}:${item.kind}:${item.r2Key}`}>
                      <TableCell label="Kind">{item.kind}</TableCell>
                      <TableCell label="Key">
                        <span className="break-all">{item.r2Key}</span>
                      </TableCell>
                      <TableCell label="Region">{item.region}</TableCell>
                      <TableCell label="First seen">{date(item.firstSeenAt)}</TableCell>
                      <TableCell label="Last seen">{date(item.lastSeenAt)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </PagedList>
        </Panel>
        <Panel title="Email suppressions">
          <PagedList paged={suppressions} label="suppressions" empty="No email suppressions.">
            {(items) => (
              <Table caption="Suppressed addresses" variant="flush" stacked>
                <TableHead>
                  <TableRow>
                    <TableHeaderCell>Address</TableHeaderCell>
                    <TableHeaderCell>Reason</TableHeaderCell>
                    <TableHeaderCell>Since</TableHeaderCell>
                    <TableHeaderCell>Until</TableHeaderCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {items.map((item, position) => (
                    // Suppressions carry no ID by design (an ID from the address's hash would
                    // confirm a guess); the list only ever grows at its end, so the position is
                    // stable.
                    <TableRow key={position}>
                      <TableCell label="Address">{item.hint}</TableCell>
                      <TableCell label="Reason">{item.reason}</TableCell>
                      <TableCell label="Since">{date(item.createdAt)}</TableCell>
                      <TableCell label="Until">{date(item.expiresAt)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </PagedList>
        </Panel>
        <Panel title="Custom domains">
          <PagedList paged={domains} label="custom domains" empty="No custom domains.">
            {(items) => (
              <Table caption="Domains" variant="flush" stacked>
                <TableHead>
                  <TableRow>
                    <TableHeaderCell>Hostname</TableHeaderCell>
                    <TableHeaderCell>State</TableHeaderCell>
                    <TableHeaderCell>Artifact</TableHeaderCell>
                    <TableHeaderCell>Region</TableHeaderCell>
                    <TableHeaderCell>Checked</TableHeaderCell>
                    <TableHeaderCell>Missed checks</TableHeaderCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {items.map((item) => (
                    <TableRow key={item.hostname}>
                      <TableCell label="Hostname">{item.hostname}</TableCell>
                      <TableCell label="State">
                        {item.state}
                        {item.problem ? ` (${item.problem})` : ""}
                      </TableCell>
                      <TableCell label="Artifact">
                        <Link to={`/artifacts/${item.artifactId}`}>{item.artifactId}</Link>
                      </TableCell>
                      <TableCell label="Region">{item.region}</TableCell>
                      <TableCell label="Checked">{date(item.checkedAt)}</TableCell>
                      <TableCell label="Missed checks">{count(item.missedChecks)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </PagedList>
        </Panel>
        <Panel title="Blocked domain names">
          <PagedList paged={blocked} label="blocked names" empty="No blocked names.">
            {(items) => (
              <Table caption="Blocked names" variant="flush" stacked>
                <TableHead>
                  <TableRow>
                    <TableHeaderCell>Name</TableHeaderCell>
                    <TableHeaderCell>Note</TableHeaderCell>
                    <TableHeaderCell>Since</TableHeaderCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {items.map((item) => (
                    <TableRow key={item.name}>
                      <TableCell label="Name">{item.name}</TableCell>
                      <TableCell label="Note">{item.note ?? "None"}</TableCell>
                      <TableCell label="Since">{date(item.createdAt)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </PagedList>
        </Panel>
      </div>
    </>
  );
}
