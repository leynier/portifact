// The shell's sidebar (wordmark with "Admin", the theme, the account), the session page and the
// sign-in popup's landing page.
import { axeViolations } from "@portifact/ui/testing";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "./app.tsx";
import { answers, renderAt, T } from "./test-support.tsx";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.documentElement.removeAttribute("data-theme");
});

describe("the sidebar", () => {
  it("shows the wordmark with Admin, the theme choice and the account", async () => {
    const { view } = renderAt("/");
    const nav = await screen.findByRole("navigation", { name: "Admin" });
    expect(nav).toBeTruthy();
    expect(
      screen.getAllByRole("link", { name: "Portifact admin, overview" }).length,
    ).toBeGreaterThan(0);
    expect(screen.getAllByText("Admin").length).toBeGreaterThan(0);
    const profile = await screen.findByRole("link", { name: /Your session: ops ops@example.com/ });
    expect(profile.getAttribute("href")).toBe("/session");
    expect(screen.getByRole("button", { name: "Sign out of Cloudflare Access" })).toBeTruthy();
    const [theme] = screen.getAllByRole("group", { name: "Theme" });
    if (!theme) throw new Error("No theme choice");
    fireEvent.click(within(theme).getByRole("radio", { name: "Dark" }));
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(await axeViolations(view.container)).toEqual([]);
  });

  it("signs out through Cloudflare Access", async () => {
    renderAt("/");
    const signOut = await screen.findByRole("button", { name: "Sign out of Cloudflare Access" });
    const assign = vi.fn();
    vi.spyOn(window, "location", "get").mockReturnValue({ assign } as unknown as Location);
    fireEvent.click(signOut);
    expect(assign).toHaveBeenCalledWith("/cdn-cgi/access/logout");
  });
});

describe("the session page", () => {
  it("says whether actions are allowed and until when", async () => {
    vi.spyOn(Date, "now").mockReturnValue(T + 60_000);
    const { view } = renderAt("/session");
    expect(await screen.findByRole("heading", { level: 1, name: "Your session" })).toBeTruthy();
    expect(await screen.findByText("Can act")).toBeTruthy();
    expect(screen.getByText("2026-12-06 13:00 UTC")).toBeTruthy();
    expect(await axeViolations(view.container)).toEqual([]);
  });

  it("offers signing in again once actions need it, and signs in in a popup", async () => {
    vi.spyOn(Date, "now").mockReturnValue(T + 2 * 3_600_000);
    let signedInAt = T;
    const table = {
      ...answers(),
      "GET /api/me": () =>
        Response.json({
          email: "ops@example.com",
          signedInAt,
          canActUntil: signedInAt + 3_600_000,
        }),
      "GET /cdn-cgi/access/logout": () => {
        signedInAt = T + 2 * 3_600_000 - 1000;
        return new Response("Logged out");
      },
    };
    const popup = { closed: false, close: vi.fn(), location: { href: "" } };
    vi.stubGlobal("open", () => popup);
    renderAt("/session", table);
    expect(await screen.findByText("Reading only")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Sign in again" }));
    expect(await screen.findByText("Can act", {}, { timeout: 4000 })).toBeTruthy();
    expect(popup.location.href).toBe("/signed-in");
  });
});

describe("the sign-in popup's page", () => {
  it("tells the panel and closes, or says to close it where the browser refuses", async () => {
    const close = vi.spyOn(window, "close").mockImplementation(() => {});
    window.history.pushState(null, "", "/signed-in");
    render(<App />);
    expect(screen.getByRole("heading", { level: 1, name: "Signed in" })).toBeTruthy();
    expect(close).toHaveBeenCalled();
    await waitFor(() => expect(screen.getByText(/Close this window/)).toBeTruthy());
  });
});
