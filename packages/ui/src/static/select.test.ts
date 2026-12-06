// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { axeViolations } from "../testing/axe.ts";
import { mountSelect, SELECT_CLASSES, type StaticSelect, selectOptionClasses } from "./select.ts";

const OPTIONS = [
  ["", "Any state"],
  ["active", "Active"],
  ["archived", "Archived"],
  ["suspended", "Suspended"],
  ["shared", "Shared"],
  ["spam", "Spam"],
] as const;

afterEach(() => {
  document.body.innerHTML = "";
  vi.useRealTimers();
});

/** The markup a static page writes, inside a main landmark, mounted. */
function mount(options: { hidden?: string; selected?: string } = {}): {
  select: StaticSelect;
  trigger: HTMLButtonElement;
  listbox: HTMLElement;
  changes: string[];
  form: HTMLFormElement;
} {
  const items = OPTIONS.map(
    ([value, label]) =>
      `<div role="option" data-value="${value}" aria-selected="${value === (options.selected ?? "")}">${label}</div>`,
  ).join("");
  document.body.innerHTML = `<main><div class="rise"><form><div id="field">
    <label id="state-label" for="state">State</label>
    ${options.hidden === undefined ? "" : `<input type="hidden" name="state" value="${options.hidden}" />`}
    <button id="state" type="button" role="combobox" aria-haspopup="listbox" aria-expanded="false" aria-labelledby="state-label" class="${SELECT_CLASSES.trigger}"><span data-select-value class="${SELECT_CLASSES.value}"></span><svg data-select-chevron aria-hidden="true" class="${SELECT_CLASSES.chevron}"></svg></button>
    <div role="listbox" aria-labelledby="state-label" hidden class="${SELECT_CLASSES.listbox}">${items}</div>
  </div></form></div></main>`;
  const field = document.getElementById("field") as HTMLElement;
  const select = mountSelect(field);
  const trigger = select.trigger;
  const listbox = document.querySelector<HTMLElement>('[role="listbox"]') as HTMLElement;
  const changes: string[] = [];
  trigger.addEventListener("change", () => changes.push(select.value));
  return {
    select,
    trigger,
    listbox,
    changes,
    form: document.querySelector("form") as HTMLFormElement,
  };
}

const press = (target: HTMLElement, key: string, init: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
};

const active = (trigger: HTMLElement) =>
  document.getElementById(trigger.getAttribute("aria-activedescendant") ?? "")?.textContent;

