// The review bridge: runs inside the artifact (review mode only) and talks to the trusted viewer
// in the parent window. It turns the reader's text selection or picked element into an
// annotation target with `packages/anchors`, highlights the threads the viewer sends (layered,
// so text several threads cover is darker) and reports which threads cover the point the reader
// clicks. It never posts a comment: the viewer offers one and the reader writes and confirms it
// there. It holds no credential and never receives thread bodies, emails or tokens. It reads no
// form values, cookies or storage.
import {
  AnchorDocument,
  type AnchorElement,
  type AnchorNode,
  contentHash,
  type DomRange,
  elementText,
  IGNORE_ATTRIBUTE,
  imagePath,
  regionBox,
  SKIP_ATTRIBUTES,
  type TargetResolution,
} from "@portifact/anchors";
import {
  ANCHOR_LIMITS,
  ANCHOR_SCHEMA_VERSION,
  type Anchor,
  AnnotationTarget,
  STABLE_SELECTOR_ATTRIBUTES,
} from "@portifact/contracts";
import { bridgeEnvelope, readViewerMessage } from "./channel.ts";
import { frameRect } from "./geometry.ts";
import {
  type Box,
  createOverlay,
  type DrawnHighlight,
  type HighlightState,
  type HitArea,
  threadsAt,
} from "./overlay.ts";
import {
  BRIDGE_CAPABILITIES,
  type BridgeBody,
  BridgePage,
  type EditKind,
  type Highlight,
  type HighlightResolution,
  REVIEW_CHANNEL,
  REVIEW_PROTOCOL,
  REVIEW_PROTOCOL_EDIT,
  type RefusalReason,
  type ReviewProtocol,
} from "./protocol.ts";

export interface BridgeConfig {
  /** Exact origin of the viewer, the only one messages are sent to and accepted from. */
  appOrigin: string;
  /** The file of the version this page is, as served (for example `index.html`). */
  path: string;
  /** Renderer of a Portifact document page, for example `portifact-render@1`. */
  renderer?: string | undefined;
  /** Tag of the review session this page was served in, echoed in `ready`. */
  sessionTag: string;
  /**
   * Whether edit suggestions are switched on (the content Worker's `SUGGESTIONS_ENABLED`). Off,
   * the bridge announces and speaks only protocol 2, exactly as before protocol 3 existed.
   */
  edit?: boolean | undefined;
  /**
   * Whether image regions are switched on (the content Worker's `IMAGE_REGIONS_ENABLED`, decision
   * 0028). Off, a picked image is reported exactly as before.
   */
  imageRegions?: boolean | undefined;
}

export interface BridgeTarget {
  postMessage(message: unknown, targetOrigin: string): void;
}

export interface Bridge {
  /** The overlay's closed shadow root, for tests; page scripts cannot reach this handle. */
  readonly overlay: ShadowRoot;
  stop(): void;
}

/** How long the bridge waits for a selection to settle before reporting it. */
export const SELECTION_SETTLE_MS = 250;
/** How often the bridge checks the SPA route. */
export const ROUTE_POLL_MS = 500;
/** How long after the page changes the bridge redraws highlights. */
export const REDRAW_SETTLE_MS = 300;
/** How often, at most, the bridge reports that the offered selection moved. */
export const RECT_THROTTLE_MS = 50;
/** After how many draws in a row that moved no highlight an element's next changes may wait. */
export const QUIET_DRAWS = 10;
/** How long such a change waits at most, counted from the last draw. */
export const QUIET_WAIT_MS = 250;
/** Every attribute that can change where a target is found: a selector names it or it hides text. */
export const PLACE_ATTRIBUTES = ["id", "class", ...STABLE_SELECTOR_ATTRIBUTES, ...SKIP_ATTRIBUTES];

/** The page's SPA route, when it is a route the contracts accept. */
export function currentRoute(location: Pick<Location, "pathname" | "hash">): string | undefined {
  const page = BridgePage.safeParse({ path: "x", route: `${location.pathname}${location.hash}` });
  return page.success ? page.data.route : undefined;
}

