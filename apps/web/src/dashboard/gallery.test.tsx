// @vitest-environment happy-dom
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { artifact, fakeServer, renderDashboard } from "./test-support.tsx";

afterEach(cleanup);

it("publishes only on explicit submission and removes the current listing", async () => {
  const id = "k7d2qm4xab";
  const item = artifact(id, { accessMode: "public" });
  const server = fakeServer([item]);
  const previous = server.fetch.bind(server);
  const writes: string[] = [];
  server.fetch = async (path, init) => {
    if (!path.endsWith("/gallery")) return previous(path, init);
    const method = init?.method ?? "GET";
    if (method === "GET") return previous(path, init);
    writes.push(method);
    if (method === "PUT") {
      expect(JSON.parse(String(init?.body))).toEqual({
        versionId: item.currentVersionId,
        byline: "Design group",
        category: "design",
      });
      return Response.json({
        canList: true,
        entry: {
          artifactId: id,
          title: item.name,
          type: "site",
          category: "design",
          byline: "Design group",
          profileId: crypto.randomUUID(),
          listedAt: 123,
          opens: 0,
        },
      });
    }
    return Response.json({ canList: true, entry: null });
  };
  renderDashboard(`/artifacts/${id}`, server);
  const panel = within(
    await screen.findByRole("region", { name: "Public gallery" }, { timeout: 10000 }),
  );
  const publish = await panel.findByRole("button", { name: "List this version publicly" });
  fireEvent.click(publish);
  await panel.findByText(/Use letters/);
  expect(writes).toEqual([]);
  fireEvent.change(panel.getByLabelText("Public name or alias"), {
    target: { value: "Design group" },
  });
  fireEvent.click(publish);
  const remove = await panel.findByRole("button", { name: "Remove from gallery" });
  expect(panel.getByRole("link", { name: "Design group" }).getAttribute("href")).toContain(
    "https://portifact.com/explore?creator=",
  );
  fireEvent.click(remove);
  await panel.findByRole("button", { name: "List this version publicly" });
  expect(writes).toEqual(["PUT", "DELETE"]);
});
