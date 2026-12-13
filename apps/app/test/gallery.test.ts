import { env, SELF } from "cloudflare:test";
import { regionsFromEnv, schema } from "@portifact/db";
import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { publishSite, tokenClient } from "./api-client.ts";
import { createHarness, ORIGIN } from "./harness.ts";

it("requires a sharing session and an already public artifact, then revokes the gallery link", async () => {
  const h = createHarness();
  const owner = await tokenClient(
    h,
    "gallery@example.test",
    "artifacts:read artifacts:write artifacts:share offline_access",
  );
  const id = await publishSite(owner);
  const db = regionsFromEnv(env).get("default").db;
  const [item] = await db.select().from(schema.artifacts).where(eq(schema.artifacts.id, id));
  const path = `/api/v1/artifacts/${id}/gallery`;
  const session = (method: string, cookie = owner.cookie) =>
    h.request(path, {
      method,
      headers: {
        cookie,
        "sec-fetch-site": "same-origin",
        origin: ORIGIN,
        "content-type": "application/json",
      },
      ...(method === "PUT"
        ? {
            body: JSON.stringify({
              versionId: item?.currentVersionId,
              byline: "Example",
              category: "research",
            }),
          }
        : {}),
    });
  expect((await session("PUT")).status).toBe(403);
  expect((await owner.call(path)).status).toBe(403);
  await db
    .update(schema.artifacts)
    .set({ accessMode: "public" })
    .where(eq(schema.artifacts.id, id));
  expect((await session("PUT", await h.signIn("gallery-other@example.test"))).status).toBe(404);
  expect((await session("PUT")).status).toBe(200);
  expect(await (await session("GET")).json()).toMatchObject({
    entry: { byline: "Example", artifactId: id },
  });
  const gallery = await SELF.fetch("https://portifact.com/explore/list?category=research");
  expect(gallery.headers.get("cache-control")).toBe("no-store");
  expect(await gallery.json()).toMatchObject({ items: [{ artifactId: id, byline: "Example" }] });
  const open = () => SELF.fetch(`https://portifact.com/explore/open/${id}`, { redirect: "manual" });
  const response = await open();
  expect(response.headers.get("location")).toBe(`https://${id}.${env.CONTENT_DOMAIN}/`);
  expect((await session("DELETE")).status).toBe(200);
  expect((await open()).status).toBe(404);
  expect((await SELF.fetch("https://portifact.com/explore/list?page=9999")).status).toBe(400);
});