/**
 * Starts the bridge in `window`, talking to `parent` (the viewer's window). Returns a handle to
 * stop it, which removes everything it added.
 */
export type BridgeWindow = Window & typeof globalThis;

export function startBridge(
  window: BridgeWindow,
  parent: BridgeTarget,
  config: BridgeConfig,
): Bridge {
  const { document } = window;
  let nonce: string | null = null;
  /** The protocol version the viewer's `init` used; every message after it uses the same. */
  let version: ReviewProtocol = REVIEW_PROTOCOL;
  /** Edit mode (protocol 3): the epoch to echo and what the person chooses, while it is on. */
  let editing: { epoch: number; kind: EditKind } | null = null;
  /**
   * Counts selection and pick work: clearing the selection, a change of edit mode and stopping
   * start a new generation, so work begun before one is dropped when it finishes.
   */
  let generation = 0;
  let highlights: Highlight[] = [];
  let selected: string[] = [];
  /** What is drawn now, for hit-testing clicks. */
  let areas: HitArea[] = [];
  let picking: { hint: string } | null = null;
  let snapshot: AnchorDocument | null = null;
  /** Where each highlight was found and what it read there, until the page's content changes. */
  const found = new Map<Highlight, { resolution: TargetResolution; read: string | null }>();
  let recheckTimer: ReturnType<typeof setTimeout> | undefined;
  let route = currentRoute(window.location);
  let selectionTimer: ReturnType<typeof setTimeout> | undefined;
  let redrawTimer: ReturnType<typeof setTimeout> | undefined;
  let reportedSelection = false;
  /** What the viewer was last told the reader offers to comment on, to follow it as it moves. */
  let offered: Range | Element | null = null;
  let rectTimer: ReturnType<typeof setTimeout> | undefined;
  /** The first box of each drawn highlight, to scroll to. */
  const drawn = new Map<string, HTMLElement>();

  const page = () => ({ path: config.path, ...(route === undefined ? {} : { route }) });
  const send = (body: BridgeBody) => {
    if (nonce !== null) parent.postMessage(bridgeEnvelope(nonce, body, version), config.appOrigin);
  };
  /**
   * The edit epoch of now, echoed only on a protocol 3 handshake. Work that awaits captures it
   * before it starts, so its result never carries a later period's epoch.
   */
  const epoch = (): { epoch?: number } =>
    version === REVIEW_PROTOCOL_EDIT && editing !== null ? { epoch: editing.epoch } : {};

  const overlay = createOverlay(document);

  /** The text model of the page now; rebuilt after the page changes. */
  const anchors = (): AnchorDocument => {
    if (!snapshot) {
      snapshot = new AnchorDocument(document.body as unknown as AnchorElement);
      found.clear();
    }
    return snapshot;
  };

  /**
   * Catches up with a route change the poll has not seen yet: a client-side router can move
   * between polls, and a target or highlight must use the route the page is on now. Returns whether
   * the route changed.
   */
  const syncRoute = (): boolean => {
    const next = currentRoute(window.location);
    if (next === route) return false;
    route = next;
    found.clear();
    send({ type: "location", page: page() });
    return true;
  };

  const targetFor = async (doc: AnchorDocument, anchor: Anchor) => {
    syncRoute();
    const parsed = AnnotationTarget.safeParse({
      schema: ANCHOR_SCHEMA_VERSION,
      ...page(),
      contentHash: await contentHash(doc.text.value),
      ...(config.renderer ? { renderer: config.renderer } : {}),
      anchor,
    });
    return parsed.success ? parsed.data : null;
  };

  const refuse = (reason: RefusalReason) => send({ type: "refused", reason });

  // Selection

  const reportSelection = async () => {
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0 || selection.isCollapsed) {
      if (reportedSelection) send({ type: "selection", target: null, ...epoch() });
      reportedSelection = false;
      if (!(offered instanceof window.Element)) offered = null;
      return;
    }
    const range = selection.getRangeAt(0);
    if (overlay.host.contains(range.commonAncestorContainer)) return;
    const doc = anchors();
    const created = doc.createTextAnchor(domRange(range));
    if (!created.ok) {
      if (created.reason !== "empty_selection") refuse(created.reason);
      return;
    }
    const asked = { generation, epoch: epoch() };
    const target = await targetFor(doc, created.value);
    // The selection was cleared, or edit mode changed, while its target was being made.
    if (asked.generation !== generation) return;
    if (!target) return refuse("too_large");
    reportedSelection = true;
    offered = range.cloneRange();
    const rect = frameRect(range.getBoundingClientRect());
    send({ type: "selection", target, ...(rect ? { rect } : {}), ...asked.epoch });
  };

  // Where the offered selection or element is drawn, so the viewer's "Comment" control follows
  // it while the page scrolls or resizes.

  const reportRect = () => {
    rectTimer = undefined;
    if (nonce === null || !offered) return;
    const connected =
      offered instanceof window.Element
        ? offered.isConnected
        : offered.startContainer.isConnected && offered.endContainer.isConnected;
    send({
      type: "selection-rect",
      rect: connected ? frameRect(offered.getBoundingClientRect()) : null,
    });
  };

  const onMove = () => {
    if (!offered || rectTimer !== undefined) return;
    rectTimer = setTimeout(reportRect, RECT_THROTTLE_MS);
  };

  const onSelectionChange = () => {
    if (nonce === null || picking) return;
    clearTimeout(selectionTimer);
    selectionTimer = setTimeout(() => void reportSelection(), SELECTION_SETTLE_MS);
  };

  // Element mode

  const pickable = (node: EventTarget | null): Element | null => {
    if (!node || !(node instanceof window.Element)) return null;
    if (node === overlay.host || node.closest(`[${IGNORE_ATTRIBUTE}]`)) return null;
    if (node === document.documentElement || node === document.body) return null;
    return node;
  };

  const endPick = () => {
    picking = null;
    overlay.pick(null, null);
  };

  const pickElement = async (element: Element) => {
    const doc = anchors();
    const box = pageBox(window, element.getBoundingClientRect());
    const created = doc.createElementAnchor(element as unknown as AnchorElement, {
      x: box.x,
      y: box.y,
      width: box.width,
      height: box.height,
    });
    endPick();
    const asked = { generation, epoch: epoch() };
    // The element (or the refusal) goes first: the viewer accepts an element only while it
    // waits for a pick, and `pick-ended` ends that wait.
    if (!created.ok) refuse(created.reason);
    else {
      const target = await targetFor(doc, created.value);
      if (asked.generation !== generation) return;
      if (target) {
        offered = element;
        const rect = frameRect(element.getBoundingClientRect());
        const image = config.imageRegions ? pickedImage(element) : null;
        send({
          type: "element",
          target,
          ...(rect ? { rect } : {}),
          ...(image ? { image } : {}),
          ...asked.epoch,
        });
      } else refuse("too_large");
    }
    send({ type: "pick-ended" });
  };

  // Shift lets a reviewer target the container of a nested label or icon.
  const pickTarget = (node: EventTarget | null, parent: boolean) => {
    const element = pickable(node);
    return parent && element ? (pickable(element.parentElement) ?? element) : element;
  };
  const showPick = (element: Element | null) => {
    if (!picking) return;
    const tag = element?.localName.slice(0, 40);
    overlay.pick(
      element ? pageBox(window, element.getBoundingClientRect()) : null,
      tag ? `<${tag}> · ${picking.hint}` : picking.hint,
    );
  };
  const onPointerMove = (event: Event) => {
    if (!picking) return;
    showPick(pickTarget(event.target, event instanceof window.MouseEvent && event.shiftKey));
  };

  const onClick = (event: Event) => {
    if (!picking) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const element = pickTarget(event.target, event instanceof window.MouseEvent && event.shiftKey);
    if (element) void pickElement(element);
  };

  // Clicks on highlighted text: the page keeps them (links still work), and the bridge, listening
  // before the page's handlers can stop them, reports which
  // threads cover the point. Keyboard activations (`detail` 0) and the end of a text selection
  // are not clicks on a place.
  const onPageClick = (event: Event) => {
    if (nonce === null || picking || !(event instanceof window.MouseEvent)) return;
    if (event.detail === 0) return;
    const selection = window.getSelection();
    if (selection && !selection.isCollapsed) return;
    const point = { x: event.clientX + window.scrollX, y: event.clientY + window.scrollY };
    const ids = threadsAt(point, areas);
    // A click outside every highlight clears a selection, and is otherwise not worth a message.
    if (ids.length > 0 || selected.length > 0) send({ type: "select", ids });
  };

  const onFocus = (event: FocusEvent) => {
    if (picking) showPick(pickable(event.target));
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (!picking) return;
    if (event.key === "Escape") {
      event.preventDefault();
      endPick();
      send({ type: "pick-ended" });
      return;
    }
    if (event.key === "Enter") {
      const element = pickTarget(document.activeElement, event.shiftKey);
      if (!element) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      void pickElement(element);
    }
  };

  // Image regions (decision 0028)

  /** The file of the version an element shows, when it is an `img` on the artifact's origin. */
  const shownPath = (element: Element): string | null => {
    if (!(element instanceof window.HTMLImageElement)) return null;
    const source = element.currentSrc || element.src;
    return source ? imagePath(source, window.location.origin) : null;
  };

  const pickedImage = (element: Element): { path: string } | null => {
    const path = shownPath(element);
    return path === null ? null : { path };
  };

  // Highlights

  const stateOf = (id: string): HighlightState => {
    if (selected[0] === id) return "primary";
    return selected.includes(id) ? "selected" : null;
  };

  const find = (highlight: Highlight): TargetResolution => {
    const { target } = highlight;
    const resolution = anchors().resolve(target, route === undefined ? {} : { route });
    found.set(highlight, { resolution, read: readAt(window, target.anchor, resolution) });
    return resolution;
  };

  // Once the layout rests, every kept place is found again, so none outlives a change the bridge
  // missed. One thread per task: a page that moves again draws first and starts this over.
  const recheck = (left: Highlight[]) => {
    const highlight = left.pop();
    if (!highlight) return draw(true, true);
    find(highlight);
    recheckTimer = setTimeout(recheck, 0, left);
  };

  // A page may never stop moving (a carousel, a ticker). An element that keeps changing without
  // moving any highlight waits a little for its next draw; anything else is drawn on the next frame.
  /** The elements changed since the last draw. */
  const changed = new Set<Node>();
  /** For each, how many draws in a row moved no highlight, and when the last one was. */
  const quiet = new WeakMap<Node, { draws: number; at: number }>();
  let shape = "";
  let held = false;
  let waiting: ReturnType<typeof setTimeout> | undefined;
  /** An element that rested starts over: its next change may be of another kind. */
  const quietDraws = (node: Node): number => {
    const last = quiet.get(node);
    return last && performance.now() - last.at <= QUIET_WAIT_MS * 2 ? last.draws : 0;
  };
  const settleQuiet = (drawnNow: string, layoutOnly: boolean) => {
    const at = performance.now();
    // A new selection or thread list draws other boxes though nothing moved: it counts for nobody.
    for (const node of layoutOnly ? changed : [])
      quiet.set(node, { draws: drawnNow === shape ? quietDraws(node) + 1 : 0, at });
    changed.clear();
    shape = drawnNow;
    held = false;
    clearTimeout(waiting);
    waiting = setTimeout(() => {
      waiting = undefined;
      if (held) layout();
    }, QUIET_WAIT_MS);
  };

  /** Where every highlight is now; it only reads the page. */
  const measure = () => {
    // A kept place that no longer reads the same is never drawn, whatever changed it.
    for (const [{ target }, { resolution, read }] of found)
      if (readAt(window, target.anchor, resolution) !== read) {
        snapshot = null;
        break;
      }
    anchors();
    const kept = [...found.keys()];
    const next: DrawnHighlight[] = [];
    const results: HighlightResolution[] = [];
    const clips = new Set<Element>();
    const visible = visibleBoxes(window, clips);
    for (const highlight of highlights) {
      if (highlight.target.path !== config.path) continue;
      const resolution = found.get(highlight)?.resolution ?? find(highlight);
      if (resolution.confidence === "orphaned") {
        results.push({ id: highlight.id, confidence: "orphaned", reason: resolution.reason });
        continue;
      }
      const region = highlight.region;
      if (region && resolution.kind === "element") {
        // The region belongs to one image: an element that shows another file, or none, is not it.
        const element = resolution.element as unknown as Element;
        if (shownPath(element) !== region.path) {
          results.push({ id: highlight.id, confidence: "orphaned", reason: "image_changed" });
          continue;
        }
      }
      results.push({ id: highlight.id, confidence: resolution.confidence });
      if (resolution.kind === "document") continue;
      const kind = region && resolution.kind === "element" ? "region" : resolution.kind;
      const boxes =
        resolution.kind === "text"
          ? rangeBoxes(window, resolution.range, visible)
          : visible(resolution.element as unknown as Element, [
              elementBox(window, resolution.element as unknown as Element, region),
            ]);
      if (!boxes.length) continue;
      next.push({ id: highlight.id, kind, boxes, state: stateOf(highlight.id) });
    }
    return { next, results, clips, kept };
  };

  const draw = (layoutOnly = false, rechecked = false) => {
    syncRoute();
    // After changes that moved nothing last time, look before drawing: when every box is where it
    // is drawn already, the overlay stays as it is.
    const calm = layoutOnly && changed.size > 0 && [...changed].every(quietDraws);
    let measured = calm ? measure() : null;
    const same = measured !== null && JSON.stringify(measured.next) === shape;
    if (!measured || !same) {
      // One write, then every measurement, then every other write: a write between two
      // measurements makes the browser lay the whole page out again for each highlight. The old
      // highlights go first because they can hold open a scrollbar the page no longer needs.
      overlay.clearHighlights();
      drawn.clear();
      areas = [];
      measured = measure();
      for (const highlight of measured.next) {
        const first = overlay.highlight(highlight);
        if (first) drawn.set(highlight.id, first);
      }
      areas = measured.next;
    }
    const { next, results, clips, kept } = measured;
    settleQuiet(JSON.stringify(next), layoutOnly);
    for (const el of watched) if (!clips.has(el)) resize.unobserve(el);
    for (const el of clips) if (!watched.has(el)) resize.observe(el);
    watched = clips;
    // On a page that never rests, the check comes once no highlight has moved for a while.
    if (same) return;
    clearTimeout(recheckTimer);
    if (kept.length && !rechecked) recheckTimer = setTimeout(recheck, REDRAW_SETTLE_MS, kept);
    if (!layoutOnly) send({ type: "resolved", results });
  };

  const scheduleRedraw = () => {
    snapshot = null;
    clearTimeout(redrawTimer);
    redrawTimer = setTimeout(() => {
      if (nonce !== null && highlights.length > 0) draw();
    }, REDRAW_SETTLE_MS);
  };

  // Nothing in the overlay takes focus: the sidebar's "Show in the artifact" is the keyboard path,
  // and it only scrolls the page to the highlight.
  const focus = (id: string) => {
    drawn.get(id)?.scrollIntoView({ block: "center" });
  };

  // Messages from the viewer

  const onMessage = (event: MessageEvent) => {
    const message = readViewerMessage(event, {
      origin: config.appOrigin,
      source: parent,
      nonce,
    });
    if (!message) return;
    // Switched off, protocol 3 does not exist for this bridge.
    if (message.v === REVIEW_PROTOCOL_EDIT && !config.edit) return;
    // After the handshake only messages of its version count.
    if (message.type !== "init" && message.v !== version) return;
    switch (message.type) {
      case "init":
        nonce = message.nonce;
        version = message.v;
        send({ type: "location", page: page() });
        return;
      case "highlights":
        highlights = message.highlights;
        found.clear();
        selected = message.selected;
        draw();
        return;
      case "hover":
        overlay.hover(message.id);
        return;
      case "pick":
        if (message.active) {
          picking = { hint: message.hint };
          overlay.pick(null, message.hint);
        } else {
          endPick();
        }
        return;
      case "focus":
        focus(message.id);
        return;
      case "clear-selection":
        generation += 1;
        window.getSelection()?.removeAllRanges();
        reportedSelection = false;
        offered = null;
        return;
      case "ping":
        send({ type: "pong" });
        return;
      case "edit-mode":
        setEditMode(message.active ? message : null);
        return;
    }
  };

  // Edit mode (decision 0027): the bridge only shows the hint and echoes the epoch on what it
  // reports; choosing an element for style or structure is element mode. It never receives what
  // the person types.
  const setEditMode = (next: { epoch: number; kind: EditKind; hint: string } | null) => {
    generation += 1;
    editing = next ? { epoch: next.epoch, kind: next.kind } : null;
    if (next && next.kind !== "text") {
      picking = { hint: next.hint };
      overlay.pick(null, next.hint);
    } else if (next) {
      picking = null;
      overlay.pick(null, next.hint);
    } else {
      endPick();
    }
  };

  // A disclosure can change geometry without changing any text. Reuse the anchor index
  // for layout-only changes and coalesce nested scroll and resize events before paint.
  let frame: number | undefined;
  let watched = new Set<Element>();
  const layout = () => {
    if (frame !== undefined || !highlights.length) return;
    frame = window.requestAnimationFrame(() => {
      frame = undefined;
      if (highlights.length) draw(true);
    });
  };
  const resize = new window.ResizeObserver(layout);
  const onScroll = (event: Event) => {
    if (event.target instanceof window.Element && watched.has(event.target)) layout();
  };
  const observer = new window.MutationObserver((records) => {
    const content = records.some(
      (r) => r.type !== "attributes" || SKIP_ATTRIBUTES.includes(r.attributeName ?? ""),
    );
    if (content) scheduleRedraw();
    const moved = records.filter((r) => r.type === "attributes").map((r) => r.target);
    if (!moved.length || !highlights.length) return;
    for (const node of moved) changed.add(node);
    const still = !content && moved.every((node) => quietDraws(node) >= QUIET_DRAWS);
    if (still && waiting !== undefined) held = true;
    else layout();
  });
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
    attributeFilter: [
      "open",
      ...SKIP_ATTRIBUTES,
      "class",
      "style",
      "aria-expanded",
      "aria-hidden",
      "data-state",
    ],
  });
  // Records arrive before the next frame's draw, so no draw uses a place found before a change.
  const contentObserver = new window.MutationObserver((records) => {
    if (records.some((r) => r.type !== "attributes" || findsBy(highlights, r.attributeName ?? "")))
      found.clear();
  });
  contentObserver.observe(document, {
    childList: true,
    subtree: true,
    characterData: true,
    attributeFilter: PLACE_ATTRIBUTES,
  });
  document.addEventListener("transitionend", layout, true);
  document.addEventListener("animationend", layout, true);
  document.addEventListener("scroll", onScroll, true);
  const routeTimer = setInterval(() => {
    if (syncRoute()) scheduleRedraw();
  }, ROUTE_POLL_MS);

  window.addEventListener("message", onMessage);
  document.addEventListener("selectionchange", onSelectionChange);
  window.addEventListener("pointermove", onPointerMove, true);
  window.addEventListener("click", onClick, true);
  window.addEventListener("click", onPageClick, true);
  window.addEventListener("focusin", onFocus, true);
  window.addEventListener("keydown", onKeyDown, true);
  window.addEventListener("resize", scheduleRedraw);
  window.addEventListener("resize", onMove);
  // Capturing, so scrolling inside any scrollable element of the page counts too.
  window.addEventListener("scroll", onMove, true);

  // Both versions are announced, the newer first: a viewer that reads protocol 3 answers the
  // first and ignores the second; an older viewer drops the first and answers the second.
  for (const v of config.edit ? [REVIEW_PROTOCOL_EDIT, REVIEW_PROTOCOL] : [REVIEW_PROTOCOL]) {
    parent.postMessage(
      {
        channel: REVIEW_CHANNEL,
        v,
        type: "ready",
        page: page(),
        sessionTag: config.sessionTag,
        ...(v === REVIEW_PROTOCOL_EDIT ? { capabilities: [...BRIDGE_CAPABILITIES] } : {}),
      },
      config.appOrigin,
    );
  }

  return {
    overlay: overlay.root,
    stop() {
      generation += 1;
      clearTimeout(selectionTimer);
      clearTimeout(redrawTimer);
      clearTimeout(recheckTimer);
      clearTimeout(waiting);
      clearTimeout(rectTimer);
      clearInterval(routeTimer);
      observer.disconnect();
      contentObserver.disconnect();
      if (frame !== undefined) window.cancelAnimationFrame(frame);
      resize.disconnect();
      document.removeEventListener("transitionend", layout, true);
      document.removeEventListener("animationend", layout, true);
      document.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("message", onMessage);
      document.removeEventListener("selectionchange", onSelectionChange);
      window.removeEventListener("pointermove", onPointerMove, true);
      window.removeEventListener("click", onClick, true);
      window.removeEventListener("click", onPageClick, true);
      window.removeEventListener("focusin", onFocus, true);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("resize", scheduleRedraw);
      window.removeEventListener("resize", onMove);
      window.removeEventListener("scroll", onMove, true);
      overlay.remove();
    },
  };
}