describe("mountSelect", () => {
  it("shows the chosen option and keeps the list closed and hidden", () => {
    const { trigger, listbox, select } = mount({ selected: "archived" });
    expect(select.value).toBe("archived");
    expect(trigger.textContent).toBe("Archived");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(trigger.hasAttribute("aria-controls")).toBe(false);
    expect(trigger.hasAttribute("aria-activedescendant")).toBe(false);
    expect(listbox.hidden).toBe(true);
    expect(listbox.id).toBe("state-listbox");
  });

  it("opens on click at the end of the landmark, with the chosen option checked", () => {
    const { trigger, listbox } = mount({ selected: "active" });
    trigger.click();
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(trigger.getAttribute("aria-controls")).toBe(listbox.id);
    expect(listbox.hidden).toBe(false);
    expect(listbox.parentElement?.tagName).toBe("MAIN");
    expect(listbox.style.visibility).toBe("visible");
    const chosen = listbox.querySelector('[aria-selected="true"]') as HTMLElement;
    expect(chosen.textContent).toBe("Active");
    expect(chosen.className).toBe(selectOptionClasses(true, true));
    expect(chosen.querySelector("svg")).not.toBeNull();
    expect(listbox.querySelectorAll("svg")).toHaveLength(1);
    expect(active(trigger)).toBe("Active");
    // The pointer has hover; the keyboard outline is off.
    expect(chosen.hasAttribute("data-active")).toBe(false);
    trigger.click();
    expect(listbox.hidden).toBe(true);
    expect(listbox.style.visibility).toBe("");
  });

  it("chooses with the pointer, keeps focus on the trigger and fires change once", () => {
    const { trigger, listbox, select, changes } = mount();
    trigger.focus();
    trigger.click();
    const spam = listbox.querySelector('[data-value="spam"]') as HTMLElement;
    spam.dispatchEvent(new Event("pointermove"));
    expect(active(trigger)).toBe("Spam");
    spam.click();
    expect(select.value).toBe("spam");
    expect(trigger.textContent).toBe("Spam");
    expect(document.activeElement).toBe(trigger);
    expect(listbox.hidden).toBe(true);
    expect(changes).toEqual(["spam"]);
    trigger.click();
    spam.click();
    expect(changes).toEqual(["spam"]);
  });

  it("moves with arrows, Home, End and Page keys and chooses with Enter", () => {
    const { trigger, select, changes } = mount();
    expect(press(trigger, "ArrowDown").defaultPrevented).toBe(true);
    expect(active(trigger)).toBe("Any state");
    const option = document.getElementById(trigger.getAttribute("aria-activedescendant") ?? "");
    expect(option?.hasAttribute("data-active")).toBe(true);
    press(trigger, "ArrowDown");
    expect(active(trigger)).toBe("Active");
    press(trigger, "ArrowUp");
    press(trigger, "ArrowUp");
    expect(active(trigger)).toBe("Any state");
    press(trigger, "End");
    expect(active(trigger)).toBe("Spam");
    press(trigger, "ArrowDown");
    expect(active(trigger)).toBe("Spam");
    press(trigger, "Home");
    expect(active(trigger)).toBe("Any state");
    press(trigger, "PageDown");
    expect(active(trigger)).toBe("Spam");
    press(trigger, "PageUp");
    expect(active(trigger)).toBe("Any state");
    press(trigger, "ArrowDown");
    press(trigger, "Enter");
    expect(select.value).toBe("active");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(changes).toEqual(["active"]);
  });

  it("opens at the start with Home and at the end with End, and Space and Alt+Up choose", () => {
    const { trigger, select } = mount({ selected: "archived" });
    press(trigger, "End");
    expect(active(trigger)).toBe("Spam");
    press(trigger, "Escape");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(select.value).toBe("archived");
    press(trigger, "Home");
    expect(active(trigger)).toBe("Any state");
    press(trigger, " ");
    expect(select.value).toBe("");
    press(trigger, "Enter");
    expect(active(trigger)).toBe("Any state");
    press(trigger, "ArrowDown", { altKey: true });
    expect(active(trigger)).toBe("Any state");
    press(trigger, "ArrowDown");
    press(trigger, "ArrowUp", { altKey: true });
    expect(select.value).toBe("active");
  });

  it("keeps the highlighted option when Tab leaves, like a native select", () => {
    const { trigger, select } = mount();
    press(trigger, "ArrowDown");
    press(trigger, "ArrowDown");
    press(trigger, "ArrowDown");
    press(trigger, "Tab");
    expect(select.value).toBe("archived");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
  });

  it("finds options by typing, cycles a repeated letter and reads a space inside a search", () => {
    vi.useFakeTimers();
    const { trigger, select } = mount();
    // Closed: a letter opens at the first match.
    press(trigger, "s");
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(active(trigger)).toBe("Suspended");
    press(trigger, "s");
    expect(active(trigger)).toBe("Shared");
    press(trigger, "s");
    expect(active(trigger)).toBe("Spam");
    vi.advanceTimersByTime(600);
    press(trigger, "a");
    press(trigger, "n");
    press(trigger, "y");
    expect(active(trigger)).toBe("Any state");
    press(trigger, " ");
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    press(trigger, "s");
    expect(active(trigger)).toBe("Any state");
    vi.advanceTimersByTime(600);
    press(trigger, "z");
    expect(active(trigger)).toBe("Any state");
    press(trigger, "Escape");
    vi.advanceTimersByTime(600);
    press(trigger, "a");
    expect(active(trigger)).toBe("Active");
    press(trigger, "Enter");
    expect(select.value).toBe("active");
    // A modified key is never typeahead.
    press(trigger, "a", { ctrlKey: true });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    vi.advanceTimersByTime(600);
    press(trigger, "q");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
  });

  it("closes on blur and on a press outside, but not on a press inside", () => {
    const { trigger, listbox } = mount();
    trigger.click();
    listbox.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(listbox.hidden).toBe(false);
    document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(listbox.hidden).toBe(true);
    trigger.click();
    trigger.dispatchEvent(new Event("blur"));
    expect(listbox.hidden).toBe(true);
  });

  it("keeps the value in a hidden input for a native form, and setValue chooses silently", () => {
    const { form, select, trigger, changes } = mount({ hidden: "suspended" });
    expect(select.value).toBe("suspended");
    expect(new FormData(form).get("state")).toBe("suspended");
    trigger.click();
    (document.querySelector('[data-value="shared"]') as HTMLElement).click();
    expect(new FormData(form).get("state")).toBe("shared");
    select.setValue("active");
    expect(new FormData(form).get("state")).toBe("active");
    expect(trigger.textContent).toBe("Active");
    select.setValue("missing");
    expect(select.value).toBe("active");
    expect(changes).toEqual(["shared"]);
  });

  it("shows a chosen label in its own language", () => {
    document.body.innerHTML = `<main><div id="field"><span id="l">Language</span>
      <button id="lang" type="button" role="combobox" aria-labelledby="l"><span data-select-value></span></button>
      <div role="listbox" aria-labelledby="l" hidden><div role="option" data-value="en">English</div><div role="option" data-value="de" lang="de">Deutsch</div></div></div></main>`;
    const select = mountSelect(document.getElementById("field") as HTMLElement);
    const shown = select.trigger.querySelector("[data-select-value]") as HTMLElement;
    expect(shown.hasAttribute("lang")).toBe(false);
    select.setValue("de");
    expect(shown.getAttribute("lang")).toBe("de");
  });

  it("refuses markup without a combobox, a listbox or options", () => {
    document.body.innerHTML = `<div id="a"><button role="combobox"></button></div><div id="b"><button role="combobox"></button><div role="listbox"></div></div>`;
    expect(() => mountSelect(document.getElementById("a") as HTMLElement)).toThrow();
    expect(() => mountSelect(document.getElementById("b") as HTMLElement)).toThrow();
  });

  it("has no axe violations closed or open", async () => {
    const { trigger } = mount();
    expect(await axeViolations(document.body)).toEqual([]);
    trigger.click();
    expect(await axeViolations(document.body)).toEqual([]);
  });
});
