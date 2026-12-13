// @vitest-environment happy-dom
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { qrImage } from "./screens/share-qr.tsx";
import { artifact, fakeServer, renderDashboard } from "./test-support.tsx";

afterEach(cleanup);
const id = "k7d2qm4xab";

it("opens a thread on its own path, then marks only the observed activity read", async () => {
  const server = fakeServer([artifact(id)]);
  const previous = server.fetch.bind(server);
  let readAt = 0;
  server.fetch = async (path, init) => {
    if (!path.startsWith("/api/v1/activity")) return previous(path, init);
    if (init?.method === "POST") {
      expect(path).toBe("/api/v1/activity?through=1000");
      readAt = 1000;
    }
    return Response.json({
      asOf: 1000,
      readAt,
      items: [
        {
          artifactId: id,
          name: "A sample",
          kind: "reply",
          threadId: "th_abc",
          path: "docs/about.html",
          at: 999,
        },
      ],
    });
  };
  renderDashboard("/", server);
  fireEvent.click(
    (
      await screen.findAllByRole("button", { name: /Activity.*1/ }, { timeout: 10000 })
    )[0] as HTMLElement,
  );
  const dialog = within(await screen.findByRole("dialog", { name: "Activity" }));
  expect(dialog.getByRole("link", { name: /A sample/ }).getAttribute("href")).toBe(
    "/view/k7d2qm4xab?thread=th_abc&path=%2Fdocs%2Fabout.html",
  );
  fireEvent.click(dialog.getByRole("button", { name: "Mark all as read" }));
  await screen.findByRole("link", { name: /Reply A sample/ });
  expect(readAt).toBe(1000);
});
it("includes the secret fragment only in the local QR pattern and opens the download controls", async () => {
  const link = "https://app.portifact.com/s#test-secret-link";
  expect(qrImage(link).path).not.toEqual(qrImage(link.split("#")[0] ?? "").path);
  expect(qrImage(link).path).not.toContain("test-secret-link");
  const server = fakeServer([artifact(id)]);
  renderDashboard("/artifacts/" + id, server);
  fireEvent.click(await screen.findByRole("button", { name: "QR code" }, { timeout: 10000 }));
  const dialog = within(await screen.findByRole("dialog", { name: "QR code" }));
  expect(
    dialog.getByRole("img", { name: "QR code" }).querySelector("path")?.getAttribute("d"),
  ).toMatch(/^M/);
  expect(dialog.getByRole("button", { name: "SVG" })).toBeTruthy();
  expect(dialog.getByRole("button", { name: "PNG" })).toBeTruthy();
  fireEvent.click(dialog.getByRole("button", { name: "Close" }));
});
