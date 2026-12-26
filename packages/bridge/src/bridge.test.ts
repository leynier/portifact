import { AnchorDocument, type AnchorElement } from "@portifact/anchors";
import { type AnnotationTarget, isSafeSelector } from "@portifact/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type Bridge,
  type BridgeWindow,
  currentRoute,
  findsBy,
  PLACE_ATTRIBUTES,
  QUIET_DRAWS,
  QUIET_WAIT_MS,
  RECT_THROTTLE_MS,
  REDRAW_SETTLE_MS,
  ROUTE_POLL_MS,
  SELECTION_SETTLE_MS,
  startBridge,
} from "./bridge.ts";
import { viewerEnvelope } from "./channel.ts";
import {
  type AnyBridgeMessage as BridgeMessage,
  REVIEW_PROTOCOL,
  REVIEW_PROTOCOL_EDIT,
  type ReviewProtocol,
  type ViewerBody,
} from "./protocol.ts";

const VIEWER = "https://app.portifact.com";
const NONCE = "abcdefghijklmnopqrstuv";
const SESSION_TAG = "Ses5ionTag_0123456789-";

interface Parent {
  sent: { message: BridgeMessage; origin: string }[];
  postMessage(message: unknown, origin: string): void;
}

let parent: Parent;
let bridge: Bridge | undefined;

function fakeParent(): Parent {
  const sent: Parent["sent"] = [];
  return {
    sent,
    postMessage(message, origin) {
      sent.push({ message: message as BridgeMessage, origin });
    },
  };
}

/** Dispatches a message event as the browser would, with an origin and a source window. */
function deliver(data: unknown, origin = VIEWER, source: unknown = parent) {
  const event = new MessageEvent("message", { data, origin });
  Object.defineProperty(event, "source", { value: source });
  window.dispatchEvent(event);
}

const fromViewer = (body: ViewerBody, nonce = NONCE, version: ReviewProtocol = REVIEW_PROTOCOL) =>
  deliver(viewerEnvelope(nonce, body, version));

function start(html: string, path = "index.html", edit = false, imageRegions = false) {
  document.body.innerHTML = html;
  bridge = startBridge(window as unknown as BridgeWindow, parent, {
    appOrigin: VIEWER,
    path,
    sessionTag: SESSION_TAG,
    ...(edit ? { edit: true } : {}),
    ...(imageRegions ? { imageRegions: true } : {}),
  });
  return bridge;
}

const sentOf = <T extends BridgeMessage["type"]>(type: T) =>
  parent.sent
    .map((entry) => entry.message)
    .filter((message): message is Extract<BridgeMessage, { type: T }> => message.type === type);

// Content hashes use crypto.subtle, which resolves on another thread whenever it is done, so no
// fixed real wait is long enough on a loaded machine. Every digest the bridge starts is tracked
// and settle waits for all of them instead.
const digests = new Set<Promise<ArrayBuffer>>();

function trackDigests() {
  const subtle = globalThis.crypto.subtle;
  const digest = subtle.digest.bind(subtle);
  return vi.spyOn(subtle, "digest").mockImplementation((...args) => {
    const pending = digest(...args);
    digests.add(pending);
    const done = () => digests.delete(pending);
    pending.then(done, done);
    return pending;
  });
}

/** Advances the fake clock, then waits until every content hash and the work after it is done. */
async function settle(ms: number) {
  await vi.advanceTimersByTimeAsync(ms);
  do {
    await Promise.allSettled([...digests]);
    // A macrotask runs only once every microtask queued after the digests has run.
    await new Promise((resolve) => setImmediate(resolve));
  } while (digests.size > 0);
}

function select(node: Node, start: number, endNode: Node, end: number) {
  const range = document.createRange();
  range.setStart(node, start);
  range.setEnd(endNode, end);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
  document.dispatchEvent(new Event("selectionchange"));
}

const textOf = (selector: string) => document.querySelector(selector)?.firstChild as Node;

async function textTarget(quote: string): Promise<AnnotationTarget> {
  const doc = new AnchorDocument(document.body as unknown as AnchorElement);
  const start = doc.text.value.indexOf(quote);
  const anchor = {
    kind: "text" as const,
    quote: {
      exact: quote,
      prefix: doc.text.value.slice(Math.max(0, start - 8), start),
      suffix: doc.text.value.slice(start + quote.length, start + quote.length + 8),
    },
    position: { start, end: start + quote.length },
  };
  return { schema: 1, path: "index.html", anchor };
}

let digestSpy: ReturnType<typeof trackDigests>;

beforeEach(() => {
  digestSpy = trackDigests();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
  parent = fakeParent();
  window.history.replaceState(null, "", "/");
});

afterEach(() => {
  bridge?.stop();
  bridge = undefined;
  window.getSelection()?.removeAllRanges();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  digestSpy.mockRestore();
});

describe("handshake", () => {
  it("announces only version 2 while edit suggestions are off, exactly as before", () => {
    start("<p>Hello</p>");
    expect(parent.sent).toEqual([
      {
        origin: VIEWER,
        message: {
          channel: "portifact-review",
          v: REVIEW_PROTOCOL,
          type: "ready",
          page: { path: "index.html", route: "/" },
          sessionTag: SESSION_TAG,
        },
      },
    ]);
    // A version 3 init is not answered either: the switch is off.
    fromViewer({ type: "init" }, NONCE, REVIEW_PROTOCOL_EDIT);
    expect(parent.sent).toHaveLength(1);
  });

  it("announces itself in both protocol versions, the newer first, while edits are on", () => {
    start("<p>Hello</p>", "index.html", true);
    const ready = {
      channel: "portifact-review",
      type: "ready",
      page: { path: "index.html", route: "/" },
      sessionTag: SESSION_TAG,
    };
    expect(parent.sent).toEqual([
      {
        origin: VIEWER,
        message: { ...ready, v: REVIEW_PROTOCOL_EDIT, capabilities: ["edit"] },
      },
      { origin: VIEWER, message: { ...ready, v: REVIEW_PROTOCOL } },
    ]);
  });

  it("answers the viewer's check once bound, and only with its nonce", () => {
    start("<p>Hello</p>");
    fromViewer({ type: "ping" });
    expect(sentOf("pong")).toHaveLength(0);
    fromViewer({ type: "init" });
    fromViewer({ type: "ping" }, "x".repeat(22));
    fromViewer({ type: "ping" });
    expect(sentOf("pong")).toEqual([
      { channel: "portifact-review", v: REVIEW_PROTOCOL, nonce: NONCE, type: "pong" },
    ]);
  });

  it("ignores every message until init, and init from anyone but the viewer", () => {
    start("<p>Hello</p>");
    fromViewer({ type: "focus", id: "t1" });
    deliver(viewerEnvelope(NONCE, { type: "init" }), "https://k7d2qm4xab.portifact.dev");
    deliver(viewerEnvelope(NONCE, { type: "init" }), VIEWER, window);
    expect(parent.sent).toHaveLength(1);
    fromViewer({ type: "init" });
    expect(sentOf("location")).toEqual([
      {
        channel: "portifact-review",
        v: REVIEW_PROTOCOL,
        nonce: NONCE,
        type: "location",
        page: { path: "index.html", route: "/" },
      },
    ]);
  });

  it("ignores messages with another nonce once bound", async () => {
    start("<p>Hello</p>");
    fromViewer({ type: "init" });
    const other = "zyxwvutsrqponmlkjihgfe";
    fromViewer({ type: "init" }, other);
    fromViewer({ type: "highlights", highlights: [], selected: [] }, other);
    expect(sentOf("resolved")).toHaveLength(0);
    fromViewer({ type: "highlights", highlights: [], selected: [] });
    expect(sentOf("resolved")).toHaveLength(1);
    expect(parent.sent.every((entry) => entry.origin === VIEWER)).toBe(true);
    expect(
      parent.sent
        .slice(1)
        .every((entry) => "nonce" in entry.message && entry.message.nonce === NONCE),
    ).toBe(true);
  });
});

