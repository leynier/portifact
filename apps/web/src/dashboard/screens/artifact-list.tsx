import {
  AccessMode,
  AnnotationsState,
  ArtifactListFilters,
  type ArtifactListItem,
  ArtifactType,
  ExpiringFilter,
  LIST_SEARCH_MAX,
  ListedArtifactState,
  SEARCH_LIMITS,
  type SearchResult,
} from "@portifact/contracts";
import {
  Badge,
  Button,
  buttonClasses,
  Callout,
  CopyField,
  EmptyState,
  HighlightedText,
  IconButton,
  IconLink,
  LoadingState,
  PageHeader,
  rowControlClasses,
  rowLinkClasses,
  Sheet,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
  Tooltip,
  useMediaQuery,
} from "@portifact/ui";
import { revalidateLogic, useAppForm } from "@portifact/ui/forms";
import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import {
  Bot,
  Check,
  CircleAlert,
  Clock,
  ExternalLink,
  FileSearch,
  Inbox,
  Link2,
  MessageSquareText,
  RefreshCw,
  SearchX,
  SlidersHorizontal,
  SquareTerminal,
  Upload,
} from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { ApiFailure } from "../api.ts";
import {
  useAnnounce,
  useDashboard,
  useFormatBytes,
  useFormatDate,
  useRelativeTime,
  useT,
} from "../context.tsx";
import { AccessBadge, PinnedBadge, StateBadge, TypeIcon } from "../presentation.tsx";
import { refreshOptions } from "../refresh.ts";
import { spaceCan, useReadySpace } from "../space.tsx";
import { useDocumentTitle } from "../use-document-title.ts";
import { ApprovalStatusBadge } from "./approval-review.tsx";
import { SemanticButton } from "./semantic.tsx";
import { RoleNotice, SpaceBadge } from "./space-parts.tsx";
import { TrafficNotice, trafficBlock, useUsage } from "./usage.tsx";

export const ARTIFACTS_QUERY = ["artifacts"] as const;
export const CONTENT_SEARCH_QUERY = ["content-search"] as const;

type T = ReturnType<typeof useT>;

/** The list's search and filters, and `in: "content"` to search inside the artifacts' text. */
export type ListSearch = ArtifactListFilters & { in?: "content" };

/**
 * The list's search and filters from the URL, so they survive going to an artifact and back
 * and can be shared. A value the API would refuse is dropped, one field at a time.
 */
export function parseListSearch(search: Record<string, unknown>): ListSearch {
  const filters: Record<string, unknown> = {};
  for (const [name, schema] of Object.entries(ArtifactListFilters.shape)) {
    const parsed = schema.safeParse(search[name]);
    if (parsed.success && parsed.data !== undefined) filters[name] = parsed.data;
  }
  if (search.in === "content") filters.in = "content";
  return filters as ListSearch;
}

const ANY = "any";

/** The form's values: every select has an "any" option, which means no filter. */
interface FilterValues {
  search: string;
  state: string;
  type: string;
  access: string;
  annotations: string;
  expiring: string;
}

/** The selects of the form, in the order they show. */
const SELECTS = ["state", "type", "access", "annotations", "expiring"] as const;
type SelectName = (typeof SELECTS)[number];

function formValues(filters: ArtifactListFilters): FilterValues {
  return {
    search: filters.search ?? "",
    state: filters.state ?? ANY,
    type: filters.type ?? ANY,
    access: filters.access ?? ANY,
    annotations: filters.annotations ?? ANY,
    expiring: filters.expiring ?? ANY,
  };
}

function filtersOf(values: FilterValues): ArtifactListFilters {
  return parseListSearch({
    search: values.search,
    ...Object.fromEntries(
      SELECTS.filter((name) => values[name] !== ANY).map((name) => [name, values[name]]),
    ),
  });
}

