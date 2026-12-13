// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { loadGallery } from "./gallery.ts";

const entry = {
  artifactId: "abcdefg234",
  title: "<img onerror=attack>",
  type: "site",
  category: "education",
  byline: "Studio",
  profileId: crypto.randomUUID(),
  listedAt: 12345,
  opens: 9,
};
const page = () =>
  new DOMParser().parseFromString(
    readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../explore.html"), "utf8"),
    "text/html",
  );
it("renders a public profile with safe text, report links and scoped navigation", async () => {
  const doc = page();
  await loadGallery(doc, `?creator=${entry.profileId}&category=education`, async (input) => {
    expect(String(input)).toContain("category=education");
    return Response.json({ items: [entry], more: true });
  });
  expect(doc.querySelector("h1")?.textContent).toBe(entry.byline);
  expect(doc.querySelector("article h2")?.textContent).toBe(entry.title);
  expect(doc.querySelector("article img")).toBeNull();
  expect(doc.querySelector("article h2 a")?.getAttribute("href")).toBe("/explore/open/abcdefg234");
  expect(doc.querySelector('article a[rel="noreferrer"]')?.getAttribute("href")).toBe(
    "https://app.portifact.com/report?artifact=abcdefg234",
  );
  expect(doc.querySelector("#next")?.getAttribute("href")).toContain("page=2");
  expect(doc.querySelector("[data-order=popular]")?.getAttribute("href")).toContain(
    `creator=${entry.profileId}`,
  );
});
it("distinguishes an empty result from a failed response", async () => {
  const doc = page();
  await loadGallery(doc, "", async () => Response.json({ items: [], more: false }));
  expect(doc.querySelector("#gallery-status")?.textContent).toContain("No public work");
  await loadGallery(doc, "", async () => new Response("", { status: 503 }));
  expect(doc.querySelector("#gallery-status")?.textContent).toContain("Could not load");
});
