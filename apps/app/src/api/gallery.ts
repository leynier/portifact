import {
  ArtifactId,
  GalleryPage,
  GalleryQuery,
  GalleryRequest,
  GalleryStatus,
} from "@portifact/contracts";
import { browseGallery, manageGallery, openGalleryEntry } from "@portifact/services";
import type { Hono } from "hono";
import { checkLimits } from "../auth/limits.ts";
import type { Env } from "../env.ts";
import { artifactDb, regionsOf } from "../regions.ts";
import { type ApiContext, error, type Guarded, readJson } from "./http.ts";

async function limited(c: ApiContext, key: string, now: number, max: number) {
  const rate = await checkLimits(
    c.env.DB,
    [{ key: `gallery:${key}`, limit: { max, windowSeconds: 60 } }],
    now,
  );
  if (rate.ok) return null;
  c.header("Retry-After", String(rate.retryAfterSeconds));
  return error(c, "rate_limited", "Try again later.");
}

export function galleryRoutes(api: Hono<{ Bindings: Env }>, guarded: Guarded, clock: () => number) {
  const path = "/api/v1/artifacts/:artifactId/gallery";
  for (const method of ["GET", "PUT", "DELETE"] as const) {
    api.on(
      method,
      path,
      guarded(method === "GET" ? "artifacts:read" : "artifacts:share", async (c, userId) => {
        if (c.req.raw.headers.has("authorization"))
          return error(c, "forbidden", "Use the dashboard to manage gallery listings.");
        const id = ArtifactId.safeParse(c.req.param("artifactId"));
        if (!id.success) return error(c, "not_found", "Artifact not found.");
        const now = clock();
        let change: GalleryRequest | null | undefined;
        if (method === "PUT") {
          const body = await readJson(c, GalleryRequest, 1024);
          if (!body.ok) return body.response;
          change = body.value;
          const busy = await limited(c, `publish:${userId}`, now, 12);
          if (busy) return busy;
        } else if (method === "DELETE") change = null;
        const result = await manageGallery(
          await artifactDb(c.env, id.data),
          userId,
          id.data,
          now,
          change,
        );
        if (!result.ok) return error(c, result.code, result.message);
        c.header("Cache-Control", "private, no-store");
        return c.json(GalleryStatus.parse(result.value));
      }),
    );
  }
}

export function publicGalleryRoutes(site: Hono<{ Bindings: Env }>) {
  site.use("/explore/*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    c.header("X-Robots-Tag", "noindex, nofollow");
    c.header("Referrer-Policy", "no-referrer");
    const busy = await limited(
      c,
      `read:${c.req.header("cf-connecting-ip") ?? "unknown"}`,
      Date.now(),
      60,
    );
    if (busy) return busy;
    await next();
  });
  site.get("/explore/list", async (c) => {
    const input = GalleryQuery.safeParse(c.req.query());
    if (!input.success) return error(c, "invalid_input", "Invalid gallery filters.");
    return c.json(GalleryPage.parse(await browseGallery(regionsOf(c.env), input.data, Date.now())));
  });
  site.get("/explore/open/:id", async (c) => {
    const id = ArtifactId.safeParse(c.req.param("id"));
    if (
      !id.success ||
      !(await openGalleryEntry(await artifactDb(c.env, id.data), id.data, Date.now()))
    )
      return c.notFound();
    return c.redirect(`https://${id.data}.${c.env.CONTENT_DOMAIN}/`, 302);
  });
}
