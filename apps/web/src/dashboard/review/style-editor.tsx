// The style panel of Suggest mode (decision 0027, delivery 3): the person picked an element in the
// frame, and here chooses properties from the allowlist and their new values, checks exactly what
// is saved, with the built preview of it, and saves it as a suggestion (or, on the owner side, adds
// it to their draft). A style is never applied automatically: an accepted one goes to the change
// list. Nothing chosen here is sent to the frame, and the viewer never reads the page's computed
// style, so a change has no before. Everything about the element (its tag and text) came from the
// frame and is untrusted: it is drawn only through the typed display.
import {
  checkStyle,
  type DraftEdit,
  EDIT_LIMITS,
  type Edit,
  type EditOperation,
  type ElementAnchor,
  type ReviewStart,
  STYLE_KEYWORDS,
  STYLE_PROPERTY_NAMES,
  type StyleProperty,
} from "@portifact/contracts";
import { tokens } from "@portifact/domain/suggestion-display";
import { Button, Tabs, TextArea, TypedText } from "@portifact/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  ArrowLeftToLine,
  ArrowRightToLine,
  Ban,
  Check,
  ChevronDown,
  Italic,
  Palette,
  Pipette,
  Radius,
  RotateCcw,
  Strikethrough,
  Type,
  Underline,
} from "lucide-react";
import { type Dispatch, type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { useAnnounce, useDashboard, useT } from "../context.tsx";
import { useHumanCheck } from "./human-check.tsx";
import { editOf, type StyleRow, type SuggestAction, type SuggestState } from "./suggest-session.ts";
import { TypedSentence, UnsavedPreview, useDiffLabels } from "./suggestions.tsx";
import { ActionError, bodyError, humanRefusal } from "./thread-card.tsx";
import { applyThread, threadsQuery } from "./use-threads.ts";

type T = ReturnType<typeof useT>;

const isKnown = (property: string): property is StyleProperty =>
  (STYLE_PROPERTY_NAMES as readonly string[]).includes(property);

/** A property's name in the reader's language, or the property itself when this build lacks it. */
export const propertyLabel = (t: T, property: string): string =>
  isKnown(property) ? t(`suggest.style.property.${property}`) : property;

/** The native picker requires six hex digits even when the typed value is a name or RGB. */
function pickerValue(value: string) {
  if (/^#[0-9a-f]{6}$/i.test(value)) return value;
  if (checkStyle("color", value) !== true) return "#000000";
  const context = document.createElement("canvas").getContext("2d");
  if (!context) return "#000000";
  context.fillStyle = value;
  return String(context.fillStyle);
}

function valueHint(t: T, property: StyleProperty): string | undefined {
  switch (property) {
    case "color":
    case "background-color":
      return t("suggest.style.hint.color");
    case "font-size":
      return t("suggest.style.hint.fontSize");
    case "letter-spacing":
      return t("suggest.style.hint.letterSpacing");
    case "border-radius":
      return t("suggest.style.hint.borderRadius");
    default:
      return undefined;
  }
}

/** The element a style or structure change is about: its tag and its text, both untrusted. */
export function ElementName({ element }: { element: { tag: string; label: string } }) {
  const t = useT();
  return element.label === "" ? (
    <TypedSentence
      message={(fields) => t("suggest.style.elementEmpty", fields)}
      fields={{ tag: element.tag }}
    />
  ) : (
    <TypedSentence
      message={(fields) => t("suggest.style.element", fields)}
      fields={{ tag: element.tag, label: element.label }}
    />
  );
}

/** The element of an anchor, as an envelope describes it. */
export const elementOf = (anchor: ElementAnchor) => ({
  tag: anchor.tagName,
  label: anchor.fingerprint,
});

/** What a style change sets, property by property; values are untrusted text. */
export function StyleChanges({
  changes,
}: {
  changes: readonly { property: string; before: string | null; after: string }[];
}) {
  const t = useT();
  const labels = useDiffLabels();
  return (
    <ul aria-label={t("suggest.style.changes")} className="flex flex-col gap-1 text-sm">
      {changes.map((change, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the changes keep their order
        <li key={index}>
          {change.before === null ? (
            <TypedSentence
              message={(fields) => t("suggest.style.change", fields)}
              fields={{ property: propertyLabel(t, change.property), after: change.after }}
            />
          ) : (
            <TypedSentence
              message={(fields) => t("suggest.style.changeFrom", fields)}
              fields={{
                property: propertyLabel(t, change.property),
                before: change.before,
                after: change.after,
              }}
            />
          )}
          {isKnown(change.property) ? null : (
            <TypedText
              tokens={tokens(change.property)}
              characterLabel={labels.character}
              empty={labels.empty}
            />
          )}
        </li>
      ))}
    </ul>
  );
}

/**
 * The style panel: the picked element, one row per property (a property and its new value, each
 * checked against the allowlist as it is typed), the note, then the check of exactly what Save
 * sends with its preview. Enter in a field reviews; Escape cancels.
 */
export function StyleEditor({
  start,
  state,
  dispatch,
  humanNeeded,
  onClose,
  draft,
}: {
  start: ReviewStart;
  state: Extract<SuggestState, { mode: "styling" }>;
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
      const field = panel.current?.querySelector<HTMLElement>("button[aria-expanded]");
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
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === "Escape" && !event.defaultPrevented) {
      event.preventDefault();
      cancel();
      return;
    }
    if (
      event.key === "Enter" &&
      event.target instanceof HTMLInputElement &&
      event.target.type === "text" &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault();
      if (state.reviewing && edit) commit(edit);
      else if (edit) review();
    }
  };

  const rows = state.changes;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Escape and Enter work from every control inside
    <div ref={panel} className="flex flex-col gap-3" onKeyDown={onKeyDown}>
      <h2 className="border-b border-border pb-2 text-base font-semibold tracking-tight">
        {state.reviewing
          ? t("suggest.editor.reviewTitle")
          : draft
            ? t("draft.style.title")
            : t("suggest.style.title")}
      </h2>
      <p className="rounded-md border-l-2 border-border-strong bg-surface px-3 py-2 text-sm font-medium break-words">
        <ElementName element={element} />
      </p>
      <p className="text-xs leading-relaxed text-text-muted">{t("suggest.style.never")}</p>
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
                panel: <StyleChanges changes={rows.map((row) => ({ ...row, before: null }))} />,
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
          <StyleInspector rows={rows} dispatch={dispatch} />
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
            <Button intent="primary" disabled={edit === null} onClick={review}>
              {t("suggest.editor.review")}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
const sections = [
  ["paint", ["color", "background-color"]],
  [
    "type",
    [
      "font-size",
      "font-weight",
      "font-style",
      "text-align",
      "letter-spacing",
      "text-decoration-line",
      "text-transform",
    ],
  ],
  ["shape", ["border-radius"]],
] as const;

const options = {
  "font-style": [
    ["normal", "normal", "Aa"],
    ["italic", "italic", <Italic key="italic" size={16} />],
  ],
  "text-align": [
    ["left", "left", <AlignLeft key="left" size={16} />],
    ["center", "center", <AlignCenter key="center" size={16} />],
    ["right", "right", <AlignRight key="right" size={16} />],
    ["justify", "justify", <AlignJustify key="justify" size={16} />],
    ["start", "start", <ArrowLeftToLine key="start" size={16} />],
    ["end", "end", <ArrowRightToLine key="end" size={16} />],
  ],
  "text-decoration-line": [
    ["none", "none", <Ban key="none" size={14} />],
    ["underline", "underline", <Underline key="underline" size={16} />],
    ["line-through", "strike", <Strikethrough key="strike" size={16} />],
    [
      "overline",
      "overline",
      <span key="over" className="overline">
        A
      </span>,
    ],
  ],
  "text-transform": [
    ["none", "none", <Ban key="none" size={14} />],
    ["uppercase", "upper", "AA"],
    ["lowercase", "lower", "aa"],
    ["capitalize", "caps", "Aa"],
  ],
} as const;

function StyleInspector({
  rows,
  dispatch,
}: {
  rows: readonly StyleRow[];
  dispatch: Dispatch<SuggestAction>;
}) {
  const t = useT();
  const [expanded, setExpanded] = useState(
    () =>
      new Set(
        sections
          .filter(
            ([name, props]) =>
              name === "paint" || props.some((p) => rows.some((r) => r.property === p)),
          )
          .map(([name]) => name),
      ),
  );
  const full = rows.length >= EDIT_LIMITS.styleChangesMax;
  return (
    <div className="flex min-w-0 flex-col divide-y divide-border">
      <div className="flex items-center justify-between gap-2 pb-2 text-xs text-text-muted">
        <span>{full ? t("inspector.limit") : t("suggest.style.changes")}</span>
        <span className="shrink-0 tabular-nums">
          {rows.length} / {EDIT_LIMITS.styleChangesMax}
        </span>
      </div>
      {sections.map(([name, properties]) => {
        const Icon = { paint: Palette, type: Type, shape: Radius }[name];
        const open = expanded.has(name);
        const changed = rows.filter((row) => properties.some((p) => p === row.property));
        const invalid = changed.some((row) => checkStyle(row.property, row.after) !== true);
        return (
          <div key={name} className="min-w-0">
            <button
              type="button"
              aria-expanded={open}
              className="flex min-h-11 w-full items-center gap-2 rounded-sm px-1 text-left text-sm font-semibold hover:bg-surface-hover"
              onClick={() =>
                setExpanded((current) => {
                  const next = new Set(current);
                  if (open) next.delete(name);
                  else next.add(name);
                  return next;
                })
              }
            >
              <Icon size={16} aria-hidden="true" />
              <span className="min-w-0 flex-1">{t(`inspector.${name}`)}</span>
              {changed.length ? (
                <span className="rounded-sm bg-surface-inverse px-1.5 text-xs text-text-inverse">
                  {invalid ? "!" : changed.length}
                </span>
              ) : null}
              <ChevronDown size={16} className={open ? "" : "-rotate-90"} aria-hidden="true" />
            </button>
            {open ? (
              <div className="space-y-2 pb-3">
                {properties.map((property) => {
                  const value = rows.find((row) => row.property === property)?.after ?? "";
                  const update = (after: string) => dispatch({ type: "style", property, after });
                  return (
                    <PropertyControl
                      key={property}
                      property={property}
                      value={value}
                      update={update}
                      disabled={full && !value}
                    />
                  );
                })}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function PropertyControl({
  property,
  value,
  update,
  disabled,
}: {
  property: StyleProperty;
  value: string;
  update: (value: string) => void;
  disabled: boolean;
}) {
  const t = useT();
  const id = useId();
  const label = propertyLabel(t, property);
  const invalid = !!value && checkStyle(property, value) !== true;
  const color = property === "color" || property === "background-color";
  const choices =
    property === "font-style" ||
    property === "text-align" ||
    property === "text-decoration-line" ||
    property === "text-transform"
      ? options[property]
      : null;
  const control =
    "min-h-9 w-full min-w-0 rounded-sm border border-border-strong bg-canvas px-2 text-sm hover:border-text";
  const hint = valueHint(t, property);
  const wide =
    property === "text-align" ||
    property === "text-decoration-line" ||
    property === "text-transform";
  return (
    <div className={`clear-both min-w-0 ${disabled ? "opacity-55" : ""}`}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span
          id={id}
          className={`min-w-0 text-sm break-words ${wide ? "basis-full" : "flex-1 basis-20"} ${value ? "font-medium" : "text-text-muted"}`}
        >
          {label}
        </span>
        <div className={`flex min-w-0 items-center gap-1 ${wide ? "w-full" : "flex-1 basis-36"}`}>
          {choices ? (
            <fieldset
              aria-labelledby={id}
              className="flex min-w-0 flex-1 flex-wrap gap-0.5 rounded-sm border border-border bg-surface p-0.5"
            >
              {choices.map(([keyword, key, icon]) => (
                <button
                  key={keyword}
                  type="button"
                  disabled={disabled}
                  title={t(`inspector.${key}`)}
                  aria-label={t(`inspector.${key}`)}
                  aria-pressed={value === keyword}
                  className="flex min-h-8 min-w-8 flex-1 items-center justify-center rounded-xs text-sm hover:bg-surface-hover aria-pressed:bg-surface-inverse aria-pressed:text-text-inverse"
                  onClick={() => update(value === keyword ? "" : keyword)}
                >
                  {icon}
                </button>
              ))}
            </fieldset>
          ) : property === "font-weight" ? (
            <select
              aria-labelledby={id}
              disabled={disabled}
              className={control}
              value={value}
              onChange={(event) => update(event.currentTarget.value)}
            >
              <option value="">–</option>
              {STYLE_KEYWORDS["font-weight"].map((weight) => (
                <option key={weight} value={weight}>
                  {weight === "normal" || weight === "bold" ? t(`inspector.${weight}`) : weight}
                </option>
              ))}
            </select>
          ) : (
            <>
              {color ? (
                <div className="relative size-9 shrink-0 rounded-sm border border-border-strong bg-canvas focus-within:ring-2 focus-within:ring-text">
                  {!value || invalid ? (
                    <Pipette
                      size={16}
                      className="pointer-events-none absolute inset-0 m-auto"
                      aria-hidden="true"
                    />
                  ) : null}
                  <input
                    type="color"
                    aria-label={`${t("feedback.color")} · ${label}`}
                    disabled={disabled}
                    className={`size-full cursor-pointer rounded-sm bg-canvas p-0.5 ${!value || invalid ? "opacity-0" : ""}`}
                    value={pickerValue(value)}
                    onChange={(e) => update(e.currentTarget.value)}
                  />
                </div>
              ) : null}
              <input
                aria-labelledby={id}
                disabled={disabled}
                aria-invalid={invalid}
                aria-describedby={invalid ? id + "-error" : undefined}
                title={hint}
                type="text"
                autoComplete="off"
                spellCheck={false}
                inputMode={color || property === "letter-spacing" ? "text" : "numeric"}
                placeholder={color ? "#RRGGBB" : "–"}
                className={control + " font-mono aria-invalid:border-text"}
                value={color ? value : value.replace(/^(\d+)px$/, "$1")}
                onChange={(e) => {
                  const raw = e.currentTarget.value.trim().toLowerCase();
                  update(!color && /^\d+$/.test(raw) ? raw + "px" : raw);
                }}
              />
              {color ? null : <span className="text-xs text-text-muted">px</span>}
            </>
          )}
          <button
            type="button"
            className="flex size-7 shrink-0 items-center justify-center rounded-sm text-text-muted hover:bg-surface-hover hover:text-text disabled:invisible"
            aria-label={`${t("inspector.reset")} · ${label}`}
            title={t("inspector.reset")}
            disabled={!value}
            onClick={() => update("")}
          >
            <RotateCcw size={14} />
          </button>
        </div>
      </div>
      {invalid ? (
        <p id={id + "-error"} role="alert" className="mt-1 text-xs">
          {t("suggest.style.invalid")} {hint}
        </p>
      ) : null}
    </div>
  );
}
