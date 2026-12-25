// @vitest-environment happy-dom
import { LIMITS } from "@portifact/contracts";
import { axeViolations } from "@portifact/ui/testing";
import { focusManager } from "@tanstack/react-query";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sha256OfBlob } from "./publish/hash.ts";
import {
  artifact,
  type FakeServer,
  fakeServer,
  renderDashboard,
  seedVersion,
} from "./test-support.tsx";

afterEach(cleanup);

const ID = "k7d2qm4xab";
const PATH = `/artifacts/${ID}/edit`;
const MD = "text/markdown; charset=utf-8";

let server: FakeServer;
beforeEach(async () => {
  server = fakeServer([artifact(ID, { name: "Plan", type: "markdown" })]);
  await seedVersion(server, ID, [
    { path: "plan.md", text: "# Plan\n", contentType: MD },
    { path: "img/logo.png", text: "png", contentType: "image/png" },
    { path: "notes.zip", text: "zip", kind: "source", contentType: "application/zip" },
  ]);
});

const editor = () =>
  screen.findByRole("textbox", { name: "Markdown" }) as Promise<HTMLTextAreaElement>;
const status = () =>
  screen
    .getAllByRole("status")
    .map((node) => node.textContent)
    .join(" | ");

describe("document editor", () => {
  it("loads the published source, checked against its manifest", async () => {
    const { container } = renderDashboard(PATH, server);
    await screen.findByRole("heading", { level: 1, name: "Edit Plan" });
    const area = await editor();
    expect(area.value).toBe("# Plan\n");
    expect(screen.getByText("plan.md, up to 5 MB.")).toBeTruthy();
    expect(screen.getByText("Choose Preview to see the rendered document.")).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it("previews the server's rendering of unsaved text in a sandboxed frame", async () => {
    const { container } = renderDashboard(PATH, server);
    fireEvent.change(await editor(), { target: { value: "# New <b>" } });
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    const frame = await waitFor(() => {
      const found = container.querySelector("iframe");
      expect(found).toBeTruthy();
      return found as HTMLIFrameElement;
    });
    expect(frame.getAttribute("title")).toBe("Preview of Plan");
    expect(frame.getAttribute("sandbox")).toBe("");
    expect(frame.getAttribute("srcdoc")).toContain("# New &#60;b&#62;");
    expect(server.bodies.at(-1)).toEqual({ type: "markdown", name: "Plan", source: "# New <b>" });
    expect(await axeViolations(container)).toEqual([]);

    fireEvent.change(await editor(), { target: { value: "# Newer" } });
    expect(await screen.findByText("The text changed since this preview.")).toBeTruthy();
  });

  it("explains a preview the server refused", async () => {
    server.fail("POST", "/api/v1/documents/preview", { status: 429, code: "rate_limited" });
    renderDashboard(PATH, server);
    await editor();
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("The preview could not be rendered");
    expect(alert.textContent).toContain("Too many requests");
  });

  it("saves as a new version on the current one, uploading only the new text", async () => {
    renderDashboard(PATH, server);
    fireEvent.change(await editor(), { target: { value: "# Plan v2\n" } });
    fireEvent.click(screen.getByRole("button", { name: "Save and publish" }));
    await waitFor(() => expect(status()).toContain("Saved as version 2."));
    const request = server.uploads[0]?.request;
    expect(request?.artifactId).toBe(ID);
    expect(request?.baseVersionId).toBe(`ver${ID}1`);
    expect(request?.entrypoint).toBe("plan.md");
    const newHash = await sha256OfBlob(new Blob(["# Plan v2\n"]));
    expect(request?.files.map((f) => [f.path, f.kind])).toEqual([
      ["plan.md", "published"],
      ["img/logo.png", "published"],
      ["notes.zip", "source"],
    ]);
    expect(request?.files[0]).toMatchObject({ sha256: newHash, size: 10, contentType: MD });
    expect(server.storage.puts.map((p) => p.size)).toEqual([10]);
    await waitFor(async () => expect((await editor()).value).toBe("# Plan v2\n"));
  });

  it("does not publish an unchanged document", async () => {
    renderDashboard(PATH, server);
    await editor();
    fireEvent.click(screen.getByRole("button", { name: "Save and publish" }));
    await waitFor(() => expect(status()).toContain("Nothing to save: the document is unchanged."));
    expect(server.uploads).toEqual([]);
  });

  it("refuses text over 5 MB before sending it", async () => {
    renderDashboard(PATH, server);
    const area = await editor();
    fireEvent.change(area, { target: { value: "é".repeat(LIMITS.documentBytes / 2 + 1) } });
    fireEvent.click(screen.getByRole("button", { name: "Save and publish" }));
    await waitFor(() => expect(area.getAttribute("aria-invalid")).toBe("true"));
    expect(screen.getByText("Documents are limited to 5 MB.")).toBeTruthy();
    expect(server.uploads).toEqual([]);
  });

  it("reports a version published elsewhere and reloads the latest one", async () => {
    renderDashboard(PATH, server);
    fireEvent.change(await editor(), { target: { value: "mine" } });
    await seedVersion(server, ID, [{ path: "plan.md", text: "theirs", contentType: MD }]);
    fireEvent.click(screen.getByRole("button", { name: "Save and publish" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("A newer version was published meanwhile");
    fireEvent.click(
      within(alert).getByRole("button", { name: "Load the latest version and keep your text" }),
    );
    await waitFor(async () => expect((await editor()).value).toBe("theirs"));
    // The person's text is not dropped: it stays on the page, to copy back or discard.
    const kept = screen.getByRole("region", { name: "Your unsaved text" });
    expect(kept.textContent).toContain("mine");
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    fireEvent.click(screen.getByRole("button", { name: "Copy your text" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("mine"));
    expect(await screen.findByText("Your text was copied.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Discard your text" }));
    expect(screen.queryByRole("region", { name: "Your unsaved text" })).toBeNull();
  });

  describe("when the person comes back to the tab", () => {
    /** The artifact is read again when the window gets the focus back. */
    const comeBack = async () => {
      const reads = () =>
        server.requests.filter((r) => r.method === "GET" && r.path === `/api/v1/artifacts/${ID}`)
          .length;
      const before = reads();
      act(() => focusManager.setFocused(false));
      act(() => focusManager.setFocused(true));
      await waitFor(() => expect(reads()).toBeGreaterThan(before));
      // The answer reaches the screen before anything is checked.
      await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    };
    afterEach(() => focusManager.setFocused(undefined));

    it("keeps unsaved text when a version was published meanwhile, and reports it on saving", async () => {
      renderDashboard(PATH, server);
      fireEvent.change(await editor(), { target: { value: "mine" } });
      await seedVersion(server, ID, [{ path: "plan.md", text: "theirs", contentType: MD }]);
      await comeBack();
      expect((await editor()).value).toBe("mine");
      fireEvent.click(screen.getByRole("button", { name: "Save and publish" }));
      const alert = await screen.findByRole("alert");
      expect(alert.textContent).toContain("A newer version was published meanwhile");
      fireEvent.click(
        within(alert).getByRole("button", { name: "Load the latest version and keep your text" }),
      );
      await waitFor(async () => expect((await editor()).value).toBe("theirs"));
      expect(screen.getByRole("region", { name: "Your unsaved text" }).textContent).toContain(
        "mine",
      );
    });

    it("shows the new version when nothing was typed", async () => {
      renderDashboard(PATH, server);
      await editor();
      await seedVersion(server, ID, [{ path: "plan.md", text: "theirs", contentType: MD }]);
      await comeBack();
      await waitFor(async () => expect((await editor()).value).toBe("theirs"));
    });

    it("keeps unsaved text when the artifact cannot be read again", async () => {
      renderDashboard(PATH, server);
      fireEvent.change(await editor(), { target: { value: "mine" } });
      server.fail("GET", `/api/v1/artifacts/${ID}`, { status: 404, code: "not_found" });
      await comeBack();
      expect((await editor()).value).toBe("mine");
    });

    it("keeps unsaved text when the artifact was archived, and says so", async () => {
      renderDashboard(PATH, server);
      fireEvent.change(await editor(), { target: { value: "mine" } });
      const item = server.artifacts.find((entry) => entry.id === ID);
      if (item) item.state = "archived";
      await comeBack();
      expect((await editor()).value).toBe("mine");
      expect(screen.getByText(/^This artifact cannot get a new version/)).toBeTruthy();
    });
  });

  it("goes on from its own version: what is typed while it saves is kept and saved next", async () => {
    renderDashboard(PATH, server);
    fireEvent.change(await editor(), { target: { value: "# Second\n" } });
    fireEvent.click(screen.getByRole("button", { name: "Save and publish" }));
    fireEvent.change(await editor(), { target: { value: "# Third\n" } });
    await waitFor(() => expect(status()).toContain("Saved as version 2."));
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect((await editor()).value).toBe("# Third\n");
    fireEvent.click(screen.getByRole("button", { name: "Save and publish" }));
    await waitFor(() => expect(status()).toContain("Saved as version 3."));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("asks before leaving with unsaved edits, and stays or leaves as chosen", async () => {
    const { router } = renderDashboard(PATH, server);
    const area = await editor();
    // Nothing changed: leaving asks nothing.
    await act(() => router.navigate({ to: "/artifacts/$artifactId", params: { artifactId: ID } }));
    expect(router.state.location.pathname).toBe(`/artifacts/${ID}`);
    await act(() =>
      router.navigate({ to: "/artifacts/$artifactId/edit", params: { artifactId: ID } }),
    );
    fireEvent.change(await editor(), { target: { value: "unsaved" } });
    expect(area.isConnected).toBe(false);

    void router.navigate({ to: "/artifacts/$artifactId", params: { artifactId: ID } });
    const dialog = await screen.findByRole("dialog", { name: "Leave without saving?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Keep editing" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(router.state.location.pathname).toBe(PATH);
    expect((await editor()).value).toBe("unsaved");

    // A reload or a closed tab gets the browser's own prompt.
    const unload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);

    void router.navigate({ to: "/artifacts/$artifactId", params: { artifactId: ID } });
    fireEvent.click(
      within(await screen.findByRole("dialog", { name: "Leave without saving?" })).getByRole(
        "button",
        { name: "Leave without saving" },
      ),
    );
    await waitFor(() => expect(router.state.location.pathname).toBe(`/artifacts/${ID}`));
  });

  it("refuses a source whose bytes do not match the manifest, and retries", async () => {
    server.storage.fail({ corrupt: true });
    renderDashboard(PATH, server);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("The document could not be loaded");
    expect(alert.textContent).toContain("plan.md did not match its checksum");
    fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    expect((await editor()).value).toBe("# Plan\n");
  });

  it("is only for active Markdown and text artifacts", async () => {
    server.artifacts[0] = artifact(ID, { name: "Site", type: "site" });
    renderDashboard(PATH, server);
    expect(
      await screen.findByText(/Only Markdown and text artifacts can be edited here/),
    ).toBeTruthy();
    cleanup();
    server.artifacts[0] = artifact(ID, { name: "Old", type: "text", state: "archived" });
    renderDashboard(PATH, server);
    expect(await screen.findByText(/Restore it first if it is archived/)).toBeTruthy();
    cleanup();
    renderDashboard("/artifacts/zzzzzzzzzz/edit", server);
    expect(await screen.findByRole("alert", {}, { timeout: 3000 })).toBeTruthy();
  });

  it("edits text documents with the text label", async () => {
    server.artifacts[0] = artifact(ID, { name: "Notes", type: "text" });
    server.versions[ID] = [];
    await seedVersion(server, ID, [
      { path: "notes.txt", text: "plain", contentType: "text/plain" },
    ]);
    renderDashboard(PATH, server);
    expect(
      ((await screen.findByRole("textbox", { name: "Text" })) as HTMLTextAreaElement).value,
    ).toBe("plain");
  });
});

describe("links to the new screens", () => {
  it("offers publishing from the list and the content actions on the artifact page", async () => {
    const { router } = renderDashboard("/", server);
    // The navigation and the list's header both lead to publishing.
    await screen.findByRole("heading", { level: 1, name: "Artifacts" });
    const publish = screen.getAllByRole("link", { name: "Publish" });
    expect(publish.map((link) => link.getAttribute("href"))).toEqual(["/publish", "/publish"]);
    const nav = screen.getByRole("navigation", { name: "Main" });
    expect(within(nav).getByRole("link", { name: "Publish" })).toBe(publish[0]);
    await router.navigate({ to: "/artifacts/$artifactId", params: { artifactId: ID } });
    const region = await screen.findByRole("region", { name: "Content" });
    // A document is changed by editing it: that leads in the header, and publishing a file
    // goes with the rest of the content actions.
    const edit = screen.getByRole("link", { name: "Edit document" });
    expect(edit.getAttribute("href")).toBe(`/artifacts/${ID}/edit`);
    expect(region.contains(edit)).toBe(false);
    expect(
      within(region).getByRole("link", { name: "Publish a new version" }).getAttribute("href"),
    ).toBe(`/artifacts/${ID}/publish`);
    expect(within(region).getByRole("link", { name: "Version history" }).getAttribute("href")).toBe(
      `/artifacts/${ID}/history`,
    );
  });

  it("keeps publishing a new version in the header of an active site", async () => {
    server.artifacts[0] = artifact(ID, { type: "site" });
    renderDashboard(`/artifacts/${ID}`, server);
    const region = await screen.findByRole("region", { name: "Content" });
    const publish = screen.getByRole("link", { name: "Publish a new version" });
    expect(region.contains(publish)).toBe(false);
    expect(screen.queryByRole("link", { name: "Edit document" })).toBeNull();
    // Related artifacts sits with the content, not in the header.
    expect(within(region).getByRole("button", { name: "Related artifacts" })).toBeTruthy();
  });

  it("offers only the history for archived sites", async () => {
    server.artifacts[0] = artifact(ID, { type: "site", state: "archived" });
    renderDashboard(`/artifacts/${ID}`, server);
    const region = await screen.findByRole("region", { name: "Content" });
    expect(
      within(region)
        .getAllByRole("link")
        .map((link) => link.textContent),
    ).toEqual(["Version history"]);
  });
});
