// The design system's select for pages without React (the public report page), and the pieces
// the React `Select` shares with it: its classes, where the listbox goes and the typeahead. The
// page writes the markup (a label, a `button` with `role="combobox"` holding a
// `[data-select-value]` span and a `[data-select-chevron]` icon, and a hidden `role="listbox"`
// of `role="option"` elements with `data-value`, each holding only its label so markers can
// translate it), and `mountSelect` gives it the behavior of `components/select.tsx`: the WAI-ARIA
// select-only combobox, with focus kept on the trigger, `aria-activedescendant`, arrows, Home,
// End, Page keys, typeahead, Enter, Space, Alt+Up, Escape and Tab. Kept free of React, so the
// static pages load nothing more.

/** Classes of the select, shared with the React `Select` so both draw one pattern. */
export const SELECT_CLASSES = {
  trigger:
    "flex h-10 w-full items-center justify-between gap-2 rounded-sm border border-border-strong bg-canvas pr-2.5 pl-3 text-left text-sm text-text transition-colors duration-150 hover:border-text disabled:opacity-55 disabled:hover:border-border-strong aria-invalid:border-2 aria-invalid:border-text",
  value: "min-w-0 truncate",
  chevron: "size-4 shrink-0 text-text-muted transition-transform duration-150",
  chevronOpen: "rotate-180",
  listbox:
    "invisible fixed z-50 overflow-y-auto rounded-md border border-border bg-surface-raised p-1 text-sm text-text shadow-float motion-safe:animate-pop",
  check: "inline-flex size-4 shrink-0",
} as const;

const OPTION =
  "flex min-h-8 items-center gap-2 rounded-xs py-1.5 pr-3 pl-2 whitespace-nowrap select-none hover:bg-surface-hover data-active:outline-2 data-active:-outline-offset-2 data-active:outline-focus";

/** An option's classes: the chosen one sits on the selection color, the active one on hover's. */
export function selectOptionClasses(chosen: boolean, current: boolean): string {
  if (chosen) return `${OPTION} bg-selection font-semibold hover:bg-selection`;
  return current ? `${OPTION} bg-surface-hover` : OPTION;
}

/** How long typed characters keep adding to one typeahead search. */
export const TYPEAHEAD_MS = 500;
/** Options moved by Page Up and Page Down. */
export const PAGE = 10;
/** Space kept between the listbox and the edges of the window. */
export const GUTTER = 8;
/** Gap between the trigger and the listbox. */
const OFFSET = 4;

/**
 * Where the listbox goes: under the trigger, or above it when there is more room there, kept
 * inside the window. Exported for its tests; happy-dom lays nothing out.
 */
export function placeListbox(
  trigger: { top: number; bottom: number; left: number; width: number },
  list: { width: number; height: number },
  view: { width: number; height: number },
): { top: number; left: number; maxHeight: number; width: number } {
  const width = Math.min(Math.max(list.width, trigger.width), view.width - 2 * GUTTER);
  const below = view.height - trigger.bottom - OFFSET - GUTTER;
  const above = trigger.top - OFFSET - GUTTER;
  const up = list.height > below && above > below;
  const maxHeight = Math.max(0, up ? above : below);
  const height = Math.min(list.height, maxHeight);
  const top = up ? trigger.top - OFFSET - height : trigger.bottom + OFFSET;
  const left = Math.min(
    Math.max(GUTTER, trigger.left),
    Math.max(GUTTER, view.width - GUTTER - width),
  );
  return { top, left, maxHeight, width };
}

/** The index of the next option whose label starts with `typed`, after `from`, wrapping. */
export function typeaheadMatch(
  labels: readonly string[],
  typed: string,
  from: number,
): number | null {
  const query = typed.toLocaleLowerCase();
  // Repeating one letter cycles through the options that start with it.
  const repeated = query.length > 1 && [...query].every((char) => char === query[0]);
  const needle = repeated ? (query[0] ?? "") : query;
  const start = repeated || query.length === 1 ? from + 1 : from;
  for (let step = 0; step < labels.length; step++) {
    const index = (start + step) % labels.length;
    if (labels[index]?.toLocaleLowerCase().startsWith(needle)) return index;
  }
  return null;
}

/** Positions the open listbox under or above its trigger, through the CSSOM. */
export function positionListbox(trigger: HTMLElement, listbox: HTMLElement): void {
  const view = trigger.ownerDocument.defaultView;
  if (!view) return;
  const box = trigger.getBoundingClientRect();
  listbox.style.maxHeight = "";
  const spot = placeListbox(
    box,
    { width: listbox.offsetWidth, height: listbox.scrollHeight },
    { width: view.innerWidth, height: view.innerHeight },
  );
  // Coordinates through the CSSOM, the dynamic-geometry exception of the design rules.
  listbox.style.top = `${spot.top}px`;
  listbox.style.left = `${spot.left}px`;
  listbox.style.minWidth = `${box.width}px`;
  listbox.style.maxWidth = `${view.innerWidth - 2 * GUTTER}px`;
  listbox.style.maxHeight = `${spot.maxHeight}px`;
  listbox.style.visibility = "visible";
}

