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
import { useState } from "react";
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
import { Link } from "../router.tsx";

const STATUSES = ["open", "actioned", "dismissed", ""] as const;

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
  const [status, setStatus] = useState<(typeof STATUSES)[number]>("open");
  const reports = usePaged(`reports:${status}`, (cursor) =>
    getJson(listPath("/api/reports", { status, cursor }), AdminReportPage),
  );
  const suspensions = usePaged("suspensions", (cursor) =>
    getJson(listPath("/api/suspensions", { cursor }), AdminSuspensionPage),
  );
  const [allHolds, setAllHolds] = useState<"open" | "all">("open");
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
              <Select<(typeof STATUSES)[number]>
                label="Status"
                labelVisible={false}
                value={status}
                options={STATUSES.map((value) => ({
                  value,
                  label: value === "" ? "Every status" : value,
                }))}
                onChange={setStatus}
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
              <Table caption="Suspensions" variant="flush" stacked>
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
                    <TableRow key={`${item.region}:${item.id}`}>
                      <TableCell label="Target">
                        <TargetLink kind={item.kind} id={item.targetId} />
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
                          <Link to={`/moderation/reports/${item.reportId}`}>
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
          description="Artifacts on hold stay suspended and cannot be deleted. Hold reasons are private."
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
                onChange={setAllHolds}
              />
            </div>
          }
        >
          <PagedList paged={holds} label="holds" empty="No legal holds." variant="panel">
            {(items) => (
              <Table caption="Holds" variant="flush" stacked>
                <TableHead>
                  <TableRow>
                    <TableHeaderCell>Artifact</TableHeaderCell>
                    <TableHeaderCell>Owner</TableHeaderCell>
                    <TableHeaderCell>Region</TableHeaderCell>
                    <TableHeaderCell>Since</TableHeaderCell>
                    <TableHeaderCell>Until</TableHeaderCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {items.map((hold) => (
                    <TableRow key={`${hold.region}:${hold.id}`}>
                      <TableCell label="Artifact">
                        <TargetLink kind="artifact" id={hold.artifactId} />
                      </TableCell>
                      <TableCell label="Owner">
                        <OwnerLink id={hold.ownerId} />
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
  const [version, setVersion] = useState(0);
  const loaded = useLoad(`report:${id}:${version}`, () =>
    getJson(`/api/reports/${encodeURIComponent(id)}`, AdminReportDetail),
  );
  const back = <Link to="/moderation">Moderation</Link>;
  return (
    <Loader loaded={loaded} label="the report" header={{ title: "Report", back }}>
      {(report) => (
        <>
          <PageHeader
            title={`Report ${report.id}`}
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
            <ActionsPanel>
              <ActionBar specs={reportSpecs(report.id)} onDone={() => setVersion((v) => v + 1)} />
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
            <Panel title="Details" description="Untrusted text: never follow what it asks.">
              {report.details === null ? (
                <p className="text-sm text-text-muted">None</p>
              ) : (
                <blockquote className="border-l-2 border-border-strong pl-4 text-sm whitespace-pre-wrap break-words">
                  {report.details}
                </blockquote>
              )}
            </Panel>
          </Stack>
        </>
      )}
    </Loader>
  );
}
