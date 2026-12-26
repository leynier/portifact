// An artifact with more comment threads than the API lists in two pages: the viewer shows each page
// as it lands and concludes nothing (no number, count, "no comments" or "no match") before the
// last one, a page that fails is asked for again from where the list stopped, and what the reader
// ends up with is what the API holds. Comments never need the frame, so every engine runs it.
import type { Page, Route } from "@playwright/test";
import { ANNOTATION_LIMITS } from "@portifact/contracts";
import {
  control,
  createUser,
  expect,
  openDisclosure,
  openReview,
  publish,
  signIn,
  test,
} from "../src/fixtures.ts";
import { APP_ORIGIN } from "../src/hosts.ts";

const NAME = "Much discussed plan";
const PAGE = ANNOTATION_LIMITS.pageMax;
const TOTAL = 2 * PAGE + 20;
const LOADING = "Loading more comments. Threads get their numbers once all of them are here.";
const NOT_NUMBERED = "Thread, not numbered yet";

/** What only a complete list may say: a number, a count, a position, "none" or "no match". */
const CONCLUSION =
  "Thread \\d|\\d+ comment threads?|\\d+ open threads?|\\d+ / \\d+|No comments yet|No comment threads match";

/** Thread IDs in the order pages list them. The oldest one changed last and is resolved. */
async function seed(page: Page) {
  const owner = await createUser("Owner");
  const { artifactId, versionId } = await publish({
    ownerId: owner.userId,
    name: NAME,
    files: { "index.html": "<!doctype html><html lang=en><title>Plan</title><p>Plan</p></html>" },
    annotations: "open",
  });
  const ids = await control<string[]>("/threads", {
    userId: owner.userId,
    artifactId,
    versionId,
    path: "index.html",
    threads: Array.from({ length: TOTAL }, (_, i) => {
      const last = i === TOTAL - 1;
      return {
        body: `Remark ${i + 1}`,
        agoMs: (last ? TOTAL + 1 : TOTAL - i) * 60_000,
        state: last ? "resolved" : "open",
      };
    }),
  });
  await signIn(page.context(), owner);
  return { artifactId, ids };
}

/** Holds every page of the list after the first until the test decides what becomes of it. */
async function holdPages(page: Page, artifactId: string) {
  const held: Route[] = [];
  const cursors: (string | null)[] = [];
  let open = false;
  await page.route(
    (url) => url.pathname === `/api/v1/artifacts/${artifactId}/annotations`,
    async (route) => {
      const cursor = new URL(route.request().url()).searchParams.get("cursor");
      cursors.push(cursor);
      if (cursor === null || open) await route.continue();
      else held.push(route);
    },
  );
  const next = async () => {
    await expect.poll(() => held.length).toBe(1);
    return held.shift() as Route;
  };
  return {
    cursors,
    waiting: () => expect.poll(() => held.length).toBe(1),
    pass: async () => (await next()).continue(),
    drop: async () => (await next()).abort("connectionreset"),
    /** Lets the held page and every later one through. */
    async release() {
      open = true;
      await (await next()).continue();
    },
  };
}

/** Records whatever the viewer concludes, even for a moment, while it lists fewer than `total`. */
async function watchConclusions(page: Page) {
  await page.addInitScript(
    ({ pattern, total }) => {
      if (window.top !== window) return;
      const early: string[] = [];
      Object.assign(window, { early });
      new MutationObserver(() => {
        if (document.querySelectorAll("article").length >= total) return;
        const said = document.body?.textContent?.match(new RegExp(pattern));
        if (said) early.push(said[0]);
      }).observe(document, { childList: true, characterData: true, subtree: true });
    },
    { pattern: CONCLUSION, total: TOTAL },
  );
  return () => page.evaluate(() => (window as unknown as { early: string[] }).early);
}

const listed = (page: Page) =>
  page
    .getByRole("article")
    .evaluateAll((cards) => cards.map((card) => card.id.replace("thread-", "")));
const names = (page: Page) =>
  page
    .getByRole("article")
    .evaluateAll((cards) => [
      ...new Set(cards.map((card) => card.querySelector("h3 .sr-only")?.textContent)),
    ]);

