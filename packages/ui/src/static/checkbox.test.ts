// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { axeViolations } from "../testing/axe.ts";
import { CHECKBOX_CLASSES, createCheckbox, createCheckboxGroup } from "./checkbox.ts";

afterEach(() => {
  document.body.innerHTML = "";
});

function mount(): { open: HTMLInputElement; locked: HTMLInputElement } {
  const main = document.createElement("main");
  main.append(
    createCheckboxGroup(document, "Artifacts", [
      createCheckbox(document, {
        id: "read",
        name: "scope",
        value: "artifacts:read",
        label: "See your artifacts",
        hint: "Always included",
        checked: false,
        locked: true,
      }),
      createCheckbox(document, {
        id: "write",
        name: "scope",
        value: "artifacts:write",
        label: "Publish <b>artifacts</b>",
        checked: false,
      }),
    ]),
  );
  document.body.append(main);
  return {
    locked: document.getElementById("read") as HTMLInputElement,
    open: document.getElementById("write") as HTMLInputElement,
  };
}

describe("static checkbox", () => {
  it("draws native checkboxes in a fieldset named by its legend, with the shared classes", () => {
    const { open } = mount();
    const fieldset = document.querySelector("fieldset");
    expect(fieldset?.querySelector("legend")?.textContent).toBe("Artifacts");
    expect(fieldset?.className).toBe(CHECKBOX_CLASSES.fieldset);
    expect(open.type).toBe("checkbox");
    expect(open.className).toBe(CHECKBOX_CLASSES.input);
    expect(open.checked).toBe(false);
    expect(document.querySelector('label[for="write"]')?.textContent).toBe(
      "Publish <b>artifacts</b>",
    );
    // Text, never HTML.
    expect(document.querySelector("b")).toBeNull();
    expect(open.hasAttribute("aria-describedby")).toBe(false);
  });

  it("toggles an open box and keeps a locked one checked, described and focusable", () => {
    const { open, locked } = mount();
    open.click();
    expect(open.checked).toBe(true);
    open.click();
    expect(open.checked).toBe(false);

    expect(locked.checked).toBe(true);
    expect(locked.disabled).toBe(false);
    expect(locked.getAttribute("aria-disabled")).toBe("true");
    expect(locked.getAttribute("aria-describedby")).toBe("read-hint");
    expect(document.getElementById("read-hint")?.textContent).toBe("Always included");
    locked.click();
    expect(locked.checked).toBe(true);
    locked.focus();
    expect(document.activeElement).toBe(locked);
  });

  it("has no axe violations", async () => {
    mount();
    expect(await axeViolations(document.body)).toEqual([]);
  });
});