describe("selection", () => {
  it("reports a selection across elements as a text target, and never posts anything else", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    start("<h1>Review notes</h1><p>Plain <b>bold</b> text</p>");
    fromViewer({ type: "init" });
    select(textOf("h1"), 7, textOf("b"), 2);
    await settle(SELECTION_SETTLE_MS);
    const [message] = sentOf("selection");
    expect(message?.target).toMatchObject({
      schema: 1,
      path: "index.html",
      contentHash: expect.stringMatching(/^[0-9a-f]{64}$/),
      anchor: {
        kind: "text",
        quote: { exact: "notes Plain bo", prefix: "Review ", suffix: "ld text" },
        position: { start: 7, end: 21 },
      },
    });
    expect(fetch).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("reports when the selection is gone, once", async () => {
    start("<p>Hello world</p>");
    fromViewer({ type: "init" });
    select(textOf("p"), 0, textOf("p"), 5);
    await settle(SELECTION_SETTLE_MS);
    window.getSelection()?.removeAllRanges();
    document.dispatchEvent(new Event("selectionchange"));
    await settle(SELECTION_SETTLE_MS);
    document.dispatchEvent(new Event("selectionchange"));
    await settle(SELECTION_SETTLE_MS);
    expect(sentOf("selection").map((m) => m.target?.anchor.kind ?? null)).toEqual(["text", null]);
  });

  it("does not report selections before the handshake", async () => {
    start("<p>Hello world</p>");
    select(textOf("p"), 0, textOf("p"), 5);
    await settle(SELECTION_SETTLE_MS);
    expect(parent.sent).toHaveLength(1);
  });

  it("refuses a quote over the limit instead of truncating it", async () => {
    start(`<p>${"word ".repeat(400)}</p>`);
    fromViewer({ type: "init" });
    const text = textOf("p");
    select(text, 0, text, 1_600);
    await settle(SELECTION_SETTLE_MS);
    expect(sentOf("selection")).toHaveLength(0);
    expect(sentOf("refused")).toMatchObject([{ reason: "quote_too_long" }]);
  });

  it("clears the page's selection when the viewer asks", async () => {
    start("<p>Hello world</p>");
    fromViewer({ type: "init" });
    select(textOf("p"), 0, textOf("p"), 5);
    fromViewer({ type: "clear-selection" });
    expect(window.getSelection()?.rangeCount).toBe(0);
  });
});

describe("where the offered selection is drawn", () => {
  /** Makes every range and element report `rect` as its client rectangle. */
  const spies: { mockRestore(): void }[] = [];
  function drawAt(rect: { left: number; top: number; width: number; height: number }) {
    for (const spy of spies.splice(0)) spy.mockRestore();
    const box = () => DOMRect.fromRect({ x: rect.left, y: rect.top, ...rect });
    spies.push(
      vi.spyOn(Range.prototype, "getBoundingClientRect").mockImplementation(box),
      vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(box),
    );
  }

  afterEach(() => {
    for (const spy of spies.splice(0)) spy.mockRestore();
  });

  it("sends the selection's rectangle in the frame's viewport, in whole pixels", async () => {
    drawAt({ left: 10.4, top: 20.6, width: 100.2, height: 18 });
    start("<p>Hello world</p>");
    fromViewer({ type: "init" });
    select(textOf("p"), 0, textOf("p"), 5);
    await settle(SELECTION_SETTLE_MS);
    expect(sentOf("selection")[0]?.rect).toEqual({ x: 10, y: 21, width: 100, height: 18 });
  });

  it("follows the selection while the page scrolls or resizes, at most once per interval", async () => {
    drawAt({ left: 10, top: 300, width: 80, height: 18 });
    start("<p>Hello world</p>");
    fromViewer({ type: "init" });
    select(textOf("p"), 0, textOf("p"), 5);
    await settle(SELECTION_SETTLE_MS);
    drawAt({ left: 10, top: 120, width: 80, height: 18 });
    window.dispatchEvent(new Event("scroll"));
    document.querySelector("p")?.dispatchEvent(new Event("scroll"));
    window.dispatchEvent(new Event("resize"));
    await settle(RECT_THROTTLE_MS);
    expect(sentOf("selection-rect")).toEqual([
      expect.objectContaining({ nonce: NONCE, rect: { x: 10, y: 120, width: 80, height: 18 } }),
    ]);
  });

  it("stops following once the selection is gone or the viewer cleared it", async () => {
    start("<p>Hello world</p>");
    fromViewer({ type: "init" });
    select(textOf("p"), 0, textOf("p"), 5);
    await settle(SELECTION_SETTLE_MS);
    fromViewer({ type: "clear-selection" });
    window.dispatchEvent(new Event("scroll"));
    await settle(RECT_THROTTLE_MS);
    select(textOf("p"), 0, textOf("p"), 5);
    await settle(SELECTION_SETTLE_MS);
    window.getSelection()?.removeAllRanges();
    document.dispatchEvent(new Event("selectionchange"));
    await settle(SELECTION_SETTLE_MS);
    window.dispatchEvent(new Event("scroll"));
    await settle(RECT_THROTTLE_MS);
    expect(sentOf("selection-rect")).toEqual([]);
  });

  it("reports nothing before the handshake and no rectangle for a selection the page removed", async () => {
    start("<p>Hello world</p>");
    window.dispatchEvent(new Event("scroll"));
    await settle(RECT_THROTTLE_MS);
    fromViewer({ type: "init" });
    select(textOf("p"), 0, textOf("p"), 5);
    await settle(SELECTION_SETTLE_MS);
    document.body.innerHTML = "<p>Replaced</p>";
    window.dispatchEvent(new Event("scroll"));
    await settle(RECT_THROTTLE_MS);
    expect(sentOf("selection-rect")).toEqual([expect.objectContaining({ rect: null })]);
  });

  it("sends the picked element's rectangle and follows it", async () => {
    drawAt({ left: 40, top: 60, width: 120, height: 32 });
    start('<main><button id="buy" type="button">Buy now</button></main>');
    fromViewer({ type: "init" });
    fromViewer({ type: "pick", active: true, hint: "Pick" });
    const button = document.querySelector("#buy") as HTMLElement;
    button.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    await settle(0);
    expect(sentOf("element")[0]?.rect).toEqual({ x: 40, y: 60, width: 120, height: 32 });
    drawAt({ left: 40, top: 10, width: 120, height: 32 });
    window.dispatchEvent(new Event("scroll"));
    await settle(RECT_THROTTLE_MS);
    expect(sentOf("selection-rect").at(-1)?.rect).toEqual({ x: 40, y: 10, width: 120, height: 32 });
  });

  it("keeps rectangles within the protocol's bounds whatever the layout reports", async () => {
    drawAt({ left: -5e9, top: 5e9, width: 5e9, height: 3 });
    start("<p>Hello world</p>");
    fromViewer({ type: "init" });
    select(textOf("p"), 0, textOf("p"), 5);
    await settle(SELECTION_SETTLE_MS);
    expect(sentOf("selection")[0]?.rect).toEqual({
      x: -1_000_000,
      y: 1_000_000,
      width: 1_000_000,
      height: 3,
    });
  });
});

describe("element mode", () => {
  it("picks the clicked element without letting the page see the click", async () => {
    start('<main><button id="buy" type="button">Buy now</button></main>');
    const pageClick = vi.fn();
    document.querySelector("#buy")?.addEventListener("click", pageClick);
    fromViewer({ type: "init" });
    fromViewer({ type: "pick", active: true, hint: "Click an element" });
    const button = document.querySelector("#buy") as HTMLElement;
    button.dispatchEvent(new PointerEvent("pointermove", { bubbles: true }));
    button.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    await settle(0);
    expect(pageClick).not.toHaveBeenCalled();
    expect(sentOf("pick-ended")).toHaveLength(1);
    // The element comes before the end of the pick, so the viewer is still waiting for it.
    const order = parent.sent.map((entry) => entry.message.type);
    expect(order.indexOf("element")).toBeLessThan(order.indexOf("pick-ended"));
    expect(sentOf("element")[0]?.target).toMatchObject({
      path: "index.html",
      anchor: { kind: "element", tagName: "button", fingerprint: "Buy now" },
    });
    expect(sentOf("element")[0]?.target.anchor).toMatchObject({
      selectors: expect.arrayContaining(["#buy"]),
    });
  });

  it.each(["pointer", "keyboard"])(
    "picks the parent of a nested target with Shift and %s",
    async (input) => {
      start('<section id="pricing"><button>Buy</button></section>');
      fromViewer({ type: "init" });
      fromViewer({ type: "pick", active: true, hint: "Pick" });
      const button = document.querySelector("button") as HTMLElement;
      button.focus();
      expect(bridge?.overlay.querySelector(".hint")?.textContent).toContain("<button>");
      if (input === "pointer") {
        button.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, shiftKey: true }));
        expect(bridge?.overlay.querySelector(".hint")?.textContent).toContain("<section>");
        button.dispatchEvent(new MouseEvent("click", { bubbles: true, shiftKey: true }));
      } else
        button.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Enter", shiftKey: true, bubbles: true }),
        );
      await settle(0);
      expect(sentOf("element")[0]?.target.anchor).toMatchObject({
        kind: "element",
        tagName: "section",
      });
    },
  );

  it("picks the focused element with Enter and ends with Escape", async () => {
    start('<main><a id="docs" href="#x">Docs</a><p>Body</p></main>');
    fromViewer({ type: "init" });
    fromViewer({ type: "pick", active: true, hint: "Pick" });
    (document.querySelector("#docs") as HTMLElement).focus();
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", cancelable: true }));
    await settle(0);
    expect(sentOf("element")).toHaveLength(1);

    fromViewer({ type: "pick", active: true, hint: "Pick" });
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true }));
    document.querySelector("p")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await settle(0);
    expect(sentOf("pick-ended")).toHaveLength(2);
    expect(sentOf("element")).toHaveLength(1);
  });

  it("does nothing with keys or clicks outside element mode, or on the page itself", async () => {
    start("<p>Body</p>");
    fromViewer({ type: "init" });
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    document.querySelector("p")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    fromViewer({ type: "pick", active: true, hint: "Pick" });
    document.body.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "a" }));
    fromViewer({ type: "pick", active: false, hint: "Pick" });
    await settle(0);
    expect(sentOf("element")).toHaveLength(0);
    expect(bridge?.overlay.querySelector(".hint")).toBeNull();
  });

  it("shows the viewer's hint while picking", () => {
    start("<p>Body</p>");
    fromViewer({ type: "init" });
    fromViewer({ type: "pick", active: true, hint: "Click an element to comment on it" });
    expect(bridge?.overlay.querySelector('[role="status"]')?.textContent).toBe(
      "Click an element to comment on it",
    );
  });

  it("refuses an element no stable selector can find again", async () => {
    start("<div><span>a</span></div>");
    fromViewer({ type: "init" });
    fromViewer({ type: "pick", active: true, hint: "Pick" });
    const outside = document.createElement("span");
    document.documentElement.append(outside);
    outside.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    await settle(0);
    expect(sentOf("refused")).toMatchObject([{ reason: "outside_root" }]);
    outside.remove();
  });
});

