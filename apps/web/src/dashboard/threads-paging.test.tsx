// @vitest-environment happy-dom
// @vitest-environment-options {"settings":{"enableIframePageLoading":true,"navigation":{"disableChildFrameNavigation":true}}}
// The viewer's comments while their pages are still arriving. Pages come in change order and
// numbers follow creation, so an unfinished list shows its threads but no number, count or "none",
// and whatever interrupts the walk either resumes it or starts it over.
import { REVIEW_CHANNEL, REVIEW_PROTOCOL } from "@portifact/bridge";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { landedThreads, type ThreadsState } from "./review/use-threads.ts";
import {
  artifact,
  type FakeAnnotations,
  type FakeServer,
  fakeMessage,
  fakeServer,
  fakeThread,
  NOW,
  renderDashboard,
  seedVersion,
} from "./test-support.tsx";

/** The messages drawn, one entry per render, by message ID. */
const drawn = vi.hoisted((): string[] => []);
/** How many times a card was drawn: each draws what its thread points at once. */
const cardDraws = vi.hoisted(() => ({ count: 0 }));
vi.mock("./review/thread-parts.tsx", async (original) => {
  const parts = await original<typeof import("./review/thread-parts.tsx")>();
  return {
    ...parts,
    MessageContent: (props: Parameters<typeof parts.MessageContent>[0]) => {
      drawn.push(props.message.id);
      return parts.MessageContent(props);
    },
    TargetSummary: (props: Parameters<typeof parts.TargetSummary>[0]) => {
      cardDraws.count += 1;
      return parts.TargetSummary(props);
    },
  };
});

const ID = "k7d2qm4xab";
const ORIGIN = `https://${ID}.portifact.dev`;
const TAG = "s".repeat(22);
const LIST = `/api/v1/artifacts/${ID}/annotations`;
const LOADING = "Loading more comments. Threads get their numbers once all of them are here.";
const STOPPED = "Some comments are missing: loading stopped before the end.";

type Stored = FakeAnnotations["threads"][number];

/** Thread `i` (from 1), created and last changed in that order unless `more` says otherwise. */
const threadOf = (i: number, more: Partial<Stored> = {}): Stored => ({
  ...fakeThread(`t${i}`, {
    createdAt: new Date(Date.parse(NOW) + i * 1000).toISOString(),
    messages: [fakeMessage({ id: `m${i}`, body: `Remark ${i}` })],
  }),
  seq: i,
  ...more,
});
const threads = (count: number) => Array.from({ length: count }, (_, i) => threadOf(i + 1));

let server: FakeServer;
let frameWindow: { postMessage: ReturnType<typeof vi.fn> };
/** How many more pages the server answers before it holds them. */
let allowed: number;
let waiting: (() => void)[];

