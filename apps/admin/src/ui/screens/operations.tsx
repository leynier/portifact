import {
  AdminBlockedPage,
  type AdminBudget,
  AdminBudgetAnswer,
  AdminDomainPage,
  AdminFindingPage,
  AdminSuppressionPage,
} from "@portifact/contracts/admin";
import {
  Badge,
  DetailList,
  PageHeader,
  Panel,
  StatGrid,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
} from "@portifact/ui";
import { TriangleAlert } from "lucide-react";
import { operationSpecs } from "../action-specs.ts";
import { ActionBar } from "../actions.tsx";
import { getJson, listPath } from "../api.ts";
import { count, date, usd, yes } from "../format.ts";
import {
  ActionsPanel,
  BadgeList,
  Columns,
  Fact,
  Id,
  Loader,
  OwnerLink,
  PagedList,
  Stack,
  useLoad,
  usePaged,
} from "../parts.tsx";
import { Link } from "../router.tsx";

function overrideText(override: NonNullable<AdminBudget["override"]>): string {
  const until = override.until === null ? "until cleared" : `until ${date(override.until)}`;
  return `${override.level}, ${until}${override.note ? `: ${override.note}` : ""}`;
}

export function BudgetPanel({ budget }: { budget: AdminBudget | null }) {
  return (
    <Panel
      title="Budget"
      description="Compare the automatic protection level with the one currently in effect."
    >
      {budget === null ? (
        <p className="text-sm text-text-muted">No budget state yet: the jobs Worker has not run.</p>
      ) : (
        <div className="flex flex-col gap-6">
          <StatGrid
            framed={false}
            columns={3}
            items={[
              {
                label: "Projected",
                value: usd(budget.projectedUsd),
                detail:
                  budget.measuredAt > 0 ? `Measured ${date(budget.measuredAt)}` : "Never measured",
              },
              {
                label: "Effective level",
                value: budget.effective,
                detail: budget.overridden ? "Set by an override" : "Automatic",
              },
              { label: "Automatic level", value: budget.automatic },
            ]}
          />
          <DetailList
            framed={false}
            items={[
              { term: "Cycle", detail: date(budget.cycleStart) },
              {
                term: "Measured",
                detail: budget.measuredAt > 0 ? date(budget.measuredAt) : "Never",
              },
              {
                term: "Protection",
                detail: <BadgeList items={budget.actions} label="Protection" />,
              },
              {
                term: "Override",
                detail: budget.override ? overrideText(budget.override) : "None",
              },
            ]}
          />
          {budget.alerts.length === 0 ? (
            <p className="text-sm text-text-muted">No alerts this cycle.</p>
          ) : (
            <Table caption="Alerts this cycle" captionVisible variant="flush" stacked>
              <TableHead>
                <TableRow>
                  <TableHeaderCell>When</TableHeaderCell>
                  <TableHeaderCell>Kind</TableHeaderCell>
                  <TableHeaderCell>Projected</TableHeaderCell>
                  <TableHeaderCell>Emailed</TableHeaderCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {budget.alerts.map((alert) => (
                  <TableRow key={`${alert.createdAt}:${alert.kind}`}>
                    <TableCell label="When">{date(alert.createdAt)}</TableCell>
                    <TableCell label="Kind">{alert.kind}</TableCell>
                    <TableCell label="Projected">
                      <span className="tabular-nums">
                        {alert.projectedUsd > 0 ? usd(alert.projectedUsd) : "None"}
                      </span>
                    </TableCell>
                    <TableCell label="Emailed">{yes(alert.notified)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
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
        description="Check budget protection, investigate storage discrepancies and manage email suppressions and custom domains."
      />
      <Stack>
        <ActionsPanel>
          <ActionBar specs={operationSpecs} />
        </ActionsPanel>
        <Loader loaded={budget} label="the budget">
          {(answer) => <BudgetPanel budget={answer.budget} />}
        </Loader>
        <Panel
          title="Storage findings"
          description="These findings are read-only. The storage check never changes or deletes files."
        >
          <PagedList
            paged={findings}
            label="storage findings"
            empty="No storage findings."
            variant="panel"
          >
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
                      <TableCell label="Kind" stack="inline">
                        <Badge>{item.kind}</Badge>
                      </TableCell>
                      <TableCell label="Key">
                        <Id>{item.r2Key}</Id>
                        {item.detail ? (
                          <span className="mt-1 block text-xs text-text-muted">{item.detail}</span>
                        ) : null}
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
        <Columns>
          <Panel
            title="Email suppressions"
            description="Delivery stopped after a bounce or complaint. Addresses are masked."
          >
            <PagedList
              paged={suppressions}
              label="suppressions"
              empty="No email suppressions."
              variant="panel"
            >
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
                        <TableCell label="Address">
                          <Id>{item.hint}</Id>
                        </TableCell>
                        <TableCell label="Reason" stack="inline">
                          <Fact>{item.reason}</Fact>
                        </TableCell>
                        <TableCell label="Since">{date(item.createdAt)}</TableCell>
                        <TableCell label="Until">{date(item.expiresAt)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </PagedList>
          </Panel>
          <Panel
            title="Blocked domain names"
            description="These names cannot be added as custom domains."
          >
            <PagedList
              paged={blocked}
              label="blocked names"
              empty="No blocked names."
              variant="panel"
            >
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
                        <TableCell label="Name">
                          <Id>{item.name}</Id>
                        </TableCell>
                        <TableCell label="Note">{item.note ?? "None"}</TableCell>
                        <TableCell label="Since">{date(item.createdAt)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </PagedList>
          </Panel>
        </Columns>
        <Panel title="Custom domains" description="Every attached hostname and its daily check.">
          <PagedList
            paged={domains}
            label="custom domains"
            empty="No custom domains."
            variant="panel"
          >
            {(items) => (
              <Table caption="Domains" variant="flush" stacked>
                <TableHead>
                  <TableRow>
                    <TableHeaderCell>Hostname</TableHeaderCell>
                    <TableHeaderCell>State</TableHeaderCell>
                    <TableHeaderCell>Artifact</TableHeaderCell>
                    <TableHeaderCell>Owner</TableHeaderCell>
                    <TableHeaderCell>Region</TableHeaderCell>
                    <TableHeaderCell>Verified</TableHeaderCell>
                    <TableHeaderCell>Checked</TableHeaderCell>
                    <TableHeaderCell>Missed checks</TableHeaderCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {items.map((item) => (
                    <TableRow key={item.hostname}>
                      <TableCell label="Hostname">
                        <Id>{item.hostname}</Id>
                      </TableCell>
                      <TableCell label="State">
                        <span className="flex flex-wrap gap-1.5">
                          <Badge>{item.state}</Badge>
                          {item.problem ? (
                            <Badge emphasis="strong" icon={<TriangleAlert className="size-3.5" />}>
                              {item.problem}
                            </Badge>
                          ) : null}
                        </span>
                      </TableCell>
                      <TableCell label="Artifact">
                        <Link to={`/artifacts/${item.artifactId}`}>
                          <Id>{item.artifactId}</Id>
                        </Link>
                      </TableCell>
                      <TableCell label="Owner">
                        <OwnerLink id={item.ownerId} />
                      </TableCell>
                      <TableCell label="Region">{item.region}</TableCell>
                      <TableCell label="Verified">{date(item.verifiedAt)}</TableCell>
                      <TableCell label="Checked">{date(item.checkedAt)}</TableCell>
                      <TableCell label="Missed checks">
                        <span className="tabular-nums">{count(item.missedChecks)}</span>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </PagedList>
        </Panel>
      </Stack>
    </>
  );
}