/**
 * Lays text out on one line, 10 pixels per character and 20 high, starting at the left edge:
 * happy-dom has no layout, and hit-testing needs boxes.
 */
function layOutText() {
  const rectOf = (range: Range) => {
    const left = range.startOffset * 10;
    const width = (range.endOffset - range.startOffset) * 10;
    return new DOMRect(left, 0, width, 20);
  };
  const lists = vi.spyOn(Range.prototype, "getClientRects").mockImplementation(function (
    this: Range,
  ) {
    return [rectOf(this)] as unknown as DOMRectList;
  });
  const bounds = vi.spyOn(Range.prototype, "getBoundingClientRect").mockImplementation(function (
    this: Range,
  ) {
    return rectOf(this);
  });
  return () => {
    lists.mockRestore();
    bounds.mockRestore();
  };
}

/** A pointer click at a point of the page, as the browser sends it (`detail` 1). */
function clickAt(x: number, y: number, target: Element = document.body) {
  target.dispatchEvent(
    new MouseEvent("click", { bubbles: true, cancelable: true, clientX: x, clientY: y, detail: 1 }),
  );
}

const highlightsOf = () => [...(bridge?.overlay.querySelectorAll<HTMLElement>(".highlight") ?? [])];

describe("highlights", () => {
  beforeEach(() => {
    const restore = layOutText();
    const bounds = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockReturnValue(new DOMRect(0, 0, 200, 20));
    return () => {
      restore();
      bounds.mockRestore();
    };
  });

  it("removes paint and hit areas on collapse and restores them on reopening", async () => {
    start("<details open><summary>More</summary><p>Hello world</p></details>");
    fromViewer({ type: "init" });
    const details = document.querySelector("details") as HTMLElement;
    fromViewer({
      type: "highlights",
      selected: [],
      highlights: [{ id: "a", target: await textTarget("Hello") }],
    });
    expect(highlightsOf()).toHaveLength(1);
    details.removeAttribute("open");
    await settle(50);
    expect(highlightsOf()).toHaveLength(0);
    clickAt(10, 10);
    expect(sentOf("select")).toHaveLength(0);
    details.setAttribute("open", "");
    await settle(50);
    clickAt(10, 10);
    expect(sentOf("select").at(-1)?.ids).toEqual(["a"]);
  });

  it("clips a text node inside its immediate scrolling parent without sending new resolutions", async () => {
    start('<p style="overflow-y:auto">Hello world</p>');
    const p = document.querySelector("p") as HTMLElement;
    const bounds = vi.spyOn(p, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 150, 10));
    fromViewer({ type: "init" });
    fromViewer({
      type: "highlights",
      selected: [],
      highlights: [{ id: "a", target: await textTarget("Hello") }],
    });
    expect(highlightsOf()[0]?.style.height).toBe("10px");
    bounds.mockReturnValue(new DOMRect(0, 40, 150, 10));
    p.dispatchEvent(new Event("scroll"));
    await settle(50);
    expect(highlightsOf()).toHaveLength(0);
    expect(sentOf("resolved")).toHaveLength(1);
    bounds.mockRestore();
  });

  it("clips text across nested panels, even when a collapsed panel still has line rectangles", async () => {
    start('<div style="overflow-y:hidden"><p>Hello <span>world</span></p></div>');
    const section = document.querySelector("div") as HTMLElement;
    const rect = vi
      .spyOn(section, "getBoundingClientRect")
      .mockReturnValue(new DOMRect(0, 0, 100, 8));
    fromViewer({ type: "init" });
    fromViewer({
      type: "highlights",
      selected: [],
      highlights: [{ id: "a", target: await textTarget("Hello world") }],
    });
    expect(highlightsOf().map((h) => h.style.height)).toEqual(["8px", "8px"]);
    rect.mockReturnValue(new DOMRect(0, 0, 100, 0));
    section.className = "collapsed";
    await settle(50);
    expect(highlightsOf()).toHaveLength(0);
    rect.mockReturnValue(new DOMRect(0, 0, 100, 30));
    section.dispatchEvent(new Event("transitionend", { bubbles: true }));
    await settle(50);
    expect(highlightsOf()).toHaveLength(2);
    rect.mockRestore();
  });

  it("measures every highlight before drawing any, so a redraw lays the page out once", async () => {
    const count = 20;
    const lines = Array.from({ length: count }, (_, i) => `<p id="p${i}">Line ${i} of text</p>`);
    start(`<main>${lines.join("")}</main>`);
    fromViewer({ type: "init" });
    const highlights = await Promise.all(
      lines.map(async (_, i) => ({ id: `t${i}`, target: await textTarget(`Line ${i} of`) })),
    );
    // Each run of reads after a write is one layout of the page in a browser.
    const steps: ("read" | "write")[] = [];
    const layer = bridge?.overlay.firstElementChild as HTMLElement;
    const spies = [
      ...(["append", "replaceChildren"] as const).map((name) => {
        const write = layer[name].bind(layer);
        return vi.spyOn(layer, name).mockImplementation((...nodes) => {
          steps.push("write");
          write(...nodes);
        });
      }),
      vi.spyOn(Range.prototype, "getClientRects").mockImplementation(() => {
        steps.push("read");
        return [new DOMRect(0, 0, 50, 20)] as unknown as DOMRectList;
      }),
    ];
    const layouts = () => steps.filter((s, i) => s === "read" && steps[i - 1] !== "read").length;

    fromViewer({ type: "highlights", selected: [], highlights });
    expect(highlightsOf()).toHaveLength(count);
    expect(steps.filter((step) => step === "read")).toHaveLength(count);
    expect(layouts()).toBe(1);

    steps.length = 0;
    (document.querySelector("main") as HTMLElement).style.width = "300px";
    await settle(50);
    expect(steps.filter((step) => step === "read")).toHaveLength(count);
    expect(layouts()).toBe(1);
    // The old highlights go before measuring: they can hold open a scrollbar the page lost.
    expect(steps[0]).toBe("write");
    for (const spy of spies) spy.mockRestore();
  });

  /** Four threads (two by text, two by element) and how often the page is searched for them. */
  async function countedSearches(others: string[] = ["p.y", 'p[data-testid="y"]', 'p[name="y"]']) {
    start('<main id="m"><p id="a" class="x">First text</p><p id="b">Second text</p></main>');
    fromViewer({ type: "init" });
    const byId = (id: string, fingerprint: string, more: string[] = []): AnnotationTarget => ({
      schema: 1,
      path: "index.html",
      anchor: { kind: "element", selectors: [`#${id}`, ...more], tagName: "p", fingerprint },
    });
    const resolve = vi.spyOn(AnchorDocument.prototype, "resolve");
    fromViewer({
      type: "highlights",
      selected: [],
      highlights: [
        { id: "t1", target: await textTarget("First text") },
        { id: "t2", target: await textTarget("Second") },
        { id: "e1", target: byId("a", "First text") },
        { id: "e2", target: byId("b", "Second text", others) },
      ],
    });
    expect(resolve).toHaveBeenCalledTimes(4);
    resolve.mockClear();
    return resolve;
  }

  it("finds the threads once while only the layout changes", async () => {
    const resolve = await countedSearches();
    const main = document.querySelector("main") as HTMLElement;
    for (const width of ["300px", "200px", "100px"]) {
      main.style.width = width;
      await settle(50);
    }
    expect(resolve).not.toHaveBeenCalled();
    // Then once more when the layout rests, and never again on its own.
    await settle(REDRAW_SETTLE_MS * 3);
    expect(resolve).toHaveBeenCalledTimes(4);
    expect(sentOf("resolved")).toHaveLength(1);
    resolve.mockRestore();
  });

  /** A page whose changes are never reported, as if the bridge had missed them. */
  function missEveryChange() {
    class Silent {
      observe() {}
      disconnect() {}
      takeRecords() {
        return [];
      }
    }
    vi.stubGlobal("MutationObserver", Silent);
  }

  it.each<[string, () => void]>([
    ["other text", () => ((textOf("#a") as Text).data = "Wrong text here")],
    ["shorter text", () => ((textOf("#a") as Text).data = "F")],
    ["a removed element", () => document.querySelector("#a")?.remove()],
  ])(
    "never draws a kept place that now holds %s, even if the change was missed",
    async (_, change) => {
      missEveryChange();
      const resolve = await countedSearches();
      expect(new Set(bridge?.overlay.querySelectorAll(".highlight, .element")).size).toBe(4);
      change();
      document.dispatchEvent(new Event("transitionend"));
      await settle(50);
      expect(resolve).toHaveBeenCalledTimes(4);
      // The text is gone; "#a" still finds the element while it is there.
      const left = document.querySelector("#a") ? 3 : 2;
      expect(bridge?.overlay.querySelectorAll(".highlight, .element")).toHaveLength(left);
      resolve.mockRestore();
    },
  );

  it("finds a thread whose text appeared unnoticed once the layout rests", async () => {
    missEveryChange();
    start('<p id="a">Early</p><p id="b"></p>');
    fromViewer({ type: "init" });
    const late: AnnotationTarget = {
      schema: 1,
      path: "index.html",
      anchor: { kind: "element", selectors: ["#c"], tagName: "p", fingerprint: "Late" },
    };
    fromViewer({ type: "highlights", selected: [], highlights: [{ id: "t1", target: late }] });
    document.body.insertAdjacentHTML("beforeend", '<p id="c">Late</p>');
    document.dispatchEvent(new Event("transitionend"));
    await settle(50);
    expect(bridge?.overlay.querySelector(".element")).toBeNull();
    await settle(REDRAW_SETTLE_MS * 2);
    expect(bridge?.overlay.querySelector(".element")).not.toBeNull();
  });

  it("watches every attribute that resolution reads", () => {
    // The text index: whatever it asks an element for.
    document.body.innerHTML = "<main><p>One</p><input value='x'><img alt='y'></main>";
    const read = vi.spyOn(Element.prototype, "getAttribute");
    new AnchorDocument(document.body as unknown as AnchorElement);
    const asked = new Set(read.mock.calls.map(([name]) => name));
    read.mockRestore();
    expect(asked.size).toBeGreaterThan(0);
    // The selector grammar: whatever attribute it lets a selector name.
    const names =
      "abbr accept accesskey action align alt aria-controls aria-describedby aria-label aria-labelledby aria-level autocomplete charset checked cite cols colspan content contenteditable coords data data-component data-id data-key data-name data-role data-state data-testid data-value datetime dir disabled download draggable enctype for form headers height href hreflang item itemid itemprop itemref itemscope itemtype key kind label lang list loading media method name open part pattern placeholder rel role rows rowspan scope selected shape sizes slot span src srcset start style summary tabindex target title translate type usemap value width xml:lang";
    for (const name of [...names.split(" "), ...PLACE_ATTRIBUTES]) {
      if (isSafeSelector(`p[${name}="a"]`) || isSafeSelector(`p[${name}]`)) asked.add(name);
    }
    expect(asked).toContain("data-testid");
    expect([...asked].filter((name) => !PLACE_ATTRIBUTES.includes(name))).toEqual([]);
    expect(PLACE_ATTRIBUTES).toEqual(expect.arrayContaining(["id", "class"]));
  });

  it.each<[string, () => void]>([
    ["text", () => ((textOf("#a") as Text).data = "Other")],
    ["a removed element", () => document.querySelector("#a")?.remove()],
    [
      "a moved element",
      () => document.querySelector("main")?.append(textOf("#a").parentNode as Node),
    ],
    ["an id", () => document.querySelector("#a")?.setAttribute("id", "z")],
    ["a class", () => document.querySelector("#a")?.classList.add("y")],
    ["a test attribute", () => document.querySelector("#a")?.setAttribute("data-testid", "y")],
    ["a name", () => document.querySelector("#a")?.setAttribute("name", "y")],
    ["a hidden part", () => document.querySelector("#a")?.setAttribute("hidden", "")],
    [
      "an ignored part",
      () => document.querySelector("#a")?.setAttribute("data-portifact-ignore", ""),
    ],
    ["a class outside the body", () => document.documentElement.classList.toggle("theme")],
    ["the route", () => window.history.pushState(null, "", "/next")],
  ])("finds the threads again on the very next draw after a change to %s", async (_, change) => {
    const resolve = await countedSearches();
    change();
    (document.querySelector("main") as HTMLElement).style.width = "300px";
    // Well before the settled redraw: this draw must not use a place found before the change.
    await settle(50);
    expect(resolve).toHaveBeenCalledTimes(4);
    resolve.mockRestore();
    document.documentElement.removeAttribute("class");
  });

  it("keeps the places when an attribute no thread is found by changes", async () => {
    const resolve = await countedSearches([]);
    document.querySelector("#a")?.classList.add("y");
    document.querySelector("#a")?.setAttribute("name", "y");
    (document.querySelector("main") as HTMLElement).style.width = "300px";
    await settle(50);
    expect(resolve).not.toHaveBeenCalled();
    resolve.mockRestore();
  });

  it("knows every attribute a thread may be found by", () => {
    const element = (selector: string): AnnotationTarget => ({
      schema: 1,
      path: "index.html",
      anchor: { kind: "element", selectors: ["main > p", selector], tagName: "p", fingerprint: "" },
    });
    const by = (target: AnnotationTarget, name: string) => findsBy([{ id: "t", target }], name);
    const plain = element("p:nth-of-type(2)");
    for (const name of PLACE_ATTRIBUTES) {
      const selector = { id: "p#y", class: "p.y" }[name] ?? `p[${name}="y"]`;
      // What hides text matters to every thread; the rest only to a thread that names it.
      const hides = !isSafeSelector(selector);
      expect(by(plain, name), name).toBe(hides);
      if (!hides) expect(by(element(selector), name), name).toBe(true);
    }
    const text = {
      kind: "text" as const,
      quote: { exact: "a", prefix: "", suffix: "" },
      position: { start: 0, end: 1 },
    };
    const hinted: AnnotationTarget = {
      schema: 1,
      path: "index.html",
      anchor: { ...text, domHint: "#a" },
    };
    expect([by(hinted, "id"), by(hinted, "class")]).toEqual([true, false]);
    expect(by({ ...hinted, anchor: text }, "id")).toBe(false);
    expect(by({ ...hinted, anchor: { kind: "document" } }, "id")).toBe(false);
  });

  /** A page with a ticker that never stops beside a panel, and how many draws there were. */
  async function movingPage() {
    vi.useFakeTimers({
      toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "performance"],
    });
    start('<i id="ticker"></i><section id="panel"><p id="a">First text</p></section>');
    fromViewer({ type: "init" });
    const highlights = [{ id: "t1", target: await textTarget("First text") }];
    const layer = bridge?.overlay.firstElementChild as HTMLElement;
    const clear = vi.spyOn(layer, "replaceChildren");
    fromViewer({ type: "highlights", selected: [], highlights });
    const move = (selector: string) => {
      const { style } = document.querySelector(selector) as HTMLElement;
      style.marginLeft = `${Number.parseInt(style.marginLeft || "0", 10) + 1}px`;
    };
    // A redraw reads every highlight whether or not it then has to draw it.
    const rects = vi.spyOn(Range.prototype, "getClientRects");
    /** Redraws caused by one change, by the next frame. */
    const redrawsAfter = async (change: () => void) => {
      rects.mockClear();
      change();
      await settle(20);
      return Math.min(rects.mock.calls.length, 1);
    };
    return { move, redrawsAfter, rects, clear, highlights };
  }

  it("lets an element that keeps moving no highlight wait, and nothing else", async () => {
    const { move, redrawsAfter, rects, clear, highlights } = await movingPage();
    const ticker = document.querySelector("#ticker") as HTMLElement;
    for (let i = 0; i < QUIET_DRAWS; i++) expect(await redrawsAfter(() => move("#ticker"))).toBe(1);
    // Now known not to matter: many changes, one look at the end of the wait, and nothing drawn.
    clear.mockClear();
    for (let i = 0; i < 5; i++) expect(await redrawsAfter(() => move("#ticker"))).toBe(0);
    await settle(QUIET_WAIT_MS);
    expect(rects).toHaveBeenCalled();
    expect(clear).not.toHaveBeenCalled();
    // Anything else is drawn on the next frame, while the ticker goes on.
    const both = (other: () => void) => () => {
      move("#ticker");
      other();
    };
    const now: [string, () => void][] = [
      ["another element", () => move("#panel")],
      ["a hidden part", () => ticker.toggleAttribute("hidden")],
      ["the end of a transition", () => document.dispatchEvent(new Event("transitionend"))],
      ["a selection", () => fromViewer({ type: "highlights", selected: ["t1"], highlights })],
    ];
    for (const [name, other] of now) {
      expect(await redrawsAfter(both(other)), name).toBe(1);
      expect(await redrawsAfter(both(() => {})), `after ${name}`).toBe(0);
    }
  });

  it("starts over with an element that rested, even while another keeps moving", async () => {
    const { move, redrawsAfter } = await movingPage();
    const both = () => {
      move("#ticker");
      move("#panel");
    };
    for (let i = 0; i < QUIET_DRAWS; i++) await redrawsAfter(both);
    expect(await redrawsAfter(both)).toBe(0);
    for (let i = 0; i < (QUIET_WAIT_MS * 3) / 20; i++) await redrawsAfter(() => move("#ticker"));
    expect(await redrawsAfter(() => move("#ticker"))).toBe(0);
    expect(await redrawsAfter(both)).toBe(1);
  });

  it("follows on every frame an element that starts to move a highlight", async () => {
    const { move, redrawsAfter, rects } = await movingPage();
    let y = 0;
    rects.mockImplementation(() => [new DOMRect(0, y, 50, 20)] as unknown as DOMRectList);
    for (let i = 0; i < QUIET_DRAWS + 2; i++) await redrawsAfter(() => move("#panel"));
    y = 40;
    move("#panel");
    await settle(QUIET_WAIT_MS);
    expect(highlightsOf()[0]?.style.top).toBe("40px");
    for (let i = 0; i < QUIET_DRAWS * 2; i++) {
      y += 1;
      await redrawsAfter(() => move("#panel"));
      expect(highlightsOf()[0]?.style.top).toBe(`${y}px`);
    }
  });

  it("finds the threads once more on a page that never rests", async () => {
    const { move, redrawsAfter } = await movingPage();
    for (let i = 0; i < QUIET_DRAWS; i++) await redrawsAfter(() => move("#ticker"));
    const resolve = vi.spyOn(AnchorDocument.prototype, "resolve");
    for (let i = 0; i < (REDRAW_SETTLE_MS * 4) / 20; i++) await redrawsAfter(() => move("#ticker"));
    expect(resolve).toHaveBeenCalledTimes(1);
    resolve.mockRestore();
  });

  it("draws nothing once stopped, even with a change waiting", async () => {
    const { move, redrawsAfter, rects } = await movingPage();
    for (let i = 0; i < QUIET_DRAWS + 1; i++) await redrawsAfter(() => move("#ticker"));
    expect(rects).not.toHaveBeenCalled();
    bridge?.stop();
    await settle(QUIET_WAIT_MS * 4);
    expect(rects).not.toHaveBeenCalled();
  });

  it("highlights each thread from the viewer, without markers, and reports where each was found", async () => {
    start('<p id="intro">Hello brave new world</p><p>Second paragraph</p>');
    fromViewer({ type: "init" });
    const text = await textTarget("brave new");
    const element: AnnotationTarget = {
      schema: 1,
      path: "index.html",
      anchor: {
        kind: "element",
        selectors: ["#intro"],
        tagName: "p",
        fingerprint: "Hello brave new world",
      },
    };
    const lost: AnnotationTarget = {
      ...text,
      anchor: {
        kind: "text",
        quote: { exact: "not on this page", prefix: "", suffix: "" },
        position: { start: 0, end: 16 },
      },
    };
    const general: AnnotationTarget = {
      schema: 1,
      path: "index.html",
      anchor: { kind: "document" },
    };
    const elsewhere: AnnotationTarget = { ...text, path: "about.html" };
    fromViewer({
      type: "highlights",
      selected: ["t2"],
      highlights: [
        { id: "t1", target: text },
        { id: "t2", target: element },
        { id: "t3", target: lost },
        { id: "t4", target: general },
        { id: "t5", target: elsewhere },
      ],
    });
    expect(sentOf("resolved")[0]?.results).toEqual([
      { id: "t1", confidence: "exact" },
      { id: "t2", confidence: "exact" },
      { id: "t3", confidence: "orphaned", reason: "not_found" },
      { id: "t4", confidence: "exact" },
    ]);
    // Nothing in the page to tab to or click: the sidebar is the keyboard path.
    expect(bridge?.overlay.querySelectorAll("button, [tabindex]")).toHaveLength(0);
    expect(highlightsOf().length).toBeGreaterThan(0);
    expect(highlightsOf().every((h) => h.dataset.state === undefined)).toBe(true);
    const outline = bridge?.overlay.querySelector<HTMLElement>(".element");
    expect(outline?.dataset.state).toBe("primary");
  });

  it("layers overlapping threads and emphasizes the selected ones, the first one most", async () => {
    start("<p>Hello brave new world</p>");
    fromViewer({ type: "init" });
    const outer = await textTarget("brave new world");
    const inner = await textTarget("new");
    fromViewer({
      type: "highlights",
      selected: [],
      highlights: [
        { id: "outer", target: outer },
        { id: "inner", target: inner },
      ],
    });
    const [first, second] = highlightsOf();
    // One translucent box per thread: where they overlap, the page shows both layers.
    expect([first?.style.left, first?.style.width]).toEqual(["60px", "150px"]);
    expect([second?.style.left, second?.style.width]).toEqual(["120px", "30px"]);

    fromViewer({
      type: "highlights",
      selected: ["inner", "outer"],
      highlights: [
        { id: "outer", target: outer },
        { id: "inner", target: inner },
      ],
    });
    expect(highlightsOf().map((h) => h.dataset.state)).toEqual(["selected", "primary"]);
  });

  it("reports every thread under a click, innermost first, and only real clicks", async () => {
    start("<p>Hello brave new world</p>");
    fromViewer({ type: "init" });
    const outer = await textTarget("brave new world");
    const inner = await textTarget("new");
    const same = await textTarget("new");
    fromViewer({
      type: "highlights",
      selected: [],
      highlights: [
        { id: "outer", target: outer },
        { id: "inner", target: inner },
        { id: "later", target: same },
      ],
    });
    // On "new": three threads; the two equal ones newest first, then the wider one.
    clickAt(125, 10, document.querySelector("p") as Element);
    expect(sentOf("select").at(-1)?.ids).toEqual(["later", "inner", "outer"]);
    // On "brave": only the outer thread.
    clickAt(65, 10);
    expect(sentOf("select").at(-1)?.ids).toEqual(["outer"]);
    // Outside every highlight, with nothing selected: no message.
    const before = sentOf("select").length;
    clickAt(5, 10);
    expect(sentOf("select")).toHaveLength(before);
    // A keyboard activation is not a click on a place.
    document.body.dispatchEvent(
      new MouseEvent("click", { bubbles: true, clientX: 125, clientY: 10, detail: 0 }),
    );
    expect(sentOf("select")).toHaveLength(before);
    // Ending a text selection is not a click on a place either.
    select(textOf("p"), 0, textOf("p"), 5);
    clickAt(125, 10);
    expect(sentOf("select")).toHaveLength(before);
    window.getSelection()?.removeAllRanges();

    // With threads selected, a click outside them clears the selection.
    fromViewer({
      type: "highlights",
      selected: ["outer"],
      highlights: [{ id: "outer", target: outer }],
    });
    clickAt(5, 10);
    expect(sentOf("select").at(-1)?.ids).toEqual([]);
  });

  it("lets the page keep its clicks, and reports nothing while picking or before the handshake", async () => {
    start('<p>Hello brave <a href="#x">new</a> world</p>');
    const link = document.querySelector("a") as HTMLAnchorElement;
    const heard = vi.fn();
    link.addEventListener("click", (event) => heard(event.defaultPrevented));
    clickAt(5, 10, link);
    expect(sentOf("select")).toHaveLength(0);
    fromViewer({ type: "init" });
    fromViewer({
      type: "highlights",
      selected: [],
      highlights: [{ id: "t1", target: await textTarget("Hello") }],
    });
    clickAt(5, 10, link);
    expect(sentOf("select").at(-1)?.ids).toEqual(["t1"]);
    expect(heard).toHaveBeenLastCalledWith(false);
    fromViewer({ type: "pick", active: true, hint: "Pick" });
    const count = sentOf("select").length;
    clickAt(5, 10);
    await settle(0);
    expect(sentOf("select")).toHaveLength(count);
  });

  it("outlines the thread the reader points at in the sidebar, across redraws", async () => {
    start("<p>Hello brave new world</p>");
    fromViewer({ type: "init" });
    const highlights = [
      { id: "t1", target: await textTarget("brave") },
      { id: "t2", target: await textTarget("world") },
    ];
    fromViewer({ type: "highlights", selected: [], highlights });
    fromViewer({ type: "hover", id: "t2" });
    expect(highlightsOf().map((h) => h.dataset.hovered !== undefined)).toEqual([false, true]);
    fromViewer({ type: "highlights", selected: ["t1"], highlights });
    expect(highlightsOf().map((h) => h.dataset.hovered !== undefined)).toEqual([false, true]);
    fromViewer({ type: "hover", id: "t1" });
    expect(highlightsOf().map((h) => h.dataset.hovered !== undefined)).toEqual([true, false]);
    fromViewer({ type: "hover", id: null });
    expect(highlightsOf().some((h) => h.dataset.hovered !== undefined)).toBe(false);
  });

  it("scrolls to a thread's highlight the viewer asks for, and ignores unknown ones", async () => {
    start("<p>Hello brave new world</p>");
    fromViewer({ type: "init" });
    fromViewer({
      type: "highlights",
      selected: [],
      highlights: [{ id: "t1", target: await textTarget("brave") }],
    });
    const scrolled = vi.fn();
    const [first] = highlightsOf();
    if (first) first.scrollIntoView = scrolled;
    fromViewer({ type: "focus", id: "t1" });
    expect(scrolled).toHaveBeenCalledWith({ block: "center" });
    fromViewer({ type: "focus", id: "missing" });
    expect(scrolled).toHaveBeenCalledTimes(1);
  });

  it("orphans highlights recorded on another SPA route", async () => {
    window.history.replaceState(null, "", "/app#/settings");
    start("<p>Hello brave new world</p>");
    fromViewer({ type: "init" });
    expect(sentOf("location")[0]?.page).toEqual({ path: "index.html", route: "/app#/settings" });
    const text = { ...(await textTarget("brave")), route: "/app#/home" };
    fromViewer({ type: "highlights", selected: [], highlights: [{ id: "t1", target: text }] });
    expect(sentOf("resolved")[0]?.results).toEqual([
      { id: "t1", confidence: "orphaned", reason: "route_mismatch" },
    ]);
  });

  it("follows route changes and redraws after the page changes", async () => {
    start("<p>Hello brave new world</p>");
    fromViewer({ type: "init" });
    const text = await textTarget("brave");
    fromViewer({ type: "highlights", selected: [], highlights: [{ id: "t1", target: text }] });
    document.querySelector("p")?.replaceChildren("Something else entirely");
    await settle(REDRAW_SETTLE_MS);
    expect(sentOf("resolved").at(-1)?.results).toEqual([
      { id: "t1", confidence: "orphaned", reason: "not_found" },
    ]);

    window.history.pushState(null, "", "/next");
    await settle(ROUTE_POLL_MS + REDRAW_SETTLE_MS);
    expect(sentOf("location").at(-1)?.page).toEqual({ path: "index.html", route: "/next" });
  });

  it("records the route the page is on when the reader selects or picks, before the route poll", async () => {
    window.history.replaceState(null, "", "/shop");
    start('<p>Copper kettle</p><button id="add" type="button">Add</button>');
    fromViewer({ type: "init" });
    // A client-side router moves on, and the reader acts before the next route poll.
    window.history.replaceState(null, "", "/shop#/kettle");
    select(textOf("p"), 0, textOf("p"), 6);
    await settle(SELECTION_SETTLE_MS);
    expect(sentOf("selection")[0]?.target?.route).toBe("/shop#/kettle");
    expect(sentOf("location").at(-1)?.page).toEqual({
      path: "index.html",
      route: "/shop#/kettle",
    });

    window.history.replaceState(null, "", "/shop#/cart");
    fromViewer({ type: "pick", active: true, hint: "Pick" });
    document
      .querySelector("#add")
      ?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    await settle(0);
    expect(sentOf("element")[0]?.target.route).toBe("/shop#/cart");
  });

  it("resolves highlights against the route the page is on when they arrive", async () => {
    window.history.replaceState(null, "", "/shop#/home");
    start("<p>Hello brave new world</p>");
    fromViewer({ type: "init" });
    const text = { ...(await textTarget("brave")), route: "/shop#/about" };
    window.history.replaceState(null, "", "/shop#/about");
    fromViewer({ type: "highlights", selected: [], highlights: [{ id: "t1", target: text }] });
    expect(sentOf("resolved")[0]?.results).toEqual([{ id: "t1", confidence: "exact" }]);
  });
});

