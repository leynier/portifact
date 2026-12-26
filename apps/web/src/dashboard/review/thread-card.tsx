// A comment thread in the viewer's sidebar: a header with its number (a check when resolved), what
// it points at, compact actions (show in the artifact, resolve or reopen, and a menu for the
// rest), its first message, its replies folded behind a count until the reader opens them or
// selects the thread, and a reply box that opens in place. Quotes, names and bodies
// are untrusted text and are only rendered as text.
import {
  AnnotationBody,
  type AnnotationMessageView,
  type AnnotationRole,
  type AnnotationsState,
  type AnnotationThreadView,
  HUMAN_VERIFICATION_REQUIRED,
  type IntegrationChoiceList,
  ThreadIssueFailure,
  type ThreadIssueView,
} from "@portifact/contracts";
import {
  Badge,
  Button,
  Callout,
  ConfirmDialog,
  IconButton,
  Menu,
  type MenuItem,
} from "@portifact/ui";
import { revalidateLogic, useAppForm } from "@portifact/ui/forms";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ChevronDown,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  ExternalLink,
  Eye,
  EyeOff,
  Info,
  LocateFixed,
  MapPinOff,
  Pencil,
  Reply,
  RotateCcw,
  Send,
  SquarePlus,
  Trash2,
} from "lucide-react";
import {
  createContext,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  memo,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { ApiFailure } from "../api.ts";
import { useAnnounce, useDashboard, useT } from "../context.tsx";
import { errorMessage } from "../screens/artifact-list.tsx";
import { AttachmentControls, useAttachmentsEnabled, useAttachmentUploads } from "./attachments.tsx";
import { CreateIssueDialog, usableConnections } from "./create-issue.tsx";
import { useHumanCheck } from "./human-check.tsx";
import { SuggestionBlock, suggestionOf, undecided } from "./suggestions.tsx";
import { MessageContent, TargetSummary } from "./thread-parts.tsx";
import { applyThread, dropThread, threadsQuery } from "./use-threads.ts";

type T = ReturnType<typeof useT>;

/** Why an issue was not created; a reason this build does not know gets a neutral sentence. */
function failureReason(t: T, failure: string | null): string {
  const known = ThreadIssueFailure.safeParse(failure ?? "rejected");
  return known.success ? t(`issues.failure.${known.data}`) : t("issues.failure.other");
}

export function ActionError({ error }: { error: unknown }) {
  const t = useT();
  return (
    <Callout
      tone="error"
      title={t("review.actionFailed.title")}
      icon={<CircleAlert className="size-5" />}
    >
      {errorMessage(t, error)}
    </Callout>
  );
}

/** The validation of a comment body, with this screen's messages. */
export function bodyError(t: T, value: string) {
  if (AnnotationBody.safeParse(value).success) return undefined;
  const message = value.trim() === "" ? t("review.composer.empty") : t("review.composer.invalid");
  return { fields: { body: message } };
}

/** Whether an error is the API's refusal for the human check, which the check itself explains. */
export const humanRefusal = (error: unknown) =>
  error instanceof ApiFailure && error.code === HUMAN_VERIFICATION_REQUIRED;

/**
 * A thread's place in creation order, or `none` while pages are still loading and an earlier
 * thread may be missing. Messages that name a thread take either (an ICU `select`).
 */
export type ThreadNumber = number | "none";

/**
 * Each thread's number by its ID, empty until every page has landed. It is a context and not a
 * prop of the card because numbers arrive and shift for the whole list at once, and only the few
 * places that show one need drawing again.
 */
export const ThreadNumbers = createContext<ReadonlyMap<string, number>>(new Map());

/** Draws what names a thread, again whenever its number changes and without the rest of the card. */
function Numbered({
  id,
  children,
}: {
  id: string;
  children(number: ThreadNumber): ReactNode;
}): ReactNode {
  return children(useContext(ThreadNumbers).get(id) ?? "none");
}

/** How a thread is selected: the first selected thread, another selected one, or not at all. */
export type Selection = "primary" | "selected" | null;

/**
 * The card is memoized, so every prop is a primitive or keeps its identity while nothing the card
 * shows changed: an object or function made on each render would draw every card again.
 */
export interface ThreadCardProps {
  artifactId: string;
  thread: AnnotationThreadView;
  /** What the reader is on the artifact, and whether its comments take changes. */
  role: AnnotationRole;
  annotations: AnnotationsState;
  /** Whether the visitor's next comment needs the human check. */
  humanCheck: boolean;
  selection: Selection;
  /** How surely the page placed the thread's target, when the frame reported it. */
  confidence: string | undefined;
  /** The file the frame shows. */
  path: string;
  /** Whether the frame runs the bridge, so it can show places. */
  located: boolean;
  /** Selects the thread and, when it has a place on the page, shows it there. */
  onSelect(id: string, show: boolean): void;
  /** The reader points at the thread (or stops, with null): its text is outlined in the page. */
  onHover(id: string | null): void;
  register(id: string, element: HTMLElement | null): void;
  /**
   * The owner's connections to GitHub, Linear or Jira (decision 0018), for the owner side only; absent
   * while integrations are not offered, so the card offers nothing.
   */
  issueChoices?: IntegrationChoiceList | undefined;
  /** The artifact's name, for the issue's title and body. */
  artifactName?: string | undefined;
  /** Called once the thread is deleted, before it leaves the list, to place focus after it. */
  onDeleted?(id: string): void;
}

/** The ID of a thread's card, which takes focus (it has `tabIndex` -1). */
export const threadArticleId = (threadId: string) => `thread-${threadId}`;

/** Controls inside a card that keep their own clicks: the card only selects on the rest. */
const OWN_CLICKS = "a, button, input, textarea, select, summary, label, form, [role='menu']";

export const ThreadCard = memo(function ThreadCard({
  artifactId,
  thread,
  role,
  annotations,
  humanCheck,
  selection,
  confidence,
  path,
  located,
  onSelect,
  onHover,
  register,
  issueChoices,
  artifactName = "",
  onDeleted,
}: ThreadCardProps) {
  const t = useT();
  const announce = useAnnounce();
  const queryClient = useQueryClient();
  const { api } = useDashboard();
  const [replying, setReplying] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [creatingIssue, setCreatingIssue] = useState(false);
  const [expanded, setExpanded] = useState(false);
  // Replies rest folded behind their count; selecting the thread or replying opens them.
  const [repliesOpen, setRepliesOpen] = useState(false);
  useEffect(() => {
    if (selection === "primary") setRepliesOpen(true);
  }, [selection]);
  const replyButton = useRef<HTMLButtonElement>(null);
  const ref = useCallback(
    (element: HTMLElement | null) => register(thread.id, element),
    [register, thread.id],
  );

  const toggle = useMutation({
    // Takes the number the reader saw when they acted, for the announcement.
    mutationFn: (_number: ThreadNumber) =>
      api.setThreadState(artifactId, thread.id, thread.state === "open" ? "resolved" : "open"),
    onSuccess: (updated, number) => {
      applyThread(queryClient, artifactId, updated);
      announce(
        t(
          updated.state === "resolved"
            ? "review.thread.resolvedDone"
            : "review.thread.reopenedDone",
          { number },
        ),
      );
    },
  });
  const remove = useMutation({
    mutationFn: (_number: ThreadNumber) => api.deleteThread(artifactId, thread.id),
    onSuccess: (_result, number) => {
      setConfirmingDelete(false);
      onDeleted?.(thread.id);
      dropThread(queryClient, artifactId, thread.id);
      announce(t("review.thread.deletedDone", { number }));
    },
    onError: () => setConfirmingDelete(false),
  });

  const owner = role === "owner";
  const suggestion = suggestionOf(thread);
  const writable = annotations === "open" && thread.current;
  // An undecided suggestion is accepted, rejected or withdrawn, never resolved.
  const canResolve =
    !undecided(suggestion) && (owner ? annotations !== "off" : thread.own && writable);
  const kind = thread.target.anchor.kind;
  const elsewhere = kind !== "document" && thread.target.path !== path;
  const orphaned = !elsewhere && confidence === "orphaned";
  // A region of an earlier version whose image is unchanged is drawn on this page too (decision 0028).
  const placedFromHistory = thread.region?.currentImage === "unchanged";
  const showable =
    located &&
    (thread.current || placedFromHistory) &&
    kind !== "document" &&
    !elsewhere &&
    confidence !== undefined &&
    !orphaned;
  const titleId = `thread-${thread.id}-title`;
  const resolved = thread.state === "resolved";
  // Resolved threads rest folded; selecting one, or asking, opens it.
  const folded = resolved && selection === null && !expanded;

  const issuesOffered =
    owner && issueChoices !== undefined && usableConnections(issueChoices).length > 0;
  const threadActions: MenuItem[] = owner
    ? [
        ...(issuesOffered
          ? [
              {
                id: "issue",
                label: t("issues.create"),
                icon: <SquarePlus className="size-4" />,
                onSelect: () => setCreatingIssue(true),
              },
            ]
          : []),
        {
          id: "delete",
          label: t("review.thread.delete"),
          icon: <Trash2 className="size-4" />,
          onSelect: () => setConfirmingDelete(true),
        },
      ]
    : [];

  const onCardClick = (event: MouseEvent<HTMLElement>) => {
    if (!(event.target instanceof Element) || event.target.closest(OWN_CLICKS)) return;
    // Selecting text in a card to copy it is not a click on the card.
    if (!(window.getSelection()?.isCollapsed ?? true)) return;
    onSelect(thread.id, showable);
  };
  const onBlur = (event: FocusEvent<HTMLElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) onHover(null);
  };
  const stopReplying = () => {
    setReplying(false);
    setTimeout(() => replyButton.current?.focus(), 0);
  };
  const startReplying = () => {
    setRepliesOpen(true);
    setReplying(true);
  };
  const [first, ...replies] = thread.messages;
  const showReplies = repliesOpen || replying;
  const notes = orphaned || elsewhere || !thread.current;

  return (
    <li>
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: clicking the card is a pointer shortcut; "Show in the artifact" is the keyboard path. */}
      <article
        ref={ref}
        id={threadArticleId(thread.id)}
        tabIndex={-1}
        aria-labelledby={titleId}
        aria-current={selection === "primary" ? "true" : undefined}
        data-selected={selection === "selected" ? "" : undefined}
        onClick={onCardClick}
        onPointerEnter={() => onHover(thread.id)}
        onPointerLeave={() => onHover(null)}
        onFocus={() => onHover(thread.id)}
        onBlur={onBlur}
        className={`group/thread flex min-w-0 scroll-mt-16 cursor-pointer flex-col rounded-lg border shadow-sm transition-colors duration-150 current-item:border-text current-item:shadow-raised data-selected:border-text ${
          resolved ? "border-dashed border-border-strong bg-surface" : "border-border bg-canvas"
        }`}
      >
        <div className="flex items-start gap-2 rounded-t-lg border-b border-border bg-surface px-3 py-2.5">
          <h3
            id={titleId}
            className={`inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-xs border border-border-strong px-1.5 text-xs font-semibold tabular-nums ${
              selection === "primary" ? "selection-band border-transparent" : ""
            }`}
          >
            <Numbered id={thread.id}>
              {(number) => (
                <span className="sr-only">
                  {number === "none"
                    ? t("review.thread.title", { number })
                    : t("review.thread.titlePrefix")}
                </span>
              )}
            </Numbered>
            {resolved ? (
              <CircleCheck aria-hidden="true" className="mr-1 size-3.5 text-text-muted" />
            ) : null}
            <Numbered id={thread.id}>
              {(number) => (number === "none" ? <span aria-hidden="true">…</span> : number)}
            </Numbered>
          </h3>
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            {/* The state, for screen readers; the check, the dashed border and Reopen show it. */}
            {resolved && thread.resolvedOnVersion ? (
              <Badge emphasis="quiet">
                {t("review.thread.resolved")} · v{thread.resolvedOnVersion}
              </Badge>
            ) : resolved ? (
              <span className="sr-only">{t("review.thread.resolved")}</span>
            ) : null}
            <TargetSummary
              target={thread.target}
              region={thread.region}
              compact={selection === null}
            />
            {notes ? (
              <div className="flex flex-wrap items-center gap-1.5">
                {orphaned ? (
                  <Badge emphasis="strong" icon={<MapPinOff className="size-3.5" />}>
                    {t("review.thread.orphaned")}
                  </Badge>
                ) : null}
                {elsewhere ? (
                  <Badge emphasis="quiet">
                    {t("review.thread.otherPage", { path: thread.target.path })}
                  </Badge>
                ) : null}
                {thread.current ? null : (
                  <Badge emphasis="quiet">{t("review.thread.otherVersion")}</Badge>
                )}
                {thread.region?.currentImage ? (
                  <Badge emphasis="quiet">
                    {t(
                      thread.region.currentImage === "unchanged"
                        ? "review.thread.imageUnchanged"
                        : "review.thread.imageChanged",
                    )}
                  </Badge>
                ) : null}
              </div>
            ) : null}
          </div>
          <div className="-mt-0.5 -mr-1 flex shrink-0 items-center">
            {showable ? (
              <IconButton
                size="xs"
                align="end"
                label={t("review.thread.show")}
                icon={<LocateFixed className="size-4" />}
                onClick={() => onSelect(thread.id, true)}
              />
            ) : null}
            {canResolve ? (
              <Numbered id={thread.id}>
                {(number) => (
                  <IconButton
                    size="xs"
                    align="end"
                    label={t(resolved ? "review.thread.reopen" : "review.thread.resolve")}
                    icon={
                      resolved ? (
                        <RotateCcw className="size-4" />
                      ) : (
                        <CircleCheck className="size-4" />
                      )
                    }
                    busy={toggle.isPending}
                    onClick={() => toggle.mutate(number)}
                  />
                )}
              </Numbered>
            ) : null}
            {threadActions.length > 0 ? (
              <Numbered id={thread.id}>
                {(number) => (
                  <Menu label={t("review.thread.more", { number })} items={threadActions} />
                )}
              </Numbered>
            ) : null}
          </div>
        </div>
        <div className="flex flex-col gap-3 px-3 pt-3 pb-3">
          {suggestion && !folded ? (
            <SuggestionBlock
              artifactId={artifactId}
              threadId={thread.id}
              suggestion={suggestion}
              owner={owner}
              own={thread.own && thread.current}
            />
          ) : null}
          {toggle.isError ? <ActionError error={toggle.error} /> : null}
          {remove.isError ? <ActionError error={remove.error} /> : null}
          {resolved && selection === null ? (
            <div>
              <Button
                intent="link"
                size="inline"
                icon={
                  <ChevronDown
                    className={`size-4 motion-safe:transition-transform ${folded ? "" : "rotate-180"}`}
                  />
                }
                aria-expanded={!folded}
                onClick={() => setExpanded((open) => !open)}
              >
                {folded
                  ? t("review.thread.showMessages", { count: thread.messages.length })
                  : t("review.thread.hideMessages")}
              </Button>
            </div>
          ) : null}
          {folded || first === undefined ? null : (
            <ol className="flex flex-col gap-4">
              {(showReplies ? thread.messages : [first]).map((message) => (
                <MessageItem
                  key={message.id}
                  artifactId={artifactId}
                  message={message}
                  owner={owner}
                  writable={writable}
                />
              ))}
            </ol>
          )}
          {!folded && (replies.length > 0 || (writable && !showReplies)) && !replying ? (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              {replies.length > 0 ? (
                <Button
                  intent="link"
                  size="inline"
                  icon={
                    <ChevronDown
                      className={`size-4 motion-safe:transition-transform ${showReplies ? "rotate-180" : ""}`}
                    />
                  }
                  aria-expanded={showReplies}
                  onClick={() => setRepliesOpen((open) => !open)}
                >
                  {showReplies
                    ? t("review.thread.hideReplies")
                    : t("review.thread.replies", { count: replies.length })}
                </Button>
              ) : null}
              {writable && !showReplies ? (
                <Button
                  ref={replyButton}
                  intent="link"
                  size="inline"
                  icon={<Reply className="size-4" />}
                  aria-expanded={false}
                  onClick={startReplying}
                >
                  {t("review.thread.reply")}
                </Button>
              ) : null}
            </div>
          ) : null}
          {!folded && thread.issues && thread.issues.length > 0 ? (
            <IssueLinks issues={thread.issues} />
          ) : null}
          {writable && !folded && showReplies ? (
            replying ? (
              <Numbered id={thread.id}>
                {(number) => (
                  <ReplyForm
                    artifactId={artifactId}
                    threadId={thread.id}
                    byOwner={thread.byOwner}
                    number={number}
                    humanNeeded={humanCheck}
                    onDone={stopReplying}
                  />
                )}
              </Numbered>
            ) : (
              <Button
                ref={replyButton}
                intent="field"
                size="sm"
                icon={<Reply className="size-4" />}
                aria-expanded={false}
                onClick={() => setReplying(true)}
              >
                {t("review.thread.reply")}
              </Button>
            )
          ) : null}
        </div>
      </article>
      {issuesOffered && issueChoices ? (
        <Numbered id={thread.id}>
          {(number) => (
            <CreateIssueDialog
              open={creatingIssue}
              onClose={() => setCreatingIssue(false)}
              artifactId={artifactId}
              artifactName={artifactName}
              thread={thread}
              number={number}
              choices={issueChoices}
            />
          )}
        </Numbered>
      ) : null}
      <Numbered id={thread.id}>
        {(number) => (
          <ConfirmDialog
            open={confirmingDelete}
            title={t("review.thread.confirmDelete.title", { number })}
            confirmLabel={t("review.thread.confirmDelete.confirm")}
            cancelLabel={t("review.thread.confirmDelete.cancel")}
            confirmIcon={<Trash2 className="size-4" />}
            tone="danger"
            busy={remove.isPending}
            onConfirm={() => remove.mutate(number)}
            onCancel={() => setConfirmingDelete(false)}
          >
            {t("review.thread.confirmDelete.body")}
          </ConfirmDialog>
        )}
      </Numbered>
    </li>
  );
});

