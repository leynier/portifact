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
import { createWorkspaceSpec, workspaceSpecs } from "../action-specs.ts";
import { ActionBar } from "../actions.tsx";
import { getJson, postJson } from "../api.ts";
import { count, date, plural } from "../format.ts";
import {
  ActionsPanel,
  Columns,
  CopyId,
  Fact,
  Id,
  Loader,
  PagedList,
  PlanPanel,
  Stack,
  useLoad,
  usePaged,
} from "../parts.tsx";
import { Link } from "../router.tsx";
import { SearchForm, useRememberedSearch } from "./users.tsx";

export function WorkspacesScreen() {
  const [query, setQuery] = useRememberedSearch("workspacesQuery");
  const paged = usePaged(`workspaces:${query ?? ""}`, (cursor) =>
    postJson("/api/workspaces", { query, cursor }, AdminWorkspacePage),
  );
  return (
    <>
      <PageHeader
        title="Workspaces"
        description="Find a workspace by slug, name or ID. The admin log records that you searched and omits the search text."
        actions={
          // A region of its own, so the action is found by name like a detail page's.
          <section aria-label="Actions">
            <ActionBar specs={[createWorkspaceSpec]} onDone={paged.reload} />
          </section>
        }
      />
      <SearchForm
        label="Search workspaces"
        hint="Slug, name or ID"
        initial={query}
        onSearch={setQuery}
      />
      <PagedList
        paged={paged}
        label="workspaces"
        empty="No workspaces match."
        emptyHint={
          query === null
            ? "Only the operator creates workspaces, with the Create workspace action."
            : "Try the slug or the workspace ID."
        }
      >
        {(items) => (
          <Table
            caption={
              query === null
                ? "Workspaces, listed by ID"
                : "Workspaces, an exact match first, then by ID"
            }
            captionVisible
            stacked
          >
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
                    <Link to={`/workspaces/${item.id}`} className={`font-medium ${rowLinkClasses}`}>
                      {item.slug}
                    </Link>
                  </TableCell>
                  <TableCell label="Name">{item.name}</TableCell>
                  <TableCell label="Region" stack="inline">
                    <Fact>{item.region}</Fact>
                  </TableCell>
                  <TableCell label="Members">
                    <span className="tabular-nums">{count(item.members)}</span>
                  </TableCell>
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
  const loaded = useLoad(`workspace:${id}`, () =>
    getJson(`/api/workspaces/${encodeURIComponent(id)}`, AdminWorkspaceDetail),
  );
  const back = <Link to="/workspaces">Workspaces</Link>;
  return (
    <Loader loaded={loaded} label="the workspace" header={{ title: "Workspace", back }}>
      {(ws) => (
        <>
          <PageHeader
            title={ws.name}
            back={back}
            meta={
              <>
                <Fact>{ws.plan.plan} plan</Fact>
                <Fact>Region {ws.region}</Fact>
                <Fact>{plural(ws.members, "member")}</Fact>
              </>
            }
            description={
              <div className="flex flex-col gap-2">
                <Id>{ws.slug}</Id>
                <CopyId label="Workspace ID" id={ws.id} />
              </div>
            }
          />
          <Stack>
            <ActionsPanel>
              <ActionBar specs={workspaceSpecs(ws.id, ws.slug, ws.plan)} onDone={loaded.reload} />
            </ActionsPanel>
            <Columns>
              <Panel title="Workspace">
                <DetailList
                  framed={false}
                  items={[
                    { term: "Slug", detail: <Id>{ws.slug}</Id> },
                    { term: "ID", detail: <Id>{ws.id}</Id> },
                    { term: "Region", detail: ws.region },
                    { term: "Created", detail: date(ws.createdAt) },
                    {
                      term: "Created by",
                      detail: (
                        <Link to={`/users/${ws.createdBy}`}>
                          <Id>{ws.createdBy}</Id>
                        </Link>
                      ),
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
              <PlanPanel plan={ws.plan} />
            </Columns>
            <Panel
              title="Members"
              description={
                ws.membersMore
                  ? `Only the first ${ws.memberList.length} members are listed.`
                  : undefined
              }
              flush={ws.memberList.length > 0}
            >
              {ws.memberList.length === 0 ? (
                <p className="text-sm text-text-muted">No members.</p>
              ) : (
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
                          <Link
                            to={`/users/${member.userId}`}
                            className={`font-medium ${rowLinkClasses}`}
                          >
                            {member.email}
                          </Link>
                        </TableCell>
                        <TableCell label="Name">{member.name}</TableCell>
                        <TableCell label="Role" stack="inline">
                          <Fact>{member.role}</Fact>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </Panel>
          </Stack>
        </>
      )}
    </Loader>
  );
}