export interface StaticSelect {
  /** The combobox button: the element errors attach to and focus goes to. */
  readonly trigger: HTMLButtonElement;
  /** The chosen option's value. */
  readonly value: string;
  /** Chooses an option by value without announcing a change; an unknown value is ignored. */
  setValue(value: string): void;
}

const SVG = "http://www.w3.org/2000/svg";

function checkIcon(doc: Document): SVGSVGElement {
  const svg = doc.createElementNS(SVG, "svg");
  for (const [name, value] of [
    ["viewBox", "0 0 24 24"],
    ["fill", "none"],
    ["stroke", "currentColor"],
    ["stroke-width", "2"],
    ["stroke-linecap", "round"],
    ["stroke-linejoin", "round"],
    ["aria-hidden", "true"],
    ["class", "size-4"],
  ]) {
    svg.setAttribute(name as string, value as string);
  }
  const path = doc.createElementNS(SVG, "path");
  path.setAttribute("d", "M20 6 9 17l-5-5");
  svg.append(path);
  return svg;
}

/**
 * Gives a select's markup inside `root` its behavior. Reads the options' labels as they are now,
 * so call it after the page is translated. A choice fires a bubbling `change` event on the
 * trigger, and a hidden input in `root`, if any, holds the value for a native form.
 */
