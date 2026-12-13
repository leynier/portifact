import type { ActivityPage } from "@portifact/contracts";
import {
  Button,
  Callout,
  EmptyState,
  LoadingState,
  PageHeader,
  Select,
  useSidebarCollapsed,
} from "@portifact/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import {
  CheckCheck,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  CircleX,
  ClipboardList,
  FilterX,
  Inbox,
  MessageSquare,
  Pencil,
  RefreshCw,
  Reply,
} from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";
import { useDashboard, useFormatDate, useT } from "../context.tsx";
import { refreshOptions } from "../refresh.ts";
import { useSpaceSlug } from "../space.tsx";
import { useDocumentTitle } from "../use-document-title.ts";

type Item = ActivityPage["items"][number];

export function activityLink(item: Item) {
  const params = new URLSearchParams();
  if (item.threadId) params.set("thread", item.threadId);
  if (item.path)
    params.set(
      "path",
      "/" + item.path.replace(/^\/+/, "").split("/").map(encodeURIComponent).join("/"),
    );
  return "/view/" + encodeURIComponent(item.artifactId) + (params.size ? "?" + params : "");
}

const KINDS = ["comment", "reply", "pending", "accepted", "rejected", "review"] as const;
type Kind = (typeof KINDS)[number];

/**
 * The inbox's filters in its URL, so they are still set after opening an item in the viewer and
 * coming back: only unread items, one kind, one artifact.
 */
export interface InboxSearch {
  unread?: true;
  kind?: Kind;
  artifact?: string;
}

export function parseInboxSearch(search: Record<string, unknown>): InboxSearch {
  const kind = KINDS.find((value) => value === search.kind);
  return {
    ...(search.unread === true || search.unread === "1" || search.unread === 1
      ? { unread: true as const }
      : {}),
    ...(kind ? { kind } : {}),
    ...(typeof search.artifact === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(search.artifact)
      ? { artifact: search.artifact }
      : {}),
  };
}

/** One row per event: the same thread (or artifact) appears again for each new event. */
const itemKey = (item: Item) => `${item.kind}:${item.threadId ?? item.artifactId}:${item.at}`;

const icons = {
  comment: MessageSquare,
  reply: Reply,
  pending: Pencil,
  accepted: CircleCheck,
  rejected: CircleX,
  review: ClipboardList,
};
const activityKey = (workspace?: string) => ["activity", workspace];

function useActivity(workspace?: string) {
  const { api } = useDashboard();
  const page = useQuery({
    queryKey: activityKey(workspace),
    queryFn: () => api.activity(workspace),
    ...refreshOptions,
    retry: false,
  });
  const entries = page.isError ? [] : (page.data?.items ?? []);
  const unread = (item: Item) => item.at > (page.data?.readAt ?? 0);
  return { page, entries, unread, count: entries.filter(unread).length };
}

export function InboxLink({
  workspace,
  children,
  className,
}: {
  workspace: string | undefined;
  children: ReactNode;
  className: string;
}) {
  const t = useT();
  const collapsed = useSidebarCollapsed();
  const { count } = useActivity(workspace);
  return (
    <Link to="/inbox" className={`${className} relative`}>
      {children}
      {count > 0 && (
        <span
          className={
            collapsed
              ? "absolute top-1.5 right-1.5 size-2 rounded-full bg-text ring-2 ring-surface"
              : "ml-auto rounded-full bg-surface-inverse px-2 text-xs font-medium leading-5 text-text-inverse tabular-nums"
          }
        >
          <span className={collapsed ? "sr-only" : undefined}>{count}</span>
          <span className="sr-only"> {t("inbox.unread")}</span>
        </span>
      )}
    </Link>
  );
}

export function InboxScreen() {
  const workspace = useSpaceSlug();
  return <Activity key={workspace ?? "personal"} workspace={workspace} />;
}

