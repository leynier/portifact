// The structure panel of Suggest mode (decision 0027, delivery 4): the person picked an element in
// the frame and here chooses to move it (before or after another element of the page, picked in
// the frame in its own epoch), duplicate it or remove it; checks exactly what is saved, with the
// built preview, and saves it as a suggestion (or, on the owner side, adds it to their draft).
// Structure is never applied automatically: an accepted one goes to the change list. Nothing is
// sent to the frame but the pick's mode, and both elements' tags and texts came from the frame,
// so they are drawn only through the typed display.
import type { DraftEdit, Edit, EditOperation, ReviewStart } from "@portifact/contracts";
import { Button, Tabs, TextArea } from "@portifact/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, ArrowUpDown, Box, Check, Copy, Crosshair, Trash2 } from "lucide-react";
import { type Dispatch, type KeyboardEvent, useEffect, useRef, useState } from "react";
import { useAnnounce, useDashboard, useT } from "../context.tsx";
import { useHumanCheck } from "./human-check.tsx";
import { ElementName, elementOf } from "./style-editor.tsx";
import {
  editOf,
  type StructureAction,
  type SuggestAction,
  type SuggestState,
} from "./suggest-session.ts";
import { UnsavedPreview } from "./suggestions.tsx";
import { ActionError, bodyError, humanRefusal } from "./thread-card.tsx";
import { applyThread, threadsQuery } from "./use-threads.ts";

type Element = { tag: string; label: string };

/** What a structure change does, in words, with both elements typed. */
export function StructureSummary({
  action,
  element,
  destination,
}: {
  action: StructureAction;
  element: Element;
  destination: { element: Element; place: "before" | "after" } | null;
}) {
  const t = useT();
  return (
    <ul aria-label={t("suggest.structure.summary")} className="flex flex-col gap-1 text-sm">
      <li>
        <ElementName element={element} />
      </li>
      <li>
        {action === "remove"
          ? t("suggest.structure.summary.remove")
          : action === "duplicate"
            ? t("suggest.structure.summary.duplicate")
            : destination?.place === "before"
              ? t("suggest.structure.summary.moveBefore")
              : t("suggest.structure.summary.moveAfter")}
      </li>
      {action === "move" && destination ? (
        <li>
          <ElementName element={destination.element} />
        </li>
      ) : null}
    </ul>
  );
}

/**
 * The structure panel: the picked element, the action, for a move its destination (picked in the
 * frame) and side, the note, then the check of exactly what Save sends with its preview. Escape
 * cancels; while the destination is being picked, the frame's Escape ends only that pick.
 */
