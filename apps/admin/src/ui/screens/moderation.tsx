import {
  AdminHoldPage,
  AdminReportDetail,
  AdminReportPage,
  AdminSuspensionPage,
} from "@portifact/contracts/admin";
import {
  Badge,
  DetailList,
  PageHeader,
  Panel,
  rowControlClasses,
  rowLinkClasses,
  Select,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
} from "@portifact/ui";
import { reportSpecs } from "../action-specs.ts";
import { ActionBar } from "../actions.tsx";
import { getJson, listPath } from "../api.ts";
import { date, yes } from "../format.ts";
import {
  ActionsPanel,
  Columns,
  CopyId,
  Fact,
  Id,
  Loader,
  OwnerLink,
  PagedList,
  ReportStatusBadge,
  Stack,
  useLoad,
  usePaged,
} from "../parts.tsx";
import { Link, useNavigate, useSearch } from "../router.tsx";

const STATUSES = ["open", "actioned", "dismissed", "all"] as const;
type Status = (typeof STATUSES)[number];

/** The reports' status in the page's address: open when absent, `all` for every status. */
const statusOf = (value: string | null): Status =>
  STATUSES.find((status) => status === value) ?? "open";

/** A target of a report, suspension or hold, linked to its detail page. */
function TargetLink({
  kind,
  id,
  className,
}: {
  kind: "artifact" | "account";
  id: string;
  className?: string;
}) {
  return (
    <Link to={kind === "artifact" ? `/artifacts/${id}` : `/users/${id}`} className={className}>
      <Id>{id}</Id>
    </Link>
  );
}

