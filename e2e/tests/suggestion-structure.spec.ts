// Structure suggestions end to end (decision 0027, delivery 4): a reader picks an element in the
// artifact's frame, chooses to move it and picks the destination in the frame, sees the built
// preview with the element moved and saves the suggestion; the frame never receives the note. The
// owner accepts it, nothing is published, and the move waits on the change list.

import type { Browser } from "@playwright/test";
import {
  artifactFrame,
  checkWhatApplies,
  control,
  createUser,
  expect,
  openDisclosure,
  openReview,
  publish,
  signIn,
  sql,
  test,
} from "../src/fixtures.ts";

const NAME = "Launch page";
const PAGE =
  '<!doctype html><html><head><meta charset="utf-8"><title>Launch</title></head><body><h1 id="title">Launch</h1><p id="lead">We ship on Monday.</p></body></html>';

test.beforeEach(async () => {
  await sql("delete from rate_limits where key like 'suggestion-plan:%'");
  await sql("delete from rate_limits where key like 'suggestion_accept:%'");
});

async function pageOf(browser: Browser, user: { cookie: string }) {
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
  await signIn(context, user as Parameters<typeof signIn>[1]);
  return context.newPage();
}

test("a reader suggests moving an element, and the owner's acceptance lists it", async ({
  page,
  context,
  engine,
  browser,
}) => {
  test.skip(!engine.reviewWorks, "suggesting needs the bridge in the frame");
  const owner = await createUser("Owner");
  const reader = await createUser("Reader");
  const { artifactId, versionId } = await publish({
    ownerId: owner.userId,
    type: "site",
    name: NAME,
    files: { "index.html": PAGE },
    readers: [reader.email],
  });

  await signIn(context, reader);
  await openReview(page, artifactId, NAME);
  await expect(page.getByRole("button", { name: "Change tools" })).toBeEnabled();
  const frame = await artifactFrame(page, artifactId);
  await frame.evaluate(() => {
    const seen: string[] = [];
    (window as unknown as { __seen: string[] }).__seen = seen;
    window.addEventListener("message", (event) => seen.push(JSON.stringify(event.data)));
  });
  await page.getByRole("button", { name: "Select element" }).click();
  await frame.locator("#lead").click();
  await expect(page.getByRole("button", { name: "Comment", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Layout", exact: true }).click();
  const panel = page.getByRole("region", {
    name: "Suggest moving, duplicating or removing the element",
  });
  const order = panel.getByRole("list", { name: "Proposed order" }).getByRole("listitem");
  await expect(order.first()).toContainText("Pick the destination");
  await panel.getByRole("button", { name: "Pick the destination" }).click();
  await frame.locator("#title").click();
  await expect(order.first()).toContainText("Launch");
  await panel.getByRole("radio", { name: "Before it" }).check();
  await expect(order.first()).toContainText("We ship on Monday.");
  await expect(order.last()).toContainText("Launch");
  await panel.getByRole("textbox", { name: "Note" }).fill("Lead first");
  await panel.getByRole("button", { name: "Review" }).click();
  await expect(panel.getByText("Move it before:")).toBeVisible();
  await panel.getByRole("tab", { name: "Preview" }).click();
  const preview = page.frameLocator('iframe[title="Preview of the suggested edit"]');
  await expect(preview.locator("body > :first-child")).toHaveText("We ship on Monday.");
  await panel.getByRole("button", { name: "Save suggestion" }).click();
  await expect(page.getByText("Suggestion saved.")).toBeVisible();
  const posted = await frame.evaluate(() => (window as unknown as { __seen: string[] }).__seen);
  expect(posted.join("\n")).not.toContain("Lead first");

  const [row] = await sql<{ edit: string }>(
    "select edit from annotation_threads where author_id = ? and kind = 'suggestion'",
    [reader.userId],
  );
  expect(JSON.parse(row?.edit ?? "{}").operations[0]).toMatchObject({
    kind: "structure",
    action: "move",
    destination: { place: "before" },
  });

  const ownerPage = await pageOf(browser, owner);
  await openReview(ownerPage, artifactId, NAME);
  const block = ownerPage.getByRole("region", { name: "Suggested edit" });
  await checkWhatApplies(block, /^0 changes apply automatically; 1 goes/);
  await block.getByRole("button", { name: "Accept" }).click();
  await ownerPage
    .getByRole("dialog", { name: "Accept this suggestion?" })
    .getByRole("button", { name: "Accept and publish" })
    .click();
  // The job exists only once the server has answered.
  await expect(block.getByText("Being applied")).toBeVisible();
  await control("/jobs", { topics: ["suggestion_accept"] });
  const [after] = await sql<{ current: string }>(
    "select current_version_id as current from artifacts where id = ?",
    [artifactId],
  );
  expect(after?.current).toBe(versionId);
  await ownerPage.reload();
  await openDisclosure(ownerPage.getByText("Change list", { exact: true }));
  const list = ownerPage.locator("details").filter({ hasText: "Change list" });
  await expect(list.getByText("Move it before:")).toBeVisible();
  await ownerPage.context().close();
});

test("the element toolbar and docked editor fit a phone and keep a private change on its target", async ({
  page,
  context,
  engine,
}) => {
  test.skip(!engine.reviewWorks, "requires a connected review frame");
  const owner = await createUser("Owner");
  const { artifactId } = await publish({
    ownerId: owner.userId,
    type: "site",
    name: NAME,
    files: { "index.html": PAGE },
  });
  await signIn(context, owner);
  await openReview(page, artifactId, NAME);
  const frame = await artifactFrame(page, artifactId);
  await expect(page.getByRole("button", { name: "Change tools" })).toBeEnabled();
  await page.setViewportSize({ width: 320, height: 700 });
  const pick = page.getByRole("button", { name: "Select element" });
  await pick.click();
  await frame.locator("#lead").click();
  await page.getByRole("button", { name: "Layout", exact: true }).click();
  const editor = page.getByRole("region", {
    name: "Suggest moving, duplicating or removing the element",
  });
  await expect(editor.getByText("We ship on Monday.")).toBeVisible();
  const before = editor.getByRole("radio", { name: "Before it" });
  await before.check();
  await expect(before).toBeChecked();
  const sidebar = page.getByRole("complementary", { name: "Comments" });
  expect(await sidebar.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await editor.getByRole("checkbox", { name: "Keep in private draft" }).check();
  await expect(editor.getByRole("textbox", { name: "Note" })).toHaveCount(0);
  await page.setViewportSize({ width: 1250, height: 850 });
  await expect(before).toBeChecked();
  const frameBox = await page.locator("iframe").first().boundingBox();
  const dock = await editor.boundingBox();
  if (!frameBox || !dock) throw Error("Missing page or editor");
  expect(frameBox.x + frameBox.width).toBeLessThanOrEqual(dock.x);
  await editor.getByRole("button", { name: "Cancel" }).click();
  await pick.click();
  await frame.locator("#lead").click();
  await page.getByRole("button", { name: "Style", exact: true }).click();
  const color = page.getByLabel("Choose color · Text color");
  await color.fill("#2266aa");
  await page.setViewportSize({ width: 320, height: 700 });
  await page.getByRole("button", { name: "Typography" }).click();
  await page.getByRole("textbox", { name: "Text size" }).fill("22");
  await page.getByRole("button", { name: "Center", exact: true }).click();
  await expect(page.getByRole("button", { name: "Center", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByRole("button", { name: "Reset · Text size" }).click();
  await expect.poll(() => sidebar.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await expect(page.getByRole("textbox", { name: "Text color", exact: true })).toHaveValue(
    "#2266aa",
  );
  await expect(page.getByRole("checkbox", { name: "Keep in private draft" })).not.toBeChecked();
});
