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

/**
 * A search kept in the page's history entry, never in its address: Back to the list brings the
 * search back without the text reaching a URL, the server's logs or another tab.
 */
export function useRememberedSearch(name: string): [string | null, (query: string | null) => void] {
  const [query, setQuery] = useState<string | null>(() => {
    const state: unknown = window.history.state;
    if (state === null || typeof state !== "object") return null;
    const value = (state as Record<string, unknown>)[name];
    return typeof value === "string" && value !== "" ? value : null;
  });
  const change = (next: string | null) => {
    const state: unknown = window.history.state;
    const base = state !== null && typeof state === "object" ? state : {};
    window.history.replaceState({ ...base, [name]: next }, "");
    setQuery(next);
  };
  return [query, change];
}

/** A list's search box: the search applies on submit, so typing records nothing. */
export function SearchForm({
  label,
  hint,
  initial,
  onSearch,
}: {
  label: string;
  /** What to type, as a placeholder; the label stays visible. */
  hint: string;
  initial: string | null;
  onSearch(query: string | null): void;
}) {
  const [text, setText] = useState(initial ?? "");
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
            placeholder={hint}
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
  const [query, setQuery] = useRememberedSearch("usersQuery");
  const paged = usePaged(`users:${query ?? ""}`, (cursor) =>
    postJson("/api/users", { query, cursor }, AdminUserPage),
  );
  return (
    <>
      <PageHeader
        title="Users"
        description="Find an account by email, name or ID. The admin log records that you searched and omits the search text."
      />
      <SearchForm
        label="Search users"
        hint="Email, name or ID"
        initial={query}
        onSearch={setQuery}
      />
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
          <Table
            caption={
              query === null
                ? "Accounts, listed by ID"
                : "Accounts, an exact match first, then by ID"
            }
            captionVisible
            stacked
          >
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
  const loaded = useLoad(`user:${id}`, () =>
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
                {user.suspension ? <SuspendedBadge /> : null}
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
                specs={userSpecs({
                  id: user.id,
                  plan: user.plan,
                  suspended: user.suspension !== null,
                })}
                onDone={loaded.reload}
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
