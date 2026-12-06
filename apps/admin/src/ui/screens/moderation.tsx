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
import { Loader, PagedList, useLoad, usePaged } from "../parts.tsx";
import { Link } from "../router.tsx";

const STATUSES = ["open", "actioned", "dismissed", ""] as const;

/** A target of a suspension or hold, linked to its detail page. */
function TargetLink({ kind, id }: { kind: "artifact" | "account"; id: string }) {
  return <Link to={kind === "artifact" ? `/artifacts/${id}` : `/users/${id}`}>{id}</Link>;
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
        description="Reports, open suspensions and legal holds. Acting on them stays with the operator tool."
      />
      <div className="flex flex-col gap-6">
        <Panel
          title="Abuse reports"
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
          <PagedList paged={reports} label="reports" empty="No reports.">
            {(items) => (
              <Table caption="Reports" variant="flush" stacked>
                <TableHead>
                  <TableRow>
                    <TableHeaderCell>Received</TableHeaderCell>
                    <TableHeaderCell>Status</TableHeaderCell>
                    <TableHeaderCell>Reason</TableHeaderCell>
                    <TableHeaderCell>Artifact</TableHeaderCell>
                    <TableHeaderCell>Full notice</TableHeaderCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {items.map((report) => (
                    <TableRow key={report.id} linked>
                      <TableCell label="Received">
                        <Link to={`/moderation/reports/${report.id}`} className={rowLinkClasses}>
                          {date(report.createdAt)}
                        </Link>
                      </TableCell>
                      <TableCell label="Status" stack="inline">
                        <Badge emphasis={report.status === "open" ? "strong" : "quiet"}>
                          {report.status}
                        </Badge>
                      </TableCell>
                      <TableCell label="Reason">{report.reason}</TableCell>
                      <TableCell label="Artifact">{report.artifactId}</TableCell>
                      <TableCell label="Full notice">{yes(report.confirmed)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </PagedList>
        </Panel>
        <Panel title="Open suspensions">
          <PagedList paged={suspensions} label="suspensions" empty="No open suspensions.">
            {(items) => (
              <Table caption="Suspensions" variant="flush" stacked>
                <TableHead>
                  <TableRow>
                    <TableHeaderCell>Target</TableHeaderCell>
                    <TableHeaderCell>Kind</TableHeaderCell>
                    <TableHeaderCell>Reason</TableHeaderCell>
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
                      <TableCell label="Reason">{item.reason}</TableCell>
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
          <PagedList paged={holds} label="holds" empty="No legal holds.">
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
                      <TableCell label="Owner">{hold.ownerId}</TableCell>
                      <TableCell label="Region">{hold.region}</TableCell>
                      <TableCell label="Since">{date(hold.createdAt)}</TableCell>
                      <TableCell label="Until">
                        {hold.releasedAt !== null
                          ? `Released ${date(hold.releasedAt)}`
                          : hold.releaseAt === null
                            ? "Until released"
                            : date(hold.releaseAt)}
                      </TableCell>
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

export function ReportScreen({ id }: { id: string }) {
  const [version, setVersion] = useState(0);
  const loaded = useLoad(`report:${id}:${version}`, () =>
    getJson(`/api/reports/${encodeURIComponent(id)}`, AdminReportDetail),
  );
  return (
    <Loader loaded={loaded} label="the report">
      {(report) => (
        <>
          <PageHeader
            title={`Report ${report.id}`}
            back={<Link to="/moderation">Moderation</Link>}
            meta={
              <Badge emphasis={report.status === "open" ? "strong" : "quiet"}>
                {report.status}
              </Badge>
            }
            description="The reporter's own words: untrusted text, shown as it was sent."
          />
          <div className="mb-6">
            <Panel title="Actions">
              <ActionBar specs={reportSpecs(report.id)} onDone={() => setVersion((v) => v + 1)} />
            </Panel>
          </div>
          <Panel title="Report">
            <DetailList
              framed={false}
              items={[
                { term: "Received", detail: date(report.createdAt) },
                { term: "Artifact", detail: <TargetLink kind="artifact" id={report.artifactId} /> },
                { term: "Reason", detail: report.reason },
                { term: "Full notice", detail: yes(report.confirmed) },
                { term: "Reported address", detail: report.address ?? "None" },
                { term: "Reporter's name", detail: report.reporterName ?? "None" },
                { term: "Reporter left an email", detail: yes(report.hasEmail) },
                { term: "Language", detail: report.locale ?? "en" },
                {
                  term: "Details",
                  detail: (
                    <p className="whitespace-pre-wrap break-words">{report.details ?? "None"}</p>
                  ),
                },
                { term: "Resolved", detail: date(report.resolvedAt) },
                { term: "Outcome email", detail: report.outcomeNotice ?? "None" },
              ]}
            />
          </Panel>
        </>
      )}
    </Loader>
  );
}