describe("lifecycle", () => {
  it("removes its overlay and stops listening when stopped", () => {
    start("<p>Hello</p>");
    const stopped = bridge;
    stopped?.stop();
    bridge = undefined;
    expect(document.querySelector("portifact-review")).toBeNull();
    fromViewer({ type: "init" });
    window.dispatchEvent(new Event("scroll"));
    expect(parent.sent).toHaveLength(1);
  });

  it("keeps the overlay out of the text that anchors see", () => {
    start("<p>Hello</p>");
    const host = document.querySelector("portifact-review");
    expect(host?.hasAttribute("data-portifact-ignore")).toBe(true);
    expect(host?.parentElement).toBe(document.documentElement);
  });
});

describe("routes", () => {
  it("accepts same-origin paths only", () => {
    expect(currentRoute({ pathname: "/a/b", hash: "#c" })).toBe("/a/b#c");
    expect(currentRoute({ pathname: "/a b", hash: "" })).toBeUndefined();
    expect(currentRoute({ pathname: `/${"a".repeat(3000)}`, hash: "" })).toBeUndefined();
  });
});

describe("protocol 3 (edit suggestions)", () => {
  const EPOCH = 7;
  const editMode = (active: boolean, kind: "text" | "style" = "text", epoch = EPOCH) =>
    fromViewer(
      { type: "edit-mode", epoch, active, kind, hint: "Select the text to change" },
      NONCE,
      REVIEW_PROTOCOL_EDIT,
    );

  it("speaks the version the viewer's init used, and ignores the other one after it", async () => {
    start("<p>Hello world</p>", "index.html", true);
    fromViewer({ type: "init" }, NONCE, REVIEW_PROTOCOL_EDIT);
    fromViewer({ type: "ping" });
    fromViewer({ type: "ping" }, NONCE, REVIEW_PROTOCOL_EDIT);
    expect(sentOf("location").map((m) => m.v)).toEqual([REVIEW_PROTOCOL_EDIT]);
    expect(sentOf("pong").map((m) => m.v)).toEqual([REVIEW_PROTOCOL_EDIT]);
  });

  it("keeps speaking version 2 to a viewer that started with it, and ignores edit mode", async () => {
    start("<p>Hello world</p>", "index.html", true);
    fromViewer({ type: "init" });
    editMode(true);
    select(textOf("p"), 0, textOf("p"), 5);
    await settle(SELECTION_SETTLE_MS);
    const [selection] = sentOf("selection");
    expect(selection?.v).toBe(REVIEW_PROTOCOL);
    expect(selection).not.toHaveProperty("epoch");
    expect(bridge?.overlay.querySelector('[role="status"]')).toBeNull();
  });

  it("echoes the edit epoch on selections while edit mode is on, and not after", async () => {
    start("<p>Hello world</p>", "index.html", true);
    fromViewer({ type: "init" }, NONCE, REVIEW_PROTOCOL_EDIT);
    select(textOf("p"), 0, textOf("p"), 5);
    await settle(SELECTION_SETTLE_MS);
    editMode(true);
    expect(bridge?.overlay.querySelector('[role="status"]')?.textContent).toBe(
      "Select the text to change",
    );
    select(textOf("p"), 6, textOf("p"), 11);
    await settle(SELECTION_SETTLE_MS);
    editMode(false);
    expect(bridge?.overlay.querySelector('[role="status"]')).toBeNull();
    select(textOf("p"), 0, textOf("p"), 11);
    await settle(SELECTION_SETTLE_MS);
    expect(sentOf("selection").map((m) => ("epoch" in m ? m.epoch : null))).toEqual([
      null,
      EPOCH,
      null,
    ]);
  });

  it("picks an element for a style edit and echoes the epoch on it", async () => {
    start('<main><button id="buy" type="button">Buy now</button></main>', "index.html", true);
    fromViewer({ type: "init" }, NONCE, REVIEW_PROTOCOL_EDIT);
    editMode(true, "style");
    document
      .querySelector("#buy")
      ?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    await settle(0);
    const [element] = sentOf("element");
    expect(element).toMatchObject({ v: REVIEW_PROTOCOL_EDIT, epoch: EPOCH });
  });
});