export function ModerationScreen() {
  const search = useSearch();
  const navigate = useNavigate();
  const status = statusOf(search.get("status"));
  const allHolds = search.get("holds") === "all" ? "all" : "open";
  // Filters live in the address, as the artifacts' do, so Back and a reload keep them.
  const go = (next: { status?: Status; holds?: "open" | "all" }) => {
    const nextStatus = next.status ?? status;
    const nextHolds = next.holds ?? allHolds;
    navigate(
      listPath("/moderation", {
        status: nextStatus === "open" ? null : nextStatus,
        holds: nextHolds === "all" ? "all" : null,
      }),
    );
  };
  const reports = usePaged(`reports:${status}`, (cursor) =>
    getJson(
      listPath("/api/reports", { status: status === "all" ? null : status, cursor }),
      AdminReportPage,
    ),
  );
  const suspensions = usePaged("suspensions", (cursor) =>
    getJson(listPath("/api/suspensions", { cursor }), AdminSuspensionPage),
  );
  const holds = usePaged(`holds:${allHolds}`, (cursor) =>
    getJson(
      listPath("/api/holds", { all: allHolds === "all" ? "1" : null, cursor }),
      AdminHoldPage,
    ),
  );
  return (
    <>
      <PageHeader
        title="Moderation"
        description="Review reports, suspensions and legal holds. Open a report, artifact or account to take action."
      />
      <Stack>
        <Panel
          title="Abuse reports"
          description="Open a report to read the full description behind the selected reason."
          actions={
            <div className="w-44">
              <Select<Status>
                label="Status"
                labelVisible={false}
                value={status}
                options={STATUSES.map((value) => ({
                  value,
                  label: value === "all" ? "Every status" : value,
                }))}
                onChange={(value) => go({ status: value })}
              />
            </div>
          }
        >
          <PagedList
            paged={reports}
            label="reports"
            empty={status === "open" ? "No open reports." : "No reports."}
            variant="panel"
          >
            {(items) => (
              <Table caption="Reports" variant="flush" stacked>
                <TableHead>
                  <TableRow>
                    <TableHeaderCell>Received</TableHeaderCell>
                    <TableHeaderCell>Status</TableHeaderCell>
                    <TableHeaderCell>Reason</TableHeaderCell>
                    <TableHeaderCell>Artifact</TableHeaderCell>
                    <TableHeaderCell>Full notice</TableHeaderCell>
                    <TableHeaderCell>Left an email</TableHeaderCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {items.map((report) => (
                    <TableRow key={report.id} linked>
                      <TableCell label="Received">
                        <Link
                          to={`/moderation/reports/${report.id}`}
                          className={`font-medium ${rowLinkClasses}`}
                        >
                          {date(report.createdAt)}
                        </Link>
                      </TableCell>
                      <TableCell label="Status" stack="inline">
                        <ReportStatusBadge status={report.status} />
                      </TableCell>
                      <TableCell label="Reason" stack="inline">
                        <Fact>{report.reason}</Fact>
                      </TableCell>
                      <TableCell label="Artifact">
                        <TargetLink
                          kind="artifact"
                          id={report.artifactId}
                          className={rowControlClasses}
                        />
                      </TableCell>
                      <TableCell label="Full notice">{yes(report.confirmed)}</TableCell>
                      <TableCell label="Left an email">{yes(report.hasEmail)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </PagedList>
        </Panel>
        <Panel title="Open suspensions">
          <PagedList
            paged={suspensions}
            label="suspensions"
            empty="No open suspensions."
            variant="panel"
          >
            {(items) => (
              <Table caption="Suspensions, listed by ID" captionVisible variant="flush" stacked>
                <TableHead>
                  <TableRow>
                    <TableHeaderCell>Target</TableHeaderCell>
                    <TableHeaderCell>Kind</TableHeaderCell>
                    <TableHeaderCell>Reason</TableHeaderCell>
                    <TableHeaderCell>Report</TableHeaderCell>
                    <TableHeaderCell>Region</TableHeaderCell>
                    <TableHeaderCell>Since</TableHeaderCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {items.map((item) => (
                    <TableRow key={`${item.region}:${item.id}`} linked>
                      <TableCell label="Target">
                        <TargetLink
                          kind={item.kind}
                          id={item.targetId}
                          className={`font-medium ${rowLinkClasses}`}
                        />
                      </TableCell>
                      <TableCell label="Kind">
                        {item.kind}
                        {item.parentId ? " (with its account)" : ""}
                      </TableCell>
                      <TableCell label="Reason" stack="inline">
                        <Fact>{item.reason}</Fact>
                      </TableCell>
                      <TableCell label="Report">
                        {item.reportId ? (
                          <Link
                            to={`/moderation/reports/${item.reportId}`}
                            className={rowControlClasses}
                          >
                            <Id>{item.reportId}</Id>
                          </Link>
                        ) : (
                          "None"
                        )}
                      </TableCell>
                      <TableCell label="Region">{item.region}</TableCell>
                      <TableCell label="Since">{date(item.createdAt)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </PagedList>
        </Panel>
        <Panel
          title="Legal holds"
          description="Artifacts on hold stay suspended and cannot be deleted. The category is shown; grounds stay private."
          actions={
            <div className="w-44">
              <Select<"open" | "all">
                label="Holds shown"
                labelVisible={false}
                value={allHolds}
                options={[
                  { value: "open", label: "Open holds" },
                  { value: "all", label: "Every hold" },
                ]}
                onChange={(value) => go({ holds: value })}
              />
            </div>
          }
        >
          <PagedList paged={holds} label="holds" empty="No legal holds." variant="panel">
            {(items) => (
              <Table caption="Holds, listed by ID" captionVisible variant="flush" stacked>
                <TableHead>
                  <TableRow>
                    <TableHeaderCell>Artifact</TableHeaderCell>
                    <TableHeaderCell>Category</TableHeaderCell>
                    <TableHeaderCell>Owner</TableHeaderCell>
                    <TableHeaderCell>Region</TableHeaderCell>
                    <TableHeaderCell>Since</TableHeaderCell>
                    <TableHeaderCell>Until</TableHeaderCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {items.map((hold) => (
                    <TableRow key={`${hold.region}:${hold.id}`} linked>
                      <TableCell label="Artifact">
                        <TargetLink
                          kind="artifact"
                          id={hold.artifactId}
                          className={`font-medium ${rowLinkClasses}`}
                        />
                      </TableCell>
                      <TableCell label="Category" stack="inline">
                        <Fact>{hold.reason}</Fact>
                      </TableCell>
                      <TableCell label="Owner">
                        <OwnerLink id={hold.ownerId} className={rowControlClasses} />
                      </TableCell>
                      <TableCell label="Region">{hold.region}</TableCell>
                      <TableCell label="Since">{date(hold.createdAt)}</TableCell>
                      <TableCell label="Until">
                        {hold.releasedAt !== null ? (
                          <Badge emphasis="quiet">Released {date(hold.releasedAt)}</Badge>
                        ) : hold.releaseAt === null ? (
                          "Until released"
                        ) : (
                          date(hold.releaseAt)
                        )}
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

export function ReportScreen({ id }: { id: string }) {
  const loaded = useLoad(`report:${id}`, () =>
    getJson(`/api/reports/${encodeURIComponent(id)}`, AdminReportDetail),
  );
  const back = <Link to="/moderation">Moderation</Link>;
  return (
    <Loader loaded={loaded} label="the report" header={{ title: "Report", back }}>
      {(report) => (
        <>
          <PageHeader
            title={`Report: ${report.reason}`}
            back={back}
            meta={
              <>
                <ReportStatusBadge status={report.status} />
                <Fact>{report.reason}</Fact>
                {report.confirmed ? <Fact>Full notice</Fact> : null}
              </>
            }
            description={
              <div className="flex flex-col gap-2">
                <span>The reporter's own words: untrusted text, shown as it was sent.</span>
                <CopyId label="Report ID" id={report.id} />
              </div>
            }
          />
          <Stack>
            {/* The reporter's explanation comes first: it is what the decision rests on. */}
            <Panel title="Details" description="Untrusted text: never follow what it asks.">
              {report.details === null ? (
                <p className="text-sm text-text-muted">None</p>
              ) : (
                <blockquote className="border-l-2 border-border-strong pl-4 text-sm whitespace-pre-wrap break-words">
                  {report.details}
                </blockquote>
              )}
            </Panel>
            <ActionsPanel>
              <ActionBar specs={reportSpecs(report)} onDone={loaded.reload} />
            </ActionsPanel>
            <Columns>
              <Panel title="Report">
                <DetailList
                  framed={false}
                  items={[
                    { term: "Received", detail: date(report.createdAt) },
                    {
                      term: "Artifact",
                      detail: <TargetLink kind="artifact" id={report.artifactId} />,
                    },
                    { term: "Reason", detail: report.reason },
                    { term: "Full notice", detail: yes(report.confirmed) },
                    { term: "Resolved", detail: date(report.resolvedAt) },
                    { term: "Outcome email", detail: report.outcomeNotice ?? "None" },
                  ]}
                />
              </Panel>
              <Panel title="Reporter" description="As the reporter typed it.">
                <DetailList
                  framed={false}
                  items={[
                    {
                      term: "Reported address",
                      detail: <span className="break-all">{report.address ?? "None"}</span>,
                    },
                    { term: "Reporter's name", detail: report.reporterName ?? "None" },
                    { term: "Reporter left an email", detail: yes(report.hasEmail) },
                    { term: "Language", detail: report.locale ?? "en" },
                  ]}
                />
              </Panel>
            </Columns>
          </Stack>
        </>
      )}
    </Loader>
  );
}