export function ArtifactListScreen() {
  const t = useT();
  const { api } = useDashboard();
  // The router keeps search keys a route does not validate, so parse again what it hands over.
  const { in: mode, ...filters } = parseListSearch(useSearch({ from: "/" }));
  const navigate = useNavigate();
  const filtered = Object.keys(filters).length > 0;
  useDocumentTitle(t("list.title"));
  const space = useReadySpace();
  // A workspace's members do not list its artifacts: they read what is shared with them.
  const listing = spaceCan(space, "list");
  // Only to explain a traffic block and offer content search; the list works without it.
  const usage = useUsage(space.slug, spaceCan(space, "usage")).data;
  const traffic = trafficBlock(usage);
  // Searching inside content reads every artifact: admins and editors, on a plan with it.
  const contentSearch =
    spaceCan(space, "search") && (usage?.plan.features.includes("contentSearch") ?? false);
  const contentQuery = contentSearch && mode === "content" ? filters.search : undefined;
  const content = useInfiniteQuery({
    queryKey: [...CONTENT_SEARCH_QUERY, space.slug ?? null, contentQuery ?? ""],
    queryFn: ({ pageParam }) => api.searchContent(contentQuery ?? "", pageParam, space.slug),
    enabled: contentQuery !== undefined,
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
  });

  const list = useInfiniteQuery({
    queryKey: [...ARTIFACTS_QUERY, space.slug ?? null, filters],
    queryFn: ({ pageParam }) => api.listArtifacts(pageParam, filters, space.slug),
    enabled: listing,
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    // The last results stay on screen while a new search loads, so the form never moves.
    placeholderData: keepPreviousData,
    ...refreshOptions,
  });
  const apply = (next: ListSearch, replace = false) => {
    void navigate({ to: "/", search: next, replace });
  };
  // Clearing the filters hands focus to the search, which stays on screen, so the next search
  // starts there; the counter tells the form to take it.
  const [focusSearch, setFocusSearch] = useState(0);
  const clearFilters = () => {
    apply(mode === "content" ? { in: "content" } : {});
    setFocusSearch((count) => count + 1);
  };
  // A space with nothing in it yet shows how to publish, without search or a list description.
  const empty =
    listing && !filtered && list.data !== undefined && list.data.pages[0]?.items.length === 0;

  const header = (
    <PageHeader
      title={t("list.title")}
      meta={<SpaceBadge owner={space} />}
      description={
        empty
          ? t("list.descriptionEmpty")
          : space.kind === "workspace"
            ? t("list.descriptionWorkspace", { workspace: space.name })
            : t("list.description")
      }
      actions={
        <>
          {spaceCan(space, "search") && !empty ? (
            <SemanticButton
              key={space.slug ?? ""}
              workspace={space.slug}
              initial={filters.search ?? ""}
            />
          ) : null}
          {spaceCan(space, "publish") ? (
            <Link to="/publish" className={buttonClasses({ intent: "primary" })}>
              <Upload aria-hidden="true" className="size-4" />
              {t("list.publish")}
            </Link>
          ) : null}
        </>
      }
    />
  );

  if (!listing) {
    return (
      <>
        {header}
        <RoleNotice>
          {t("space.notAllowed.list", { workspace: space.kind === "workspace" ? space.name : "" })}
        </RoleNotice>
      </>
    );
  }

  if (list.isPending) {
    return (
      <>
        {header}
        <LoadingState label={t("list.loading")} skeleton={5} />
      </>
    );
  }

  if (list.isError && !list.data) {
    return (
      <>
        {header}
        <Callout
          tone="error"
          title={t("list.error.title")}
          icon={<CircleAlert className="size-5" />}
          action={
            <Button icon={<RefreshCw className="size-4" />} onClick={() => list.refetch()}>
              {t("action.retry")}
            </Button>
          }
        >
          {errorMessage(t, list.error)}
        </Callout>
      </>
    );
  }

  const artifacts = list.data.pages.flatMap((page) => page.items);
  // Without any artifact there is nothing to search; a search that finds nothing keeps the form.
  const searchable = filtered || artifacts.length > 0;
  const searching = list.isPlaceholderData;

  return (
    <>
      {header}
      {traffic ? (
        <div className="mb-6">
          <TrafficNotice block={traffic} link />
        </div>
      ) : null}
      {list.isRefetchError ? (
        <div className="mb-6">
          <Callout title={t("list.refreshFailed.title")} icon={<CircleAlert className="size-5" />}>
            {t("list.refreshFailed.body")}
          </Callout>
        </div>
      ) : null}
      {searchable ? (
        <div className="mb-4 rounded-lg border border-border bg-canvas p-3 shadow-sm sm:p-4">
          <FilterForm
            filters={filters}
            filtered={filtered}
            content={contentSearch ? mode === "content" : undefined}
            focusSearch={focusSearch}
            onApply={apply}
            onClear={clearFilters}
          />
        </div>
      ) : null}
      {contentQuery !== undefined ? (
        <ContentResults query={content} onClear={clearFilters} />
      ) : artifacts.length === 0 && !searching ? (
        filtered ? (
          <EmptyState
            title={t("list.noMatch.title")}
            icon={<SearchX className="size-8" />}
            action={<Button onClick={clearFilters}>{t("list.filter.clear")}</Button>}
          >
            <p role="status">{t("list.noMatch.body")}</p>
          </EmptyState>
        ) : (
          <FirstPublish workspace={space.slug} />
        )
      ) : (
        <>
          <p role="status" className="mb-3 text-sm font-medium text-text-muted tabular-nums">
            {countMessage(t, {
              searching,
              loadingMore: list.isFetchingNextPage,
              filtered,
              count: artifacts.length,
            })}
          </p>
          <Table caption={t(filtered ? "list.captionFiltered" : "list.caption")} stacked>
            <TableHead>
              <TableRow>
                <TableHeaderCell>{t("list.column.name")}</TableHeaderCell>
                <TableHeaderCell>{t("list.column.state")}</TableHeaderCell>
                <TableHeaderCell>{t("list.column.access")}</TableHeaderCell>
                <TableHeaderCell>{t("list.column.expires")}</TableHeaderCell>
                <TableHeaderCell>{t("list.column.usage")}</TableHeaderCell>
                <TableHeaderCell>{t("list.column.activity")}</TableHeaderCell>
                <TableHeaderCell>
                  <span className="sr-only">{t("list.column.actions")}</span>
                </TableHeaderCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {artifacts.map((artifact) => (
                <TableRow key={artifact.id} linked>
                  <TableCell>
                    <span className="flex min-w-40 items-center gap-3">
                      <TypeIcon type={artifact.type} />
                      <span className="flex min-w-0 flex-col">
                        <Link
                          to="/artifacts/$artifactId"
                          params={{ artifactId: artifact.id }}
                          className={`font-semibold ${rowLinkClasses}`}
                        >
                          {artifact.name}
                        </Link>
                        <span className="flex flex-wrap gap-x-2 text-xs text-text-muted">
                          <span>{t(`type.${artifact.type}`)}</span>
                          <span className="font-mono">{artifact.id}</span>
                        </span>
                      </span>
                    </span>
                  </TableCell>
                  <TableCell stack="inline">
                    <span className="flex flex-wrap gap-1">
                      <StateBadge state={artifact.state} />
                      {artifact.review && artifact.review.status !== "none" ? (
                        <ApprovalStatusBadge review={artifact.review} />
                      ) : null}
                    </span>
                  </TableCell>
                  <TableCell stack="inline">
                    <AccessBadge mode={artifact.accessMode} />
                  </TableCell>
                  <TableCell stack="inline" label={t("list.column.expires")}>
                    {artifact.pinned ? (
                      <PinnedBadge />
                    ) : (
                      <ExpiryCell expiresAt={artifact.expiresAt} />
                    )}
                  </TableCell>
                  <TableCell>
                    <UsageCell artifact={artifact} />
                  </TableCell>
                  <TableCell>
                    <ActivityCell artifact={artifact} />
                  </TableCell>
                  <TableCell stack="end">
                    <RowActions artifact={artifact} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {list.hasNextPage && !searching ? (
            <div className="mt-4 flex justify-center">
              <Button busy={list.isFetchingNextPage} onClick={() => list.fetchNextPage()}>
                {t("list.loadMore")}
              </Button>
            </div>
          ) : null}
          <p className="mt-2 text-sm text-text-muted">
            {t("list.trafficNote")} <Link to="/usage">{t("list.trafficLink")}</Link>
          </p>
        </>
      )}
    </>
  );
}

/** What the artifact's current version stores and how many versions are kept. */
function UsageCell({ artifact }: { artifact: ArtifactListItem }) {
  const t = useT();
  const formatBytes = useFormatBytes();
  const { activity } = artifact;
  return (
    <>
      <span className="block whitespace-nowrap tabular-nums">
        {activity.currentBytes === null ? t("list.noVersion") : formatBytes(activity.currentBytes)}
      </span>
      <span className="block whitespace-nowrap text-text-muted">
        {t("list.versions", { count: activity.versions })}
      </span>
    </>
  );
}

/** The last update, the open threads while comments can be on, and the last thread change. */
function ActivityCell({ artifact }: { artifact: ArtifactListItem }) {
  const t = useT();
  const formatDate = useFormatDate();
  const { activity } = artifact;
  return (
    <>
      <span className="block min-w-28">
        {t("list.updated", { date: formatDate(artifact.updatedAt) })}
      </span>
      {artifact.annotations !== "off" || activity.openThreads > 0 ? (
        <span
          className={`block min-w-28 ${activity.openThreads > 0 ? "font-semibold" : "text-text-muted"}`}
        >
          {t("list.openThreads", { count: activity.openThreads })}
        </span>
      ) : null}
      {activity.lastAnnotationAt ? (
        <span className="block min-w-28 text-text-muted">
          {t("list.lastComment", { date: formatDate(activity.lastAnnotationAt) })}
        </span>
      ) : null}
    </>
  );
}

/**
 * When the artifact expires: the date, how far off it is within a week, and a quiet warning
 * within the last days, so what is about to go stands out in a long list.
 */
function ExpiryCell({ expiresAt }: { expiresAt: string | null }) {
  const t = useT();
  const formatDate = useFormatDate();
  const relative = useRelativeTime();
  if (!expiresAt) return <span className="whitespace-nowrap">{t("list.never")}</span>;
  const left = new Date(expiresAt).getTime() - Date.now();
  return (
    <span className="flex flex-col items-start gap-1">
      <span className="whitespace-nowrap tabular-nums">{formatDate(expiresAt)}</span>
      {left > 0 && left < RELATIVE_WINDOW_MS ? (
        <span className="whitespace-nowrap text-xs text-text-muted">{relative(expiresAt)}</span>
      ) : null}
      {left > 0 && left < SOON_MS ? (
        <Badge emphasis="quiet" icon={<Clock className="size-3.5" />}>
          {t("list.expiresSoon")}
        </Badge>
      ) : null}
    </span>
  );
}

const DAY_MS = 86_400_000;
/** Within this, the date also reads as a relative time; past it the date says enough. */
const RELATIVE_WINDOW_MS = 7 * DAY_MS;
/** Within this, an artifact is about to expire. */
const SOON_MS = 3 * DAY_MS;

/**
 * Quick ways into an artifact from its row: the published page in a new tab, copying its link
 * and, while active, review. Each is an icon whose name shows as a tooltip.
 */
function RowActions({ artifact }: { artifact: ArtifactListItem }) {
  const t = useT();
  const announce = useAnnounce();
  const servable = artifact.state === "active";
  const copy = () => {
    const clipboard = typeof navigator === "undefined" ? undefined : navigator.clipboard;
    if (!clipboard) {
      announce(t("copy.failed"), "error");
      return;
    }
    clipboard.writeText(artifact.url).then(
      () => announce(t("detail.linkCopied")),
      () => announce(t("copy.failed"), "error"),
    );
  };
  return (
    <span className={`flex justify-end gap-0.5 ${rowControlClasses}`}>
      {servable ? (
        <>
          <IconLink
            href={artifact.url}
            target="_blank"
            rel="noopener noreferrer"
            label={t("list.openLabel", { name: artifact.name })}
            icon={<ExternalLink className="size-4" />}
            size="xs"
            align="end"
          />
          <IconButton
            label={t("list.copyLabel", { name: artifact.name })}
            icon={<Link2 className="size-4" />}
            size="xs"
            align="end"
            onClick={copy}
          />
          {/* A full page load, so the viewer gets its own policy (frames of this artifact only). */}
          <IconLink
            href={`/view/${encodeURIComponent(artifact.id)}`}
            label={t("list.reviewLabel", { name: artifact.name })}
            icon={<MessageSquareText className="size-4" />}
            size="xs"
            align="end"
          />
        </>
      ) : null}
    </span>
  );
}

/**
 * The empty list teaches the three ways to publish, each with what it needs: the browser upload,
 * the CLI commands and the MCP server URL for agents.
 */
function FirstPublish({ workspace }: { workspace: string | undefined }) {
  const t = useT();
  const announce = useAnnounce();
  const copied = () => announce(t("copy.done"));
  const failed = () => announce(t("copy.failed"), "error");
  const copy = { copiedLabel: t("copy.copied"), onCopied: copied, onCopyFailed: failed };
  const mcpUrl = `${window.location.origin}/mcp`;
  return (
    <EmptyState
      title={t("list.empty.title")}
      icon={<Inbox className="size-5" />}
      action={
        <ul className="grid w-full gap-4 text-sm lg:grid-cols-3">
          <Way
            icon={<Upload className="size-4" />}
            title={t("list.onboarding.browser.title")}
            body={t("list.onboarding.browser.body")}
          >
            <div>
              <Link to="/publish" className={buttonClasses({ intent: "primary" })}>
                <Upload aria-hidden="true" className="size-4" />
                {t("list.onboarding.browser.action")}
              </Link>
            </div>
          </Way>
          <Way
            icon={<SquareTerminal className="size-4" />}
            title={t("list.onboarding.cli.title")}
            body={t("list.onboarding.cli.body")}
          >
            <CopyField
              kind="command"
              label={t("list.onboarding.cli.install")}
              value="curl -fsSL https://portifact.com/install | bash"
              copyLabel={t("list.onboarding.cli.copy")}
              {...copy}
            />
            <CopyField
              kind="command"
              label={t("list.onboarding.cli.login")}
              value="portifact login"
              copyLabel={t("list.onboarding.cli.copy")}
              {...copy}
            />
            <CopyField
              kind="command"
              label={t("list.onboarding.cli.publish")}
              value={`portifact publish ./report.html${workspace ? ` --workspace ${workspace}` : ""}`}
              copyLabel={t("list.onboarding.cli.copy")}
              {...copy}
            />
          </Way>
          <Way
            icon={<Bot className="size-4" />}
            title={t("list.onboarding.mcp.title")}
            body={t("list.onboarding.mcp.body")}
          >
            <CopyField
              label={t("list.onboarding.mcp.url")}
              value={mcpUrl}
              copyLabel={t("list.onboarding.mcp.copy")}
              {...copy}
            />
            <CopyField
              kind="command"
              label={t("list.onboarding.mcp.claude")}
              value={`claude mcp add --transport http portifact ${mcpUrl}`}
              copyLabel={t("list.onboarding.cli.copy")}
              {...copy}
            />
            <a href="https://portifact.com/connect" className="text-sm">
              {t("list.onboarding.mcp.setup")}
            </a>
          </Way>
        </ul>
      }
    >
      <p>{t("list.onboarding.lead")}</p>
    </EmptyState>
  );
}

function Way({
  icon,
  title,
  body,
  children,
}: {
  icon: ReactNode;
  title: string;
  body: string;
  children: ReactNode;
}) {
  return (
    <li className="flex min-w-0 flex-col gap-5 rounded-md border border-border bg-surface p-4 sm:p-5">
      <div>
        <h3 className="flex items-center gap-2 font-semibold">
          <span aria-hidden="true" className="inline-flex">
            {icon}
          </span>
          {title}
        </h3>
        <p className="mt-2 leading-relaxed text-pretty text-text-muted">{body}</p>
      </div>
      <div className="mt-auto flex flex-col gap-3">{children}</div>
    </li>
  );
}

/** What a search inside the artifacts' text found: each artifact, the file and a snippet. */
function ContentResults({
  query,
  onClear,
}: {
  onClear(): void;
  query: {
    data?: { pages: { items: SearchResult[] }[] } | undefined;
    isPending: boolean;
    isError: boolean;
    error: unknown;
    isPlaceholderData: boolean;
    isFetchingNextPage: boolean;
    hasNextPage: boolean;
    fetchNextPage(): unknown;
    refetch(): unknown;
  };
}) {
  const t = useT();
  const formatDate = useFormatDate();
  if (query.isPending) return <LoadingState label={t("list.content.searching")} skeleton={3} />;
  if (query.isError && !query.data) {
    return (
      <Callout
        tone="error"
        title={t("list.content.error")}
        icon={<CircleAlert className="size-5" />}
        action={
          <Button icon={<RefreshCw className="size-4" />} onClick={() => query.refetch()}>
            {t("action.retry")}
          </Button>
        }
      >
        {errorMessage(t, query.error)}
      </Callout>
    );
  }
  const results = query.data?.pages.flatMap((page) => page.items) ?? [];
  const searching = query.isPlaceholderData;
  if (results.length === 0 && !searching) {
    return (
      <EmptyState
        title={t("list.content.noMatch.title")}
        icon={<SearchX className="size-8" />}
        action={<Button onClick={onClear}>{t("list.filter.clearSearch")}</Button>}
      >
        <p role="status">{t("list.content.noMatch.body")}</p>
      </EmptyState>
    );
  }
  return (
    <>
      <p role="status" className="mb-3 text-sm font-medium text-text-muted tabular-nums">
        {searching
          ? t("list.content.searching")
          : query.isFetchingNextPage
            ? t("list.loadingMore")
            : t("list.content.count", { count: results.length })}
      </p>
      <Table caption={t("list.content.caption")} stacked>
        <TableHead>
          <TableRow>
            <TableHeaderCell>{t("list.column.name")}</TableHeaderCell>
            <TableHeaderCell>{t("list.content.column.match")}</TableHeaderCell>
            <TableHeaderCell>{t("list.column.access")}</TableHeaderCell>
            <TableHeaderCell>{t("list.column.activity")}</TableHeaderCell>
            <TableHeaderCell>
              <span className="sr-only">{t("list.column.actions")}</span>
            </TableHeaderCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {results.map(({ artifact, path, snippet, partial }) => (
            <TableRow key={artifact.id} linked>
              <TableCell>
                <span className="flex min-w-40 items-center gap-3">
                  <TypeIcon type={artifact.type} />
                  <span className="flex min-w-0 flex-col">
                    <Link
                      to="/artifacts/$artifactId"
                      params={{ artifactId: artifact.id }}
                      className={`font-semibold ${rowLinkClasses}`}
                    >
                      {artifact.name}
                    </Link>
                    <span className="flex flex-wrap gap-x-2 text-xs text-text-muted">
                      <span>{t(`type.${artifact.type}`)}</span>
                      <span className="font-mono">{artifact.id}</span>
                    </span>
                  </span>
                </span>
              </TableCell>
              <TableCell>
                <span className="block min-w-48 max-w-prose">
                  <span className="block text-xs text-text-muted">
                    {t("list.content.file", { path })}
                  </span>
                  <span className="block text-sm [overflow-wrap:anywhere]">
                    <HighlightedText text={snippet.text} ranges={snippet.highlights} />
                  </span>
                  {partial ? (
                    <span className="block text-xs text-text-muted">
                      {t("list.content.partial")}
                    </span>
                  ) : null}
                </span>
              </TableCell>
              <TableCell stack="inline">
                <AccessBadge mode={artifact.accessMode} />
              </TableCell>
              <TableCell>
                <span className="block min-w-28">
                  {t("list.updated", { date: formatDate(artifact.updatedAt) })}
                </span>
              </TableCell>
              <TableCell stack="end">
                <RowActions artifact={artifact} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {query.hasNextPage && !searching ? (
        <div className="mt-4 flex justify-center">
          <Button busy={query.isFetchingNextPage} onClick={() => query.fetchNextPage()}>
            {t("list.loadMore")}
          </Button>
        </div>
      ) : null}
    </>
  );
}

function countMessage(
  t: T,
  state: { searching: boolean; loadingMore: boolean; filtered: boolean; count: number },
): string {
  if (state.searching) return t("list.searching");
  if (state.loadingMore) return t("list.loadingMore");
  return t(state.filtered ? "list.countFiltered" : "list.count", { count: state.count });
}

/** How long the name search waits after the last key before it applies. */
export const SEARCH_DEBOUNCE_MS = 300;

/**
 * Search by name or ID and filter by state, type, access and comments, as one compact toolbar.
 * The API applies them, so they cover every page, not only the loaded one. A filter applies as
 * soon as it changes, the name search a moment after typing stops (replacing the history entry,
 * so Back does not step through every word) or on Enter; a search inside content, which reads
 * every artifact, only on Enter. All of them go to the URL.
 */
function FilterForm({
  filters,
  filtered,
  content,
  focusSearch,
  onApply,
  onClear,
}: {
  filters: ArtifactListFilters;
  filtered: boolean;
  /** Whether the search looks inside content; undefined when the space cannot. */
  content: boolean | undefined;
  /** Changes each time the search should take focus, such as after clearing the filters. */
  focusSearch: number;
  onApply(filters: ListSearch, replace?: boolean): void;
  onClear(): void;
}) {
  const t = useT();
  const max = content ? SEARCH_LIMITS.queryChars : LIST_SEARCH_MAX;
  const withMode = (next: ArtifactListFilters): ListSearch =>
    content ? { ...next, in: "content" } : next;
  const form = useAppForm({
    defaultValues: formValues(filters),
    validationLogic: revalidateLogic(),
    validators: {
      onDynamic: ({ value }) =>
        value.search.trim().length > max
          ? { fields: { search: t("list.filter.searchTooLong", { max }) } }
          : undefined,
    },
    onSubmit: ({ value }) => {
      stopTimer();
      const replace = debounced.current;
      debounced.current = false;
      onApply(withMode(filtersOf(value)), replace);
    },
  });
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const debounced = useRef(false);
  const stopTimer = () => {
    clearTimeout(timer.current);
    timer.current = undefined;
  };
  useEffect(() => stopTimer, []);
  const searchListeners = {
    onChange: () => {
      stopTimer();
      debounced.current = false;
      if (content) return;
      timer.current = setTimeout(() => {
        timer.current = undefined;
        debounced.current = true;
        void form.handleSubmit();
      }, SEARCH_DEBOUNCE_MS);
    },
  };
  // Back and forward change the URL: the form follows it, except for words typed since the last
  // search, which are about to apply.
  const current = JSON.stringify(filters);
  useEffect(() => {
    const next = formValues(JSON.parse(current) as ArtifactListFilters);
    form.reset(timer.current ? { ...next, search: form.state.values.search } : next);
  }, [current]);
  const searchBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focusSearch > 0) searchBox.current?.querySelector("input")?.focus();
  }, [focusSearch]);

  // Five compact selects need more space than the two-button layout.
  const wide = useMediaQuery(content === undefined ? "(min-width: 64rem)" : "(min-width: 80rem)");
  const [sheet, setSheet] = useState(false);
  // Filters that are on, besides the search, for the narrow layout's "Filters" button.
  const active = SELECTS.filter((name) => filters[name] !== undefined).length;
  const any = { value: ANY, label: t("list.filter.any") };
  const applyOnChange = {
    onChange: () => {
      stopTimer();
      void form.handleSubmit();
    },
  };
  const filter = (name: SelectName, label: string, options: { value: string; label: string }[]) => (
    <form.AppField name={name} listeners={applyOnChange}>
      {(field) => (
        <field.SelectField
          variant={wide ? "compact" : "field"}
          label={label}
          active={field.state.value !== ANY}
          options={[any, ...options]}
        />
      )}
    </form.AppField>
  );
  const selects = (
    <>
      {filter(
        "state",
        t("list.filter.state"),
        ListedArtifactState.options.map((value) => ({ value, label: t(`state.${value}`) })),
      )}
      {filter(
        "type",
        t("list.filter.type"),
        ArtifactType.options.map((value) => ({ value, label: t(`type.${value}`) })),
      )}
      {filter(
        "access",
        t("list.filter.access"),
        AccessMode.options.map((value) => ({ value, label: t(`list.access.${value}`) })),
      )}
      {filter(
        "annotations",
        t("list.filter.annotations"),
        AnnotationsState.options.map((value) => ({
          value,
          label: t(`list.annotations.${value}`),
        })),
      )}
      {filter(
        "expiring",
        t("list.filter.expiring"),
        ExpiringFilter.options.map((value) => ({ value, label: t(`list.expiring.${value}`) })),
      )}
    </>
  );
  const clear = filtered ? (
    <span className="inline-flex h-8 items-center px-1">
      <Button intent="link" size="inline" onClick={onClear}>
        {t("list.filter.clear")}
      </Button>
    </span>
  ) : null;
  // Inside content, the search alone applies: the filters describe names and settings.
  const contentToggle =
    content === undefined ? null : (
      <Tooltip label={t("list.content.toggleHint")} align="end">
        <Button
          size="sm"
          intent={content ? "primary" : "secondary"}
          aria-pressed={content}
          aria-label={t("list.content.toggle")}
          aria-description={t("list.content.toggleHint")}
          icon={content ? <Check className="size-4" /> : <FileSearch className="size-4" />}
          onClick={() => {
            const search = form.state.values.search.trim();
            onApply({
              ...(search ? { search } : {}),
              ...(!content ? { in: "content" as const } : {}),
            });
          }}
        >
          <span className="hidden xl:inline">{t("list.content.toggle")}</span>
          <span className="xl:hidden">{t("list.content.short")}</span>
        </Button>
      </Tooltip>
    );
  return (
    <form.AppForm>
      <form.Form label={t("list.filter.label")}>
        <div className="flex flex-wrap items-start justify-end gap-2">
          <div
            ref={searchBox}
            className={
              content === undefined
                ? "min-w-0 flex-1 sm:basis-52"
                : "min-w-0 basis-full sm:flex-1 sm:basis-52"
            }
          >
            <form.AppField name="search" listeners={searchListeners}>
              {(field) => (
                <field.SearchField
                  label={t("list.filter.search")}
                  aria-label={content ? t("list.content.search") : undefined}
                  placeholder={t(
                    content ? "list.content.placeholder" : "list.filter.searchPlaceholder",
                  )}
                  clearLabel={t("list.filter.clearSearch")}
                  autoComplete="off"
                  enterKeyHint="search"
                />
              )}
            </form.AppField>
          </div>
          <div className="flex min-w-0 max-w-full flex-wrap items-center justify-end gap-2">
            {content ? null : wide ? (
              selects
            ) : (
              // Phones keep the search in sight and put the filters in a sheet.
              <>
                <Button
                  size="sm"
                  icon={<SlidersHorizontal className="size-4" />}
                  aria-haspopup="dialog"
                  onClick={() => setSheet(true)}
                >
                  {t("list.filter.open")}
                  {active > 0 ? (
                    <span className="rounded-xs bg-surface-inverse px-1.5 text-xs font-semibold text-text-inverse tabular-nums">
                      {active}
                      <span className="sr-only"> {t("list.filter.activeCount")}</span>
                    </span>
                  ) : null}
                </Button>
                <Sheet
                  open={sheet}
                  title={t("list.filter.sheetTitle")}
                  closeLabel={t("list.filter.close")}
                  onClose={() => setSheet(false)}
                  footer={
                    <>
                      {filtered ? (
                        <Button intent="ghost" onClick={() => onApply({})}>
                          {t("list.filter.clear")}
                        </Button>
                      ) : null}
                      <Button intent="primary" onClick={() => setSheet(false)}>
                        {t("list.filter.done")}
                      </Button>
                    </>
                  }
                >
                  <div className="flex flex-col gap-4">{selects}</div>
                </Sheet>
              </>
            )}
            {contentToggle}
            {wide && !content ? clear : null}
          </div>
        </div>
      </form.Form>
    </form.AppForm>
  );
}

/** The message for a failed call, from its documented error code. */
export function errorMessage(t: ReturnType<typeof useT>, error: unknown): string {
  return t(`error.${error instanceof ApiFailure ? error.code : "unexpected"}`);
}