describe("edit epochs (pf268)", () => {
  const mode = (epoch: number, active = true) =>
    fromViewer(
      { type: "edit-mode", epoch, active, kind: "text", hint: "Select text" },
      NONCE,
      REVIEW_PROTOCOL_EDIT,
    );

  it("does not relabel an in-flight old selection with the new epoch", async () => {
    start("<p>Hello world</p>", "index.html", true);
    fromViewer({ type: "init" }, NONCE, REVIEW_PROTOCOL_EDIT);
    mode(1);
    const original = digestSpy.getMockImplementation();
    if (!original) throw new Error("missing digest implementation");
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    digestSpy.mockImplementationOnce(async (...args) => {
      await held;
      return original(...args);
    });
    select(textOf("p"), 0, textOf("p"), 5);
    await vi.advanceTimersByTimeAsync(SELECTION_SETTLE_MS);
    // Leave that choosing period, then make a different selection in the new one.
    fromViewer({ type: "clear-selection" }, NONCE, REVIEW_PROTOCOL_EDIT);
    mode(1, false);
    mode(2);
    select(textOf("p"), 6, textOf("p"), 11);
    await settle(SELECTION_SETTLE_MS);
    release();
    await settle(0);
    const current = sentOf("selection").filter((m) => "epoch" in m && m.epoch === 2);
    expect(
      current.map((m) => (m.target?.anchor.kind === "text" ? m.target.anchor.quote.exact : null)),
    ).toEqual(["world"]);
  });

  it("labels a cleared selection with its epoch so the viewer can withdraw it", async () => {
    start("<p>Hello world</p>", "index.html", true);
    fromViewer({ type: "init" }, NONCE, REVIEW_PROTOCOL_EDIT);
    mode(1);
    select(textOf("p"), 0, textOf("p"), 5);
    await settle(SELECTION_SETTLE_MS);
    window.getSelection()?.removeAllRanges();
    document.dispatchEvent(new Event("selectionchange"));
    await settle(SELECTION_SETTLE_MS);
    expect(sentOf("selection").at(-1)).toMatchObject({ target: null, epoch: 1 });
  });
});

