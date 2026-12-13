// @vitest-environment happy-dom
import { PLANS } from "@portifact/contracts";
import { axeViolations } from "@portifact/ui/testing";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  artifact,
  type FakeServer,
  fakeServer,
  renderDashboard,
  usageView,
  workspace,
} from "./test-support.tsx";

afterEach(() => {
  cleanup();
  delete document.documentElement.dataset.theme;
});

const teamUsage = () =>
  usageView({
    plan: {
      ...usageView().plan,
      name: "team",
      limits: { ...PLANS.team.limits },
      features: [...PLANS.team.features],
    },
  });

let server: FakeServer;
beforeEach(() => {
  server = fakeServer([
    artifact("k7d2qm4xab", { name: "Launch plan" }),
    artifact("p3c5rn7yzd", { name: "Budget" }),
  ]);
  server.search[""] = [
    {
      artifactId: "k7d2qm4xab",
      path: "docs/roadmap.html",
      snippet: { text: "The quarterly roadmap <b>for</b> Q3", highlights: [[4, 13]] },
      partial: true,
    },
  ];
});

const toggle = () => screen.queryByRole("button", { name: /Search inside content/ });
const searchPaths = () =>
  server.requests.filter((r) => r.path.startsWith("/api/v1/search")).map((r) => r.path);

describe("searching inside content", () => {
  it("finds artifacts by their text, with the file and a highlighted snippet", async () => {
    server.usage = teamUsage();
    const { container, router } = renderDashboard("/", server);
    await screen.findByRole("table", { name: "Your artifacts" });
    fireEvent.click(await screen.findByRole("button", { name: /Search inside content/ }));
    await waitFor(() => expect(router.state.location.search).toEqual({ in: "content" }));
    expect(toggle()?.getAttribute("aria-pressed")).toBe("true");
    // The filters describe names and settings, so they step aside.
    expect(screen.queryByRole("combobox", { name: "Type" })).toBeNull();

    fireEvent.change(screen.getByRole("searchbox", { name: "Search inside content" }), {
      target: { value: " quarterly " },
    });
    fireEvent.submit(screen.getByRole("form", { name: "Search and filter artifacts" }));
    const table = await screen.findByRole("table", {
      name: "Artifacts whose text matches the search",
    });
    expect(router.state.location.search).toEqual({ in: "content", search: "quarterly" });
    expect(searchPaths()).toEqual(["/api/v1/search?q=quarterly"]);
    const row = within(table).getAllByRole("row")[1] as HTMLElement;
    expect(within(row).getByRole("link", { name: "Launch plan" })).toBeTruthy();
    expect(row.textContent).toContain("In docs/roadmap.html");
    expect(row.textContent).toContain("Partly indexed");
    // The snippet is text: its markup is shown, never rendered, and the match is marked.
    expect(row.querySelector("b")).toBeNull();
    expect(row.textContent).toContain("<b>for</b>");
    expect([...row.querySelectorAll("mark")].map((mark) => mark.textContent)).toEqual([
      "quarterly",
    ]);
    expect(screen.getByText("Showing 1 artifact whose text matches").getAttribute("role")).toBe(
      "status",
    );
    for (const theme of ["light", "dark"] as const) {
      document.documentElement.dataset.theme = theme;
      expect(await axeViolations(container), theme).toEqual([]);
    }
  });

  it("says when no text matches, and goes back to the name search when unchecked", async () => {
    server.usage = teamUsage();
    const { router } = renderDashboard("/?in=content&search=nothing", server);
    expect(await screen.findByText("No artifact's text matches")).toBeTruthy();
    expect(screen.getByText(/Archived artifacts are not searched/).getAttribute("role")).toBe(
      "status",
    );
    fireEvent.click(toggle() as HTMLElement);
    await waitFor(() => expect(router.state.location.search).toEqual({ search: "nothing" }));
    expect(await screen.findByText("No artifacts match")).toBeTruthy();
  });

  it("clears a content search that found nothing, staying inside content", async () => {
    server.usage = teamUsage();
    const { router } = renderDashboard("/?in=content&search=nothing", server);
    await screen.findByText("No artifact's text matches");
    expect(
      screen.getByRole("searchbox", { name: "Search inside content" }).getAttribute("placeholder"),
    ).toBe("Words in the text, then press Enter");
    const empty = screen.getByText("No artifact's text matches").parentElement as HTMLElement;
    fireEvent.click(within(empty).getByRole("button", { name: "Clear the search" }));
    await waitFor(() => expect(router.state.location.search).toEqual({ in: "content" }));
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("searchbox", { name: "Search inside content" }),
      ),
    );
  });

  it("is not offered without the plan, and the URL alone does not turn it on", async () => {
    renderDashboard("/?in=content&search=quarterly", server);
    await screen.findByText("No artifacts match");
    expect(toggle()).toBeNull();
    expect(searchPaths()).toEqual([]);
  });

  it("is offered to a workspace's editors on a plan with it, and not to its members", async () => {
    server.workspaces.acme = workspace("acme", "editor", { usage: teamUsage() });
    server.search.acme = [
      {
        artifactId: "p3c5rn7yzd",
        path: "index.md",
        snippet: { text: "budget lines", highlights: [[0, 6]] },
        partial: false,
      },
    ];
    renderDashboard("/?workspace=acme&in=content&search=budget", server);
    await screen.findByRole("table", { name: "Artifacts whose text matches the search" });
    expect(searchPaths()).toEqual(["/api/v1/search?q=budget&workspace=acme"]);
    cleanup();

    server.workspaces.team = workspace("team", "member", { usage: teamUsage() });
    renderDashboard("/?workspace=team&in=content&search=budget", server);
    await screen.findByRole("heading", { name: "Artifacts" });
    expect(toggle()).toBeNull();
    expect(searchPaths()).toEqual(["/api/v1/search?q=budget&workspace=acme"]);
  });
});

