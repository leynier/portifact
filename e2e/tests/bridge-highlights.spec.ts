// The review bridge keeps where it found each thread while only the page's layout changes
// (docs/anchors.md). Here a page changes under existing threads, and what the running bridge draws
// at the next frame must be what a bridge started at that moment draws. The served script runs in
// a bare page: no viewer, so every engine runs it, whatever its cookies allow.
import { expect, test } from "../src/fixtures.ts";
import { artifactOrigin } from "../src/hosts.ts";

const VIEWER = "https://bridge-viewer.test";
const PAGE = "https://bridge-page.test";

const TOPICS = [
  "apples",
  "bridges",
  "clouds",
  "deserts",
  "engines",
  "forests",
  "gardens",
  "harbors",
];
const sentence = (i: number) =>
  `Note ${i} on ${TOPICS[i % 8]} says item ${i * 7} needs another look.`;
const PARAGRAPHS = Array.from({ length: 24 }, (_, i) => {
  const text = `<p id="p-${i}" class="c-${i}" data-testid="t-${i}" name="n-${i}">${sentence(i)} <b>End ${i}.</b></p>`;
  if (i % 6 === 2) return `<div style="height:30px;overflow:auto">${text}</div>`;
  if (i % 6 === 4) return `<details open><summary>More</summary>${text}</details>`;
  return text;
}).join("");

function target(i: number) {
  const exact = i % 5 === 1 ? `${sentence(i)} End` : sentence(i).slice(0, 30).trim();
  const start = 60 * i;
  const quote = { exact, prefix: "", suffix: "" };
  const element = (selector: string) => ({
    kind: "element",
    selectors: [selector],
    tagName: "p",
    fingerprint: `${sentence(i)} End ${i}.`,
  });
  const anchors = [
    { kind: "text", quote, position: { start, end: start + exact.length } },
    { kind: "text", quote, position: { start, end: start + exact.length }, domHint: `#p-${i}` },
    element(`#p-${i}`),
    element(`p.c-${i}`),
    element(`p[data-testid="t-${i}"]`),
    element(`p[name="n-${i}"]`),
    element(`main > p:nth-of-type(${i + 1})`),
  ];
  const anchor = anchors[i % anchors.length];
  return { id: `h${i}`, target: { schema: 1, path: "index.html", route: "/", anchor } };
}

