// @vitest-environment happy-dom
// @vitest-environment-options {"settings":{"enableIframePageLoading":true,"navigation":{"disableChildFrameNavigation":true}}}
// Which thread cards the viewer draws again. The list holds up to 1,000 threads and the bridge
// reports the selection's place on every scroll, so a card is drawn only when something it shows
// changed, and always then.
import { REVIEW_CHANNEL, REVIEW_PROTOCOL } from "@portifact/bridge";
import type { AnnotationTarget } from "@portifact/contracts";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HumanCheckWidget } from "../human-check/turnstile.ts";
import { es } from "./i18n/es.ts";
import { activateLocale, createI18n } from "./i18n/i18n.ts";
import {
  artifact,
  type FakeServer,
  fakeMessage,
  fakeServer,
  fakeThread,
  NOW,
  renderDashboard,
} from "./test-support.tsx";

/** The cards drawn, one entry per render, by thread ID: each draws what its thread points at. */
const drawn = vi.hoisted((): string[] => []);
vi.mock("./review/thread-parts.tsx", async (original) => {
  const parts = await original<typeof import("./review/thread-parts.tsx")>();
  return {
    ...parts,
    TargetSummary: (props: Parameters<typeof parts.TargetSummary>[0]) => {
      const { anchor } = props.target;
      if (anchor.kind === "text") drawn.push(anchor.quote.exact.replace("quote ", "t"));
      return parts.TargetSummary(props);
    },
  };
});

const ID = "k7d2qm4xab";
const ORIGIN = `https://${ID}.portifact.dev`;
const TAG = "s".repeat(22);
const COUNT = 12;
/** happy-dom lays nothing out: the frame's layer and what floats in it get these sizes. */
const LAYOUT = { clientWidth: 800, clientHeight: 600, offsetWidth: 100, offsetHeight: 32 };
const RECT = { x: 120, y: 200, width: 240, height: 18 };

const targetOf = (i: number): AnnotationTarget => ({
  schema: 1,
  path: "index.html",
  anchor: {
    kind: "text",
    quote: { exact: `quote ${i}`, prefix: "", suffix: "" },
    position: { start: i * 10, end: i * 10 + `quote ${i}`.length },
  },
});
/** Thread `i` (from 1) with one message whose ID is the thread's. */
const threadOf = (i: number) => ({
  ...fakeThread(`t${i}`, {
    target: targetOf(i),
    createdAt: new Date(Date.parse(NOW) + i).toISOString(),
    messages: [fakeMessage({ id: `t${i}`, body: `Remark ${i}` })],
  }),
  seq: i,
});

let frameWindow: { postMessage: ReturnType<typeof vi.fn> };
let server: FakeServer;

beforeEach(() => {
  for (const [name, value] of Object.entries(LAYOUT)) {
    Object.defineProperty(HTMLElement.prototype, name, { configurable: true, get: () => value });
  }
  frameWindow = { postMessage: vi.fn() };
  Object.defineProperty(HTMLIFrameElement.prototype, "contentWindow", {
    configurable: true,
    get: () => frameWindow,
  });
  server = fakeServer([artifact(ID, { name: "Launch plan" })]);
  server.email = "ada@example.test";
  server.reviews[ID] = {
    artifactId: ID,
    name: "Launch plan",
    type: "site",
    url: `${ORIGIN}/__portifact/review?code=${"c".repeat(43)}`,
    origin: ORIGIN,
    versionId: "v1",
    entrypoint: "index.html",
    sessionTag: TAG,
    expiresAt: "2026-11-08T12:01:00.000Z",
  };
  server.annotations[ID] = {
    mode: "open",
    role: "owner",
    currentVersionId: "v1",
    threads: Array.from({ length: COUNT }, (_, i) => threadOf(i + 1)),
    deleted: [],
    seq: COUNT,
  };
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  Reflect.deleteProperty(HTMLIFrameElement.prototype, "contentWindow");
  for (const name of Object.keys(LAYOUT)) Reflect.deleteProperty(HTMLElement.prototype, name);
});

function deliver(data: Record<string, unknown>) {
  const event = new MessageEvent("message", {
    data: { channel: REVIEW_CHANNEL, v: REVIEW_PROTOCOL, ...data },
    origin: ORIGIN,
  });
  Object.defineProperty(event, "source", { value: frameWindow });
  act(() => {
    window.dispatchEvent(event);
  });
}

const sent = () => frameWindow.postMessage.mock.calls.map(([message]) => message);
const card = (i: number) => screen.getByRole("article", { name: `Thread ${i}` });
const store = () => {
  const annotations = server.annotations[ID];
  if (!annotations) throw new Error("missing");
  return annotations;
};

/** Opens the viewer with every thread placed in the page, and forgets what was drawn so far. */
async function open(options: Parameters<typeof renderDashboard>[2] = {}) {
  const view = renderDashboard(`/view/${ID}`, server, options);
  await screen.findByText(`Remark ${COUNT}`);
  deliver({ type: "ready", page: { path: "index.html" }, sessionTag: TAG });
  await waitFor(() => expect(sent().some((m) => m.type === "highlights")).toBe(true));
  const nonce = sent().find((m) => m.type === "init").nonce as string;
  const say = (body: Record<string, unknown>) => deliver({ nonce, ...body });
  say({ type: "resolved", results: placed() });
  await within(card(1)).findByRole("button", { name: "Show in the artifact" });
  const refresh = () =>
    act(() => view.queryClient.invalidateQueries({ queryKey: ["annotations", ID] }));
  await refresh();
  drawn.length = 0;
  return { ...view, say, refresh };
}

const placed = (orphan?: string) =>
  Array.from({ length: COUNT }, (_, i) => `t${i + 1}`).map((id) => ({
    id,
    confidence: id === orphan ? "orphaned" : "exact",
  }));