function Activity({ workspace }: { workspace: string | undefined }) {
  const t = useT();
  useDocumentTitle(t("inbox.title"));
  const format = useFormatDate();
  const { api } = useDashboard();
  const client = useQueryClient();
  // The router keeps search keys a route does not validate, so parse again what it hands over.
  const search = parseInboxSearch(useSearch({ from: "/inbox" }));
  const navigate = useNavigate();
  const onlyUnread = search.unread === true;
  const kind = search.kind ?? "all";
  const setFilters = (next: { [K in keyof InboxSearch]?: InboxSearch[K] | undefined }) =>
    void navigate({
      to: "/inbox",
      // Each filter set or left out; the root route keeps the space (`retainSearchParams`).
      search: parseInboxSearch({ ...search, ...next }),
      replace: true,
    });
  const { page, entries, unread, count } = useActivity(workspace);
  const heading = useRef<HTMLDivElement>(null);
  const markedAll = useRef(false);
  const mark = useMutation({
    mutationFn: (through: number) => api.activity(workspace, through),
    onSuccess: (data) => {
      markedAll.current = true;
      client.setQueryData(activityKey(workspace), data);
    },
  });
  // "Mark all as read" goes away once nothing is unread: focus moves to the page's heading.
  useEffect(() => {
    if (!markedAll.current || count > 0) return;
    markedAll.current = false;
    const title = heading.current?.querySelector("h1");
    if (!title) return;
    title.tabIndex = -1;
    title.focus();
  }, [count]);
  const names = new Map(entries.map((item) => [item.artifactId, item.name]));
  // An artifact with no activity any more stops filtering, once the activity is known.
  const selected =
    search.artifact && (!page.data || names.has(search.artifact)) ? search.artifact : "all";
  const filters = selected !== "all" || kind !== "all" || onlyUnread;
  const matches = entries.filter(
    (item) =>
      (selected === "all" || item.artifactId === selected) &&
      (kind === "all" || item.kind === kind),
  );
  const unseen = matches.filter(unread);
  const filtered = onlyUnread ? unseen : matches;
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <div ref={heading}>
        <PageHeader
          title={t("inbox.title")}
          description={t("inbox.hint")}
          actions={
            count > 0 && (
              <Button
                size="sm"
                icon={<CheckCheck className="size-4" />}
                busy={mark.isPending}
                onClick={() => page.data && mark.mutate(page.data.asOf)}
              >
                {t("inbox.clear")}
              </Button>
            )
          }
        />
      </div>
      {mark.isError ? (
        <Callout
          tone="error"
          title={t("inbox.markFailed")}
          icon={<CircleAlert className="size-5" />}
          action={
            <Button
              icon={<RefreshCw className="size-4" />}
              busy={mark.isPending}
              onClick={() => page.data && mark.mutate(page.data.asOf)}
            >
              {t("action.retry")}
            </Button>
          }
        />
      ) : null}
      {page.isError ? (
        <Callout
          tone="error"
          title={t("inbox.loadFailed")}
          icon={<CircleAlert className="size-5" />}
          action={
            <Button icon={<RefreshCw className="size-4" />} onClick={() => page.refetch()}>
              {t("action.retry")}
            </Button>
          }
        />
      ) : null}
      {page.isPending ? <LoadingState label={t("inbox.loading")} skeleton={3} /> : null}
      {page.data && !page.isError && entries.length === 0 ? (
        <EmptyState title={t("inbox.emptyAll.title")} icon={<Inbox className="size-5" />}>
          {t("inbox.emptyAll.body")}
        </EmptyState>
      ) : null}
      {page.data && !page.isError && entries.length > 0 ? (
        <div className="min-w-0 overflow-hidden rounded-lg border border-border bg-surface">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-3">
            <div className="flex max-w-full flex-wrap gap-1 rounded-md bg-canvas p-1">
              {[false, true].map((flag) => (
                <Button
                  key={String(flag)}
                  size="sm"
                  intent={flag === onlyUnread ? "secondary" : "ghost"}
                  aria-pressed={flag === onlyUnread}
                  onClick={() => setFilters({ unread: flag ? true : undefined })}
                >
                  {t(flag ? "inbox.unread" : "inbox.all")}{" "}
                  <span className="tabular-nums">{flag ? unseen.length : matches.length}</span>
                </Button>
              ))}
            </div>
            <div className="flex min-w-0 max-w-full flex-wrap gap-2">
              <Select
                variant="compact"
                label={t("inbox.kind")}
                value={kind}
                options={(["all", ...KINDS] as const).map((value) => ({
                  value,
                  label: t(`inbox.${value}`),
                }))}
                onChange={(value) => setFilters({ kind: KINDS.find((known) => known === value) })}
              />
              <Select
                variant="compact"
                label={t("inbox.artifact")}
                value={selected}
                options={[
                  { value: "all", label: t("inbox.all") },
                  ...Array.from(names, ([value, label]) => ({ value, label })),
                ]}
                onChange={(value) => setFilters({ artifact: value === "all" ? undefined : value })}
              />
            </div>
          </div>
          {filtered.length === 0 ? (
            <div
              role="status"
              className="flex flex-col items-center gap-3 px-4 py-12 text-sm text-text-muted"
            >
              <Inbox aria-hidden="true" className="size-6" />
              {t("inbox.noMatch")}
              {filters ? (
                <Button
                  size="sm"
                  icon={<FilterX className="size-4" />}
                  onClick={() =>
                    setFilters({ unread: undefined, kind: undefined, artifact: undefined })
                  }
                >
                  {t("inbox.clearFilters")}
                </Button>
              ) : null}
            </div>
          ) : null}
          <ul className="divide-y divide-border">
            {filtered.map((item) => {
              const Icon = icons[item.kind];
              const iso = new Date(item.at).toISOString();
              return (
                <li key={itemKey(item)}>
                  <a
                    href={activityLink(item)}
                    className="flex items-center gap-3 px-3 py-4 text-sm no-underline transition-colors hover:bg-surface-hover focus-visible:-outline-offset-2 sm:gap-4 sm:px-5"
                  >
                    <span className="relative flex size-9 shrink-0 items-center justify-center rounded-full border border-border bg-canvas">
                      <Icon aria-hidden="true" className="size-4" />
                      {unread(item) && (
                        <span className="absolute top-0 right-0 size-2.5 rounded-full bg-text ring-2 ring-surface">
                          <span className="sr-only">{t("inbox.unread")}</span>
                        </span>
                      )}
                    </span>
                    <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-4 gap-y-1">
                      <span className="flex min-w-0 flex-col gap-1">
                        <span className={unread(item) ? "break-all font-semibold" : "break-all"}>
                          {item.name}
                        </span>
                        <span className="flex flex-wrap items-center gap-x-2 text-xs text-text-muted">
                          {t(`inbox.${item.kind}`)}
                          {item.threadId && (
                            <span className="font-mono">#{item.threadId.slice(0, 8)}</span>
                          )}
                          {item.path && item.path !== "/" && (
                            <bdi className="break-all">{item.path}</bdi>
                          )}
                        </span>
                      </span>
                      <time dateTime={iso} className="text-xs text-text-muted tabular-nums">
                        {format(iso, true)}
                      </time>
                    </span>
                    <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-text-muted" />
                  </a>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