function domRange(range: Range): DomRange {
  return {
    start: { node: range.startContainer as unknown as AnchorNode, offset: range.startOffset },
    end: { node: range.endContainer as unknown as AnchorNode, offset: range.endOffset },
  };
}

/** Whether where these threads are found may depend on an attribute. */
export function findsBy(highlights: readonly Highlight[], attribute: string): boolean {
  if (SKIP_ATTRIBUTES.includes(attribute)) return true;
  const mark = { class: ".", id: "#" }[attribute] ?? `[${attribute}=`;
  return highlights.some(({ target: { anchor } }) => {
    if (anchor.kind === "document") return false;
    const selectors = anchor.kind === "element" ? anchor.selectors : [anchor.domHint ?? ""];
    return selectors.some((selector) => selector.includes(mark));
  });
}

/** What the page reads now where a target was found; null when the place is gone. */
function readAt(window: Window, anchor: Anchor, found: TargetResolution): string | null {
  if (found.confidence === "orphaned" || found.kind === "document") return "";
  const { body } = window.document;
  try {
    if (found.kind === "element") {
      const element = found.element as unknown as Element;
      const matched = anchor.kind === "element" && anchor.selectors.map((s) => element.matches(s));
      const text = elementText(found.element, ANCHOR_LIMITS.fingerprintMaxCodePoints);
      return body.contains(element) ? `${matched} ${text}` : null;
    }
    const range = window.document.createRange();
    range.setStart(found.range.start.node as unknown as Node, found.range.start.offset);
    range.setEnd(found.range.end.node as unknown as Node, found.range.end.offset);
    return body.contains(range.commonAncestorContainer) ? range.toString() : null;
  } catch {
    // The text got shorter than the offset.
    return null;
  }
}