/**
 * The issues created from the thread (everyone who sees the thread sees them) and the reader's
 * own requests still being created or failed, with the plain reason.
 */
export function IssueLinks({ issues }: { issues: readonly ThreadIssueView[] }) {
  const t = useT();
  return (
    <section aria-label={t("issues.list")} className="border-t border-border pt-3">
      <ul className="flex flex-col gap-1.5 text-sm">
        {issues.map((issue) => (
          <li key={issue.id} className="flex items-start gap-2">
            {issue.state === "created" && issue.url ? (
              <a
                href={issue.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 font-medium underline underline-offset-2 hover:no-underline"
              >
                <ExternalLink aria-hidden="true" className="size-4 shrink-0" />
                {t("issues.link", { key: issue.key ?? "", target: issue.target })}
              </a>
            ) : issue.state === "pending" ? (
              <span className="inline-flex items-center gap-1.5 text-text-muted">
                <CircleDashed aria-hidden="true" className="size-4 shrink-0" />
                {t("issues.pending", { target: issue.target })}
              </span>
            ) : (
              <span className="inline-flex items-start gap-1.5">
                <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                {t("issues.failed", {
                  target: issue.target,
                  reason: failureReason(t, issue.failure),
                })}
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

// Memoized: when the last page lands every card gets its number, and no message changes with it.
const MessageItem = memo(function MessageItem({
  artifactId,
  message,
  owner,
  writable,
}: {
  artifactId: string;
  message: AnnotationMessageView;
  owner: boolean;
  /** Whether the thread takes changes: comments open and the thread on the current version. */
  writable: boolean;
}) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const editable = writable && message.own && message.state === "visible";
  const moderatable = owner && !message.own && message.state !== "deleted";
  const announce = useAnnounce();
  const queryClient = useQueryClient();
  const { api } = useDashboard();
  const moderate = useMutation({
    mutationFn: (action: "hide" | "unhide" | "delete") =>
      api.moderateMessage(artifactId, message.id, action),
    onSuccess: (result) => {
      if (result.thread) applyThread(queryClient, artifactId, result.thread);
      else dropThread(queryClient, artifactId, result.threadId);
      announce(t("review.message.moderated"));
    },
  });
  const stopEditing = () => {
    setEditing(false);
    // Back to the menu that opened the form, after it renders again.
    setTimeout(() => menuButton.current?.focus(), 0);
  };
  if (editing && editable) {
    return (
      <li>
        <EditForm artifactId={artifactId} message={message} onDone={stopEditing} />
      </li>
    );
  }
  const author = message.own
    ? t("review.message.you")
    : (message.author?.name ?? t("review.message.formerAccount"));
  const items: MenuItem[] = [];
  if (editable) {
    items.push({
      id: "edit",
      label: t("review.message.edit"),
      icon: <Pencil className="size-4" />,
      onSelect: () => setEditing(true),
    });
  }
  if (moderatable) {
    const hidden = message.state === "hidden";
    items.push(
      {
        id: "hide",
        label: t(hidden ? "review.message.unhide" : "review.message.hide"),
        icon: hidden ? <Eye className="size-4" /> : <EyeOff className="size-4" />,
        onSelect: () => moderate.mutate(hidden ? "unhide" : "hide"),
      },
      {
        id: "delete",
        label: t("review.message.delete"),
        icon: <Trash2 className="size-4" />,
        onSelect: () => moderate.mutate("delete"),
      },
    );
  }
  return (
    <li className="group/message flex flex-col gap-2">
      <MessageContent
        artifactId={artifactId}
        message={message}
        actions={
          items.length > 0 ? (
            // Shown on hover and focus where there is a pointer, always on touch screens.
            <span
              className={`flex shrink-0 opacity-0 group-hover/message:opacity-100 group-focus-within/message:opacity-100 pointer-coarse:opacity-100 ${
                moderate.isPending ? "opacity-100" : ""
              }`}
            >
              <Menu
                label={t("review.message.more", { author })}
                items={items}
                buttonRef={menuButton}
              />
            </span>
          ) : null
        }
      />
      {moderate.isError ? <ActionError error={moderate.error} /> : null}
    </li>
  );
});

/** Enter keeps adding lines in a reply; Escape cancels it from the text area. */
function cancelOnEscape(onEscape: () => void) {
  return (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    onEscape();
  };
}

function ReplyForm({
  artifactId,
  threadId,
  byOwner,
  number,
  humanNeeded,
  onDone,
}: {
  artifactId: string;
  threadId: string;
  /** The owner started the thread, so every reader who sees comments sees the reply. */
  byOwner: boolean;
  number: ThreadNumber;
  humanNeeded: boolean;
  onDone(): void;
}) {
  const t = useT();
  const announce = useAnnounce();
  const queryClient = useQueryClient();
  const { api } = useDashboard();
  const human = useHumanCheck(humanNeeded);
  const uploads = useAttachmentUploads(artifactId);
  const attaching = useAttachmentsEnabled();
  const reply = useMutation({
    mutationFn: ({ body, attachments }: { body: string; attachments: string[] }) =>
      human.post((key, token) => api.reply(artifactId, threadId, body, key, token, attachments)),
    onSuccess: (thread) => {
      if (!thread) return;
      uploads.clear();
      applyThread(queryClient, artifactId, thread);
      announce(t("review.reply.posted"));
      onDone();
    },
  });
  const form = useAppForm({
    defaultValues: { body: "" },
    validationLogic: revalidateLogic(),
    validators: { onDynamic: ({ value }) => bodyError(t, value.body) },
    onSubmit: async ({ value }) => {
      // Files leave the browser only now, when the person posts; a file that does not go through
      // keeps the comment from going out without it.
      const attachments = await uploads.upload();
      if (attachments === null) return;
      await reply.mutateAsync({ body: value.body, attachments }).then(
        () => {},
        () => {},
      );
    },
  });
  return (
    <div className="flex flex-col gap-2">
      {reply.isError && !humanRefusal(reply.error) ? <ActionError error={reply.error} /> : null}
      <form.AppForm>
        <form.Form label={t("review.reply.label", { number })}>
          <div data-live-comment className="flex flex-col gap-2">
            <form.AppField name="body">
              {(field) => (
                <field.TextAreaField
                  label={t("review.reply.body")}
                  description={byOwner ? t("review.reply.hint.owner") : undefined}
                  rows={3}
                  compact
                  autoFocus
                  onKeyDown={cancelOnEscape(onDone)}
                />
              )}
            </form.AppField>
            {attaching ? <AttachmentControls uploads={uploads} compact /> : null}
            {human.field}
            <div className="flex flex-wrap justify-end gap-2">
              <Button size="sm" onClick={onDone}>
                {t("review.composer.cancel")}
              </Button>
              <form.SubmitButton
                size="sm"
                icon={<Send className="size-4" />}
                busy={reply.isPending}
              >
                {t("review.reply.submit")}
              </form.SubmitButton>
            </div>
          </div>
        </form.Form>
      </form.AppForm>
    </div>
  );
}

/**
 * Editing one of your own messages in place. The edit names the revision it started from, so an
 * edit made elsewhere meanwhile is a conflict, never overwritten: the latest text is loaded and
 * the reader saves again.
 */
function EditForm({
  artifactId,
  message,
  onDone,
}: {
  artifactId: string;
  message: AnnotationMessageView;
  onDone(): void;
}) {
  const t = useT();
  const announce = useAnnounce();
  const queryClient = useQueryClient();
  const { api } = useDashboard();
  // The revision the reader is editing; it moves only when they see the newer text.
  const revision = useRef(message.revision);
  const edit = useMutation({
    mutationFn: (body: string) =>
      api.editMessage(artifactId, message.id, { body, revision: revision.current }),
    onSuccess: (result) => {
      if ("thread" in result && result.thread === null) {
        // Saved in a thread the reader no longer sees: the owner narrowed who sees comments.
        dropThread(queryClient, artifactId, result.threadId);
        announce(t("review.message.edited.hidden"));
      } else {
        applyThread(queryClient, artifactId, result as AnnotationThreadView);
        announce(t("review.message.edited.done"));
      }
      onDone();
    },
    onError: async (error) => {
      if (error instanceof ApiFailure && error.code === "version_conflict") {
        await queryClient.invalidateQueries({ queryKey: threadsQuery(artifactId) });
      }
    },
  });
  const conflict = edit.error instanceof ApiFailure && edit.error.code === "version_conflict";
  useEffect(() => {
    // After a conflict, the next save starts from the text the reader now sees.
    if (conflict) revision.current = message.revision;
  }, [conflict, message.revision]);
  const form = useAppForm({
    defaultValues: { body: message.body ?? "" },
    validationLogic: revalidateLogic(),
    validators: { onDynamic: ({ value }) => bodyError(t, value.body) },
    onSubmit: ({ value }) =>
      edit.mutateAsync(value.body).then(
        () => {},
        () => {},
      ),
  });
  return (
    <div className="flex flex-col gap-2">
      {conflict ? (
        <Callout title={t("review.actionFailed.title")} icon={<Info className="size-5" />}>
          {t("review.message.editConflict")}
        </Callout>
      ) : edit.isError ? (
        <ActionError error={edit.error} />
      ) : null}
      <form.AppForm>
        <form.Form label={t("review.message.editLabel")}>
          <div className="flex flex-col gap-2">
            <form.AppField name="body">
              {(field) => (
                <field.TextAreaField
                  label={t("review.message.editBody")}
                  rows={3}
                  compact
                  autoFocus
                  onKeyDown={cancelOnEscape(onDone)}
                />
              )}
            </form.AppField>
            <div className="flex flex-wrap justify-end gap-2">
              <Button size="sm" onClick={onDone}>
                {t("review.composer.cancel")}
              </Button>
              <form.SubmitButton size="sm" busy={edit.isPending}>
                {t("review.message.editSave")}
              </form.SubmitButton>
            </div>
          </div>
        </form.Form>
      </form.AppForm>
    </div>
  );
}
