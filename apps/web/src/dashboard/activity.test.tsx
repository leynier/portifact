// @vitest-environment happy-dom
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { qrImage } from "./screens/share-qr.tsx";
import { artifact, type FakeServer, fakeServer, renderDashboard } from "./test-support.tsx";

afterEach(cleanup);
const id = "k7d2qm4xab";

type Activity = { asOf: number; readAt: number; items: Record<string, unknown>[] };

/** A server whose activity endpoint answers with `answer`, called for every request. */
function withActivity(answer: (init?: RequestInit) => Response | Activity): FakeServer {
  const server = fakeServer([artifact(id)]);
  const previous = server.fetch.bind(server);
  server.fetch = async (path, init) => {
    if (!path.startsWith("/api/v1/activity")) return previous(path, init);
    const result = answer(init);
    return result instanceof Response ? result : Response.json(result);
  };
  return server;
}

const failure = () =>
  Response.json({ error: { code: "internal", message: "down" } }, { status: 500 });

const item = (over: Record<string, unknown>) => ({
  artifactId: id,
  name: "A sample",
  kind: "comment",
  threadId: "th_abc",
  path: "/",
  at: 900,
  ...over,
});

it("opens a thread on its own path, then marks only the observed activity read", async () => {
  const server = fakeServer([artifact(id)]);
  const previous = server.fetch.bind(server);
  let readAt = 0;
  server.fetch = async (path, init) => {
    if (!path.startsWith("/api/v1/activity")) return previous(path, init);
    if (init?.method === "POST") {
      expect(path).toBe("/api/v1/activity?through=1000");
      readAt = 1000;
    }
    return Response.json({
      asOf: 1000,
      readAt,
      items: [
        {
          artifactId: id,
          name: "A sample",
          kind: "reply",
          threadId: "th_abc",
          path: "docs/about.html",
          at: 999,
        },
      ],
    });
  };
  renderDashboard("/", server);
  fireEvent.click(
    (
      await screen.findAllByRole("link", { name: /Inbox.*1/ }, { timeout: 10000 })
    )[0] as HTMLElement,
  );
  await screen.findByRole("heading", { name: "Inbox" });
  const inbox = within(screen.getByRole("main"));
  await inbox.findByText("docs/about.html");
  fireEvent.click(inbox.getByRole("button", { name: /Unread/ }));
  expect(inbox.getByRole("link", { name: /A sample/ }).getAttribute("href")).toBe(
    "/view/k7d2qm4xab?thread=th_abc&path=%2Fdocs%2Fabout.html",
  );
  fireEvent.click(inbox.getByRole("button", { name: "Mark all as read" }));
  await inbox.findByText("No activity matches these filters");
  // Its button is gone, so focus goes to the page's heading instead of the document body.
  await waitFor(() =>
    expect(document.activeElement).toBe(inbox.getByRole("heading", { level: 1, name: "Inbox" })),
  );
  fireEvent.click(inbox.getByRole("button", { name: "Clear filters" }));
  expect(await inbox.findByRole("link", { name: /docs\/about.html/ })).toBeTruthy();
  expect(readAt).toBe(1000);
});
it("includes the secret fragment only in the local QR pattern and opens the download controls", async () => {
  const link = "https://app.portifact.com/s#test-secret-link";
  expect(qrImage(link).path).not.toEqual(qrImage(link.split("#")[0] ?? "").path);
  expect(qrImage(link).path).not.toContain("test-secret-link");
  const server = fakeServer([artifact(id)]);
  renderDashboard("/artifacts/" + id, server);
  fireEvent.click(await screen.findByRole("button", { name: "QR code" }, { timeout: 10000 }));
  const dialog = within(await screen.findByRole("dialog", { name: "QR code" }));
  expect(
    dialog.getByRole("img", { name: "QR code" }).querySelector("path")?.getAttribute("d"),
  ).toMatch(/^M/);
  expect(dialog.getByRole("button", { name: "SVG" })).toBeTruthy();
  expect(dialog.getByRole("button", { name: "PNG" })).toBeTruthy();
  fireEvent.click(dialog.getByRole("button", { name: "Close" }));
});