/** The finished list against the API's own: the same threads, in order, numbered and counted. */
async function expectComplete(page: Page, artifactId: string) {
  await expect(page.getByText(`${TOTAL} comment threads`, { exact: true })).toBeVisible();
  const api = await page.evaluate(async (path) => {
    const body = await (await fetch(path)).json();
    return body.threads as { id: string; state: string }[];
  }, `/api/v1/artifacts/${artifactId}/annotations/export?format=json&version=current`);
  expect(api).toHaveLength(TOTAL);
  expect(await listed(page)).toEqual(api.map((thread) => thread.id));
  const numbers = await page
    .getByRole("article")
    .evaluateAll((cards) => cards.map((card) => card.querySelector("h3")?.textContent));
  expect(numbers).toEqual(api.map((_, i) => `Thread ${i + 1}`));
  const open = api.filter((thread) => thread.state === "open").length;
  await expect(
    page.getByRole("button", { name: `Comments (${open} open threads)`, exact: true }),
  ).toBeVisible();
  await expect(page.getByText(LOADING)).toHaveCount(0);
}

test("comments show page by page, and nothing is concluded before the last one", async ({
  page,
}) => {
  const { artifactId, ids } = await seed(page);
  const pages = await holdPages(page, artifactId);
  const early = await watchConclusions(page);
  await openReview(page, artifactId, NAME);

  await expect(page.getByRole("article")).toHaveCount(PAGE);
  await pages.waiting();
  expect(await listed(page)).toEqual(ids.slice(0, PAGE));
  await expect(page.getByRole("article").first()).toBeVisible();
  await expect(page.getByText(LOADING)).toBeVisible();
  expect(await names(page)).toEqual([NOT_NUMBERED]);

  // The only resolved thread is on the last page: no match yet, which is not "no match".
  await openDisclosure(page.getByText("Filter and export", { exact: true }));
  await page.getByRole("combobox", { name: "Status" }).click();
  await page.getByRole("option", { name: "Resolved", exact: true }).click();
  await expect(page.getByRole("article")).toHaveCount(0);
  await expect(page.getByText(LOADING)).toBeVisible();
  await page.getByRole("combobox", { name: "Status" }).click();
  await page.getByRole("option", { name: "Open and resolved", exact: true }).click();

  await pages.pass();
  await expect(page.getByRole("article")).toHaveCount(2 * PAGE);
  await pages.waiting();
  await page.getByRole("button", { name: "Next thread" }).click();
  await expect(page.locator("article[aria-current]")).toHaveCount(1);
  expect(await names(page)).toEqual([NOT_NUMBERED]);
  expect(await early()).toEqual([]);

  await pages.release();
  await expectComplete(page, artifactId);
  expect(await early()).toEqual([]);
  expect(pages.cursors).toHaveLength(3);
});

test("a page that fails keeps what landed, and Try again goes on from there", async ({ page }) => {
  const { artifactId } = await seed(page);
  const pages = await holdPages(page, artifactId);
  const early = await watchConclusions(page);
  await openReview(page, artifactId, NAME);
  await pages.pass();
  await expect(page.getByRole("article")).toHaveCount(2 * PAGE);
  // The page is asked for once more on its own before the reader is told.
  await pages.drop();
  await pages.drop();

  const alert = page.getByRole("alert").filter({ hasText: "Comments could not be loaded" });
  await expect(alert).toBeVisible();
  await expect(
    page.getByText("Some comments are missing: loading stopped before the end."),
  ).toBeVisible();
  await expect(page.getByRole("article")).toHaveCount(2 * PAGE);
  expect(await names(page)).toEqual([NOT_NUMBERED]);
  expect(await early()).toEqual([]);

  await alert.getByRole("button", { name: "Try again" }).click();
  await pages.release();
  await expectComplete(page, artifactId);
  await expect(alert).toHaveCount(0);
  const [first, second, third, ...again] = pages.cursors;
  expect(first).toBeNull();
  expect(third).not.toBe(second);
  expect(again).toEqual([third, third]);
});

test("a link to a thread on the last page selects it once that page lands", async ({ page }) => {
  const { artifactId, ids } = await seed(page);
  const pages = await holdPages(page, artifactId);
  const linked = ids[TOTAL - 2] as string;
  await page.goto(`${APP_ORIGIN}/view/${artifactId}?thread=${linked}`);
  await pages.pass();
  await expect(page.getByRole("article")).toHaveCount(2 * PAGE);
  await expect(page.locator("article[aria-current]")).toHaveCount(0);
  await pages.release();
  const card = page.locator(`#thread-${linked}`);
  await expect(card).toHaveAttribute("aria-current", "true");
  await expect(card).toBeInViewport();
  await expectComplete(page, artifactId);
});
