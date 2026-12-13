import { SELF } from "cloudflare:test";
import { expect, it } from "vitest";
import { createHarness, ORIGIN } from "./harness.ts";

it("rejects malformed or inaccessible discovery scopes before doing any ranking or listing", async () => {
  const h = createHarness({ withoutAi: true });
  const cookie = await h.signIn("discovery-guards@example.test");
  const request = (path: string, method = "GET", data?: unknown) =>
    h.request("/api/v1/" + path, {
      method,
      headers: {
        cookie,
        origin: ORIGIN,
        "sec-fetch-site": "same-origin",
        "content-type": "application/json",
      },
      ...(data === undefined ? {} : { body: JSON.stringify(data) }),
    });
  for (const path of ["semantic-search", "activity", "search?q=review"]) {
    for (const workspace of ["!", "absent-team"]) {
      expect(
        (await request(path + (path.includes("?") ? "&" : "?") + "workspace=" + workspace)).status,
        path,
      ).toBe(404);
    }
  }
  expect((await request("semantic-search", "PATCH", { enabled: "yes" })).status).toBe(400);
  expect((await request("semantic-search", "PATCH", { enabled: true })).ok).toBe(false);
  expect(await (await request("semantic-search")).json()).toMatchObject({
    available: false,
    enabled: false,
  });
  expect((await request("related?artifactId=invalid&limit=-1")).status).toBe(400);
  expect(
    (await request("related?artifactId=k7d2qm4xab&limit=2&workspace=absent-team")).status,
  ).toBe(404);
  expect((await request("related?artifactId=k7d2qm4xab&limit=2")).status).toBe(403);
  expect((await request("search?q=review&mode=hybrid")).status).toBe(403);
  expect((await request("activity?through=0", "POST", {})).status).toBe(400);
  expect((await request("artifacts/invalid/gallery")).status).toBe(404);
  expect((await request("artifacts/k7d2qm4xab/gallery", "PUT", { category: 42 })).status).toBe(400);
  expect((await SELF.fetch("https://portifact.com/explore/open/invalid")).status).toBe(404);
});

it("limits public gallery requests even for invalid links and sends a retry delay", async () => {
  const open = () =>
    SELF.fetch("https://portifact.com/explore/open/invalid", {
      headers: { "cf-connecting-ip": "192.0.2.88" },
    });
  for (let i = 0; i < 60; i++) expect((await open()).status).toBe(404);
  const response = await open();
  expect(response.status).toBe(429);
  expect(Number(response.headers.get("retry-after"))).toBeGreaterThan(0);
});

it("limits listing attempts per account even when the artifact is unavailable", async () => {
  const h = createHarness();
  const cookie = await h.signIn("listing-limit@example.test");
  const put = () =>
    h.request("/api/v1/artifacts/k7d2qm4xab/gallery", {
      method: "PUT",
      headers: {
        cookie,
        origin: ORIGIN,
        "sec-fetch-site": "same-origin",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        versionId: "ver_example",
        category: "research",
        byline: "Public author",
      }),
    });
  for (let i = 0; i < 12; i++) expect((await put()).status).toBe(404);
  expect((await put()).status).toBe(429);
});
