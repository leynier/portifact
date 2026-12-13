import { readFile } from "node:fs/promises";
import { cardHtml } from "../../apps/app/src/mcp/card.ts";
import { createUser, expect, publish, signIn, test } from "../src/fixtures.ts";
import { APP_ORIGIN, SITE_ORIGIN } from "../src/hosts.ts";

test("the agent guide connects a client and pauses its tour, with a local QR download on the dashboard", async ({
  page,
  context,
}) => {
  await page.goto(SITE_ORIGIN + "/connect");
  await expect(page.getByText("Claude Code", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();
  const owner = await createUser("QR");
  const { artifactId } = await publish({
    ownerId: owner.userId,
    name: "QR guide",
    files: { "index.html": "<p>Review</p>" },
  });
  await signIn(context, owner);
  await page.goto(APP_ORIGIN + "/artifacts/" + artifactId);
  await page.getByRole("button", { name: "QR code", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "QR code" });
  for (const name of ["SVG", "PNG"]) {
    const waiting = page.waitForEvent("download");
    await dialog.getByRole("button", { name, exact: true }).click();
    const file = await waiting;
    const bytes = await readFile(await file.path());
    expect(file.suggestedFilename()).toBe("portifact-qr." + name.toLowerCase());
    expect(
      name === "SVG"
        ? bytes.toString().includes("<svg")
        : bytes.subarray(1, 4).toString() === "PNG",
    ).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
});

test("the MCP card treats HTML as text and writes only on explicit user action", async ({
  page,
}) => {
  // A minimal host, with a different origin from the sandboxed app.
  await page.route(SITE_ORIGIN + "/host", (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html><body></body>" }),
  );
  await page.goto(SITE_ORIGIN + "/host");
  await page.evaluate((html) => {
    document.body.replaceChildren();
    const frame = document.createElement("iframe");
    frame.setAttribute("sandbox", "allow-scripts");
    frame.srcdoc = html;
    const artifactId = "k7d2qm4xab";
    const attack = "<img src=x onerror=alert(1)>";
    const thread = { id: "a", state: "open", current: true, messages: [{ body: attack }] };
    window.addEventListener("message", (event) => {
      if (event.source !== frame.contentWindow) return;
      const { id, params, method } = event.data;
      const send = (data: Record<string, unknown>) =>
        frame.contentWindow?.postMessage({ jsonrpc: "2.0", ...data }, "*");
      if (method === "ui/initialize")
        send({
          id,
          result: { hostContext: { locale: "en" }, hostCapabilities: { openLinks: {} } },
        });
      if (method === "ui/notifications/initialized")
        send({
          method: "ui/notifications/tool-result",
          params: {
            structuredContent: { artifactId, versionNumber: 2, url: "https://example.com" },
          },
        });
      if (method === "ui/open-link") {
        const out = document.createElement("p");
        out.textContent = params.url;
        document.body.append(out);
        send({ id, result: {} });
      }
      if (method !== "tools/call") return;
      const out = document.createElement("p");
      out.textContent = params.name;
      document.body.append(out);
      const response =
        params.name === "read_artifact"
          ? { content: attack }
          : params.name === "list_annotations"
            ? { artifactId, threads: [thread] }
            : { ...thread, messages: [...thread.messages, { body: params.arguments.body }] };
      send({ id, result: { structuredContent: response } });
    });
    document.body.append(frame);
  }, cardHtml);
  const frame = page.frameLocator("iframe");
  await frame.getByRole("button", { name: "Open" }).click();
  await expect(page.getByText("https://example.com", { exact: true })).toBeVisible();
  await frame.getByRole("button", { name: "Preview" }).click();
  await expect(frame.getByText("<img src=x onerror=alert(1)>")).toBeVisible();
  await frame.getByRole("button", { name: "Comments" }).click();
  await expect(frame.locator("img")).toHaveCount(0);
  await expect(page.getByText("reply_annotation")).toHaveCount(0);
  await frame.getByRole("textbox").fill("Change approved");
  await frame.getByRole("button", { name: "Reply" }).click();
  await expect(frame.getByText("Change approved")).toBeVisible();
  await frame.getByRole("button", { name: "Resolve" }).click();
  await expect(page.getByText("resolve_annotation")).toBeVisible();
});
