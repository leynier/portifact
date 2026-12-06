import { AdminUserDetail, AdminUserPage } from "@portifact/contracts/admin";
import {
  Badge,
  DetailList,
  PageHeader,
  Panel,
  rowLinkClasses,
  SearchField,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
} from "@portifact/ui";
import { type FormEvent, useState } from "react";
import { userSpecs } from "../action-specs.ts";
import { ActionBar } from "../actions.tsx";
import { getJson, postJson } from "../api.ts";
import { count, date, yes } from "../format.ts";
import { Loader, PagedList, PlanPanel, useLoad, usePaged } from "../parts.tsx";
import { Link } from "../router.tsx";
import { ArtifactTable } from "./artifacts.tsx";

/** A list's search box: the search applies on submit, so typing records nothing. */
export function SearchForm({
  label,
  onSearch,
}: {
  label: string;
  onSearch(query: string | null): void;
}) {
  const [text, setText] = useState("");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSearch(text.trim() === "" ? null : text.trim());
  };
  return (
    <search className="mb-4 block max-w-md">
      <form onSubmit={submit}>
        <SearchField
          label={label}
          value={text}
          maxLength={200}
          clearLabel="Clear the search"
          onChange={(event) => setText(event.target.value)}
          onClear={() => {
            setText("");
            onSearch(null);
          }}
        />
      </form>
    </search>
  );
}

export function UsersScreen() {
  const [query, setQuery] = useState<string | null>(null);
  const paged = usePaged(`users:${query ?? ""}`, (cursor) =>
    postJson("/api/users", { query, cursor }, AdminUserPage),
  );
  return (
    <>
      <PageHeader
        title="Users"
        description="Search by email, name or account ID. Each search is recorded in the admin log, without what was searched for."
      />
      <SearchForm label="Search users" onSearch={setQuery} />
      <PagedList paged={paged} label="users" empty="No accounts match.">
        {(items) => (
          <Table caption="Accounts" stacked>
            <TableHead>
              <TableRow>
                <TableHeaderCell>Email</TableHeaderCell>
                <TableHeaderCell>Name</TableHeaderCell>
                <TableHeaderCell>ID</TableHeaderCell>
                <TableHeaderCell>Created</TableHeaderCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {items.map((item) => (
                <TableRow key={item.id} linked>
                  <TableCell label="Email">
                    <Link to={`/users/${item.id}`} className={rowLinkClasses}>
                      {item.email}
                    </Link>
                  </TableCell>
                  <TableCell label="Name">{item.name}</TableCell>
                  <TableCell label="ID">{item.id}</TableCell>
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

export function UserScreen({ id }: { id: string }) {
  const [version, setVersion] = useState(0);
  const loaded = useLoad(`user:${id}:${version}`, () =>
    getJson(`/api/users/${encodeURIComponent(id)}`, AdminUserDetail),
  );
  return (
    <Loader loaded={loaded} label="the account">
      {(user) => (
        <>
          <PageHeader
            title={user.email}
            back={<Link to="/users">Users</Link>}
            meta={
              user.suspension ? (
                <Badge emphasis="strong">Suspended: {user.suspension.reason}</Badge>
              ) : (
                <Badge>Not suspended</Badge>
              )
            }
          />
          <div className="flex flex-col gap-6">
            <Panel title="Account">
              <DetailList
                framed={false}
                items={[
                  { term: "Name", detail: user.name },
                  { term: "ID", detail: user.id },
                  { term: "Email verified", detail: yes(user.emailVerified) },
                  { term: "Created", detail: date(user.createdAt) },
                  { term: "Terms accepted", detail: user.termsVersion ?? "None" },
                  { term: "Active sessions", detail: count(user.activeSessions) },
                ]}
              />
            </Panel>
            <Panel title="Actions">
              <ActionBar specs={userSpecs(user.id)} onDone={() => setVersion((v) => v + 1)} />
            </Panel>
            <PlanPanel plan={user.plan} />
            <Panel title="Workspaces">
              {user.workspaces.length === 0 ? (
                <p className="text-sm text-text-muted">Not a member of any workspace.</p>
              ) : (
                <ul className="flex flex-col gap-2 text-sm">
                  {user.workspaces.map((ws) => (
                    <li key={ws.id}>
                      <Link to={`/workspaces/${ws.id}`}>{ws.name}</Link> ({ws.slug}, {ws.role},
                      region {ws.region})
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
            <Panel title="Personal artifacts">
              {user.artifacts.length === 0 ? (
                <p className="text-sm text-text-muted">No artifacts in the personal space.</p>
              ) : (
                <div className="flex flex-col gap-3">
                  <ArtifactTable items={user.artifacts} />
                  {user.artifactsNext !== null ? (
                    <Link to={`/artifacts?owner=${encodeURIComponent(user.id)}`}>
                      All of this account's artifacts
                    </Link>
                  ) : null}
                </div>
              )}
            </Panel>
          </div>
        </>
      )}
    </Loader>
  );
}