/** A viewport rectangle in page coordinates, rounded to whole pixels. */
export function pageBox(window: Window, rect: DOMRectReadOnly): Box {
  return {
    x: Math.round(rect.left + window.scrollX),
    y: Math.round(rect.top + window.scrollY),
    width: Math.round(rect.width),
    height: Math.round(rect.height),
  };
}

/** An element's box in page coordinates, or the part of it a region covers. */
function elementBox(
  window: Window,
  element: Element,
  region: { x: number; y: number; width: number; height: number } | undefined,
): Box {
  const box = pageBox(window, element.getBoundingClientRect());
  if (!region || !box.width || !box.height) return box;
  const drawn = regionBox(region, box);
  return {
    x: Math.round(drawn.x),
    y: Math.round(drawn.y),
    width: Math.max(1, Math.round(drawn.width)),
    height: Math.max(1, Math.round(drawn.height)),
  };
}

// A Range can still report full line rectangles inside a zero-height accordion.
// Intersect with clipping ancestors, never the viewport: offscreen threads stay scrollable.
function visibleBoxes(window: Window, clips: Set<Element>) {
  const styles = new Map<Element, CSSStyleDeclaration>();
  const styleOf = (el: Element) => {
    let computed = styles.get(el);
    if (!computed) {
      computed = window.getComputedStyle(el);
      styles.set(el, computed);
    }
    return computed;
  };
  return (target: Element, boxes: Box[], text = false): Box[] => {
    if (styleOf(target).visibility === "hidden") return [];
    for (let el: Element | null = target; el; el = el.parentElement) {
      const computed = styleOf(el);
      if (
        computed.display === "none" ||
        computed.contentVisibility === "hidden" ||
        computed.opacity === "0"
      )
        return [];
      if (
        el.localName === "details" &&
        !el.hasAttribute("open") &&
        (text || el !== target) &&
        !el.querySelector(":scope > summary")?.contains(target)
      )
        return [];
      if ((!text && el === target) || el === window.document.body || !el.parentElement) continue;
      const x = !!computed.overflowX && computed.overflowX !== "visible";
      const y = !!computed.overflowY && computed.overflowY !== "visible";
      if (!x && !y) continue;
      clips.add(el);
      const clip = pageBox(window, el.getBoundingClientRect());
      boxes = boxes.map((b) => {
        const left = x ? Math.max(b.x, clip.x) : b.x;
        const top = y ? Math.max(b.y, clip.y) : b.y;
        const right = x ? Math.min(b.x + b.width, clip.x + clip.width) : b.x + b.width;
        const bottom = y ? Math.min(b.y + b.height, clip.y + clip.height) : b.y + b.height;
        return { x: left, y: top, width: right - left, height: bottom - top };
      });
    }
    return boxes.filter((b) => b.width > 0 && b.height > 0);
  };
}

/** Measure text nodes separately so a range spanning panels respects each panel's clip. */
function rangeBoxes(
  window: Window,
  range: DomRange,
  visible: ReturnType<typeof visibleBoxes>,
): Box[] {
  const live = window.document.createRange();
  const start = range.start.node as unknown as Node;
  const end = range.end.node as unknown as Node;
  live.setStart(start, range.start.offset);
  live.setEnd(end, range.end.offset);
  const walker = window.document.createTreeWalker(live.commonAncestorContainer, 4 /* SHOW_TEXT */);
  walker.currentNode = start;
  const boxes: Box[] = [];
  for (let node: Node | null = start; node; node = walker.nextNode()) {
    if (node.parentElement) {
      live.setStart(node, node === start ? range.start.offset : 0);
      live.setEnd(node, node === end ? range.end.offset : (node.textContent?.length ?? 0));
      boxes.push(
        ...visible(
          node.parentElement,
          Array.from(live.getClientRects(), (rect) => pageBox(window, rect)),
          true,
        ),
      );
    }
    if (node === end) break;
  }
  return boxes;
}
