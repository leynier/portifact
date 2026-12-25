// Publishing from the browser (plan section 6, "Crear o publicar" and "Carga"): choose a type and
// a source (files, a folder, a ZIP or a document), review the manifest and who can open the
// result before anything is uploaded, then upload with progress, cancel and resume. A new version
// of an existing artifact is published on its current version, so a concurrent publish elsewhere
// surfaces as a conflict instead of being overwritten.
import {
  type AccessMode,
  type ArtifactSummary,
  type ArtifactType,
  type CommittedPublish,
  DEFAULT_POLICY,
  type OwnerView,
  type PreparedPublish,
  type PublishRequest,
} from "@portifact/contracts";
import { DEFAULT_ENTRY, policyDefaultAccess } from "@portifact/domain";
import {
  Button,
  backLinkClasses,
  buttonClasses,
  Callout,
  CopyField,
  canPickFolders,
  DetailList,
  type DroppedItems,
  DropZone,
  FilePicker,
  LoadingState,
  PageHeader,
  ProgressBar,
  Steps,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeaderCell,
  TableRow,
} from "@portifact/ui";
import { revalidateLogic, useAppForm } from "@portifact/ui/forms";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "@tanstack/react-router";
import {
  ArrowLeft,
  CircleAlert,
  CircleCheck,
  FileArchive,
  Files,
  FileText,
  FolderOpen,
  MessageSquareText,
  RefreshCw,
  RotateCcw,
  Share2,
  Upload,
  X,
} from "lucide-react";
import { memo, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { useAnnounce, useDashboard, useFormatBytes, useFormatDate, useT } from "../context.tsx";
import type { MessageId } from "../i18n/en.ts";
import { BuildCancelled } from "../publish/builder.ts";
import { canResume, publishFailureMessage } from "../publish/failures.ts";
import type { BrowserManifest, ManifestProgress, ManifestSource } from "../publish/manifest.ts";
import {
  type PublishPhase,
  preparedOf,
  runPublish,
  UploadCancelled,
  type UploadProgress,
} from "../publish/upload.ts";
import { type Space, spaceCan, useOwnerPolicy, useReadySpace } from "../space.tsx";
import { useDocumentTitle } from "../use-document-title.ts";
import { artifactQuery, ReadinessHint } from "./artifact-detail.tsx";
import { ARTIFACTS_QUERY, errorMessage } from "./artifact-list.tsx";
import { SETTINGS_QUERY } from "./settings.tsx";
import { RoleNotice, SpaceBadge } from "./space-parts.tsx";
import { usageQuery, useUsage } from "./usage.tsx";

/** Where a pasted document is published, by type. */
export const PASTED_FILE: Record<DocumentType, string> = {
  markdown: "document.md",
  text: "document.txt",
};

const DOCUMENT_ACCEPT: Record<DocumentType, string> = {
  markdown: ".md,.markdown,text/markdown",
  text: ".txt,text/plain",
};

/** At most this often a progress bar re-renders while bytes stream. */
const PROGRESS_INTERVAL_MS = 100;

/** What the review shows and the upload sends, kept from the review through a failure. */
interface Reviewed {
  manifest: BrowserManifest;
  name: string;
  key: string;
  /** The text was written or pasted here, so going back edits it. */
  pasted: boolean;
  /** The one file chosen for a site, by its own name, before it became the entry page. */
  original?: string | undefined;
  /** The file that switched the type from site to a document, to say so in the review. */
  switched?: { file: string; type: DocumentType } | undefined;
}

type DocumentType = Exclude<ArtifactType, "site">;

type Stage =
  | { step: "choose"; error?: unknown }
  | { step: "building"; progress?: ManifestProgress }
  | ({ step: "review" } & Reviewed)
  | ({ step: "uploading"; phase: PublishPhase; progress?: UploadProgress } & Reviewed)
  | ({ step: "failed"; error: unknown; prepared?: PreparedPublish | undefined } & Reviewed)
  | { step: "done"; committed: CommittedPublish; name: string };

/** The document type a single file names by its extension, if it is a document. */
export function documentTypeOf(fileName: string): DocumentType | undefined {
  if (/\.(md|markdown)$/i.test(fileName)) return "markdown";
  if (/\.txt$/i.test(fileName)) return "text";
  return undefined;
}

const isHtml = (fileName: string) => /\.html?$/i.test(fileName);

/** Calls `update` at most every interval, and always for the last value. */
function useThrottled<T>(update: (value: T) => void): (value: T, force?: boolean) => void {
  const last = useRef(0);
  return useCallback(
    (value: T, force = false) => {
      const now = Date.now();
      if (!force && now - last.current < PROGRESS_INTERVAL_MS) return;
      last.current = now;
      update(value);
    },
    [update],
  );
}

export function PublishScreen() {
  const t = useT();
  useDocumentTitle(t("publish.title"));
  const space = useReadySpace();
  return (
    <>
      <PageHeader
        title={t("publish.title")}
        meta={<SpaceBadge owner={space} />}
        description={
          space.kind === "workspace"
            ? t("publish.descriptionWorkspace", { workspace: space.name })
            : t("publish.description")
        }
      />
      {spaceCan(space, "publish") ? (
        <PublishFlow />
      ) : (
        <RoleNotice>
          {t("space.notAllowed.publish", {
            workspace: space.kind === "workspace" ? space.name : "",
          })}
        </RoleNotice>
      )}
    </>
  );
}

export function PublishVersionScreen() {
  const t = useT();
  const { artifactId } = useParams({ from: "/artifacts/$artifactId/publish" });
  const { api } = useDashboard();
  const artifact = useQuery({
    queryKey: artifactQuery(artifactId),
    queryFn: () => api.getArtifact(artifactId),
  });
  useDocumentTitle(
    artifact.data ? t("publish.versionTitle", { name: artifact.data.name }) : t("publish.title"),
  );
  const back = (
    <p className="mb-4 text-sm">
      <Link to="/artifacts/$artifactId" params={{ artifactId }} className={backLinkClasses}>
        <ArrowLeft aria-hidden="true" className="size-4" />
        {artifact.data?.name ?? t("detail.back")}
      </Link>
    </p>
  );
  if (artifact.isPending) {
    return (
      <>
        {back}
        <LoadingState label={t("publish.loading")} />
      </>
    );
  }
  if (artifact.isError) {
    return (
      <>
        {back}
        <PageHeader title={t("detail.error.title")} />
        <Callout
          tone="error"
          title={errorMessage(t, artifact.error)}
          icon={<CircleAlert className="size-5" />}
          action={
            <Button icon={<RefreshCw className="size-4" />} onClick={() => artifact.refetch()}>
              {t("action.retry")}
            </Button>
          }
        />
      </>
    );
  }
  const base = artifact.data;
  return (
    <>
      {back}
      <PageHeader
        title={t("publish.versionTitle", { name: base.name })}
        description={t("publish.versionDescription")}
      />
      {base.state === "active" || base.state === "draft" ? (
        <PublishFlow base={base} />
      ) : (
        <Callout title={t("publish.unavailable")} icon={<CircleAlert className="size-5" />} />
      )}
    </>
  );
}

function defaultName(files: readonly File[], folder: boolean): string {
  const first = files[0];
  if (!first) return "";
  if (folder) return first.webkitRelativePath.split("/")[0] || first.name;
  return first.name.replace(/\.zip$/i, "");
}

const STEP_ORDER = ["choose", "review", "publish"] as const;
const STEP_LABELS: Record<(typeof STEP_ORDER)[number], MessageId> = {
  choose: "publish.steps.choose",
  review: "publish.steps.review",
  publish: "publish.steps.publish",
};

/** Where the flow stands, in the three steps people see. */
function FlowSteps({ stage }: { stage: Stage["step"] }) {
  const t = useT();
  const current =
    stage === "choose" || stage === "building"
      ? 0
      : stage === "review"
        ? 1
        : stage === "done"
          ? STEP_ORDER.length
          : 2;
  return (
    <div className="mb-8">
      <Steps
        label={t("publish.steps.label")}
        stateLabels={{ done: t("steps.done"), upcoming: t("steps.upcoming") }}
        steps={STEP_ORDER.map((step, index) => ({
          label: t(STEP_LABELS[step]),
          state: index < current ? "done" : index === current ? "current" : "upcoming",
        }))}
      />
    </div>
  );
}

function PublishFlow({ base }: { base?: ArtifactSummary }) {
  const t = useT();
  const formatBytes = useFormatBytes();
  const announce = useAnnounce();
  const queryClient = useQueryClient();
  const { api, manifests, storage } = useDashboard();
  const space = useReadySpace();
  // A new artifact goes to the space shown; a new version stays with its artifact's owner.
  const owner: OwnerView | Space = base?.owner ?? space;
  const ownerSlug = owner.kind === "workspace" ? owner.slug : undefined;
  const [stage, setStage] = useState<Stage>({ step: "choose" });
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);

  const form = useAppForm({
    defaultValues: {
      type: (base?.type ?? "site") as ArtifactType,
      name: "",
      entry: DEFAULT_ENTRY,
      text: "",
    },
    validationLogic: revalidateLogic(),
    validators: {
      onDynamic: ({ value }) =>
        value.type !== "site" && value.text.trim() === ""
          ? { fields: { text: t("publish.text.required") } }
          : undefined,
    },
    onSubmit: ({ value }) => {
      if (value.type === "site") return;
      void start(
        { kind: "text", text: value.text, fileName: PASTED_FILE[value.type] },
        t("publish.untitled"),
        { pasted: true },
      );
    },
  });

  const showBuild = useThrottled(
    useCallback((progress: ManifestProgress) => setStage({ step: "building", progress }), []),
  );

  const start = async (
    source: ManifestSource,
    fallbackName: string,
    from: Pick<Reviewed, "pasted" | "original" | "switched"> = { pasted: false },
  ) => {
    const { entry, name } = form.state.values;
    const type = from.switched?.type ?? form.state.values.type;
    controller.current?.abort();
    const abort = new AbortController();
    controller.current = abort;
    setStage({ step: "building" });
    try {
      // The plan's per-artifact size, checked before hashing; the API checks the plan again.
      const usage = await queryClient
        .fetchQuery({ queryKey: usageQuery(ownerSlug), queryFn: () => api.usage(ownerSlug) })
        .catch(() => undefined);
      const maxBytes = usage?.plan.limits.artifactBytes;
      const manifest = await manifests.build(
        { source, options: { type, entry, maxBytes } },
        (progress) => showBuild(progress, progress.doneFiles === progress.totalFiles),
        abort.signal,
      );
      if (abort.signal.aborted) return;
      setStage({
        step: "review",
        manifest,
        name: base?.name ?? (name.trim() || fallbackName || t("publish.untitled")),
        key: crypto.randomUUID(),
        ...from,
      });
    } catch (error) {
      if (error instanceof BuildCancelled) {
        announce(t("publish.buildCancelled"));
        setStage({ step: "choose" });
        return;
      }
      setStage({ step: "choose", error });
    }
  };

  /**
   * One document chosen while the type is site would be published as the entry page; it is
   * published as the document it is instead, and the change is said out loud.
   */
  const singleFile = (files: readonly { name: string }[], folder: boolean) => {
    const [only] = files;
    if (folder || files.length !== 1 || !only || form.state.values.type !== "site") {
      return {};
    }
    const type = base ? undefined : documentTypeOf(only.name);
    if (!type) return { original: only.name };
    form.setFieldValue("type", type);
    announce(t("publish.typeSwitched", { file: only.name, type: t(`type.${type}`) }));
    return { switched: { file: only.name, type } };
  };

  const pickFiles = (files: File[], folder: boolean) =>
    start(
      {
        kind: "files",
        folder,
        files: files.map((file) => ({ path: file.webkitRelativePath || file.name, blob: file })),
      },
      defaultName(files, folder),
      { pasted: false, ...singleFile(files, folder) },
    );
  /** Dropped files keep the paths inside what was dropped; one ZIP is read as an archive. */
  const pickDropped = ({ files, folder }: DroppedItems) => {
    const [only] = files;
    const type = form.state.values.type;
    if (type === "site" && files.length === 1 && only && /\.zip$/i.test(only.path)) {
      void start({ kind: "zip", blob: only.file }, defaultName([only.file], false));
      return;
    }
    const chosen = type === "site" ? files : files.slice(0, 1);
    const asFolder = type === "site" && folder;
    void start(
      {
        kind: "files",
        folder: asFolder,
        files: chosen.map((entry) => ({ path: entry.path, blob: entry.file })),
      },
      folder
        ? (chosen[0]?.path.split("/")[0] ?? "")
        : defaultName(
            chosen.map((e) => e.file),
            false,
          ),
      {
        pasted: false,
        ...singleFile(
          chosen.map((entry) => ({ name: entry.path.split("/").pop() ?? entry.path })),
          asFolder,
        ),
      },
    );
  };

  const pickZip = (files: File[]) => {
    const [file] = files;
    if (file) void start({ kind: "zip", blob: file }, defaultName(files, false));
  };

  const showUpload = useThrottled(
    useCallback(
      (progress: UploadProgress) =>
        setStage((current) => (current.step === "uploading" ? { ...current, progress } : current)),
      [],
    ),
  );

  const publish = async (review: Reviewed, resume?: PreparedPublish) => {
    const abort = new AbortController();
    controller.current = abort;
    const { manifest, name, key, pasted, original, switched } = review;
    const kept: Reviewed = { manifest, name, key, pasted, original, switched };
    const request: PublishRequest = {
      ...(base ? { artifactId: base.id } : {}),
      type: manifest.type,
      name,
      entrypoint: manifest.entrypoint,
      baseVersionId: base?.currentVersionId ?? null,
      files: manifest.files.map((file) => ({
        path: file.path,
        kind: "published",
        sha256: file.sha256,
        size: file.size,
        contentType: file.contentType,
      })),
    };
    setStage({ step: "uploading", ...kept, phase: "preparing" });
    announce(t("publish.phase.preparing"));
    try {
      const committed = await runPublish({
        api,
        transport: storage,
        request,
        idempotencyKey: key,
        workspace: base ? undefined : ownerSlug,
        objects: new Map(manifest.files.map((file) => [file.sha256, file])),
        resume,
        signal: abort.signal,
        onPhase: (phase, prepared) => {
          setStage((current) => (current.step === "uploading" ? { ...current, phase } : current));
          if (phase === "uploading") {
            announce(t("publish.uploadStarted", { count: prepared?.uploads.length ?? 0 }));
          } else if (phase === "committing") {
            announce(t("publish.phase.committing"));
          }
        },
        onProgress: (progress) =>
          showUpload(progress, progress.doneObjects === progress.totalObjects),
      });
      await queryClient.invalidateQueries({ queryKey: ARTIFACTS_QUERY });
      await queryClient.invalidateQueries({ queryKey: artifactQuery(committed.artifactId) });
      await queryClient.invalidateQueries({ queryKey: ["versions", committed.artifactId] });
      announce(t("publish.announce.done", { number: committed.versionNumber, name }));
      setStage({ step: "done", committed, name });
    } catch (error) {
      if (error instanceof UploadCancelled || abort.signal.aborted) {
        announce(t("publish.uploadCancelled"));
        setStage({ step: "review", ...kept, key: crypto.randomUUID() });
        return;
      }
      setStage({ step: "failed", ...kept, error, prepared: preparedOf(error) });
    }
  };

  const cancel = () => controller.current?.abort();
  /** Back to the first step with everything chosen there kept: the text, the name, the type. */
  const backToChoose = () => setStage({ step: "choose" });
  const another = () => {
    form.reset();
    setStage({ step: "choose" });
  };

  // Each new step takes focus at its heading (the result at its message), so keyboard and
  // screen reader users land on what changed; the first render keeps the page's own focus.
  const stageHeading = useRef<HTMLElement | null>(null);
  const focusTarget = useCallback((node: HTMLElement | null) => {
    stageHeading.current = node;
  }, []);
  const firstStage = useRef(true);
  useEffect(() => {
    if (firstStage.current) {
      firstStage.current = false;
      return;
    }
    stageHeading.current?.focus();
  }, [stage.step]);

  const content = renderStage();
  return (
    <>
      <FlowSteps stage={stage.step} />
      {content}
    </>
  );

  function renderStage() {
    if (stage.step === "building") {
      const progress = stage.progress;
      return (
        <section
          aria-labelledby="building-heading"
          className="flex flex-col gap-4 rounded-lg border border-border bg-canvas p-5 shadow-sm"
        >
          <h2
            id="building-heading"
            ref={focusTarget}
            tabIndex={-1}
            className="text-lg font-semibold tracking-tight focus:outline-none"
          >
            {t("publish.building")}
          </h2>
          <ProgressBar
            label={t("publish.building")}
            value={progress?.doneBytes}
            max={Math.max(progress?.totalBytes ?? 1, 1)}
            valueText={
              progress
                ? t("publish.buildingProgress", {
                    done: formatBytes(progress.doneBytes),
                    total: formatBytes(progress.totalBytes),
                  })
                : t("publish.building")
            }
          />
          <div>
            <Button icon={<X className="size-4" />} onClick={cancel}>
              {t("publish.cancel")}
            </Button>
          </div>
        </section>
      );
    }

    if (stage.step === "review" || stage.step === "uploading" || stage.step === "failed") {
      return (
        <Review
          stage={stage}
          base={base}
          owner={owner}
          headingRef={focusTarget}
          onPublish={() => void publish(stage)}
          onResume={() =>
            stage.step === "failed" ? void publish(stage, stage.prepared) : undefined
          }
          onCancel={cancel}
          onBack={backToChoose}
        />
      );
    }

    if (stage.step === "done") {
      return (
        <Done
          committed={stage.committed}
          isNew={base === undefined}
          focusRef={focusTarget}
          onAnother={another}
        />
      );
    }

    return (
      <form.AppForm>
        <form.Form label={t("publish.step.choose")}>
          <div className="flex flex-col gap-6 rounded-lg border border-border bg-canvas p-5 shadow-sm sm:p-6">
            <h2
              ref={focusTarget}
              tabIndex={-1}
              className="text-lg font-semibold tracking-tight focus:outline-none"
            >
              {t("publish.step.choose")}
            </h2>
            {stage.error ? (
              <Callout
                tone="error"
                title={t("publish.buildFailed.title")}
                icon={<CircleAlert className="size-5" />}
              >
                {publishFailureMessage(t, stage.error, formatBytes)}
              </Callout>
            ) : null}
            {base ? null : (
              <form.AppField name="type">
                {(field) => (
                  <field.RadioGroupField
                    layout="row"
                    legend={t("publish.type.legend")}
                    options={(["site", "markdown", "text"] as const).map((value) => ({
                      value,
                      label: t(`type.${value}`),
                      description: t(`publish.type.${value}`),
                    }))}
                  />
                )}
              </form.AppField>
            )}
            {base ? null : (
              <form.AppField name="name">
                {(field) => (
                  <field.TextField
                    label={t("publish.name.label")}
                    description={t("publish.name.hint")}
                    maxLength={200}
                  />
                )}
              </form.AppField>
            )}
            <form.Subscribe selector={(state) => state.values.type}>
              {(type) =>
                type === "site" ? (
                  <DropZone
                    label={t("publish.drop.site")}
                    activeLabel={t("publish.drop.active")}
                    onDrop={pickDropped}
                  >
                    <SiteSources
                      entryField={
                        <form.AppField name="entry">
                          {(field) => (
                            <field.TextField
                              label={t("publish.entry.label")}
                              description={t("publish.entry.hint")}
                            />
                          )}
                        </form.AppField>
                      }
                      onFiles={(files) => void pickFiles(files, false)}
                      onFolder={(files) => void pickFiles(files, true)}
                      onZip={pickZip}
                    />
                  </DropZone>
                ) : (
                  <div className="flex flex-col gap-6">
                    <DropZone
                      label={t("publish.drop.document")}
                      activeLabel={t("publish.drop.active")}
                      onDrop={pickDropped}
                    >
                      <FilePicker
                        label={t("publish.pick.document")}
                        description={t("publish.pick.documentHint")}
                        icon={<FileText className="size-4" />}
                        accept={DOCUMENT_ACCEPT[type]}
                        onPick={(files) => void pickFiles(files.slice(0, 1), false)}
                      />
                    </DropZone>
                    <form.AppField name="text">
                      {(field) => (
                        <field.TextAreaField
                          label={t("publish.text.label")}
                          description={t("publish.text.hint", { file: PASTED_FILE[type] })}
                          code
                        />
                      )}
                    </form.AppField>
                    <div>
                      <form.SubmitButton icon={<FileText className="size-4" />}>
                        {t("publish.text.use")}
                      </form.SubmitButton>
                    </div>
                  </div>
                )
              }
            </form.Subscribe>
          </div>
        </form.Form>
      </form.AppForm>
    );
  }
}