describe("image regions (decision 0028)", () => {
  const MOCK =
    '<main><img id="mock" src="images/mock.png" alt="Mockup"><p id="note">Note</p></main>';
  const imageTarget: AnnotationTarget = {
    schema: 1,
    path: "index.html",
    anchor: { kind: "element", selectors: ["#mock"], tagName: "img", fingerprint: "" },
  };
  const region = { x: 0.25, y: 0.5, width: 0.5, height: 0.25, path: "images/mock.png" };

  /** Lays the image out at 100,200 with a 400 by 200 box. */
  function layOutImage() {
    const image = document.querySelector("#mock") as HTMLElement;
    return vi
      .spyOn(image, "getBoundingClientRect")
      .mockReturnValue(new DOMRect(100, 200, 400, 200));
  }

  async function pick(element: Element) {
    fromViewer({ type: "pick", active: true, hint: "Click an element" });
    element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    await settle(0);
    return sentOf("element").at(-1);
  }

  const regionsOf = () => [...(bridge?.overlay.querySelectorAll<HTMLElement>(".region") ?? [])];

  it("reports which file a picked image shows while switched on", async () => {
    start(MOCK, "index.html", false, true);
    fromViewer({ type: "init" });
    const picked = await pick(document.querySelector("#mock") as Element);
    expect(picked?.image).toEqual({ path: "images/mock.png" });
    expect(picked?.target.anchor).toMatchObject({ kind: "element", tagName: "img" });
    // Any other element carries no image.
    expect((await pick(document.querySelector("#note") as Element))?.image).toBeUndefined();
  });

  it("reports a picked image exactly as before while switched off", async () => {
    start(MOCK);
    fromViewer({ type: "init" });
    const picked = await pick(document.querySelector("#mock") as Element);
    expect(picked).toBeDefined();
    expect(picked && "image" in picked).toBe(false);
  });

  it("offers no region for an image from another origin or a data URL", async () => {
    start(
      '<img id="far" src="https://elsewhere.example/a.png" alt=""><img id="inline" src="data:image/png;base64,AAAA" alt="">',
      "index.html",
      false,
      true,
    );
    fromViewer({ type: "init" });
    expect((await pick(document.querySelector("#far") as Element))?.image).toBeUndefined();
    expect((await pick(document.querySelector("#inline") as Element))?.image).toBeUndefined();
  });

  it("draws a region over its part of the image, and reports it found", async () => {
    start(MOCK);
    const restore = layOutImage();
    fromViewer({ type: "init" });
    fromViewer({
      type: "highlights",
      selected: ["r1"],
      highlights: [{ id: "r1", target: imageTarget, region }],
    });
    expect(sentOf("resolved").at(-1)?.results).toEqual([{ id: "r1", confidence: "exact" }]);
    const [box] = regionsOf();
    expect(box?.style.left).toBe("200px");
    expect(box?.style.top).toBe("300px");
    expect(box?.style.width).toBe("200px");
    expect(box?.style.height).toBe("50px");
    expect(box?.dataset.state).toBe("primary");
    // Drawn as a region, not as the outline of the whole element.
    expect(bridge?.overlay.querySelector(".element")).toBeNull();
    restore.mockRestore();
  });

  it("selects a region thread on a click inside it, and not elsewhere on the image", async () => {
    start(MOCK);
    const restore = layOutImage();
    fromViewer({ type: "init" });
    fromViewer({
      type: "highlights",
      selected: [],
      highlights: [{ id: "r1", target: imageTarget, region }],
    });
    clickAt(150, 220);
    expect(sentOf("select")).toHaveLength(0);
    clickAt(250, 320);
    expect(sentOf("select").at(-1)?.ids).toEqual(["r1"]);
    restore.mockRestore();
  });

  it("orphans a region whose element shows another file or is not an image", async () => {
    start('<main><img id="mock" src="images/other.png" alt=""><p id="note">Note</p></main>');
    fromViewer({ type: "init" });
    const onNote: AnnotationTarget = {
      ...imageTarget,
      anchor: { kind: "element", selectors: ["#note"], tagName: "p", fingerprint: "Note" },
    };
    fromViewer({
      type: "highlights",
      selected: [],
      highlights: [
        { id: "r1", target: imageTarget, region },
        { id: "r2", target: onNote, region },
        { id: "e1", target: imageTarget },
      ],
    });
    expect(sentOf("resolved").at(-1)?.results).toEqual([
      { id: "r1", confidence: "orphaned", reason: "image_changed" },
      { id: "r2", confidence: "orphaned", reason: "image_changed" },
      { id: "e1", confidence: "exact" },
    ]);
    expect(regionsOf()).toHaveLength(0);
  });

  it("drops a whole highlights message whose region leaves the image", async () => {
    start(MOCK);
    fromViewer({ type: "init" });
    fromViewer({
      type: "highlights",
      selected: [],
      highlights: [{ id: "r1", target: imageTarget, region: { ...region, x: 0.75 } }],
    });
    expect(sentOf("resolved")).toHaveLength(0);
  });
});