describe("AI search", () => {
  it("requests explicit opt-in on a free space, searches only on submit and lets its owner withdraw", async () => {
    renderDashboard("/", server);
    fireEvent.click(await screen.findByRole("button", { name: "AI search" }));
    const dialog = within(await screen.findByRole("dialog", { name: "AI search" }));
    const enable = await dialog.findByRole("button", { name: "Enable for this space" });
    expect(dialog.getByRole("button", { name: "Close" })).toBeTruthy();
    expect(searchPaths()).toHaveLength(0);
    expect(dialog.getByText(/Cloudflare Workers AI/)).toBeTruthy();
    fireEvent.click(enable);
    const input = await dialog.findByRole("textbox", { name: /Search/ });
    fireEvent.change(input, { target: { value: "roadmap" } });
    expect(searchPaths()).toHaveLength(0);
    fireEvent.submit(dialog.getByRole("form", { name: "AI search" }));
    await dialog.findByRole("link", { name: "Launch plan" });
    expect(searchPaths()).toEqual(["/api/v1/search?q=roadmap&mode=hybrid&limit=40"]);
    fireEvent.click(dialog.getByRole("button", { name: "Disable for this space" }));
    await dialog.findByRole("button", { name: "Enable for this space" });
    expect(dialog.queryByRole("link")).toBeNull();
    expect(server.semantic.size).toBe(0);
  });
  it("finds related artifacts only when requested", async () => {
    server.semantic.add("");
    renderDashboard("/artifacts/p3c5rn7yzd", server);
    fireEvent.click(await screen.findByRole("button", { name: "Related artifacts" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Related artifacts" }));
    const action = await dialog.findByRole("button", { name: "Related artifacts" });
    expect(server.requests.some((r) => r.path.startsWith("/api/v1/related"))).toBe(false);
    fireEvent.click(action);
    expect(await dialog.findByRole("link", { name: "Launch plan" })).toBeTruthy();
    expect(server.requests.some((r) => r.path === "/api/v1/related?artifactId=p3c5rn7yzd")).toBe(
      true,
    );
  });
});