describe("the thread cards the viewer draws again", () => {
  it("draws none while text is selected and the page scrolls", async () => {
    const { say } = await open();
    say({ type: "selection", target: targetOf(3), rect: RECT });
    const control = await screen.findByRole("button", { name: "Comment" });
    const place = () => control.closest<HTMLElement>("[style]")?.style.transform;
    const places = new Set([place()]);
    for (let y = 210; y < 220; y++) {
      say({ type: "selection-rect", rect: { ...RECT, y } });
      places.add(place());
    }
    // The control followed the text each time, so the viewer did draw.
    expect(places.size).toBe(11);
    say({ type: "selection-rect", rect: null });
    say({ type: "selection", target: null });
    expect(drawn).toEqual([]);
  });

  it("draws only the cards a selection, a placement or a refresh changes", async () => {
    const { say, refresh } = await open();
    fireEvent.click(screen.getByText("Remark 4"));
    expect(card(4).getAttribute("aria-current")).toBe("true");
    expect(new Set(drawn)).toEqual(new Set(["t4"]));

    drawn.length = 0;
    fireEvent.click(screen.getByText("Remark 7"));
    expect(card(4).getAttribute("aria-current")).toBeNull();
    expect(card(7).getAttribute("aria-current")).toBe("true");
    expect(new Set(drawn)).toEqual(new Set(["t4", "t7"]));

    // The same places again change nothing; one that is lost changes its card.
    drawn.length = 0;
    say({ type: "resolved", results: placed() });
    expect(drawn).toEqual([]);
    say({ type: "resolved", results: placed("t2") });
    expect(within(card(2)).queryByRole("button", { name: "Show in the artifact" })).toBeNull();
    expect(new Set(drawn)).toEqual(new Set(["t2"]));

    // An edit made elsewhere, then a new thread.
    drawn.length = 0;
    const threads = store().threads;
    threads[4] = {
      ...threadOf(5),
      revision: 2,
      messages: [fakeMessage({ id: "t5", body: "Edited remark", revision: 2 })],
      seq: ++store().seq,
    };
    await refresh();
    await within(card(5)).findByText("Edited remark");
    expect(new Set(drawn)).toEqual(new Set(["t5"]));
    drawn.length = 0;
    threads.push({ ...threadOf(COUNT + 1), seq: ++store().seq });
    await refresh();
    await screen.findByText(`Remark ${COUNT + 1}`);
    expect(new Set(drawn)).toEqual(new Set([`t${COUNT + 1}`]));
  });

  it("acts on the threads on screen now, not on those a card was drawn with", async () => {
    const { refresh } = await open();
    // Thread 2 is deleted elsewhere: the card of thread 1 shows nothing new.
    store().threads.splice(1, 1);
    store().deleted.push({ id: "t2", seq: ++store().seq });
    await refresh();
    await waitFor(() => expect(screen.queryByText("Remark 2")).toBeNull());
    expect(drawn).not.toContain("t1");
    // Pointing at a thread that arrived after the first draw outlines it.
    store().threads.push({ ...threadOf(COUNT + 1), seq: ++store().seq });
    await refresh();
    await screen.findByText(`Remark ${COUNT + 1}`);
    fireEvent.pointerEnter(card(COUNT));
    expect(sent().at(-1)).toMatchObject({ type: "hover", id: `t${COUNT + 1}` });

    // Focus goes to the thread that follows now, not to the one that is gone.
    fireEvent.click(within(card(1)).getByRole("button", { name: "More actions for thread 1" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete thread" }));
    const dialog = await screen.findByRole("dialog", { name: "Delete thread 1?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete thread" }));
    await waitFor(() => expect(screen.queryByText("Remark 1")).toBeNull());
    await waitFor(() => expect(document.activeElement?.id).toBe("thread-t3"));
  });

  it("follows the reader's role and whether comments are open", async () => {
    const { refresh } = await open();
    expect(within(card(1)).getByRole("button", { name: "Resolve" })).toBeTruthy();
    store().role = "participant";
    await refresh();
    await waitFor(() =>
      expect(within(card(1)).queryByRole("button", { name: "Resolve" })).toBeNull(),
    );
    expect(screen.queryByRole("button", { name: /^More actions for thread/ })).toBeNull();
    expect(within(card(1)).getByRole("button", { name: "Reply" })).toBeTruthy();
    store().mode = "locked";
    await refresh();
    await waitFor(() =>
      expect(within(card(1)).queryByRole("button", { name: "Reply" })).toBeNull(),
    );
  });

  it("runs the human check in a reply once the list says the visitor needs one", async () => {
    store().role = "participant";
    const render = vi.fn<HumanCheckWidget["render"]>(() => () => {});
    const { refresh } = await open({ humanCheck: { render } });
    store().humanChecks = 1;
    await refresh();
    fireEvent.click(within(card(1)).getByRole("button", { name: "Reply" }));
    await waitFor(() => expect(render).toHaveBeenCalledOnce());
  });

  it("follows the language", async () => {
    const i18n = createI18n();
    await open({ i18n });
    await act(() => activateLocale(i18n, "es"));
    expect(screen.getAllByRole("button", { name: es["review.thread.reply"] })).toHaveLength(COUNT);
  });

  it("keeps the relative times current without drawing the cards", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: Date.parse(NOW) });
    const { say } = await open();
    expect(within(card(1)).getByText("now")).toBeTruthy();
    vi.setSystemTime(Date.parse(NOW) + 5 * 60_000);
    say({ type: "selection", target: targetOf(3), rect: RECT });
    expect(within(card(1)).getByText("5 minutes ago")).toBeTruthy();
    expect(drawn).toEqual([]);
  });
});
