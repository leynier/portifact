import { createUser, expect, openReview, publish, signIn, test } from "../src/fixtures.ts";

test("a same-origin live signal refreshes a comment without waiting for the polling interval", async ({
  page,
  context,
}) => {
  const owner = await createUser("Owner");
  const { artifactId, versionId } = await publish({
    ownerId: owner.userId,
    name: "Live review plan",
    files: { "index.html": "<p>Review this plan</p>" },
    annotations: "open",
  });
  await signIn(context, owner);
  await openReview(page, artifactId, "Live review plan");
  await expect(page.getByRole("button", { name: "Live review 1", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Comment on the page" })).toBeVisible();
  const status = await page.evaluate(
    async ({ artifactId, versionId }) => {
      // A second publisher using the API: no React mutation in the viewer to refresh its cache.
      const response = await fetch(`/api/v1/artifacts/${artifactId}/annotations/threads`, {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": crypto.randomUUID() },
        body: JSON.stringify({
          versionId,
          target: { schema: 1, path: "index.html", anchor: { kind: "document" } },
          body: "Live review arrived",
        }),
      });
      return response.status;
    },
    { artifactId, versionId },
  );
  expect(status).toBeLessThan(300);
  await expect(page.getByText("Live review arrived")).toBeVisible({ timeout: 8000 });
});
