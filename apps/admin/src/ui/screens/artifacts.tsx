import {
  AdminArtifactDetail,
  type AdminArtifactItem,
  AdminArtifactPage,
  AdminTargetId,
} from "@portifact/contracts/admin";
import {
  Badge,
  Button,
  Callout,
  DetailList,
  PageHeader,
  Panel,
  rowControlClasses,
  rowLinkClasses,
  SearchField,
  Select,
  StatGrid,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
} from "@portifact/ui";
import { Pin } from "lucide-react";
import { type FormEvent, useState } from "react";
import { artifactSpecs } from "../action-specs.ts";
import { ActionBar } from "../actions.tsx";
import { getJson, listPath } from "../api.ts";
import { bytes, count, date, yes } from "../format.ts";
import {
  ActionsPanel,
  ArtifactStateBadge,
  Columns,
  CopyId,
  Fact,
  HoldBadge,
  Id,
  Loader,
  OwnerLink,
  ownerPath,
  PagedList,
  Stack,
  useLoad,
  usePaged,
} from "../parts.tsx";
import { Link, useNavigate, useSearch } from "../router.tsx";

const STATES = ["", "draft", "active", "archived", "suspended", "purging", "deleted"] as const;
const REGIONS = ["", "default", "eu"] as const;

/**
 * The Worker's rule for an ID, checked before the owner goes into the address bar or a request,
 * so a pasted email never reaches the history, a URL or the log.
 */
const isOwnerId = (value: string) => value === "" || AdminTargetId.safeParse(value).success;
const OWNER_ID_ERROR = "Use an account or workspace ID: letters, digits, hyphens and underscores.";
const ARTIFACT_ID_ERROR = "Use an artifact ID: letters, digits, hyphens and underscores.";