export function StructureEditor({
  start,
  state,
  dispatch,
  humanNeeded,
  onClose,
  draft,
}: {
  start: ReviewStart;
  state: Extract<SuggestState, { mode: "structuring" }>;
  dispatch: Dispatch<SuggestAction>;
  humanNeeded: boolean;
  /** The owner side editing directly: Save adds the change to their draft, with no note. */
  draft?:
    | {
        add(operation: EditOperation): Promise<boolean>;
        editWith(operation: EditOperation): DraftEdit | null;
      }
    | undefined;
  onClose(threadId: string | null): void;
}) {
  const t = useT();
  const announce = useAnnounce();
  const queryClient = useQueryClient();
  const { api } = useDashboard();
  const human = useHumanCheck(humanNeeded);
  const panel = useRef<HTMLDivElement>(null);
  const [noteError, setNoteError] = useState<string | undefined>();
  const edit = editOf(state);
  const element = elementOf(state.target.anchor);
  const destination = state.destination
    ? { element: elementOf(state.destination.anchor), place: state.place }
    : null;

  const toDraft = useMutation({
    mutationFn: (value: Edit) => {
      const [operation] = value.operations;
      return draft && operation ? draft.add(operation) : Promise.resolve(false);
    },
    onSuccess: (added) => {
      if (!added) return;
      dispatch({ type: "saved" });
      onClose(null);
    },
  });
  const save = useMutation({
    mutationFn: (value: Edit) =>
      human.post((key, token) =>
        api.suggestions.submit(
          start.artifactId,
          {
            versionId: start.versionId,
            edit: value,
            body: state.note,
            ...(token === undefined ? {} : { turnstileToken: token }),
          },
          key,
        ),
      ),
    onSuccess: async (thread) => {
      if (!thread) return;
      applyThread(queryClient, start.artifactId, thread);
      dispatch({ type: "saved" });
      announce(t("suggest.saved"));
      onClose(thread.id);
      await queryClient.invalidateQueries({ queryKey: threadsQuery(start.artifactId) });
    },
  });

  useEffect(() => {
    // Placed (and so visible) only after it mounts: focus once more on the next frame.
    const focus = () => {
      const field = panel.current?.querySelector<HTMLElement>("input:checked");
      if (field && document.activeElement !== field) field.focus();
    };
    focus();
    const frame = requestAnimationFrame(focus);
    return () => cancelAnimationFrame(frame);
  }, []);

  const cancel = () => {
    dispatch({ type: "cancel" });
    onClose(null);
  };
  const commit = (value: Edit) => (draft ? toDraft.mutate(value) : save.mutate(value));
  const review = () => {
    if (draft) {
      dispatch({ type: "review" });
      return;
    }
    const error = bodyError(t, state.note)?.fields.body;
    setNoteError(error);
    if (!error) dispatch({ type: "review" });
  };
  const pickDestination = () => {
    dispatch({ type: "destination-pick", on: !state.choosing });
    if (!state.choosing) announce(t("suggest.structure.destination.started"));
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === "Escape" && !event.defaultPrevented) {
      event.preventDefault();
      cancel();
    }
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Escape works from every control inside
    <div ref={panel} className="flex flex-col gap-3" onKeyDown={onKeyDown}>
      <h2 className="border-b border-border pb-2 text-base font-semibold tracking-tight">
        {state.reviewing
          ? t("suggest.editor.reviewTitle")
          : draft
            ? t("draft.structure.title")
            : t("suggest.structure.title")}
      </h2>
      <p className="text-xs leading-relaxed text-text-muted">{t("suggest.structure.never")}</p>
      {save.isError && !humanRefusal(save.error) ? <ActionError error={save.error} /> : null}
      {state.reviewing && edit ? (
        <>
          <p className="text-sm leading-relaxed text-text-muted">
            {t("suggest.editor.reviewHint")}
          </p>
          <Tabs
            label={t("suggest.editor.tabs")}
            tabs={[
              {
                id: "change",
                label: t("suggest.editor.tabs.change"),
                panel: (
                  <StructureSummary
                    action={state.action}
                    element={element}
                    destination={destination}
                  />
                ),
              },
              {
                id: "preview",
                label: t("suggest.tabs.preview"),
                panel: <UnsavedPreview start={start} edit={edit} draft={draft} />,
              },
            ]}
          />
          {human.field}
          <div className="sticky bottom-0 z-10 flex flex-wrap justify-end gap-2 border-t border-border bg-backdrop py-3">
            <Button onClick={() => dispatch({ type: "back" })}>{t("suggest.editor.back")}</Button>
            <Button
              intent="primary"
              icon={<Check className="size-4" />}
              busy={save.isPending || toDraft.isPending}
              onClick={() => commit(edit)}
            >
              {draft ? t("draft.add") : t("suggest.editor.save")}
            </Button>
          </div>
        </>
      ) : (
        <>
          <fieldset className="grid min-w-0 grid-cols-3 gap-1 rounded-md bg-surface p-1">
            <legend className="sr-only">{t("suggest.structure.action")}</legend>
            {(["move", "duplicate", "remove"] as const).map((action) => {
              const Icon = { move: ArrowUpDown, duplicate: Copy, remove: Trash2 }[action];
              return (
                <label key={action} className="relative min-w-0 cursor-pointer">
                  <input
                    className="peer absolute inset-0 size-full cursor-pointer opacity-0"
                    type="radio"
                    name={`structure-action-${state.opened}`}
                    value={action}
                    checked={state.action === action}
                    onChange={() => dispatch({ type: "structure-action", action })}
                  />
                  <span className="flex h-full flex-col items-center justify-center gap-1 rounded-sm px-1 py-2 text-center text-sm break-words hover:bg-surface-hover peer-checked:bg-surface-inverse peer-checked:text-text-inverse peer-focus-visible:ring-2 peer-focus-visible:ring-text">
                    <Icon size={18} aria-hidden="true" />
                    {t(`suggest.structure.action.${action}`)}
                  </span>
                </label>
              );
            })}
          </fieldset>
          <p className="text-sm text-text-muted" role="status">
            {t(`suggest.structure.action.${state.action}.hint`)}
          </p>
          {state.action === "move" ? (
            <fieldset className="grid min-w-0 grid-cols-2 gap-2">
              <legend className="sr-only">{t("suggest.structure.place")}</legend>
              {(["before", "after"] as const).map((place) => (
                <label key={place} className="relative min-w-0 cursor-pointer">
                  <input
                    className="peer absolute inset-0 size-full cursor-pointer opacity-0"
                    type="radio"
                    name={`structure-place-${state.opened}`}
                    value={place}
                    checked={state.place === place}
                    onChange={() => dispatch({ type: "place", place })}
                  />
                  <span className="flex h-full items-center justify-center gap-2 rounded-sm border border-border px-2 py-2 text-center text-sm peer-checked:border-text peer-checked:bg-surface peer-checked:font-semibold peer-focus-visible:ring-2 peer-focus-visible:ring-text">
                    {place === "before" ? (
                      <ArrowUp size={16} aria-hidden="true" />
                    ) : (
                      <ArrowDown size={16} aria-hidden="true" />
                    )}
                    {t(`suggest.structure.place.${place}`)}
                    {state.place === place ? <Check size={14} aria-hidden="true" /> : null}
                  </span>
                </label>
              ))}
            </fieldset>
          ) : null}
          <ol
            aria-label={t("inspector.order")}
            aria-live="polite"
            className="flex min-w-0 flex-col gap-1.5 text-sm"
          >
            {(state.action === "move"
              ? state.place === "before"
                ? ["source", "target"]
                : ["target", "source"]
              : state.action === "duplicate"
                ? ["source", "copy"]
                : ["source"]
            ).map((item) => (
              <li key={item} className="flex min-w-0 items-center gap-2">
                {item === "target" ? (
                  <div className="flex min-w-0 flex-1 flex-col gap-2 rounded-md border border-dashed border-border-strong p-2">
                    {destination ? (
                      <p className="break-words">
                        <ElementName element={destination.element} />
                      </p>
                    ) : null}
                    <Button
                      size="sm"
                      icon={<Crosshair className="size-4" />}
                      aria-pressed={state.choosing}
                      onClick={pickDestination}
                    >
                      {t("suggest.structure.destination.pick")}
                    </Button>
                  </div>
                ) : (
                  <div className="flex min-w-0 flex-1 items-center gap-2 rounded-md border-l-2 border-text bg-surface px-3 py-2">
                    {item === "copy" ? (
                      <Copy size={16} className="shrink-0" />
                    ) : state.action === "remove" ? (
                      <Trash2 size={16} className="shrink-0" />
                    ) : (
                      <Box size={16} className="shrink-0" />
                    )}
                    <p
                      className={
                        state.action === "remove"
                          ? "min-w-0 break-words line-through"
                          : "min-w-0 break-words"
                      }
                    >
                      {item === "copy" ? <strong>{t("inspector.copy")} · </strong> : null}
                      <ElementName element={element} />
                    </p>
                  </div>
                )}
              </li>
            ))}
          </ol>
          {draft ? null : (
            <TextArea
              label={t("suggest.editor.note")}
              description={t("suggest.editor.noteHint")}
              value={state.note}
              onChange={(event) => {
                dispatch({ type: "note", note: event.target.value });
                setNoteError(undefined);
              }}
              error={noteError}
              rows={2}
              compact
            />
          )}
          <div className="sticky bottom-0 z-10 flex flex-wrap justify-end gap-2 border-t border-border bg-backdrop py-3">
            <Button onClick={cancel}>{t("suggest.editor.cancel")}</Button>
            <Button intent="primary" disabled={edit === null || state.choosing} onClick={review}>
              {t("suggest.editor.review")}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
