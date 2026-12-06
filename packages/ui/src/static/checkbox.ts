// The design system's checkbox for pages without React (the consent page), and the classes the
// React `Checkbox` shares with it, so both draw one pattern: a native checkbox with its label
// beside it and an optional hint, in a fieldset whose legend names the group. A locked box is
// checked and `aria-disabled` instead of `disabled`, so keyboard and screen reader users still
// reach it and hear why it cannot change. Text is always written as text, never as HTML. Kept
// free of React, so the static pages load nothing more.

/** Classes of the checkbox, shared with the React `Checkbox`. */
export const CHECKBOX_CLASSES = {
  row: "flex items-start gap-3",
  input:
    "mt-0.5 size-5 shrink-0 accent-text disabled:opacity-60 aria-disabled:cursor-not-allowed aria-disabled:opacity-60",
  body: "min-w-0",
  label: "text-sm font-medium",
  hint: "text-sm text-text-muted",
  fieldset: "min-w-0",
  legend: "mb-3 text-sm font-semibold",
  options: "flex flex-col gap-3",
} as const;

export interface CheckboxOptions {
  /** The input's ID; the hint's is this plus `-hint`. */
  id: string;
  name: string;
  value: string;
  label: string;
  hint?: string | undefined;
  checked: boolean;
  /** Checked and unchangeable, announced as unavailable; `hint` should say why. */
  locked?: boolean;
}

/** One checkbox row: the input, its label and its hint. */
export function createCheckbox(doc: Document, options: CheckboxOptions): HTMLElement {
  const row = doc.createElement("div");
  row.className = CHECKBOX_CLASSES.row;
  const input = doc.createElement("input");
  input.type = "checkbox";
  input.id = options.id;
  input.name = options.name;
  input.value = options.value;
  input.checked = options.checked || options.locked === true;
  input.className = CHECKBOX_CLASSES.input;
  if (options.locked) {
    input.setAttribute("aria-disabled", "true");
    // A click, Space included, would toggle it; a locked box keeps its state.
    input.addEventListener("click", (event) => event.preventDefault());
  }
  const body = doc.createElement("div");
  body.className = CHECKBOX_CLASSES.body;
  const label = doc.createElement("label");
  label.htmlFor = options.id;
  label.className = CHECKBOX_CLASSES.label;
  label.textContent = options.label;
  body.append(label);
  if (options.hint) {
    const hint = doc.createElement("p");
    hint.id = `${options.id}-hint`;
    hint.className = CHECKBOX_CLASSES.hint;
    hint.textContent = options.hint;
    input.setAttribute("aria-describedby", hint.id);
    body.append(hint);
  }
  row.append(input, body);
  return row;
}

/** A fieldset named by its legend, holding checkbox rows. */
export function createCheckboxGroup(
  doc: Document,
  legend: string,
  rows: readonly HTMLElement[],
): HTMLFieldSetElement {
  const fieldset = doc.createElement("fieldset");
  fieldset.className = CHECKBOX_CLASSES.fieldset;
  const caption = doc.createElement("legend");
  caption.className = CHECKBOX_CLASSES.legend;
  caption.textContent = legend;
  const options = doc.createElement("div");
  options.className = CHECKBOX_CLASSES.options;
  options.append(...rows);
  fieldset.append(caption, options);
  return fieldset;
}
