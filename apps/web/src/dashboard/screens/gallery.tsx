import { type ArtifactSummary, GALLERY_CATEGORIES, GalleryRequest } from "@portifact/contracts";
import { Button, LoadingState, Panel } from "@portifact/ui";
import { revalidateLogic, useAppForm } from "@portifact/ui/forms";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAnnounce, useDashboard, useT } from "../context.tsx";
import { errorMessage } from "./artifact-list.tsx";

export function GalleryPanel({ artifact }: { artifact: ArtifactSummary }) {
  const { api } = useDashboard();
  const t = useT();
  const announce = useAnnounce();
  const client = useQueryClient();
  const queryKey = [
    "artifact",
    artifact.id,
    "gallery",
    artifact.currentVersionId,
    artifact.updatedAt,
  ] as const;
  const listing = useQuery({ queryKey, queryFn: () => api.gallery(artifact.id) });
  const update = useMutation({
    mutationFn: (change: GalleryRequest | null) => api.setGallery(artifact.id, change),
    onSuccess: (status) => {
      client.setQueryData(queryKey, status);
      announce(t(status.entry ? "gallery.listed" : "gallery.withdrawn"));
    },
  });
  const form = useAppForm({
    defaultValues: { byline: "", category: "design" as GalleryRequest["category"] },
    validationLogic: revalidateLogic(),
    validators: {
      onDynamic: ({ value }) =>
        GalleryRequest.shape.byline.safeParse(value.byline).success
          ? undefined
          : { fields: { byline: t("gallery.invalid") } },
    },
    onSubmit: async ({ value, formApi }) => {
      if (!artifact.currentVersionId) return;
      await update.mutateAsync({ ...value, versionId: artifact.currentVersionId }).then(
        () => formApi.reset(),
        () => {},
      );
    },
  });
  if (listing.data && !listing.data.canList && !listing.data.entry) return null;
  return (
    <Panel title={t("gallery.title")} headingLevel={3} description={t("gallery.hint")}>
      {listing.isPending ? <LoadingState label={t("gallery.title")} /> : null}
      {listing.isError || update.isError ? (
        <p role="alert">{errorMessage(t, listing.error ?? update.error)}</p>
      ) : null}
      {listing.data?.entry ? (
        <div className="flex flex-wrap items-center gap-3">
          <a
            href={`https://portifact.com/explore?creator=${listing.data.entry.profileId}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            {listing.data.entry.byline}
          </a>
          <span className="text-sm text-text-muted">
            {t(`gallery.${listing.data.entry.category}`)}
          </span>
          <Button
            intent="secondary"
            disabled={update.isPending}
            onClick={() => update.mutate(null)}
          >
            {t("gallery.withdraw")}
          </Button>
        </div>
      ) : listing.data?.canList ? (
        <form.AppForm>
          <form.Form label={t("gallery.title")}>
            <div className="flex max-w-xl flex-col gap-4">
              <form.AppField name="byline">
                {(field) => (
                  <field.TextField
                    label={t("gallery.byline")}
                    maxLength={60}
                    autoComplete="off"
                    disabled={update.isPending}
                  />
                )}
              </form.AppField>
              <form.AppField name="category">
                {(field) => (
                  <field.SelectField
                    label={t("gallery.category")}
                    options={GALLERY_CATEGORIES.map((value) => ({
                      value,
                      label: t(`gallery.${value}`),
                    }))}
                    disabled={update.isPending}
                  />
                )}
              </form.AppField>
              <div>
                <form.SubmitButton intent="secondary" busy={update.isPending}>
                  {t("gallery.publish")}
                </form.SubmitButton>
              </div>
            </div>
          </form.Form>
        </form.AppForm>
      ) : null}
    </Panel>
  );
}
