import { AdminWorkspaceDetail, AdminWorkspacePage } from "@portifact/contracts/admin";
import {
  DetailList,
  PageHeader,
  Panel,
  rowLinkClasses,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
} from "@portifact/ui";
import { useState } from "react";
import { createWorkspaceSpec, workspaceSpecs } from "../action-specs.ts";
import { ActionBar } from "../actions.tsx";
import { getJson, postJson } from "../api.ts";
import { count, date } from "../format.ts";
import { Loader, PagedList, PlanPanel, useLoad, usePaged } from "../parts.tsx";
import { Link } from "../router.tsx";
import { SearchForm } from "./users.tsx";

export function WorkspacesScreen() {
  const [query, setQuery] = useState<string | null>(null);
  const paged = usePaged(`workspaces:${query ?? ""}`, (cursor) =>
    postJson("/api/workspaces", { query, cursor }, AdminWorkspacePage),
  );
  return (
    <>
      <PageHeader
        title="Workspaces"
        description="Search by slug, name or workspace ID. Each search is recorded in the admin log, without what was searched for."
      />
      <div className="mb-4">
        <Panel title="Actions">
          <ActionBar
            specs={[createWorkspaceSpec]}
            onDone={() => setQuery((q) => (q === null ? "" : null))}
          />
        </Panel>
      </div>
      <SearchForm label="Search workspaces" onSearch={setQuery} />
      <PagedList paged={paged} label="workspaces" empty="No workspaces match.">
        {(items) => (
          <Table caption="Workspaces" stacked>
            <TableHead>
              <TableRow>
                <TableHeaderCell>Slug</TableHeaderCell>
                <TableHeaderCell>Name</TableHeaderCell>
                <TableHeaderCell>Region</TableHeaderCell>
                <TableHeaderCell>Members</TableHeaderCell>
                <TableHeaderCell>Created</TableHeaderCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {items.map((item) => (
                <TableRow key={item.id} linked>
                  <TableCell label="Slug">
                    <Link to={`/workspaces/${item.id}`} className={rowLinkClasses}>
                      {item.slug}
                    </Link>
                  </TableCell>
                  <TableCell label="Name">{item.name}</TableCell>
                  <TableCell label="Region">{item.region}</TableCell>
                  <TableCell label="Members">{count(item.members)}</TableCell>
                  <TableCell label="Created">{date(item.createdAt)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </PagedList>
    </>
  );
}

export function WorkspaceScreen({ id }: { id: string }) {
  const [version, setVersion] = useState(0);
  const loaded = useLoad(`workspace:${id}:${version}`, () =>
    getJson(`/api/workspaces/${encodeURIComponent(id)}`, AdminWorkspaceDetail),
  );
  return (
    <Loader loaded={loaded} label="the workspace">
      {(ws) => (
        <>
          <PageHeader title={ws.name} back={<Link to="/workspaces">Workspaces</Link>} />
          <div className="flex flex-col gap-6">
            <Panel title="Workspace">
              <DetailList
                framed={false}
                items={[
                  { term: "Slug", detail: ws.slug },
                  { term: "ID", detail: ws.id },
                  { term: "Region", detail: ws.region },
                  { term: "Created", detail: date(ws.createdAt) },
                  {
                    term: "Created by",
                    detail: <Link to={`/users/${ws.createdBy}`}>{ws.createdBy}</Link>,
                  },
                  { term: "Members", detail: count(ws.members) },
                  { term: "Pending invitations", detail: count(ws.invitations) },
                  {
                    term: "Artifacts",
                    detail: (
                      <Link to={`/artifacts?owner=${encodeURIComponent(ws.id)}`}>
                        {count(ws.artifacts)}
                      </Link>
                    ),
                  },
                ]}
              />
            </Panel>
            <Panel title="Actions">
              <ActionBar
                specs={workspaceSpecs(ws.id, ws.slug)}
                onDone={() => setVersion((v) => v + 1)}
              />
            </Panel>
            <PlanPanel plan={ws.plan} />
            <Panel title="Members" flush>
              <Table caption="Workspace members" variant="flush" stacked>
                <TableHead>
                  <TableRow>
                    <TableHeaderCell>Email</TableHeaderCell>
                    <TableHeaderCell>Name</TableHeaderCell>
                    <TableHeaderCell>Role</TableHeaderCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {ws.memberList.map((member) => (
                    <TableRow key={member.userId} linked>
                      <TableCell label="Email">
                        <Link to={`/users/${member.userId}`} className={rowLinkClasses}>
                          {member.email}
                        </Link>
                      </TableCell>
                      <TableCell label="Name">{member.name}</TableCell>
                      <TableCell label="Role">{member.role}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Panel>
            {ws.membersMore ? (
              <p className="text-sm text-text-muted">
                Only the first {ws.memberList.length} members are listed.
              </p>
            ) : null}
          </div>
        </>
      )}
    </Loader>
  );
}