export function mountSelect(root: HTMLElement): StaticSelect {
  const doc = root.ownerDocument;
  const trigger = root.querySelector<HTMLButtonElement>('[role="combobox"]');
  const listbox = root.querySelector<HTMLElement>('[role="listbox"]');
  if (!trigger || !listbox) throw new Error("A select needs a combobox and a listbox");
  const shown = trigger.querySelector<HTMLElement>("[data-select-value]");
  const chevron = trigger.querySelector("[data-select-chevron]");
  const input = root.querySelector<HTMLInputElement>('input[type="hidden"]');
  const options = [...listbox.querySelectorAll<HTMLElement>('[role="option"]')];
  if (options.length === 0) throw new Error("A select needs options");
  if (!listbox.id) listbox.id = `${trigger.id}-listbox`;
  const values = options.map((option) => option.dataset.value ?? "");
  const labels = options.map((option) => (option.textContent ?? "").trim());
  const checks = options.map((option, index) => {
    option.id = `${listbox.id}-option-${index}`;
    const check = doc.createElement("span");
    check.setAttribute("aria-hidden", "true");
    check.className = SELECT_CLASSES.check;
    option.replaceChildren(check, labels[index] ?? "");
    return check;
  });
  listbox.tabIndex = -1;

  let open = false;
  let activeIndex = 0;
  let keyboard = false;
  let selectedIndex = Math.max(
    0,
    input ? values.indexOf(input.value) : options.findIndex(isMarkedSelected),
  );
  const typed = { text: "", at: 0 };
  const last = options.length - 1;
  const clamp = (index: number) => Math.min(Math.max(index, 0), last);

  const render = () => {
    trigger.setAttribute("aria-expanded", String(open));
    if (open) {
      trigger.setAttribute("aria-controls", listbox.id);
      trigger.setAttribute("aria-activedescendant", options[activeIndex]?.id ?? "");
    } else {
      trigger.removeAttribute("aria-controls");
      trigger.removeAttribute("aria-activedescendant");
    }
    if (shown) {
      shown.textContent = labels[selectedIndex] ?? "";
      const lang = options[selectedIndex]?.getAttribute("lang");
      if (lang) shown.setAttribute("lang", lang);
      else shown.removeAttribute("lang");
    }
    chevron?.classList.toggle(SELECT_CLASSES.chevronOpen, open);
    if (input) input.value = values[selectedIndex] ?? "";
    options.forEach((option, index) => {
      const chosen = index === selectedIndex;
      const current = index === activeIndex;
      option.setAttribute("aria-selected", String(chosen));
      option.toggleAttribute("data-active", open && current && keyboard);
      option.className = selectOptionClasses(chosen, current);
      const check = checks[index];
      if (check && chosen !== check.hasChildNodes()) {
        check.replaceChildren(...(chosen ? [checkIcon(doc)] : []));
      }
    });
    if (open) options[activeIndex]?.scrollIntoView?.({ block: "nearest" });
  };

  const place = () => positionListbox(trigger, listbox);
  const onPointer = (event: Event) => {
    const target = event.target as Node | null;
    if (target && (trigger.contains(target) || listbox.contains(target))) return;
    close();
  };
  const view = doc.defaultView;

  const show = (index: number, fromKeyboard: boolean) => {
    activeIndex = clamp(index);
    keyboard = fromKeyboard;
    // At the end of the landmark or modal dialog that holds the trigger, so an ancestor's
    // transform never moves the fixed listbox and an open dialog never makes it inert.
    const host = trigger.closest("dialog, main, [role=main]") ?? doc.body;
    if (listbox.parentElement !== host) host.append(listbox);
    if (!open) {
      open = true;
      listbox.hidden = false;
      view?.addEventListener("scroll", place, true);
      view?.addEventListener("resize", place);
      doc.addEventListener("pointerdown", onPointer);
    }
    render();
    place();
  };
  const close = () => {
    if (!open) return;
    open = false;
    listbox.hidden = true;
    listbox.style.visibility = "";
    view?.removeEventListener("scroll", place, true);
    view?.removeEventListener("resize", place);
    doc.removeEventListener("pointerdown", onPointer);
    render();
  };
  const choose = (index: number) => {
    const changed = index !== selectedIndex;
    selectedIndex = index;
    close();
    render();
    if (changed) trigger.dispatchEvent(new Event("change", { bubbles: true }));
  };
  const move = (event: KeyboardEvent, index: number) => {
    event.preventDefault();
    keyboard = true;
    activeIndex = clamp(index);
    render();
  };
  const typeahead = (char: string) => {
    const now = Date.now();
    typed.text = now - typed.at > TYPEAHEAD_MS ? char : typed.text + char;
    typed.at = now;
    return typeaheadMatch(labels, typed.text, open ? activeIndex : selectedIndex);
  };
  const printable = (event: KeyboardEvent) =>
    event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey;

  trigger.addEventListener("keydown", (event) => {
    const key = event.key;
    if (!open) {
      if (key === "ArrowDown" || key === "ArrowUp" || key === "Enter" || key === " ") {
        event.preventDefault();
        show(selectedIndex, true);
      } else if (key === "Home") {
        event.preventDefault();
        show(0, true);
      } else if (key === "End") {
        event.preventDefault();
        show(last, true);
      } else if (printable(event)) {
        const match = typeahead(key);
        if (match !== null) show(match, true);
      }
      return;
    }
    switch (key) {
      case "ArrowDown":
        if (!event.altKey) move(event, activeIndex + 1);
        return;
      case "ArrowUp":
        if (event.altKey) {
          event.preventDefault();
          choose(activeIndex);
        } else move(event, activeIndex - 1);
        return;
      case "Home":
        move(event, 0);
        return;
      case "End":
        move(event, last);
        return;
      case "PageDown":
        move(event, activeIndex + PAGE);
        return;
      case "PageUp":
        move(event, activeIndex - PAGE);
        return;
      case "Enter":
      case " ":
        event.preventDefault();
        if (key === " " && Date.now() - typed.at < TYPEAHEAD_MS && typed.text) {
          // A space inside a typeahead search is part of the label being typed.
          const match = typeahead(" ");
          if (match !== null) move(event, match);
          return;
        }
        choose(activeIndex);
        return;
      case "Escape":
        event.preventDefault();
        close();
        return;
      case "Tab":
        // Like a native select: leaving keeps the highlighted option.
        choose(activeIndex);
        return;
      default:
        if (printable(event)) {
          const match = typeahead(key);
          if (match !== null) move(event, match);
        }
    }
  });
  trigger.addEventListener("click", () => (open ? close() : show(selectedIndex, false)));
  // Choosing with the pointer keeps focus on the trigger (see the options below).
  trigger.addEventListener("blur", close);
  listbox.addEventListener("mousedown", (event) => event.preventDefault());
  options.forEach((option, index) => {
    // Options are never focused: the trigger keeps focus while choosing.
    option.addEventListener("pointerdown", (event) => event.preventDefault());
    option.addEventListener("mousedown", (event) => event.preventDefault());
    option.addEventListener("pointermove", () => {
      if (index !== activeIndex || keyboard) {
        activeIndex = index;
        keyboard = false;
        render();
      }
    });
    option.addEventListener("click", () => {
      choose(index);
      trigger.focus();
    });
  });

  render();
  return {
    trigger,
    get value() {
      return values[selectedIndex] ?? "";
    },
    setValue(value) {
      const index = values.indexOf(value);
      if (index === -1) return;
      selectedIndex = index;
      render();
    },
  };
}

function isMarkedSelected(option: HTMLElement): boolean {
  return option.getAttribute("aria-selected") === "true";
}
