import { type GalleryEntry, GalleryPage, GalleryQuery } from "@portifact/contracts";

function card(doc: Document, item: GalleryEntry) {
  const node = doc.createElement("article");
  node.className =
    "relative flex min-w-0 flex-col gap-4 rounded-lg border border-border bg-surface-raised p-5 hover:bg-surface-hover";
  const category = doc.createElement("span");
  category.className = "text-xs font-medium text-text-muted";
  category.textContent = doc.querySelector(`[data-category="${item.category}"]`)?.textContent ?? "";
  const heading = doc.createElement("h2");
  heading.className = "grow text-xl font-semibold break-words";
  const link = doc.createElement("a");
  link.className = "text-text no-underline after:absolute after:inset-0";
  link.href = `/explore/open/${item.artifactId}`;
  link.rel = "nofollow ugc noreferrer";
  link.textContent = item.title;
  heading.append(link);
  const creator = doc.createElement("a");
  creator.className = "relative self-start text-sm break-all";
  creator.textContent = item.byline;
  creator.href = `?creator=${item.profileId}`;
  const footer = doc.createElement("div");
  footer.className =
    "flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs text-text-muted";
  const count = doc.createElement("span");
  count.textContent = `${doc.getElementById("opens")?.textContent} · ${item.opens.toLocaleString(doc.documentElement.lang || "en")}`;
  const report = doc.createElement("a");
  report.className = "relative";
  report.textContent = doc.getElementById("report")?.textContent ?? "";
  report.href = `https://app.portifact.com/report?artifact=${item.artifactId}`;
  report.rel = "noreferrer";
  footer.append(count, report);
  node.append(category, heading, creator, footer);
  return node;
}

export async function loadGallery(doc: Document, search: string, load: typeof fetch) {
  const status = doc.getElementById("gallery-status");
  const items = doc.getElementById("items");
  if (!status || !items) return;
  try {
    const query = GalleryQuery.parse(Object.fromEntries(new URLSearchParams(search)));
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query))
      if (value !== undefined) params.set(key, String(value));
    const href = (key: string, value: string) => {
      const target = new URLSearchParams(params);
      target.delete("page");
      if (value === "all") target.delete(key);
      else target.set(key, value);
      return `?${target}`;
    };
    for (const key of ["order", "category"] as const) {
      for (const anchor of doc.querySelectorAll<HTMLAnchorElement>(`a[data-${key}]`)) {
        const value = anchor.dataset[key] ?? "all";
        anchor.href = href(key, value);
        if (value === (query[key] ?? "all")) anchor.setAttribute("aria-current", "page");
      }
    }
    const creators = doc.getElementById("creators");
    if (creators) creators.hidden = !query.creator;
    const result = await load(`/explore/list?${params}`, {
      credentials: "omit",
      cache: "no-store",
    });
    if (!result.ok) throw new Error("Gallery unavailable");
    const page = GalleryPage.parse(await result.json());
    const heading = doc.getElementById("heading");
    if (query.creator && heading && page.items[0]) heading.textContent = page.items[0].byline;
    status.textContent = page.items.length ? "" : (doc.getElementById("empty")?.textContent ?? "");
    items.replaceChildren(...page.items.map((item) => card(doc, item)));
    for (const [key, step] of [
      ["previous", -1],
      ["next", 1],
    ] as const) {
      const anchor = doc.querySelector<HTMLAnchorElement>(`#${key}`);
      if (anchor && (step === -1 ? query.page > 1 : page.more)) {
        anchor.href = href("page", String(query.page + step));
        anchor.hidden = false;
      }
    }
  } catch {
    status.textContent = doc.getElementById("error")?.textContent ?? "";
  }
}