/** The result: the link, and for a new artifact who can open it yet and where to share it. */
function Done({
  committed,
  isNew,
  focusRef,
  onAnother,
}: {
  committed: CommittedPublish;
  isNew: boolean;
  focusRef(node: HTMLElement | null): void;
  onAnother(): void;
}) {
  const t = useT();
  const formatDate = useFormatDate();
  const announce = useAnnounce();
  const { api } = useDashboard();
  // Only to say who can open a new artifact yet; the result stands without it.
  const artifact = useQuery({
    queryKey: artifactQuery(committed.artifactId),
    queryFn: () => api.getArtifact(committed.artifactId),
    enabled: isNew,
  });
  return (
    <div className="flex flex-col gap-6 rounded-lg border border-border bg-canvas p-5 shadow-sm sm:p-6">
      <div ref={focusRef} tabIndex={-1} className="focus:outline-none">
        <Callout
          tone="success"
          title={t("publish.done.title", { number: committed.versionNumber })}
          icon={<CircleCheck className="size-5" />}
        >
          <p>
            {committed.expiresAt === null
              ? t("publish.done.pinned", { url: committed.url })
              : t("publish.done.body", {
                  url: committed.url,
                  date: formatDate(committed.expiresAt),
                })}
          </p>
        </Callout>
      </div>
      <div className="flex flex-col gap-2">
        <CopyField
          label={t("detail.link")}
          value={committed.url}
          href={committed.url}
          copyLabel={t("detail.copyLink")}
          copiedLabel={t("copy.copied")}
          onCopied={() => announce(t("detail.linkCopied"))}
          onCopyFailed={() => announce(t("copy.failed"), "error")}
        />
        {isNew && artifact.data ? <ReadinessHint artifact={artifact.data} /> : null}
      </div>
      <div className="flex flex-wrap gap-2">
        <Link
          to="/artifacts/$artifactId"
          params={{ artifactId: committed.artifactId }}
          className={buttonClasses({ intent: "primary" })}
        >
          {t("publish.done.open")}
        </Link>
        {isNew ? (
          <Link
            to="/artifacts/$artifactId"
            params={{ artifactId: committed.artifactId }}
            hash="sharing"
            className={buttonClasses()}
          >
            <Share2 aria-hidden="true" className="size-4" />
            {t("publish.done.share")}
          </Link>
        ) : null}
        {/* A full page load, so the viewer gets its own policy (frames of this artifact only). */}
        <a href={`/view/${encodeURIComponent(committed.artifactId)}`} className={buttonClasses()}>
          <MessageSquareText aria-hidden="true" className="size-4" />
          {t("publish.done.review")}
        </a>
        {isNew ? (
          <Button intent="ghost" onClick={onAnother}>
            {t("publish.done.another")}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

interface SiteSourcesProps {
  entryField: ReactNode;
  onFiles(files: File[]): void;
  onFolder(files: File[]): void;
  onZip(files: File[]): void;
}

function SiteSources({ entryField, onFiles, onFolder, onZip }: SiteSourcesProps) {
  const t = useT();
  const folders = canPickFolders();
  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-6 sm:grid-cols-3">
        <FilePicker
          label={t("publish.pick.files")}
          description={t("publish.pick.filesHint")}
          icon={<Files className="size-4" />}
          multiple
          onPick={onFiles}
        />
        {folders ? (
          <FilePicker
            label={t("publish.pick.folder")}
            description={t("publish.pick.folderHint")}
            icon={<FolderOpen className="size-4" />}
            folder
            onPick={onFolder}
          />
        ) : null}
        <FilePicker
          label={t("publish.pick.zip")}
          description={folders ? t("publish.pick.zipHint") : t("publish.pick.zipOnly")}
          icon={<FileArchive className="size-4" />}
          accept=".zip,application/zip"
          onPick={onZip}
        />
      </div>
      <div className="border-t border-border pt-5">
        <div className="max-w-md">{entryField}</div>
      </div>
    </div>
  );
}

type ReviewStage = Extract<Stage, { step: "review" | "uploading" | "failed" }>;

function Review({
  stage,
  base,
  owner,
  headingRef,
  onPublish,
  onResume,
  onCancel,
  onBack,
}: {
  stage: ReviewStage;
  base: ArtifactSummary | undefined;
  owner: OwnerView | Space;
  headingRef(node: HTMLElement | null): void;
  onPublish(): void;
  onResume(): void;
  onCancel(): void;
  onBack(): void;
}) {
  const t = useT();
  const formatBytes = useFormatBytes();
  const { manifest, name } = stage;
  const start = useNewArtifactStart(owner, base === undefined);
  const back = stage.pasted ? t("publish.review.editText") : t("publish.review.back");
  // A single file that is not a page is still published as the entry page of a site.
  const notHtml =
    manifest.type === "site" && stage.original !== undefined && !isHtml(stage.original)
      ? stage.original
      : undefined;
  return (
    <section
      aria-labelledby="review-heading"
      className="flex flex-col gap-6 rounded-lg border border-border bg-canvas p-5 shadow-sm sm:p-6"
    >
      <h2
        id="review-heading"
        ref={headingRef}
        tabIndex={-1}
        className="text-lg font-semibold tracking-tight focus:outline-none"
      >
        {t("publish.step.review")}
      </h2>
      {stage.switched ? (
        <Callout
          live={false}
          title={t("publish.typeSwitched", {
            file: stage.switched.file,
            type: t(`type.${stage.switched.type}`),
          })}
          icon={<FileText className="size-5" />}
        />
      ) : null}
      {notHtml ? (
        <Callout
          title={t("publish.review.notHtml.title", { entry: manifest.entrypoint })}
          icon={<CircleAlert className="size-5" />}
        >
          {t("publish.review.notHtml.body", { file: notHtml })}
        </Callout>
      ) : null}
      <DetailList
        items={[
          { term: t("publish.name.label"), detail: name },
          { term: t("detail.type"), detail: t(`type.${manifest.type}`) },
          {
            term: t("publish.review.entry"),
            detail: <code className="font-mono">{manifest.entrypoint}</code>,
          },
          {
            term: t("publish.review.files"),
            detail: t("publish.review.filesValue", {
              count: manifest.files.length,
              size: formatBytes(manifest.totalBytes),
            }),
          },
          { term: t("space.label"), detail: <SpaceBadge owner={owner} /> },
          {
            term: t("publish.review.access"),
            detail: base ? (
              t("publish.review.accessVersion", { mode: t(`access.${base.accessMode}`) })
            ) : (
              <NewAccess owner={owner} start={start} />
            ),
          },
          ...(start
            ? [
                {
                  term: t("publish.review.comments"),
                  detail: t(`publish.review.comments.${start.annotations}`),
                },
              ]
            : []),
        ]}
      />

      {stage.step === "uploading" ? (
        <div className="flex flex-col gap-4">
          <ProgressBar
            label={t(`publish.phase.${stage.phase}`)}
            value={stage.progress?.sentBytes}
            max={Math.max(stage.progress?.totalBytes ?? 1, 1)}
            valueText={
              stage.progress
                ? t("publish.uploadProgress", {
                    sent: formatBytes(stage.progress.sentBytes),
                    total: formatBytes(stage.progress.totalBytes),
                    done: stage.progress.doneObjects,
                    count: stage.progress.totalObjects,
                  })
                : t(`publish.phase.${stage.phase}`)
            }
          />
          <div>
            <Button icon={<X className="size-4" />} onClick={onCancel}>
              {t("publish.cancel")}
            </Button>
          </div>
        </div>
      ) : null}

      {stage.step === "failed" ? (
        <Callout
          tone="error"
          title={t("publish.failed.title")}
          icon={<CircleAlert className="size-5" />}
          action={
            <div className="flex flex-wrap gap-3">
              {stage.prepared && canResume(stage.error) ? (
                <Button intent="primary" icon={<RotateCcw className="size-4" />} onClick={onResume}>
                  {t("publish.resume")}
                </Button>
              ) : null}
              <Button onClick={onBack}>{t("publish.startOver")}</Button>
            </div>
          }
        >
          {publishFailureMessage(t, stage.error, formatBytes)}
        </Callout>
      ) : null}

      {stage.step === "review" ? (
        <div className="flex flex-wrap gap-3">
          <Button intent="primary" icon={<Upload className="size-4" />} onClick={onPublish}>
            {t("publish.review.publish")}
          </Button>
          <Button onClick={onBack}>{back}</Button>
        </div>
      ) : null}

      <FileTable files={manifest.files} />

      {manifest.excluded.length > 0 ? (
        <section aria-labelledby="excluded-heading">
          <h3 id="excluded-heading" className="mb-1 font-semibold">
            {t("publish.review.excluded", { count: manifest.excluded.length })}
          </h3>
          <p className="mb-3 text-sm text-text-muted">{t("publish.review.excludedHint")}</p>
          <ul className="flex flex-col gap-1 text-sm">
            {manifest.excluded.map((entry) => (
              <li key={entry.path}>
                <code className="font-mono break-all">{entry.path}</code>
                {": "}
                {t(`publish.reason.${entry.reason}`)}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </section>
  );
}

/**
 * The files under review. Memoized on the manifest's own list, which never changes while it
 * uploads: every progress message renders the review again, and a site can hold 1,000 rows.
 */
const FileTable = memo(function FileTable({ files }: { files: BrowserManifest["files"] }) {
  const t = useT();
  const formatBytes = useFormatBytes();
  return (
    <Table caption={t("publish.review.caption")} captionVisible>
      <TableHead>
        <TableRow>
          <TableHeaderCell>{t("publish.review.column.path")}</TableHeaderCell>
          <TableHeaderCell>{t("publish.review.column.size")}</TableHeaderCell>
          <TableHeaderCell>{t("publish.review.column.type")}</TableHeaderCell>
        </TableRow>
      </TableHead>
      <TableBody>
        {files.map((file) => (
          <TableRow key={file.path}>
            <TableCell>
              <code className="font-mono break-all">{file.path}</code>
            </TableCell>
            <TableCell>{formatBytes(file.size)}</TableCell>
            <TableCell>{file.contentType}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
});

/** How a new artifact starts: the access mode and whether comments are open. */
interface NewArtifactStart {
  accessMode: AccessMode;
  annotations: "off" | "open";
}

/**
 * How a new artifact will start, as the API decides it (`newArtifactDefaults`): a personal one
 * from the account's defaults, a workspace's from its `defaultAccess` policy with comments off.
 * Undefined while that is still loading or could not be read.
 */
function useNewArtifactStart(
  owner: OwnerView | Space,
  isNew: boolean,
): NewArtifactStart | undefined {
  const { api } = useDashboard();
  const personal = owner.kind === "personal";
  const settings = useQuery({
    queryKey: SETTINGS_QUERY,
    queryFn: () => api.accountSettings(),
    enabled: isNew && personal,
  });
  const policy = useOwnerPolicy(owner);
  const usage = useUsage(owner.kind === "workspace" ? owner.slug : undefined, isNew && !personal);
  if (!isNew) return undefined;
  if (personal) {
    return settings.data
      ? {
          accessMode: settings.data.defaultAccessMode,
          annotations: settings.data.defaultAnnotations,
        }
      : undefined;
  }
  if (!policy) return undefined;
  return {
    // Only the default access matters here; the network lists a member may not see do not.
    accessMode: policyDefaultAccess(
      { ...DEFAULT_POLICY, defaultAccess: policy.defaultAccess },
      {
        domainVerified: true,
        workspacesFeature: usage.data?.plan.features.includes("workspaces") ?? true,
      },
    ),
    annotations: "off",
  };
}

/** Who can open a new artifact once published, and where that default is changed. */
function NewAccess({
  owner,
  start,
}: {
  owner: OwnerView | Space;
  start: NewArtifactStart | undefined;
}) {
  const t = useT();
  if (owner.kind === "workspace") {
    return start === undefined || start.accessMode === "restricted"
      ? t("publish.review.accessNewWorkspace", { workspace: owner.name })
      : t("publish.review.accessPolicy", { mode: t(`access.${start.accessMode}`) });
  }
  if (start === undefined) return t("publish.review.accessNew");
  return (
    <span className="flex flex-wrap items-baseline gap-x-2">
      <span>{t("publish.review.accessDefault", { mode: t(`access.${start.accessMode}`) })}</span>
      <Link to="/settings" hash="defaults">
        {t("publish.review.changeDefaults")}
      </Link>
    </span>
  );
}
