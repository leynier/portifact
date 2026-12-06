import {
  AdminArtifactDetail,
  type AdminArtifactItem,
  AdminArtifactPage,
  AdminTargetId,
} from "@portifact/contracts/admin";
import {
  Badge,
  Button,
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
  TextInput,
} from "@portifact/ui";
import { type FormEvent, useState } from "react";
import { artifactSpecs } from "../action-specs.ts";
import { ActionBar } from "../actions.tsx";
import { getJson, listPath } from "../api.ts";
import { bytes, count, date, yes } from "../format.ts";
import { Loader, PagedList, useLoad, usePaged } from "../parts.tsx";
import { Link, useNavigate, useSearch } from "../router.tsx";

const STATES = ["", "draft", "active", "archived", "suspended", "purging", "deleted"] as const;
const REGIONS = ["", "default", "eu"] as const;

/**
 * The Worker's rule for an ID, checked before the owner goes into the address bar or a request,
 * so a pasted email never reaches the history, a URL or the log.
 */
const isOwnerId = (value: string) => value === "" || AdminTargetId.safeParse(value).success;
const OWNER_ID_ERROR = "Use an account or workspace ID: letters, digits, hyphens and underscores.";

export function ArtifactTable({ items }: { items: AdminArtifactItem[] }) {
  return (
    <Table caption="Artifacts" stacked>
      <TableHead>
        <TableRow>
          <TableHeaderCell>Name</TableHeaderCell>
          <TableHeaderCell>State</TableHeaderCell>
          <TableHeaderCell>Region</TableHeaderCell>
          <TableHeaderCell>Size</TableHeaderCell>
          <TableHeaderCell>Owner</TableHeaderCell>
          <TableHeaderCell>Updated</TableHeaderCell>
        </TableRow>
      </TableHead>
      <TableBody>
        {items.map((item) => (
          <TableRow key={item.id} linked>
            <TableCell label="Name">
              <Link to={`/artifacts/${item.id}`} className={rowLinkClasses}>
                {item.name}
              </Link>
            </TableCell>
            <TableCell label="State" stack="inline">
              <Badge emphasis={item.state === "suspended" ? "strong" : "normal"}>
                {item.state}
              </Badge>
            </TableCell>
            <TableCell label="Region">{item.region}</TableCell>
            <TableCell label="Size">{item.bytes === null ? "None" : bytes(item.bytes)}</TableCell>
            <TableCell label="Owner">{item.ownerId}</TableCell>
            <TableCell label="Updated">{date(item.updatedAt)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export function ArtifactsScreen() {
  const search = useSearch();
  const navigate = useNavigate();
  const state = search.get("state") ?? "";
  const region = search.get("region") ?? "";
  const given = search.get("owner") ?? "";
  const ownerOk = isOwnerId(given);
  const owner = ownerOk ? given : "";
  const [ownerText, setOwnerText] = useState(given);
  const [ownerError, setOwnerError] = useState(ownerOk ? undefined : OWNER_ID_ERROR);
  const go = (next: { state?: string; region?: string; owner?: string }) =>
    navigate(listPath("/artifacts", { state, region, owner, ...next }));
  const paged = usePaged(`artifacts:${state}:${region}:${ownerOk ? owner : "!"}`, (cursor) =>
    ownerOk
      ? getJson(listPath("/api/artifacts", { state, region, owner, cursor }), AdminArtifactPage)
      : Promise.resolve({ items: [], next: null }),
  );
  const submitOwner = (event: FormEvent) => {
    event.preventDefault();
    const value = ownerText.trim();
    if (!isOwnerId(value)) {
      setOwnerError(OWNER_ID_ERROR);
      return;
    }
    setOwnerError(undefined);
    go({ owner: value });
  };
  return (
    <>
      <PageHeader
        title="Artifacts"
        description="Every region, newest region last. Filtering by owner is recorded in the admin log as a search."
      />
      <div className="mb-4 flex flex-wrap items-end gap-4">
        <div className="w-44">
          <Select
            label="State"
            value={state}
            options={STATES.map((value) => ({ value, label: value === "" ? "Any state" : value }))}
            onChange={(value) => go({ state: value })}
          />
        </div>
        <div className="w-44">
          <Select
            label="Region"
            value={region}
            options={REGIONS.map((value) => ({
              value,
              label: value === "" ? "Any region" : value,
            }))}
            onChange={(value) => go({ region: value })}
          />
        </div>
        <form onSubmit={submitOwner} className="flex items-end gap-2">
          <TextInput
            label="Owner ID"
            value={ownerText}
            maxLength={100}
            error={ownerError}
            onChange={(event) => setOwnerText(event.target.value)}
          />
          <Button intent="secondary" type="submit">
            Filter
          </Button>
        </form>
      </div>
      <PagedList paged={paged} label="artifacts" empty="No artifacts match.">
        {(items) => <ArtifactTable items={items} />}
      </PagedList>
    </>
  );
}

export function ArtifactScreen({ id }: { id: string }) {
  const [version, setVersion] = useState(0);
  const loaded = useLoad(`artifact:${id}:${version}`, () =>
    getJson(`/api/artifacts/${encodeURIComponent(id)}`, AdminArtifactDetail),
  );
  return (
    <Loader loaded={loaded} label="the artifact">
      {(artifact) => {
        const ownerPath =
          artifact.owner.kind === "workspace"
            ? `/workspaces/${artifact.ownerId}`
            : `/users/${artifact.ownerId}`;
        const version = artifact.currentVersion;
        return (
          <>
            <PageHeader
              title={artifact.name}
              back={<Link to="/artifacts">Artifacts</Link>}
              meta={
                <>
                  <Badge emphasis={artifact.state === "suspended" ? "strong" : "normal"}>
                    {artifact.state}
                  </Badge>
                  <Badge emphasis="subtle">{artifact.accessMode}</Badge>
                  {artifact.hold ? <Badge emphasis="strong">Legal hold</Badge> : null}
                </>
              }
              description="Metadata only: never its files, comments, attachments, documents, readers or who opened it."
            />
            <div className="flex flex-col gap-6">
              <Panel title="Artifact">
                <DetailList
                  framed={false}
                  items={[
                    { term: "ID", detail: artifact.id },
                    { term: "Type", detail: artifact.type },
                    { term: "Region", detail: artifact.region },
                    {
                      term: "Owner",
                      detail: (
                        <Link to={ownerPath}>
                          {artifact.owner.label ?? artifact.ownerId} ({artifact.owner.kind})
                        </Link>
                      ),
                    },
                    { term: "Created", detail: date(artifact.createdAt) },
                    { term: "Updated", detail: date(artifact.updatedAt) },
                    { term: "Expires", detail: date(artifact.expiresAt) },
                    { term: "Archived", detail: date(artifact.archivedAt) },
                    { term: "Purge", detail: date(artifact.purgeAt) },
                    { term: "Pinned", detail: yes(artifact.pinned) },
                    { term: "Comments", detail: artifact.annotations },
                    { term: "Portifact bar", detail: yes(artifact.bar) },
                    { term: "Custom domain", detail: artifact.customHost ?? "None" },
                    { term: "Suspension", detail: artifact.suspensionReason ?? "None" },
                    {
                      term: "Legal hold",
                      detail: artifact.hold
                        ? `Since ${date(artifact.hold.since)}, until ${artifact.hold.until === null ? "released" : date(artifact.hold.until)}`
                        : "None",
                    },
                  ]}
                />
              </Panel>
              <Panel title="Actions">
                <ActionBar
                  specs={artifactSpecs(artifact.id)}
                  onDone={() => setVersion((v) => v + 1)}
                />
              </Panel>
              <Panel title="Versions and size">
                <DetailList
                  framed={false}
                  items={[
                    { term: "Committed versions", detail: count(artifact.versions) },
                    {
                      term: "Current version",
                      detail: version
                        ? `Version ${version.number}, ${bytes(version.publishedBytes)} published, ${bytes(version.sourceBytes)} of sources, committed ${date(version.committedAt)}`
                        : "None",
                    },
                  ]}
                />
              </Panel>
              <Panel title="Counts">
                <DetailList
                  framed={false}
                  items={[
                    { term: "Readers", detail: count(artifact.counts.readers) },
                    { term: "Share links", detail: count(artifact.counts.shareLinks) },
                    { term: "Comment threads", detail: count(artifact.counts.threads) },
                    { term: "Comment messages", detail: count(artifact.counts.messages) },
                    {
                      term: "Access log openings",
                      detail:
                        artifact.counts.openings === null
                          ? "Not available"
                          : count(artifact.counts.openings),
                    },
                    {
                      term: "Page views",
                      detail:
                        artifact.counts.views === null
                          ? "Not available"
                          : count(artifact.counts.views),
                    },
                    {
                      term: "Artifact data",
                      detail: artifact.data
                        ? `${bytes(artifact.data.bytes)} reported, writers ${artifact.data.writers}`
                        : "None",
                    },
                  ]}
                />
              </Panel>
            </div>
          </>
        );
      }}
    </Loader>
  );
}
