import { SEARCH_LIMITS } from "@portifact/contracts";
import { Button, Dialog, LoadingState } from "@portifact/ui";
import { useAppForm } from "@portifact/ui/forms";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Network, Sparkles } from "lucide-react";
import { useId, useState } from "react";
import { ApiFailure } from "../api.ts";
import { useDashboard, useT } from "../context.tsx";

interface Props {
  workspace: string | undefined;
  artifactId?: string;
  initial?: string;
}

export function SemanticButton({ workspace, artifactId, initial }: Props) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const id = useId();
  const title = artifactId ? t("semantic.related") : t("semantic.title");
  return (
    <>
      <Button
        aria-haspopup="dialog"
        icon={artifactId ? <Network className="size-4" /> : <Sparkles className="size-4" />}
        onClick={() => setOpen(true)}
      >
        {title}
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        labelledBy={id}
        closeLabel={t("dataGrant.close")}
      >
        <h2 id={id} className="pr-10 text-lg font-semibold">
          {title}
        </h2>
        {open ? (
          <SemanticPanel
            workspace={workspace}
            {...(artifactId ? { artifactId } : {})}
            initial={initial ?? ""}
            key={workspace ?? ""}
          />
        ) : null}
      </Dialog>
    </>
  );
}

function SemanticPanel({ workspace, artifactId, initial }: Props) {
  const t = useT();
  const { api } = useDashboard();
  const client = useQueryClient();
  const queryKey = ["semantic-preference", workspace ?? null];
  const settings = useQuery({
    queryKey,
    queryFn: () => api.semanticPreference(workspace),
    retry: false,
  });
  const search = useMutation({
    mutationFn: ({ query, mode }: { query: string; mode: "semantic" | "hybrid" }) =>
      artifactId
        ? api.related(artifactId, workspace)
        : api.searchContent(query, undefined, workspace, mode),
  });
  const toggle = useMutation({
    mutationFn: (enabled: boolean) => api.semanticPreference(workspace, enabled),
    onSuccess: (changed) => {
      client.setQueryData(queryKey, changed);
      search.reset();
    },
  });
  const form = useAppForm({
    defaultValues: { query: initial ?? "", mode: "hybrid" },
    onSubmit: ({ value }) => {
      if (value.query.trim())
        search.mutate({
          query: value.query.trim(),
          mode: value.mode === "semantic" ? "semantic" : "hybrid",
        });
    },
  });
  const busy = toggle.isPending || search.isPending;
  const error = settings.error ?? toggle.error ?? search.error;
  const enabled = settings.data?.enabled;
  const available = settings.data?.available;
  return (
    <div className="mt-4 flex flex-col gap-4">
      {settings.isPending ? <LoadingState label={t("list.content.searching")} /> : null}
      {settings.data ? (
        <p className="text-sm text-text-muted">
          {!available
            ? t("semantic.unavailable")
            : !enabled && !settings.data.canManage
              ? t("semantic.ask")
              : t("semantic.disclosure")}
        </p>
      ) : null}
      {enabled && available ? (
        artifactId ? (
          <Button
            disabled={busy}
            intent="primary"
            onClick={() => search.mutate({ query: "", mode: "semantic" })}
          >
            {t("semantic.related")}
          </Button>
        ) : (
          <form.AppForm>
            <form.Form label={t("semantic.title")}>
              <div className="flex flex-col gap-3">
                <form.AppField name="query">
                  {(field) => (
                    <field.TextField
                      label={t("list.filter.search")}
                      autoComplete="off"
                      maxLength={SEARCH_LIMITS.queryChars}
                      disabled={busy}
                      required
                    />
                  )}
                </form.AppField>
                <form.AppField name="mode">
                  {(field) => (
                    <field.SelectField
                      label={t("semantic.mode")}
                      options={["hybrid", "semantic"].map((value) => ({
                        value,
                        label: value === "hybrid" ? t("semantic.hybrid") : t("semantic.meaning"),
                      }))}
                      disabled={busy}
                    />
                  )}
                </form.AppField>
                <form.Subscribe selector={(state) => state.values.query.trim().length === 0}>
                  {(empty) => (
                    <form.SubmitButton
                      intent="primary"
                      busy={search.isPending}
                      disabled={busy || empty}
                    >
                      {t("list.filter.search")}
                    </form.SubmitButton>
                  )}
                </form.Subscribe>
              </div>
            </form.Form>
          </form.AppForm>
        )
      ) : null}
      {error ? (
        <p role="alert">{t(`error.${error instanceof ApiFailure ? error.code : "unexpected"}`)}</p>
      ) : null}
      {search.isPending ? <p role="status">{t("list.content.searching")}</p> : null}
      {enabled && available && search.data ? (
        search.data.items.length ? (
          <ul aria-live="polite" className="flex flex-col gap-3">
            {search.data.items.map(({ artifact, snippet }) => (
              <li
                key={artifact.id}
                className="border-t border-border pt-2 [overflow-wrap:anywhere]"
              >
                <Link
                  to="/artifacts/$artifactId"
                  params={{ artifactId: artifact.id }}
                  className="font-semibold underline"
                >
                  {artifact.name}
                </Link>
                <p className="text-sm text-text-muted">{snippet.text}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p role="status">{t("list.noMatch.title")}</p>
        )
      ) : null}
      {settings.data?.canManage && (enabled || available) ? (
        <Button
          disabled={busy}
          intent={enabled ? "ghost" : "primary"}
          onClick={() => toggle.mutate(!enabled)}
        >
          {enabled ? t("semantic.disable") : t("semantic.enable")}
        </Button>
      ) : null}
    </div>
  );
}