it("teaches what shows up while the space has no activity", async () => {
  renderDashboard(
    "/inbox",
    withActivity(() => ({ asOf: 1000, readAt: 0, items: [] })),
  );
  const inbox = within(await screen.findByRole("main"));
  expect(
    await inbox.findByRole("heading", { level: 2, name: "Nothing here yet" }, { timeout: 10000 }),
  ).toBeTruthy();
  expect(
    inbox.getByText(
      "Comments, replies, suggestions and review requests on your artifacts show up here.",
    ),
  ).toBeTruthy();
  expect(inbox.queryByRole("button", { name: "Clear filters" })).toBeNull();
});

it("keeps its filters in the address, so they hold after visiting the viewer and coming back", async () => {
  const server = withActivity(() => ({
    asOf: 1000,
    readAt: 950,
    items: [
      item({ kind: "reply", threadId: "th_new", at: 999, name: "Newer" }),
      item({ kind: "comment", threadId: "th_old", at: 900, name: "Older" }),
    ],
  }));
  const { router } = renderDashboard("/inbox?unread=true&kind=reply", server);
  const inbox = within(await screen.findByRole("main"));
  expect(await inbox.findByRole("link", { name: /Newer/ }, { timeout: 10000 })).toBeTruthy();
  expect(inbox.queryByRole("link", { name: /Older/ })).toBeNull();
  expect(inbox.getByRole("button", { name: /Unread/ }).getAttribute("aria-pressed")).toBe("true");

  fireEvent.click(inbox.getByRole("button", { name: /^All/ }));
  await waitFor(() => expect(router.state.location.search).toEqual({ kind: "reply" }));
  expect(inbox.queryByRole("link", { name: /Older/ })).toBeNull();
  fireEvent.click(inbox.getByRole("button", { name: /Unread/ }));
  await waitFor(() =>
    expect(router.state.location.search).toEqual({ kind: "reply", unread: true }),
  );
});

it("lists every event of a thread, not only the first one", async () => {
  renderDashboard(
    "/inbox",
    withActivity(() => ({
      asOf: 1000,
      readAt: 0,
      items: [
        item({ kind: "reply", at: 999, name: "Second" }),
        item({ kind: "reply", at: 998, name: "First" }),
      ],
    })),
  );
  const inbox = within(await screen.findByRole("main"));
  expect(await inbox.findByRole("link", { name: /Second/ }, { timeout: 10000 })).toBeTruthy();
  expect(inbox.getByRole("link", { name: /First/ })).toBeTruthy();
});

it("says when the inbox could not be loaded, and tries again", async () => {
  let calls = 0;
  renderDashboard(
    "/inbox",
    withActivity(() => {
      calls += 1;
      return calls <= 2 ? failure() : { asOf: 1000, readAt: 0, items: [item({})] };
    }),
  );
  const inbox = within(await screen.findByRole("main"));
  const alert = await inbox.findByRole("alert", {}, { timeout: 10000 });
  expect(alert.textContent).toContain("The inbox could not be loaded");
  calls = 2;
  fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
  expect(await inbox.findByRole("link", { name: /A sample/ })).toBeTruthy();
  expect(inbox.queryByRole("alert")).toBeNull();
});

it("says when activity could not be marked as read, apart from loading", async () => {
  renderDashboard(
    "/inbox",
    withActivity((init) =>
      init?.method === "POST" ? failure() : { asOf: 1000, readAt: 0, items: [item({})] },
    ),
  );
  const inbox = within(await screen.findByRole("main"));
  fireEvent.click(
    await inbox.findByRole("button", { name: "Mark all as read" }, { timeout: 10000 }),
  );
  const alert = await inbox.findByRole("alert");
  expect(alert.textContent).toContain("Activity could not be marked as read");
  expect(alert.textContent).not.toContain("could not be loaded");
  expect(within(alert).getByRole("button", { name: "Try again" })).toBeTruthy();
  expect(inbox.getByRole("link", { name: /A sample/ })).toBeTruthy();
});

it("names its own loading state", async () => {
  renderDashboard(
    "/inbox",
    withActivity(() => new Response(new ReadableStream({ start() {} }))),
  );
  expect(await screen.findByText("Loading activity", {}, { timeout: 10000 })).toBeTruthy();
});