export function ArtifactTable({
  items,
  variant = "framed",
  caption = "Artifacts",
  captionVisible = false,
}: {
  items: AdminArtifactItem[];
  variant?: "framed" | "flush";
  caption?: string;
  captionVisible?: boolean;
}) {
  return (
    <Table caption={caption} captionVisible={captionVisible} variant={variant} stacked>
      <TableHead>
        <TableRow>
          <TableHeaderCell>Name</TableHeaderCell>
          <TableHeaderCell>State</TableHeaderCell>
          <TableHeaderCell>Access</TableHeaderCell>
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
              <Link to={`/artifacts/${item.id}`} className={`font-medium ${rowLinkClasses}`}>
                {item.name}
              </Link>
              <span className="mt-0.5 block text-text-muted">
                <Id>{item.id}</Id>
              </span>
            </TableCell>
            <TableCell label="State" stack="inline">
              <ArtifactStateBadge state={item.state} />
            </TableCell>
            <TableCell label="Access" stack="inline">
              <Fact>{item.accessMode}</Fact>
            </TableCell>
            <TableCell label="Region" stack="inline">
              <Fact>{item.region}</Fact>
            </TableCell>
            <TableCell label="Size">
              <span className="tabular-nums">
                {item.bytes === null ? "None" : bytes(item.bytes)}
              </span>
            </TableCell>
            <TableCell label="Owner">
              <OwnerLink id={item.ownerId} className={rowControlClasses} />
            </TableCell>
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
  const filtered = state !== "" || region !== "" || given !== "";
  const [openText, setOpenText] = useState("");
  const [openError, setOpenError] = useState<string | undefined>(undefined);
  const submitOpen = (event: FormEvent) => {
    event.preventDefault();
    const value = openText.trim();
    if (value === "" || !AdminTargetId.safeParse(value).success) {
      setOpenError(ARTIFACT_ID_ERROR);
      return;
    }
    setOpenError(undefined);
    // The detail page records its view in the admin log, as any other opening does.
    navigate(`/artifacts/${encodeURIComponent(value)}`);
  };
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
        description="Browse artifacts across regions, with the newest region last. Filtering by owner records a search in the admin log."
      />
      <form onSubmit={submitOpen} noValidate className="mb-4 flex max-w-xl items-start gap-2">
        <div className="min-w-0 flex-1">
          <SearchField
            label="Open by ID"
            value={openText}
            maxLength={100}
            error={openError}
            autoComplete="off"
            spellCheck={false}
            clearLabel="Clear artifact ID"
            onChange={(event) => {
              setOpenText(event.target.value);
              setOpenError(undefined);
            }}
            onClear={() => {
              setOpenText("");
              setOpenError(undefined);
            }}
          />
        </div>
        <Button size="sm" type="submit">
          Open
        </Button>
      </form>
      <div className="mb-4 flex flex-wrap items-start justify-end gap-2">
        <form onSubmit={submitOwner} className="flex min-w-0 flex-1 basis-64 items-start gap-2">
          <div className="min-w-0 flex-1">
            <SearchField
              label="Owner ID"
              value={ownerText}
              maxLength={100}
              error={ownerError}
              clearLabel="Clear owner ID"
              onChange={(event) => setOwnerText(event.target.value)}
              onClear={() => {
                setOwnerText("");
                setOwnerError(undefined);
                if (given) go({ owner: "" });
              }}
            />
          </div>
          <Button size="sm" type="submit">
            Filter
          </Button>
        </form>
        <div className="flex max-w-full flex-wrap items-center justify-end gap-2">
          <Select
            label="State"
            variant="compact"
            active={state !== ""}
            value={state}
            options={STATES.map((value) => ({ value, label: value === "" ? "Any" : value }))}
            onChange={(value) => go({ state: value })}
          />
          <Select
            label="Region"
            variant="compact"
            active={region !== ""}
            value={region}
            options={REGIONS.map((value) => ({
              value,
              label: value === "" ? "Any" : value,
            }))}
            onChange={(value) => go({ region: value })}
          />
          {filtered ? (
            <Button
              intent="ghost"
              size="sm"
              onClick={() => {
                setOwnerText("");
                setOwnerError(undefined);
                navigate("/artifacts");
              }}
            >
              Clear filters
            </Button>
          ) : null}
        </div>
      </div>
      <PagedList
        paged={paged}
        label="artifacts"
        empty="No artifacts match."
        emptyHint={filtered ? "Change or clear the filters to see more." : undefined}
      >
        {(items) => (
          <ArtifactTable
            items={items}
            captionVisible
            caption={given === "" ? "Artifacts, listed by ID" : "Artifacts, listed by state"}
          />
        )}
      </PagedList>
    </>
  );
}

