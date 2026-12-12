import { AdminUserDetail, AdminUserPage } from "@portifact/contracts/admin";
import {
  Badge,
  Button,
  Callout,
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
import { BadgeCheck } from "lucide-react";
import { type FormEvent, useState } from "react";
import { userSpecs } from "../action-specs.ts";
import { ActionBar } from "../actions.tsx";
import { getJson, postJson } from "../api.ts";
import { count, date, plural, yes } from "../format.ts";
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
  SuspendedBadge,
  useLoad,
  usePaged,
} from "../parts.tsx";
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
    <search className="mb-4 block max-w-xl">
      <form onSubmit={submit} className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <SearchField
            label={label}
            labelVisible={false}
            placeholder={label}
            enterKeyHint="search"
            value={text}
            maxLength={200}
            clearLabel="Clear the search"
            onChange={(event) => setText(event.target.value)}
            onClear={() => {
              setText("");
              onSearch(null);
            }}
          />
        </div>
        <Button size="sm" type="submit">
          Search
        </Button>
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
        description="Find an account by email, name or ID. The admin log records that you searched and omits the search text."
      />
      <SearchForm label="Search users" onSearch={setQuery} />
      <PagedList
        paged={paged}
        label="users"
        empty="No accounts match."
        emptyHint={
          query === null
            ? "Accounts appear here once someone signs up."
            : "Try the whole email address or the account ID."
        }
      >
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
                    <Link to={`/users/${item.id}`} className={`font-medium ${rowLinkClasses}`}>
                      {item.email}
                    </Link>
                  </TableCell>
                  <TableCell label="Name">{item.name}</TableCell>
                  <TableCell label="ID">
                    <Id>{item.id}</Id>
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

export function UserScreen({ id }: { id: string }) {
  const [version, setVersion] = useState(0);
  const loaded = useLoad(`user:${id}:${version}`, () =>
    getJson(`/api/users/${encodeURIComponent(id)}`, AdminUserDetail),
  );
  const back = <Link to="/users">Users</Link>;
  return (
    <Loader loaded={loaded} label="the account" header={{ title: "Account", back }}>
      {(user) => (
        <>
          <PageHeader
            title={user.email}
            back={back}
            meta={
              <>
                {user.suspension ? <SuspendedBadge /> : <Badge>Not suspended</Badge>}
                <Fact>{user.plan.plan} plan</Fact>
                {user.emailVerified ? (
                  <Badge emphasis="subtle" icon={<BadgeCheck className="size-3.5" />}>
                    Email verified
                  </Badge>
                ) : (
                  <Badge emphasis="quiet">Email not verified</Badge>
                )}
              </>
            }
            description={
              <div className="flex flex-col gap-2">
                <span>{user.name}</span>
                <CopyId label="Account ID" id={user.id} />
              </div>
            }
          />
          <Stack>
            {user.suspension ? (
              <Callout tone="error" title="Account suspended" live={false}>
                Since {date(user.suspension.since)}. Reason: {user.suspension.reason}
              </Callout>
            ) : null}
            <ActionsPanel>
              <ActionBar
                specs={userSpecs(user.id, user.plan)}
                onDone={() => setVersion((v) => v + 1)}
              />
            </ActionsPanel>
            <Columns>
              <Panel title="Account">
                <DetailList
                  framed={false}
                  items={[
                    { term: "Name", detail: user.name },
                    { term: "ID", detail: <Id>{user.id}</Id> },
                    { term: "Email verified", detail: yes(user.emailVerified) },
                    { term: "Created", detail: date(user.createdAt) },
                    { term: "Terms accepted", detail: user.termsVersion ?? "None" },
                    { term: "Active sessions", detail: count(user.activeSessions) },
                  ]}
                />
              </Panel>
              <PlanPanel plan={user.plan} />
            </Columns>
            <Panel
              title="Workspaces"
              description={
                user.workspaces.length > 0
                  ? plural(user.workspaces.length, "membership")
                  : undefined
              }
              flush={user.workspaces.length > 0}
            >
              {user.workspaces.length === 0 ? (
                <p className="text-sm text-text-muted">Not a member of any workspace.</p>
              ) : (
                <Table caption="Workspaces of this account" variant="flush" stacked>
                  <TableHead>
                    <TableRow>
                      <TableHeaderCell>Name</TableHeaderCell>
                      <TableHeaderCell>Slug</TableHeaderCell>
                      <TableHeaderCell>Role</TableHeaderCell>
                      <TableHeaderCell>Region</TableHeaderCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {user.workspaces.map((ws) => (
                      <TableRow key={ws.id} linked>
                        <TableCell label="Name">
                          <Link
                            to={`/workspaces/${ws.id}`}
                            className={`font-medium ${rowLinkClasses}`}
                          >
                            {ws.name}
                          </Link>
                        </TableCell>
                        <TableCell label="Slug">
                          <Id>{ws.slug}</Id>
                        </TableCell>
                        <TableCell label="Role" stack="inline">
                          <Fact>{ws.role}</Fact>
                        </TableCell>
                        <TableCell label="Region" stack="inline">
                          <Fact>{ws.region}</Fact>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </Panel>
            <Panel
              title="Personal artifacts"
              actions={
                user.artifactsNext !== null ? (
                  <Link to={`/artifacts?owner=${encodeURIComponent(user.id)}`}>
                    All of this account's artifacts
                  </Link>
                ) : undefined
              }
            >
              {user.artifacts.length === 0 ? (
                <p className="text-sm text-text-muted">No artifacts in the personal space.</p>
              ) : (
                <ArtifactTable items={user.artifacts} variant="flush" />
              )}
            </Panel>
          </Stack>
        </>
      )}
    </Loader>
  );
}