const HARNESS = `
const roots = [], handlers = [];
const attach = Element.prototype.attachShadow;
Element.prototype.attachShadow = function (init) {
  const root = attach.call(this, init);
  if (this.localName === "portifact-review") roots.push(root);
  return root;
};
const listen = window.addEventListener.bind(window);
window.addEventListener = (type, handler, options) => {
  if (type === "message") handlers.push(handler);
  else listen(type, handler, options);
};
const frames = (n) => new Promise((done) => {
  const next = () => (n-- > 0 ? requestAnimationFrame(next) : done());
  next();
});
const boxes = (root) => [...root.querySelectorAll(".highlight, .element")].map((e) => e.className + " " + e.style.cssText);
async function startBridge(highlights) {
  const at = roots.length;
  const script = document.createElement("script");
  script.src = "/bridge.js";
  Object.assign(script.dataset, { appOrigin: "${VIEWER}", path: "index.html", sessionTag: "A".repeat(22) });
  await new Promise((done, fail) => { script.onload = done; script.onerror = fail; document.head.append(script); });
  const tell = (body) => handlers[at]({
    origin: "${VIEWER}", source: window.parent,
    data: { channel: "portifact-review", v: 2, nonce: "N".repeat(22), ...body },
  });
  tell({ type: "init" });
  tell({ type: "highlights", highlights, selected: [] });
  return { root: roots[at], stop() { tell({ type: "highlights", highlights: [], selected: [] }); roots[at].host.remove(); } };
}
let running, moved = 0;
const moveLayout = () => { document.querySelector("#space").style.height = (moved++ % 7) + 10 + "px"; };
const PARTS = () => [...document.querySelectorAll("main p, main b, main div")];
const textIn = (e) => document.createTreeWalker(e, 4).nextNode();
const swap = (a, b, name) => { const kept = a.getAttribute(name); a.setAttribute(name, b.getAttribute(name) ?? ""); b.setAttribute(name, kept ?? ""); };
const CHANGES = {
  "nothing but the layout": () => {},
  "swapped ids": (a, b) => swap(a, b, "id"),
  "swapped classes": (a, b) => swap(a, b, "class"),
  "swapped test ids": (a, b) => swap(a, b, "data-testid"),
  "swapped names": (a, b) => swap(a, b, "name"),
  "hidden part": (a) => a.toggleAttribute("hidden"),
  "ignored part": (a) => a.toggleAttribute("data-portifact-ignore"),
  "changed text": (a) => { const t = textIn(a); if (t) t.data = "New " + t.data.slice(3); },
  "shortened text": (a) => { const t = textIn(a); if (t) t.data = t.data.slice(0, 5); },
  "split text": (a) => { const t = textIn(a); if (t && t.length > 9) t.splitText(8); },
  "joined text": (a) => a.normalize(),
  "moved part": (a, b) => { if (!a.contains(b) && !b.contains(a)) b.before(a); },
  "copied part": (a) => a.after(a.cloneNode(true)),
  "replaced part": (a) => a.replaceWith(a.cloneNode(true)),
  "new first paragraph": () => document.querySelector("main").prepend(Object.assign(document.createElement("p"), { textContent: "First now." })),
  "closed or opened details": () => { const d = document.querySelector("details"); if (d) d.open = !d.open; },
  "removed part": (a) => a.remove(),
  "other route": () => history.pushState(null, "", location.pathname === "/" ? "/next" : "/"),
};
async function change(name, seed, highlights) {
  running ??= await startBridge(highlights);
  // The running bridge draws from kept places first, so the change meets something to go stale.
  for (let i = 0; i < 2; i++) { moveLayout(); await frames(2); }
  const parts = PARTS();
  CHANGES[name](parts[seed % parts.length], parts[(seed * 7 + 3) % parts.length]);
  moveLayout();
  await frames(2);
  const drawn = boxes(running.root);
  const fresh = await startBridge(highlights);
  const expected = boxes(fresh.root);
  fresh.stop();
  return { drawn, expected };
}
`;

test("highlights match a fresh bridge's after every change under them", async ({ page }) => {
  const served = await page.request.get(`${artifactOrigin("k7d2qm4xab")}/__portifact/bridge.js`);
  expect(served.status()).toBe(200);
  const bridge = await served.text();
  await page.route(`${VIEWER}/`, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><iframe src="${PAGE}/" width="900" height="700"></iframe>`,
    }),
  );
  await page.route(`${PAGE}/**`, (route) =>
    route.request().url().endsWith("/bridge.js")
      ? route.fulfill({ contentType: "text/javascript", body: bridge })
      : route.fulfill({
          contentType: "text/html",
          body: `<!doctype html><html><head><meta charset="utf-8"><script>${HARNESS}</script></head><body><div id="space"></div><main>${PARAGRAPHS}</main></body></html>`,
        }),
  );
  await page.goto(`${VIEWER}/`);
  const frame = page.frame({ url: `${PAGE}/` });
  if (!frame) throw new Error("the page's frame did not load");
  await frame.waitForLoadState();
  const highlights = Array.from({ length: 24 }, (_, i) => target(i));
  const names = await frame.evaluate<string[]>("Object.keys(CHANGES)");

  // Every change once on its own, then a repeatable random run in which they build on each other.
  let seed = 11;
  const steps = names.map((name, i) => ({ name, seed: i * 5 }));
  for (let i = 0; i < 40; i++) {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    steps.push({ name: names[Math.floor(seed / 65_536) % names.length] as string, seed: i * 13 });
  }
  let most = 0;
  for (const [i, step] of steps.entries()) {
    const { drawn, expected } = await frame.evaluate<{ drawn: string[]; expected: string[] }>(
      `change(${JSON.stringify(step.name)}, ${step.seed}, ${JSON.stringify(highlights)})`,
    );
    expect(drawn, `step ${i}: ${step.name}`).toEqual(expected);
    most = Math.max(most, drawn.length);
  }
  expect(most).toBeGreaterThan(15);
});