export function ArtifactScreen({ id }: { id: string }) {
  const loaded = useLoad(`artifact:${id}`, () =>
    getJson(`/api/artifacts/${encodeURIComponent(id)}`, AdminArtifactDetail),
  );
  const back = <Link to="/artifacts">Artifacts</Link>;
  return (
    <Loader loaded={loaded} label="the artifact" header={{ title: "Artifact", back }}>
      {(artifact) => {
        const current = artifact.currentVersion;
        const hold = artifact.hold;
        const counted = (value: number | null) => (value === null ? "Not available" : count(value));
        return (
          <>
            <PageHeader
              title={artifact.name}
              back={back}
              meta={
                <>
                  <ArtifactStateBadge state={artifact.state} />
                  {hold ? <HoldBadge /> : null}
                  <Fact>{artifact.accessMode}</Fact>
                  <Fact>{artifact.type}</Fact>
                  <Fact>{artifact.region}</Fact>
                  {artifact.pinned ? (
                    <Badge emphasis="subtle" icon={<Pin className="size-3.5" />}>
                      Pinned
                    </Badge>
                  ) : null}
                </>
              }
              description={
                <div className="flex flex-col gap-2">
                  <span>
                    Metadata only: never its files, comments, attachments, documents, readers or who
                    opened it.
                  </span>
                  <CopyId label="Artifact ID" id={artifact.id} />
                </div>
              }
            />
            <Stack>
              {artifact.suspensionReason !== null ? (
                <Callout tone="error" title="Suspended" live={false}>
                  Reason: {artifact.suspensionReason}
                </Callout>
              ) : null}
              {hold ? (
                <Callout title="Under a legal hold" live={false}>
                  Since {date(hold.since)},{" "}
                  {hold.until === null ? "until released" : `until ${date(hold.until)}`}. Its
                  managers cannot delete it or read its content.
                </Callout>
              ) : null}
              <ActionsPanel>
                <ActionBar
                  specs={artifactSpecs({
                    id: artifact.id,
                    state: artifact.state,
                    held: hold !== null,
                  })}
                  onDone={loaded.reload}
                />
              </ActionsPanel>
              <StatGrid
                columns={6}
                items={[
                  { label: "Readers", value: count(artifact.counts.readers) },
                  { label: "Share links", value: count(artifact.counts.shareLinks) },
                  { label: "Comment threads", value: count(artifact.counts.threads) },
                  { label: "Comment messages", value: count(artifact.counts.messages) },
                  { label: "Access log openings", value: counted(artifact.counts.openings) },
                  { label: "Page views", value: counted(artifact.counts.views) },
                ]}
              />
              <Columns>
                <Panel title="Artifact">
                  <DetailList
                    framed={false}
                    items={[
                      { term: "ID", detail: <Id>{artifact.id}</Id> },
                      { term: "Type", detail: artifact.type },
                      { term: "Region", detail: artifact.region },
                      {
                        term: "Owner",
                        detail: (
                          <span className="flex flex-col gap-1">
                            <span className="flex flex-wrap items-center gap-2">
                              <Link to={ownerPath(artifact.ownerId)}>
                                {artifact.owner.label ?? artifact.ownerId}
                              </Link>
                              <Fact>{artifact.owner.kind}</Fact>
                            </span>
                            {artifact.owner.name ? (
                              <span className="text-text-muted">{artifact.owner.name}</span>
                            ) : null}
                            <Id>{artifact.ownerId}</Id>
                          </span>
                        ),
                      },
                      { term: "Access", detail: artifact.accessMode },
                      { term: "Comments", detail: artifact.annotations },
                      { term: "Portifact bar", detail: yes(artifact.bar) },
                      { term: "Custom domain", detail: artifact.customHost ?? "None" },
                      { term: "Pinned", detail: yes(artifact.pinned) },
                    ]}
                  />
                </Panel>
                <Panel title="Lifecycle">
                  <DetailList
                    framed={false}
                    items={[
                      { term: "Created", detail: date(artifact.createdAt) },
                      { term: "Updated", detail: date(artifact.updatedAt) },
                      { term: "Expires", detail: date(artifact.expiresAt) },
                      { term: "Archived", detail: date(artifact.archivedAt) },
                      { term: "Purge", detail: date(artifact.purgeAt) },
                      { term: "Suspension", detail: artifact.suspensionReason ?? "None" },
                      {
                        term: "Legal hold",
                        detail: hold
                          ? `Since ${date(hold.since)}, until ${hold.until === null ? "released" : date(hold.until)}`
                          : "None",
                      },
                    ]}
                  />
                </Panel>
                <Panel title="Versions and size">
                  <DetailList
                    framed={false}
                    items={[
                      { term: "Committed versions", detail: count(artifact.versions) },
                      {
                        term: "Current version",
                        detail: current ? `Version ${current.number}` : "None",
                      },
                      ...(current
                        ? [
                            { term: "Published", detail: bytes(current.publishedBytes) },
                            { term: "Sources", detail: bytes(current.sourceBytes) },
                            { term: "Committed", detail: date(current.committedAt) },
                          ]
                        : []),
                    ]}
                  />
                </Panel>
                <Panel title="Artifact data">
                  {artifact.data ? (
                    <DetailList
                      framed={false}
                      items={[
                        { term: "Reported size", detail: bytes(artifact.data.bytes) },
                        { term: "Writers", detail: artifact.data.writers },
                      ]}
                    />
                  ) : (
                    <p className="text-sm text-text-muted">No document database.</p>
                  )}
                </Panel>
              </Columns>
            </Stack>
          </>
        );
      }}
    </Loader>
  );
}