/** Lets `count` more pages through. */
const answer = (count = 1) =>
  act(async () => {
    allowed += count;
    while (allowed > 0 && waiting.length > 0) {
      allowed -= 1;
      waiting.shift()?.();
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

function seed(list: Stored[], more: Partial<FakeAnnotations> = {}) {
  server.annotations[ID] = {
    mode: "open",
    role: "owner",
    currentVersionId: "v1",
    threads: list,
    deleted: [],
    seq: Math.max(...list.map((thread) => thread.seq)),
    ...more,
  };
}

beforeEach(() => {
  // Relative times are drawn again each minute; these tests stay within one.
  vi.useFakeTimers({ toFake: ["Date"], now: Date.parse(NOW) });
  drawn.length = 0;
  cardDraws.count = 0;
  allowed = Number.POSITIVE_INFINITY;
  waiting = [];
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
  const fetch = server.fetch;
  server.fetch = async (input, init) => {
    const page = new URL(input, "https://app.portifact.com").pathname === LIST;
    if (page) {
      if (allowed > 0) allowed -= 1;
      else await new Promise<void>((resolve) => waiting.push(resolve));
    }
    return fetch(input, init);
  };
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  Reflect.deleteProperty(HTMLIFrameElement.prototype, "contentWindow");
});

const store = () => {
  const annotations = server.annotations[ID];
  if (!annotations) throw new Error("missing");
  return annotations;
};
/** The cursors asked for so far; `null` starts from the beginning. */
const cursors = () =>
  server.requests
    .filter((r) => r.path.startsWith(`${LIST}?`))
    .map((r) => new URL(r.path, ORIGIN).searchParams.get("cursor"));
const cards = () => [...document.querySelectorAll<HTMLElement>("article")];
const shownIds = () => cards().map((card) => card.id.replace("thread-", ""));
const ids = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => `t${from + i}`);
const names = () => cards().map((card) => card.querySelector("h3")?.textContent);
const card = (id: string) => document.getElementById(`thread-${id}`) as HTMLElement;
const shows = (count: number) => waitFor(() => expect(cards()).toHaveLength(count));
const refresh = (view: ReturnType<typeof renderDashboard>) =>
  view.queryClient.invalidateQueries({ queryKey: ["annotations", ID] });

/** Opens the viewer with `pages` pages answered and the rest held. */
async function open(pages: number, search = "") {
  allowed = pages;
  const view = renderDashboard(`/view/${ID}${search}`, server);
  await waitFor(() => expect(cards().length).toBeGreaterThan(0));
  await waitFor(() => expect(waiting.length).toBe(1));
  return view;
}

/** Answers what is left and waits for the numbers, which only a complete list has. */
async function finish() {
  await answer(Number.POSITIVE_INFINITY);
  await waitFor(() => expect(screen.queryByText(LOADING)).toBeNull());
}

/** Plays the bridge in the frame up to its handshake; the result sends what it says next. */
async function connect() {
  const deliver = (data: Record<string, unknown>) => {
    const event = new MessageEvent("message", {
      data: { channel: REVIEW_CHANNEL, v: REVIEW_PROTOCOL, ...data },
      origin: ORIGIN,
    });
    Object.defineProperty(event, "source", { value: frameWindow });
    act(() => {
      window.dispatchEvent(event);
    });
  };
  deliver({ type: "ready", page: { path: "index.html" }, sessionTag: TAG });
  const sent = (type: string) =>
    waitFor(() => {
      const found = frameWindow.postMessage.mock.calls.find(([m]) => m.type === type);
      if (!found) throw new Error(`no ${type}`);
      return found[0];
    });
  const { nonce } = await sent("init");
  await sent("highlights");
  return (body: Record<string, unknown>) => deliver({ nonce, ...body });
}

/** A status from the frame's page, which carries no nonce. */
function report(status: string) {
  const event = new MessageEvent("message", {
    data: { channel: REVIEW_CHANNEL, v: REVIEW_PROTOCOL, type: "status", status },
    origin: ORIGIN,
  });
  Object.defineProperty(event, "source", { value: frameWindow });
  window.dispatchEvent(event);
}

/** Waits for the list's `count`th request in microtasks alone, which let nothing be drawn. */
async function waitForRequests(count: number) {
  for (let i = 0; i < 100; i++) {
    if (cursors().length + waiting.length >= count) return;
    await Promise.resolve();
  }
  throw new Error("the next page was not asked for");
}

function choose(label: string, option: string) {
  fireEvent.click(screen.getByRole("combobox", { name: label }));
  fireEvent.click(screen.getByRole("option", { name: option }));
}

describe("comments while their pages arrive", () => {
  it("shows each page as it lands, and numbers and counts only once all are here", async () => {
    // The oldest thread changed last, so it is on the last page and goes first in the list.
    seed([...threads(119).slice(1), threadOf(1, { seq: 200 })]);
    await open(1);
    expect(shownIds()).toEqual(ids(2, 51));
    expect(new Set(names())).toEqual(new Set(["Thread, not numbered yet…"]));
    const status = screen.getByText(LOADING);
    expect(status.getAttribute("role")).toBe("status");
    // Nothing on the screen counts an unfinished list, the bar's toggle included.
    expect(screen.queryByText(/comment threads?$/)).toBeNull();
    expect(screen.getByRole("button", { name: /^Comments/ }).textContent).toBe("Comments");

    const spoken = vi.fn();
    const observer = new MutationObserver(spoken);
    observer.observe(status, { childList: true, characterData: true, subtree: true });
    await answer();
    await shows(100);
    // The live region keeps its words, so a page landing is not read out.
    expect(spoken).not.toHaveBeenCalled();
    observer.disconnect();

    await finish();
    expect(shownIds()).toEqual(ids(1, 119));
    expect(names()).toEqual(ids(1, 119).map((id) => `Thread ${id.slice(1)}`));
    expect(screen.getByText("119 comment threads")).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Comments/ }).textContent).toContain("119");
    // The largest page the server allows, one after another, and every card drawn once: the
    // numbers, which arrive for all of them at the end, draw only what shows one.
    expect(cursors()).toEqual([null, "51", "101"]);
    expect(server.requests.filter((r) => r.path.includes(`${LIST}?limit=50`))).toHaveLength(3);
    expect(drawn).toHaveLength(119);
    expect(cardDraws.count).toBe(119);
  });

  it("selects a linked thread when its page lands, unless the reader chose another", async () => {
    seed(threads(110));
    await open(1, "?thread=t105");
    expect(document.querySelector("article[aria-current]")).toBeNull();
    await finish();
    expect(card("t105").getAttribute("aria-current")).toBe("true");
    cleanup();

    waiting = [];
    await open(1, "?thread=t105");
    fireEvent.click(screen.getByText("Remark 3"));
    await finish();
    expect(card("t3").getAttribute("aria-current")).toBe("true");
    expect(card("t105").getAttribute("aria-current")).toBeNull();
  });

  it("filters, steps and exports without passing the loaded threads for all of them", async () => {
    seed(threads(60).map((t) => (t.seq === 60 ? { ...t, state: "resolved" } : t)));
    const { saved } = await open(1);
    // Next stops at the last loaded thread and shows no position among them.
    const current = () => document.querySelector("article[aria-current]")?.id;
    fireEvent.click(screen.getByRole("button", { name: "Previous thread" }));
    expect(current()).toBe("thread-t50");
    fireEvent.click(screen.getByRole("button", { name: "Next thread" }));
    expect(current()).toBe("thread-t50");
    expect(screen.queryByText("50 / 50")).toBeNull();

    choose("Status", "Resolved");
    expect(cards()).toHaveLength(0);
    expect(screen.queryByText("No comment threads match the filters.")).toBeNull();
    expect(screen.getByText(LOADING)).toBeTruthy();

    // The export is the server's, so it never waits for the list.
    choose("Status", "Open and resolved");
    fireEvent.click(screen.getByRole("button", { name: "Export as JSON" }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(JSON.parse((await saved[0]?.blob.text()) ?? "").threads).toHaveLength(60);

    choose("Status", "Resolved");
    await finish();
    expect(names()).toEqual(["Thread 60"]);
    expect(screen.getByText("Showing 1 of 60 comment threads")).toBeTruthy();
    choose("Status", "Open and resolved");
    fireEvent.click(screen.getByRole("button", { name: "Next thread" }));
    expect(screen.getByText("51 / 60")).toBeTruthy();
  });

  it("keeps the chosen author while another version's pages load", async () => {
    const cy = { id: "u-cy", name: "Cy", image: null };
    const old = threads(60).map((t) => ({ ...t, versionId: "v0", current: false }));
    seed([
      ...old,
      threadOf(61, { author: cy }),
      ...ids(62, 64).map((id) => threadOf(Number(id.slice(1)))),
    ]);
    allowed = 1;
    renderDashboard(`/view/${ID}`, server);
    await shows(4);
    choose("Author", "Cy");
    choose("Version", "All versions");
    await waitFor(() => expect(waiting).toHaveLength(1));
    await answer();
    await waitFor(() => expect(waiting).toHaveLength(1));
    // Cy's thread is on the second page: the first one is not shown in its place.
    expect(cards()).toHaveLength(0);
    expect(screen.getByRole("combobox", { name: "Author" }).textContent).toContain("Cy");
    await finish();
    expect(names()).toEqual(["Thread 61"]);
  });

  it("does not count the threads on a clicked text while more may be there", async () => {
    const target: Stored["target"] = {
      schema: 1,
      path: "index.html",
      anchor: {
        kind: "text",
        quote: { exact: "Ship on Friday", prefix: "", suffix: "" },
        position: { start: 0, end: 14 },
      },
    };
    seed(threads(60).map((t) => ([1, 2, 60].includes(t.seq) ? { ...t, target } : t)));
    await open(1);
    const say = await connect();
    say({ type: "select", ids: ["t1", "t2"] });
    const group = await screen.findByRole("region", { name: "Threads on the text you clicked" });
    expect(within(group).getAllByRole("article")).toHaveLength(2);
    expect(screen.getByText("Several threads selected.")).toBeTruthy();
    await finish();
    // The click only named two of the three, so the count stays away until the next one.
    expect(screen.queryByText("2 threads on the text you clicked")).toBeNull();
    await waitFor(() =>
      expect(
        frameWindow.postMessage.mock.calls.filter(([m]) => m.type === "highlights").at(-1)?.[0]
          .highlights,
      ).toHaveLength(3),
    );
    say({ type: "select", ids: ["t60", "t2", "t1"] });
    expect(await screen.findByText("3 threads on the text you clicked")).toBeTruthy();
    expect(screen.getByText("Threads 60, 2, 1 selected.")).toBeTruthy();
  });

  it("lets no code take the loaded threads for all of them without asking", () => {
    // Compiled by the typecheck: each line below stops being an error if the guard goes away.
    const count = (state: ThreadsState) => {
      // @ts-expect-error `threads` exists only once `complete` was checked.
      const unchecked = state.threads;
      return state.complete ? state.threads.length : unchecked;
    };
    const partial = { complete: false, landed: threads(2) } as unknown as ThreadsState;
    expect(count(partial)).toBeUndefined();
    expect(landedThreads(partial)).toHaveLength(2);
  });

  it("keeps what the reader does to a loaded thread while later pages arrive", async () => {
    seed(threads(60));
    await open(1);
    const actions = (id: string) =>
      within(card(id)).getByRole("button", { name: "More actions for this thread" });
    fireEvent.click(within(card("t2")).getByRole("button", { name: "Resolve" }));
    await screen.findByText("Thread resolved.");
    fireEvent.click(actions("t1"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Delete thread" }));
    const dialog = await screen.findByRole("dialog", { name: "Delete this thread?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete thread" }));
    await screen.findByText("Thread deleted.");
    await finish();
    expect(shownIds()).toEqual(ids(2, 60));
    expect(within(card("t2")).getByRole("button", { name: "Reopen" })).toBeTruthy();
    expect(names()[0]).toBe("Thread 1");
  });
});

describe("a walk that is interrupted", () => {
  const changes: [string, () => void][] = [
    ["the comment scope", () => Object.assign(store(), { commentScope: "own" })],
    ["the reader's role", () => Object.assign(store(), { role: "participant" })],
    ["the comment mode", () => Object.assign(store(), { mode: "locked" })],
    ["the current version", () => Object.assign(store(), { currentVersionId: "v2" })],
  ];
  it.each(changes)("starts over when %s changes, keeping nothing", async (_name, change) => {
    seed(threads(120));
    await open(2);
    change();
    // What the reader may see now: other threads, whose changes are older than the cursor.
    store().threads = ids(201, 270).map((id, i) => threadOf(Number(id.slice(1)), { seq: i + 1 }));
    await answer(2);
    await waitFor(() => expect(cursors()).toEqual([null, "50", "100", null]));
    // The first page of the new walk replaces the old list at once.
    await waitFor(() => expect(shownIds()).toEqual(ids(201, 250)));
    expect(screen.getByText(LOADING)).toBeTruthy();
    await finish();
    expect(shownIds()).toEqual(ids(201, 270));
  });

  it("starts over when another account signed in meanwhile", async () => {
    seed(threads(120));
    const view = await open(2);
    await waitFor(() => expect(view.queryClient.getQueryData(["account"])).toBeTruthy());
    server.email = "bea@example.test";
    await act(() => view.queryClient.invalidateQueries({ queryKey: ["account"] }));
    store().threads = ids(201, 210).map((id, i) => threadOf(Number(id.slice(1)), { seq: i + 1 }));
    await finish();
    await waitFor(() => expect(shownIds()).toEqual(ids(201, 210)));
    expect(cursors()).toEqual([null, "50", "100", null]);
  });

  it("resumes after a dropped connection from the last page that landed", async () => {
    seed(threads(160));
    await open(2);
    server.fail("GET", LIST, { status: 0, network: true }, 2);
    await answer(Number.POSITIVE_INFINITY);
    // The automatic retry asked for the same page; then the reader is told, with what there is.
    const alert = await screen.findByRole("alert", {}, { timeout: 3000 });
    expect(alert.textContent).toContain("Comments could not be loaded");
    expect(screen.getByText(STOPPED).getAttribute("role")).toBe("status");
    expect(shownIds()).toEqual(ids(1, 100));
    expect(new Set(names())).toEqual(new Set(["Thread, not numbered yet…"]));
    fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    await screen.findByText("160 comment threads");
    expect(shownIds()).toEqual(ids(1, 160));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(cursors()).toEqual([null, "50", "100", "100", "100", "150"]);
  });

  it("goes on whatever the page in the frame says", async () => {
    seed(threads(60));
    await open(1);
    await connect();
    for (let i = 0; i < 5; i++) act(() => report("ended"));
    expect(await screen.findByText("This review session ended")).toBeTruthy();
    expect(waiting).toHaveLength(1);
    await finish();
    await shows(60);
    expect(cursors().filter((cursor) => cursor === "50")).toHaveLength(1);
  });

  it("asks for no page twice when the frame reports a status just as the first one lands", async () => {
    seed(threads(60));
    allowed = 1;
    const view = renderDashboard(`/view/${ID}`, server);
    // The page is in the query cache and the next one asked for, and the viewer has yet to draw it.
    const landed = new Promise<number>((resolve) => {
      const stop = view.queryClient.getQueryCache().subscribe(({ query }) => {
        if (query.queryKey[0] !== "annotations" || !query.state.data) return;
        stop();
        void waitForRequests(2).then(() => {
          resolve(cards().length);
          report("unavailable");
        });
      });
    });
    expect(await landed).toBe(0);
    await shows(50);
    expect(await screen.findByText("Review tools are not available in this browser")).toBeTruthy();
    // Held requests are not in `cursors` yet.
    expect(waiting).toHaveLength(1);
    await finish();
    expect(names()).toEqual(ids(1, 60).map((id) => `Thread ${id.slice(1)}`));
    expect(cursors()).toEqual([null, "50"]);
  });
});

describe("refreshes of a complete list", () => {
  it("keeps numbers and counts while a refresh of several pages runs", async () => {
    seed(threads(60));
    allowed = 2;
    const view = renderDashboard(`/view/${ID}`, server);
    await screen.findByText("60 comment threads");
    for (const thread of store().threads) {
      thread.seq += 100;
      thread.revision += 1;
    }
    store().seq = 160;
    let done: Promise<void> | undefined;
    act(() => {
      done = refresh(view);
    });
    await answer();
    await waitFor(() => expect(cursors()).toEqual([null, "50", "60"]));
    expect(screen.getByText("60 comment threads")).toBeTruthy();
    expect(names()[0]).toBe("Thread 1");
    await answer(Number.POSITIVE_INFINITY);
    await act(() => done as Promise<void>);
    expect(names()).toEqual(ids(1, 60).map((id) => `Thread ${id.slice(1)}`));
  });

  it("keeps the list under an open reply through a publication, page by page", async () => {
    seed(threads(60));
    const view = renderDashboard(`/view/${ID}`, server);
    await screen.findByText("60 comment threads");
    fireEvent.click(within(card("t1")).getByRole("button", { name: "Reply" }));
    const reply = within(card("t1")).getByRole("textbox", { name: "Reply" });
    fireEvent.change(reply, { target: { value: "Keep this reply" } });
    store().currentVersionId = "v2";
    store().threads = ids(201, 260).map((id, i) =>
      threadOf(Number(id.slice(1)), { seq: 61 + i, versionId: "v2" }),
    );
    store().seq = 120;
    await act(() => refresh(view));
    // The whole new list was read, and none of it took the place of the reply.
    expect(cursors()).toEqual([null, "50", "60", null, "110"]);
    expect(shownIds()).toEqual(ids(1, 60));
    expect(screen.getByDisplayValue("Keep this reply")).toBeTruthy();
    fireEvent.keyDown(reply, { key: "Escape" });
    await act(() => refresh(view));
    expect(shownIds()).toEqual(ids(201, 260));
  });
});

describe("conversations on earlier versions", () => {
  it("counts and numbers a version's threads only once every page is here", async () => {
    await seedVersion(server, ID, [{ path: "index.html", text: "<p>now</p>" }], { id: "v1" });
    seed(threads(60).map((t) => ({ ...t, versionId: "v0", current: false })));
    allowed = 1;
    renderDashboard(`/artifacts/${ID}/history`, server);
    await waitFor(() => expect(waiting).toHaveLength(1));
    expect(screen.getByText("Loading conversations")).toBeTruthy();
    expect(screen.queryByText(/50 threads/)).toBeNull();
    await answer(Number.POSITIVE_INFINITY);
    expect(await screen.findByText("Versions no longer listed: 60 threads, 60 open")).toBeTruthy();
  });
});
