// User-Agent only selects a representation. Neither a crawler header nor a cookie may
// grant the preview service access to an artifact or its owner's private identity.
import { findPublishedFile, type RegionalDb } from "@portifact/db";
import { getGalleryEntry, getViewerArtifact } from "@portifact/services";
import { escapeAttribute } from "./inject.ts";

const CRAWLER =
  /(?:^|[\s(;])(?:facebookexternalhit|facebot|whatsapp|telegrambot|slackbot(?:-linkexpanding)?|twitterbot|linkedinbot|discordbot|skypeuripreview|teamsbot|microsoftpreview|pinterestbot)(?:$|[\s/;)])/i;
const COVER = "portifact-preview.png";
const BRAND = "https://portifact.com/brand/symbol.png";

export function wantsSocialPreview(request: Request, url: URL) {
  return (
    url.pathname === "/" &&
    !request.headers.has("Sec-Fetch-Dest") &&
    CRAWLER.test(request.headers.get("User-Agent") ?? "")
  );
}

export async function publicMetadata(
  db: RegionalDb,
  id: string,
  versionId: string,
  now: number,
  origin: string,
) {
  const viewer = await getViewerArtifact(db, {
    artifactId: id,
    userId: null,
    now,
    customDomains: false,
  });
  if (!viewer.ok) return null;
  const [entry, cover] = await Promise.all([
    getGalleryEntry(db, id, now),
    viewer.value.type === "site" ? findPublishedFile(db, versionId, COVER) : null,
  ]);
  const image =
    cover && cover.contentType === "image/png" && cover.size > 0 && cover.size <= 5 * 1024 * 1024
      ? `${origin}/${COVER}`
      : BRAND;
  const byline = entry?.byline ?? viewer.value.brand?.name;
  const description = [viewer.value.type.toUpperCase(), byline, "Portifact"]
    .filter(Boolean)
    .join(" · ");
  return { title: viewer.value.name, description, image, url: `${origin}/` };
}

export function socialPreview(
  method: string,
  meta: Awaited<ReturnType<typeof publicMetadata>> = null,
) {
  const title = escapeAttribute(meta?.title ?? "Portifact");
  const description = escapeAttribute(meta?.description ?? "Portifact");
  const image = escapeAttribute(meta?.image ?? BRAND);
  const canonical = meta ? `<meta property="og:url" content="${escapeAttribute(meta.url)}">` : "";
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title><meta property="og:site_name" content="Portifact"><meta property="og:type" content="website"><meta property="og:title" content="${title}"><meta property="og:description" content="${description}"><meta property="og:image" content="${image}">${canonical}<meta name="twitter:card" content="${meta && meta.image !== BRAND ? "summary_large_image" : "summary"}"><meta name="twitter:title" content="${title}"><meta name="twitter:description" content="${description}"><meta name="twitter:image" content="${image}"></head><body></body></html>`;
  return new Response(method === "HEAD" ? null : html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy":
        "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, nofollow",
      "Referrer-Policy": "no-referrer",
      "Cache-Control": "private, no-store",
      "Content-Length": String(new TextEncoder().encode(html).length),
    },
  });
}
