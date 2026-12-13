import type { ActivityPage } from "@portifact/contracts";
import { Badge, Button, Dialog, Select } from "@portifact/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell } from "lucide-react";
import { useId, useState } from "react";
import { useDashboard, useFormatDate, useT } from "../context.tsx";
import { refreshOptions } from "../refresh.ts";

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

export function Activity({ workspace }: { workspace: string | undefined }) {
  const t = useT();
  const format = useFormatDate();
  const id = useId();
  const { api } = useDashboard();
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState("all");
  const [artifact, setArtifact] = useState("all");
  const queryKey = ["activity", workspace];
  const page = useQuery({
    queryKey,
    queryFn: () => api.activity(workspace),
    ...refreshOptions,
    retry: false,
  });
  const mark = useMutation({
    mutationFn: (through: number) => api.activity(workspace, through),
    onSuccess: (data) => client.setQueryData(queryKey, data),
  });
  const entries = page.isError ? [] : (page.data?.items ?? []);
  const unread = (item: Item) => item.at > (page.data?.readAt ?? 0);
  const count = entries.filter(unread).length;
  const names = new Map(entries.map((item) => [item.artifactId, item.name]));
  const filtered = entries.filter(
    (item) =>
      (artifact === "all" || item.artifactId === artifact) &&
      (kind === "all" || (kind === "unread" ? unread(item) : kind === item.kind)),
  );
  return (
    <>
      <Button intent="ghost" icon={<Bell className="size-4" />} onClick={() => setOpen(true)}>
        {t("inbox.title")}
        {count > 0 ? <Badge>{count}</Badge> : null}
      </Button>
      <Dialog
        open={open}
        labelledBy={id}
        closeLabel={t("dataGrant.close")}
        onClose={() => setOpen(false)}
      >
        <h2 id={id} className="text-lg font-semibold">
          {t("inbox.title")}
        </h2>
        <p className="mt-1 text-sm text-text-muted">{t("inbox.hint")}</p>
        <div className="my-4 flex flex-wrap gap-2">
          <Select
            variant="compact"
            label={t("inbox.kind")}
            value={kind}
            options={(
              [
                "all",
                "unread",
                "comment",
                "reply",
                "pending",
                "accepted",
                "rejected",
                "review",
              ] as const
            ).map((value) => ({ value, label: t(`inbox.${value}`) }))}
            onChange={setKind}
          />
          <Select
            variant="compact"
            label={t("inbox.artifact")}
            value={artifact}
            options={[
              { value: "all", label: t("inbox.all") },
              ...Array.from(names, ([value, label]) => ({ value, label })),
            ]}
            onChange={setArtifact}
          />
        </div>
        {page.isError || mark.isError ? <p role="alert">{t("inbox.failed")}</p> : null}
        {!page.isError && page.data && filtered.length === 0 ? <p>{t("inbox.empty")}</p> : null}
        <ul className="divide-y divide-border">
          {filtered.map((item) => (
            <li key={item.threadId ?? item.artifactId}>
              <a
                href={activityLink(item)}
                className="block py-3 text-sm no-underline hover:underline"
              >
                <span className="flex flex-wrap items-center gap-2">
                  {t(`inbox.${item.kind}`)}
                  {unread(item) ? <Badge>{t("inbox.unread")}</Badge> : null}
                </span>
                <span className="block break-words font-semibold">{item.name}</span>
                <span className="text-xs text-text-muted">
                  {format(new Date(item.at).toISOString(), true)}
                </span>
              </a>
            </li>
          ))}
        </ul>
        {count > 0 && page.data ? (
          <Button
            intent="secondary"
            busy={mark.isPending}
            onClick={() => page.data && mark.mutate(page.data.asOf)}
          >
            {t("inbox.clear")}
          </Button>
        ) : null}
      </Dialog>
    </>
  );
}
