// The public report page end to end: the reason is the design system's select (no browser
// `select`), drawn by the static twin, chosen with the keyboard alone, placed inside the window,
// accessible in both themes while open, and sent as the same `reason` value.

import { axeViolations } from "../src/axe.ts";
import { createUser, expect, publish, test } from "../src/fixtures.ts";
import { APP_ORIGIN } from "../src/hosts.ts";

test("the report reason is the design system's select and works with the keyboard", async ({
  page,
}) => {
  const owner = await createUser("Reported");
  const { artifactId } = await publish({
    ownerId: owner.userId,
    name: "Reported",
    files: { "index.html": "<h1>Reported</h1>" },
  });
  await page.goto(`${APP_ORIGIN}/report?artifact=${artifactId}`);
  await expect(page.locator("#artifact")).toHaveValue(artifactId);
  await expect(page.locator("select")).toHaveCount(0);

  const reason = page.getByRole("combobox", { name: "What is wrong with it" });
  await expect(reason).toHaveText("Choose a reason");

  // Sending without a reason marks the field.
  await page.getByLabel(/I confirm that/).check();
  await page.getByRole("button", { name: "Send report" }).click();
  await expect(page.locator("#reason-error")).toHaveText("Choose what is wrong with the artifact.");
  await expect(reason).toHaveAttribute("aria-invalid", "true");

  await reason.focus();
  await page.keyboard.press("ArrowDown");
  const listbox = page.getByRole("listbox", { name: "What is wrong with it" });
  await expect(listbox).toBeVisible();
  await expect(reason).toHaveAttribute("aria-expanded", "true");
  const box = await listbox.boundingBox();
  const trigger = await reason.boundingBox();
  const view = page.viewportSize();
  expect(box && trigger && view).toBeTruthy();
  if (box && trigger && view) {
    // Under the trigger or above it, never over it, and inside the window.
    const clear = box.y >= trigger.y + trigger.height || box.y + box.height <= trigger.y;
    expect(clear).toBe(true);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(view.height);
    expect(box.x + box.width).toBeLessThanOrEqual(view.width);
  }
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    expect(await axeViolations(page), colorScheme).toEqual([]);
  }

  // Typeahead, then Enter: the trigger keeps focus.
  await page.keyboard.press("s");
  await page.keyboard.press("p");
  await page.keyboard.press("Enter");
  await expect(listbox).toBeHidden();
  await expect(reason).toHaveText("Spam");
  await expect(reason).toBeFocused();

  const sent = page.waitForRequest(
    (request) => request.url().endsWith("/api/v1/reports") && request.method() === "POST",
  );
  await page.getByRole("button", { name: "Send report" }).click();
  expect((await sent).postDataJSON()).toMatchObject({ artifact: artifactId, reason: "spam" });
  await expect(page.getByRole("heading", { name: /we received your report/ })).toBeVisible();
});
