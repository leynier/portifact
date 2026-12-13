import type { ActivityPage } from "@portifact/contracts";
import { Button, LoadingState, PageHeader, Select, useSidebarCollapsed } from "@portifact/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  CheckCheck,
  ChevronRight,
  CircleCheck,
  CircleX,
  ClipboardList,
  Inbox,
  MessageSquare,
  Pencil,
  Reply,
} from "lucide-react";
import { type ReactNode, useState } from "react";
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
  const [onlyUnread, setOnlyUnread] = useState(false);
  const [kind, setKind] = useState("all");
  const [artifact, setArtifact] = useState("all");
  const { page, entries, unread, count } = useActivity(workspace);
  const mark = useMutation({
    mutationFn: (through: number) => api.activity(workspace, through),
    onSuccess: (data) => client.setQueryData(activityKey(workspace), data),
  });
  const names = new Map(entries.map((item) => [item.artifactId, item.name]));
  const selected = names.has(artifact) ? artifact : "all";
  const matches = entries.filter(
    (item) =>
      (selected === "all" || item.artifactId === selected) &&
      (kind === "all" || item.kind === kind),
  );
  const unseen = matches.filter(unread);
  const filtered = onlyUnread ? unseen : matches;
  return (
    <div className="flex min-w-0 flex-col gap-6">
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
      <div className="min-w-0 overflow-hidden rounded-lg border border-border bg-surface">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-3">
          <div className="flex max-w-full flex-wrap gap-1 rounded-md bg-canvas p-1">
            {[false, true].map((flag) => (
              <Button
                key={String(flag)}
                size="sm"
                intent={flag === onlyUnread ? "secondary" : "ghost"}
                aria-pressed={flag === onlyUnread}
                onClick={() => setOnlyUnread(flag)}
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
              options={(
                ["all", "comment", "reply", "pending", "accepted", "rejected", "review"] as const
              ).map((value) => ({ value, label: t(`inbox.${value}`) }))}
              onChange={setKind}
            />
            <Select
              variant="compact"
              label={t("inbox.artifact")}
              value={selected}
              options={[
                { value: "all", label: t("inbox.all") },
                ...Array.from(names, ([value, label]) => ({ value, label })),
              ]}
              onChange={setArtifact}
            />
          </div>
        </div>
        {page.isError || mark.isError ? (
          <p className="p-4 text-sm" role="alert">
            {t("inbox.failed")}
          </p>
        ) : null}
        {page.isPending && (
          <div className="p-4">
            <LoadingState label={t("dataGrant.loading")} skeleton={3} />
          </div>
        )}
        {!page.isError && page.data && filtered.length === 0 && (
          <div
            role="status"
            className="flex flex-col items-center gap-3 px-4 py-12 text-sm text-text-muted"
          >
            <Inbox aria-hidden="true" className="size-6" />
            {t("inbox.empty")}
          </div>
        )}
        <ul className="divide-y divide-border">
          {filtered.map((item) => {
            const Icon = icons[item.kind];
            const iso = new Date(item.at).toISOString();
            return (
              <li key={item.threadId ?? item.artifactId}>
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
    </div>
  );
}
