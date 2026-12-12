import { axeViolations } from "@portifact/ui/testing";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { screenFor } from "./app.tsx";
import { bytes, count, date, usd, yes } from "./format.ts";
import { answers, renderAt, T } from "./test-support.tsx";

afterEach(() => {
  vi.unstubAllGlobals();
});

async function heading(name: string | RegExp) {
  return screen.findByRole("heading", { level: 1, name });
}

/** Submits the page's search form, as pressing Enter in its box does. */
function submitSearch() {
  const form = screen.getByRole("searchbox").closest("form");
  if (!form) throw new Error("no search form");
  fireEvent.submit(form);
}

async function noViolations(container: HTMLElement) {
  expect(await axeViolations(container)).toEqual([]);
}

describe("the screens", () => {
  it("shows the overview's totals, regions and budget", async () => {
    const { view } = renderAt("/");
    await heading("Overview");
    const requests = (await screen.findByText("Requests this month")).parentElement;
    if (!requests) throw new Error("no requests tile");
    expect(within(requests).getByText("1,234")).toBeTruthy();
    expect(within(requests).getByText("Since 2026-12-06 12:00 UTC")).toBeTruthy();
    const regions = screen.getByRole("table", { name: "Totals by region" });
    const eu = within(regions).getByRole("rowheader", { name: "eu" }).closest("tr");
    if (!eu) throw new Error("no eu row");
    expect(within(eu).getByText("1.0 MB")).toBeTruthy();
    expect(within(eu).getByText("9.0 KB")).toBeTruthy();
    expect(within(regions).getByText("38")).toBeTruthy();
    expect(screen.getByText("alert50")).toBeTruthy();
    expect(screen.getByText("Set by an override")).toBeTruthy();
    expect(await screen.findByText("ops@example.com")).toBeTruthy();
    await noViolations(view.container);
  });

  it.each([
    ["Review reports", "Moderation"],
    ["View operations", "Operations"],
  ])("opens %s directly from the overview", async (label, destination) => {
    renderAt("/");
    await heading("Overview");
    fireEvent.click(screen.getByRole("link", { name: label }));
    await heading(destination);
  });

  it("searches users with the text in the body, never in a URL", async () => {
    const { calls, view } = renderAt("/users");
    await heading("Users");
    await screen.findByRole("link", { name: "alice@example.com" });
    fireEvent.change(screen.getByRole("searchbox", { name: "Search users" }), {
      target: { value: "  alice@example.com " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    await waitFor(() => expect(calls.filter((call) => call.url === "/api/users")).toHaveLength(2));
    const last = calls.at(-1);
    expect(last?.method).toBe("POST");
    expect(JSON.parse(last?.body ?? "{}")).toEqual({ query: "alice@example.com", cursor: null });
    expect(calls.every((call) => !call.url.includes("alice"))).toBe(true);
    expect(window.location.href).not.toContain("alice");
    fireEvent.click(screen.getByRole("button", { name: "Clear the search" }));
    await waitFor(() => expect(JSON.parse(calls.at(-1)?.body ?? "{}").query).toBeNull());
    await noViolations(view.container);
  });

  it("opens an account from the list and shows its details", async () => {
    const { view } = renderAt("/users");
    fireEvent.click(await screen.findByRole("link", { name: "alice@example.com" }));
    await heading("alice@example.com");
    expect(window.location.pathname).toBe("/users/u_alice");
    expect(screen.getByText("Not suspended")).toBeTruthy();
    expect(screen.getByText("Email verified", { selector: "span" })).toBeTruthy();
    expect(screen.getByText("2")).toBeTruthy();
    const features = screen.getByRole("list", { name: "Features" });
    expect(
      within(features)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual(["pin", "analytics"]);
    expect(screen.getByRole("meter", { name: "Storage" })).toBeTruthy();
    expect(screen.getByText("1.5 MB of 25 GB")).toBeTruthy();
    const workspaces = screen.getByRole("table", { name: "Workspaces of this account" });
    expect(within(workspaces).getByRole("link", { name: "Acme" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "All of this account's artifacts" })).toBeTruthy();
    await noViolations(view.container);
  });

  it("shows a suspended account's reason", async () => {
    const table = answers();
    const { userDetail } = await import("./test-support.tsx");
    table["GET /api/users/u_alice"] = () =>
      Response.json({
        ...userDetail,
        emailVerified: false,
        suspension: { reason: "spam", since: T },
        workspaces: [],
        artifacts: [],
        artifactsNext: null,
      });
    renderAt("/users/u_alice", table);
    expect(await screen.findByText("Account suspended")).toBeTruthy();
    expect(screen.getByText(`Since ${date(T)}. Reason: spam`)).toBeTruthy();
    expect(screen.getByText("Suspended")).toBeTruthy();
    expect(screen.getByText("Email not verified")).toBeTruthy();
    expect(screen.getByText("Not a member of any workspace.")).toBeTruthy();
    expect(screen.getByText("No artifacts in the personal space.")).toBeTruthy();
  });

  it("lists and opens workspaces", async () => {
    const { calls, view } = renderAt("/workspaces");
    await heading("Workspaces");
    fireEvent.change(screen.getByRole("searchbox", { name: "Search workspaces" }), {
      target: { value: "acme" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    await waitFor(() =>
      expect(JSON.parse(calls.at(-1)?.body ?? "{}")).toEqual({ query: "acme", cursor: null }),
    );
    fireEvent.click(await screen.findByRole("link", { name: "acme" }));
    await heading("Acme");
    expect(screen.getByText("Only the first 1 members are listed.")).toBeTruthy();
    expect(screen.getByText("free (no plan row)")).toBeTruthy();
    await noViolations(view.container);
  });

  it("pages artifacts and filters them by owner in the page's address", async () => {
    const { calls, view } = renderAt("/artifacts");
    await heading("Artifacts");
    await screen.findByRole("link", { name: "Launch plan" });
    fireEvent.click(screen.getByRole("button", { name: "Load more" }));
    await screen.findByRole("link", { name: "Second" });
    expect(screen.queryByRole("button", { name: "Load more" })).toBeNull();
    fireEvent.change(screen.getByRole("searchbox", { name: "Owner ID" }), {
      target: { value: "u_alice" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Filter" }));
    await waitFor(() => expect(calls.at(-1)?.url).toBe("/api/artifacts?owner=u_alice"));
    expect(window.location.search).toBe("?owner=u_alice");
    fireEvent.click(screen.getByRole("button", { name: "Clear owner ID" }));
    await waitFor(() => expect(window.location.search).toBe(""));
    await noViolations(view.container);
  });

  it("refuses an owner that is not an ID before it reaches the address or a request", async () => {
    const { calls, view } = renderAt("/artifacts");
    await screen.findByRole("link", { name: "Launch plan" });
    fireEvent.change(screen.getByRole("searchbox", { name: "Owner ID" }), {
      target: { value: "someone@example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Filter" }));
    expect(await screen.findByText(/Use an account or workspace ID/)).toBeTruthy();
    expect(window.location.search).toBe("");
    expect(calls.some((call) => call.url.includes("owner"))).toBe(false);
    await noViolations(view.container);
    view.unmount();
    const opened = renderAt("/artifacts?owner=someone%40example.com");
    expect(await screen.findByText(/Use an account or workspace ID/)).toBeTruthy();
    expect(await screen.findByText("No artifacts match.")).toBeTruthy();
    expect(opened.calls.some((call) => call.url.startsWith("/api/artifacts"))).toBe(false);
  });

  it("drops a pending page of the list a filter replaced", async () => {
    let release: (response: Response) => void = () => undefined;
    const pending = new Promise<Response>((resolve) => {
      release = resolve;
    });
    const table = answers();
    const second = table["GET /api/artifacts?cursor=cursor-1"] as () => Response;
    table["GET /api/artifacts?cursor=cursor-1"] = (() => pending) as unknown as () => Response;
    table["GET /api/artifacts?owner=u_alice"] = table["GET /api/artifacts"] as () => Response;
    const { calls } = renderAt("/artifacts", table);
    await screen.findByRole("link", { name: "Launch plan" });
    fireEvent.click(screen.getByRole("button", { name: "Load more" }));
    fireEvent.change(screen.getByRole("searchbox", { name: "Owner ID" }), {
      target: { value: "u_alice" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Filter" }));
    await waitFor(() => expect(calls.at(-1)?.url).toBe("/api/artifacts?owner=u_alice"));
    await screen.findByRole("link", { name: "Launch plan" });
    release(second());
    await pending;
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.queryByRole("link", { name: "Second" })).toBeNull();
    // The new list keeps its own cursor, not the stale page's end.
    expect(screen.getByRole("button", { name: "Load more" })).toBeTruthy();
  });

  it("shows an artifact's metadata and counts only", async () => {
    const { view } = renderAt("/artifacts/abcdefghij");
    await heading("Launch plan");
    expect(screen.getByText("Legal hold", { selector: "span" })).toBeTruthy();
    expect(screen.getByText("Under a legal hold")).toBeTruthy();
    expect(screen.getByRole("link", { name: "alice@example.com" }).getAttribute("href")).toBe(
      "/users/u_alice",
    );
    const data = screen.getByRole("region", { name: "Artifact data" });
    expect(within(data).getByText("512 B")).toBeTruthy();
    expect(within(data).getByText("signed_in")).toBeTruthy();
    const versions = screen.getByRole("region", { name: "Versions and size" });
    expect(within(versions).getByText("Version 2")).toBeTruthy();
    expect(within(versions).getByText("2.0 KB")).toBeTruthy();
    const views = screen.getByText("Page views").parentElement;
    expect(views?.textContent).toBe("Page views10");
    expect(screen.getByRole("button", { name: "Copy ID" })).toBeTruthy();
    await noViolations(view.container);
  });

  it("shows moderation's reports, suspensions and holds", async () => {
    const { view } = renderAt("/moderation");
    await heading("Moderation");
    const [reports] = await screen.findAllByRole("region", { name: "Abuse reports" });
    if (!reports) throw new Error("no reports section");
    expect(within(reports).getByText("phishing")).toBeTruthy();
    expect(await screen.findByText("artifact (with its account)")).toBeTruthy();
    expect(screen.getByText("Until released")).toBeTruthy();
    await noViolations(view.container);
    fireEvent.click(within(reports).getByRole("link", { name: date(T) }));
    await heading("Report rep_1");
    expect(screen.getByText("It asks for passwords.")).toBeTruthy();
    expect(screen.getByText("Rita")).toBeTruthy();
  });

  it("shows operations: budget, findings, suppressions, domains and blocked names", async () => {
    const { view } = renderAt("/operations");
    await heading("Operations");
    expect(await screen.findByText("objects/u/abc")).toBeTruthy();
    expect(await screen.findByText("a***@example.com")).toBeTruthy();
    const domains = await screen.findByRole("table", { name: "Domains" });
    expect(within(domains).getByText("active")).toBeTruthy();
    expect(within(domains).getByText("txt_missing")).toBeTruthy();
    expect(within(domains).getByRole("link", { name: "u_alice" })).toBeTruthy();
    expect(await screen.findByText("evil.test")).toBeTruthy();
    const alerts = await screen.findByRole("table", { name: "Alerts this cycle" });
    const alert = within(alerts).getByText("alert25").closest("tr");
    if (!alert) throw new Error("no alert row");
    expect(within(alert).getByText("US$12.50")).toBeTruthy();
    expect(within(alert).getByText("No")).toBeTruthy();
    await noViolations(view.container);
  });

  it("shows a quiet budget and a report without optional fields", async () => {
    const { budget, reportDetail } = await import("./test-support.tsx");
    const table = answers();
    table["GET /api/budget"] = () =>
      Response.json({
        budget: {
          ...budget,
          measuredAt: 0,
          actions: [],
          overridden: false,
          override: { level: "none", until: T, note: null },
          alerts: [{ createdAt: T, kind: "alert25", projectedUsd: 1, notified: true }],
        },
      });
    table["GET /api/reports/rep_1"] = () =>
      Response.json({
        ...reportDetail,
        status: "dismissed",
        address: null,
        reporterName: null,
        details: null,
        locale: "es",
        resolvedAt: T,
        outcomeNotice: "sent",
      });
    renderAt("/operations", table);
    expect(await screen.findByText("Never")).toBeTruthy();
    expect(screen.getByText(`none, until ${date(T)}`)).toBeTruthy();
    renderAt("/moderation/reports/rep_1", table);
    expect(await screen.findByText("sent")).toBeTruthy();
    expect(screen.getByText("es")).toBeTruthy();
  });

  it("shows the budget's empty state", async () => {
    const table = answers();
    table["GET /api/budget"] = () => Response.json({ budget: null });
    renderAt("/operations", table);
    expect(
      await screen.findByText("No budget state yet: the jobs Worker has not run."),
    ).toBeTruthy();
  });

  it("shows the admin log with links to what was viewed", async () => {
    const { view } = renderAt("/log");
    await heading("Admin log");
    expect(await screen.findByRole("link", { name: "u_alice" })).toBeTruthy();
    expect(screen.getByText("search.users")).toBeTruthy();
    await noViolations(view.container);
  });

  it("says when a detail does not exist, and when the API fails", async () => {
    renderAt("/users/u_missing");
    expect(await screen.findByText("Nothing has this ID.")).toBeTruthy();
    const table = answers();
    table["GET /api/home"] = () =>
      Response.json(
        { error: { code: "internal", message: "Something went wrong." } },
        { status: 500 },
      );
    renderAt("/", table);
    expect(await screen.findByRole("alert")).toBeTruthy();
  });

  it("says when a list fails and when it is empty", async () => {
    const table = answers();
    table["GET /api/log"] = () => new Response("oops", { status: 502 });
    table["GET /api/blocked"] = () => Response.json({ items: [], next: null });
    renderAt("/log", table);
    expect(await screen.findByText("Something went wrong.")).toBeTruthy();
  });

  it("shows a page that does not exist", async () => {
    renderAt("/nowhere");
    await heading("Page not found");
    fireEvent.click(screen.getByRole("link", { name: "Back to the overview" }));
    await heading("Overview");
  });
});

describe("the screens' states", () => {
  it("loads an answer again after a failure", async () => {
    const table = answers();
    const home = table["GET /api/home"] as () => Response;
    let failed = false;
    table["GET /api/home"] = () => {
      if (failed) return home();
      failed = true;
      return Response.json({ error: { code: "internal", message: "Try later." } }, { status: 500 });
    };
    renderAt("/", table);
    expect(await screen.findByText("Try later.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Requests this month")).toBeTruthy();
  });

  it("loads a list's first page again after a failure, and says how much is shown", async () => {
    const table = answers();
    const log = table["GET /api/log"] as () => Response;
    let failed = false;
    table["GET /api/log"] = () => {
      if (failed) return log();
      failed = true;
      return new Response("oops", { status: 502 });
    };
    const { view } = renderAt("/log", table);
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("link", { name: "u_alice" })).toBeTruthy();
    expect(screen.getByText("All 3 shown")).toBeTruthy();
    expect(screen.getByText("done")).toBeTruthy();
    await noViolations(view.container);
  });

  it("asks for a later page again after it failed", async () => {
    const table = answers();
    const second = table["GET /api/artifacts?cursor=cursor-1"] as () => Response;
    let failed = false;
    table["GET /api/artifacts?cursor=cursor-1"] = () => {
      if (failed) return second();
      failed = true;
      return new Response("oops", { status: 502 });
    };
    renderAt("/artifacts", table);
    expect(await screen.findByText("1 shown, more to load")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Load more" }));
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("link", { name: "Second" })).toBeTruthy();
    expect(screen.getByText("All 2 shown")).toBeTruthy();
  });

  it("keeps a detail page's title and way back while it fails", async () => {
    renderAt("/workspaces/ws_missing");
    await heading("Workspace");
    expect(await screen.findByText("Nothing has this ID.")).toBeTruthy();
    const main = screen.getByRole("main");
    expect(within(main).getByRole("link", { name: "Workspaces" })).toBeTruthy();
  });

  it("explains an empty list, and clears the artifact filters", async () => {
    const table = answers();
    const empty = () => Response.json({ items: [], next: null });
    table["POST /api/users"] = empty;
    table["POST /api/workspaces"] = empty;
    table["GET /api/artifacts?state=archived"] = empty;
    const users = renderAt("/users", table);
    expect(await screen.findByText("Accounts appear here once someone signs up.")).toBeTruthy();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search users" }), {
      target: { value: "nobody" },
    });
    submitSearch();
    expect(await screen.findByText("Try the whole email address or the account ID.")).toBeTruthy();
    users.view.unmount();
    const workspaces = renderAt("/workspaces", table);
    expect(await screen.findByText(/Only the operator creates workspaces/)).toBeTruthy();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search workspaces" }), {
      target: { value: "nobody" },
    });
    submitSearch();
    expect(await screen.findByText("Try the slug or the workspace ID.")).toBeTruthy();
    workspaces.view.unmount();
    const { view } = renderAt("/artifacts?state=archived", table);
    expect(await screen.findByText("Change or clear the filters to see more.")).toBeTruthy();
    await noViolations(view.container);
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    await screen.findByRole("link", { name: "Launch plan" });
    expect(window.location.search).toBe("");
    expect(screen.queryByRole("button", { name: "Clear filters" })).toBeNull();
  });

  it("copies an ID from a detail page's header", async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    renderAt("/workspaces/ws_1");
    await heading("Acme");
    fireEvent.click(screen.getByRole("button", { name: "Copy ID" }));
    await screen.findByRole("button", { name: "Copied" });
    expect(writeText).toHaveBeenCalledWith("ws_1");
  });

  it("links a suspension to its report and marks a released hold", async () => {
    const table = answers();
    const holds = table["GET /api/holds"] as () => Response;
    table["GET /api/holds?all=1"] = () =>
      Response.json({
        items: [
          {
            id: "hold_3",
            region: "default",
            artifactId: "cccccccccc",
            ownerId: "u_alice",
            reason: "order",
            createdAt: T,
            releaseAt: null,
            releasedAt: T,
          },
        ],
        next: null,
      });
    table["GET /api/holds"] = holds;
    renderAt("/moderation", table);
    const suspensions = await screen.findByRole("region", { name: "Open suspensions" });
    expect(await within(suspensions).findByRole("link", { name: "rep_1" })).toBeTruthy();
    const held = screen.getByRole("region", { name: "Legal holds" });
    await within(held).findByText("Until released");
    fireEvent.click(within(held).getByRole("combobox", { name: "Holds shown" }));
    fireEvent.click(await screen.findByRole("option", { name: "Every hold" }));
    expect(await within(held).findByText(`Released ${date(T)}`)).toBeTruthy();
    expect(within(held).queryByText("order")).toBeNull();
  });
});

describe("routes", () => {
  it("matches only the panel's pages", () => {
    for (const path of [
      "/users/a/b",
      "/moderation/x",
      "/operations/x",
      "/log/x",
      "/x/y/z/w",
      "/",
    ]) {
      const found = screenFor(path);
      expect(found === null, path).toBe(path !== "/");
    }
  });
});

describe("formats", () => {
  it("writes numbers, sizes, times and flags in English and UTC", () => {
    expect(count(1234567)).toBe("1,234,567");
    expect(bytes(999)).toBe("999 B");
    expect(bytes(1500)).toBe("1.5 KB");
    expect(bytes(25_000_000_000)).toBe("25 GB");
    expect(date(null)).toBe("None");
    expect(date(Date.UTC(2026, 0, 2, 3, 4))).toBe("2026-01-02 03:04 UTC");
    expect(usd(3)).toBe("US$3.00");
    expect(yes(true)).toBe("Yes");
    expect(yes(false)).toBe("No");
  });
});
