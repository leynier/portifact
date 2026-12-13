// The panel's action forms: the form and a reason, the review with the notice the server
// rendered, the target and the action's keyword to type or copy, then the operator tool's answer;
// an old sign-in signs in again in a popup and retries; the same attempt keeps its key.
import { AbuseReason, UNMETERED_DATA_LIMITS } from "@portifact/contracts";
import { axeViolations } from "@portifact/ui/testing";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  artifactSpecs,
  createWorkspaceSpec,
  dataLimitsSpec,
  operationSpecs,
  reportSpecs,
  userSpecs,
  workspaceSpecs,
} from "./action-specs.ts";
import { answers, type Call, plan, renderAt, T, userDetail } from "./test-support.tsx";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

const json =
  (body: unknown, status = 200) =>
  () =>
    Response.json(body, { status });

const PREVIEW = {
  notices: [
    {
      audience: "managers",
      subject: "We suspended Launch plan",
      text: "We suspended Launch plan.\nFacts: It asks for bank passwords.",
    },
    { audience: "data_authors", subject: "Data", text: "Your data." },
  ],
  confirm: "suspend",
  target: "abcdefghij",
};

const REPORT = {
  id: "rep_1",
  status: "open",
  artifactId: "abcdefghij",
  reason: "phishing",
} as const;

function bodies(calls: Call[], url: string) {
  return calls
    .filter((call) => call.method === "POST" && call.url === url)
    .map((call) => JSON.parse(call.body ?? "{}") as Record<string, unknown>);
}

async function openAction(name: string) {
  const actions = await screen.findByRole("region", { name: "Actions" });
  fireEvent.click(within(actions).getByRole("button", { name }));
  return screen.findByRole("dialog", { name });
}

function type(dialog: HTMLElement, label: string | RegExp, value: string) {
  fireEvent.change(within(dialog).getByLabelText(label), { target: { value } });
}

/** Types the action's keyword once the review has loaded. */
async function confirmWith(dialog: HTMLElement, keyword: string) {
  const input = await within(dialog).findByLabelText(`Type ${keyword} to confirm`);
  fireEvent.change(input, { target: { value: keyword } });
}

describe("an action", () => {
  it("reviews the notice, needs the target typed, runs and shows the operator tool's answer", async () => {
    const table = {
      ...answers(),
      "POST /api/actions/preview": json(PREVIEW),
      "POST /api/actions": json({
        outcome: "done",
        output: "Suspended abcdefghij (sus_1). The statement of reasons is recorded.",
        replayed: false,
      }),
    };
    const { calls, view } = renderAt("/artifacts/abcdefghij", table);
    const dialog = await openAction("Suspend artifact");
    type(dialog, "Facts", "It asks for bank passwords.");
    type(dialog, "Ground", "Acceptable Use Policy: phishing.");
    type(dialog, "Data authors (optional)", "v_1, u_2,");
    type(dialog, "Reason (admin log only)", "Report rep_1 checked.");
    fireEvent.click(within(dialog).getByRole("button", { name: "Review" }));
    const managers = await within(dialog).findByRole("region", {
      name: "The people who manage it",
    });
    expect(within(managers).getByText("Subject: We suspended Launch plan")).toBeTruthy();
    expect(managers.textContent).toContain("Facts: It asks for bank passwords.");
    expect(
      within(dialog).getByRole("region", {
        name: "Signed-in authors of its data, only those the decision names",
      }),
    ).toBeTruthy();
    const [preview] = bodies(calls, "/api/actions/preview");
    expect(preview).toMatchObject({
      action: "suspend-artifact",
      artifactId: "abcdefghij",
      abuseReason: AbuseReason.options[0],
      facts: "It asks for bank passwords.",
      ground: "Acceptable Use Policy: phishing.",
      dataAuthors: ["v_1", "u_2"],
      reason: "Report rep_1 checked.",
    });
    expect(String(preview?.key)).toMatch(/^k_[0-9a-f]{32}$/);
    const run = within(dialog).getByRole("button", { name: "Suspend artifact" });
    expect((run as HTMLButtonElement).disabled).toBe(true);
    // The review says what will run (the action, the target, each filled field and the reason)
    // and offers the keyword to copy.
    const summary = within(dialog).getByRole("region", { name: "What will run" });
    expect(within(summary).getByText("Action")).toBeTruthy();
    expect(within(summary).getByText("Target")).toBeTruthy();
    expect(within(summary).getByText("It asks for bank passwords.")).toBeTruthy();
    expect(within(summary).getByText("Data authors (optional)")).toBeTruthy();
    expect(within(summary).getByText("Report rep_1 checked.")).toBeTruthy();
    expect(within(dialog).getAllByText("abcdefghij").length).toBeGreaterThan(0);
    expect(within(dialog).getByRole("button", { name: "Copy keyword" })).toBeTruthy();
    type(dialog, "Type suspend to confirm", "abcdefghij");
    expect((run as HTMLButtonElement).disabled).toBe(true);
    type(dialog, "Type suspend to confirm", "suspend");
    expect((run as HTMLButtonElement).disabled).toBe(false);
    expect(await axeViolations(view.container)).toEqual([]);
    fireEvent.click(run);
    expect(await within(dialog).findByText(/Suspended abcdefghij \(sus_1\)/)).toBeTruthy();
    expect(within(dialog).getByText("Done")).toBeTruthy();
    const [action] = bodies(calls, "/api/actions");
    expect(action).toEqual({ ...preview, confirm: "suspend" });
    const loads = calls.filter((call) => call.url === "/api/artifacts/abcdefghij").length;
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    // The page reads the artifact again after a change.
    await waitFor(() =>
      expect(calls.filter((call) => call.url === "/api/artifacts/abcdefghij").length).toBe(
        loads + 1,
      ),
    );
  });

  it("keeps the page while it reads again, then returns focus and announces the update", async () => {
    let release: () => void = () => undefined;
    let reads = 0;
    const { artifactDetail } = await import("./test-support.tsx");
    const table = {
      ...answers(),
      "GET /api/artifacts/abcdefghij": () => {
        reads += 1;
        return reads === 1
          ? Response.json(artifactDetail)
          : (new Promise<Response>((resolve) => {
              release = () => resolve(Response.json({ ...artifactDetail, name: "Renamed" }));
            }) as unknown as Response);
      },
      "POST /api/actions/preview": json({ notices: [], confirm: null, target: "abcdefghij" }),
      "POST /api/actions": json({ outcome: "done", output: "Withheld.", replayed: false }),
    };
    renderAt("/artifacts/abcdefghij", table);
    const dialog = await openAction("Withhold attachment");
    type(dialog, "Attachment ID", "att_1");
    type(dialog, "Facts", "F");
    type(dialog, "Ground", "G");
    type(dialog, "Reason (admin log only)", "Checked.");
    fireEvent.click(within(dialog).getByRole("button", { name: "Review" }));
    fireEvent.click(await within(dialog).findByRole("button", { name: "Withhold attachment" }));
    await within(dialog).findByText("Done");
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    // The old answer stays on screen with a quiet note instead of a skeleton.
    expect(await screen.findByText("Updating")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1, name: "Launch plan" })).toBeTruthy();
    release();
    await screen.findByRole("heading", { level: 1, name: "Renamed" });
    const button = screen.getByRole("button", { name: "Withhold attachment" });
    await waitFor(() => expect(document.activeElement).toBe(button));
    const actions = screen.getByRole("region", { name: "Actions" });
    expect(within(actions).getByRole("status").textContent).toBe("Updated");
    expect(screen.queryByText("Updating")).toBeNull();
  });

  it("marks problems inline, with counters and the date's form, before asking the server", async () => {
    const { calls } = renderAt("/artifacts/abcdefghij");
    const dialog = await openAction("Suspend artifact");
    expect(within(dialog).getByText("0 of 2,000 characters")).toBeTruthy();
    // Ground and the reason share the 500-character limit.
    expect(within(dialog).getAllByText("0 of 500 characters")).toHaveLength(2);
    expect(within(dialog).getByLabelText("Facts").getAttribute("maxlength")).toBe("2000");
    expect(within(dialog).getByLabelText("Ground").getAttribute("maxlength")).toBe("500");
    fireEvent.click(within(dialog).getByRole("button", { name: "Review" }));
    expect(await within(dialog).findByText("Fill in facts.")).toBeTruthy();
    expect(within(dialog).getByText("Fill in ground.")).toBeTruthy();
    expect(within(dialog).getByText("Say why, for the admin log.")).toBeTruthy();
    expect(document.activeElement).toBe(within(dialog).getByLabelText("Facts"));
    expect(bodies(calls, "/api/actions/preview")).toEqual([]);
    type(dialog, "Facts", "Some facts.");
    expect(within(dialog).queryByText("Fill in facts.")).toBeNull();
    expect(within(dialog).getByText("11 of 2,000 characters")).toBeTruthy();
  });

  it("checks a UTC date and a number in the plan form", async () => {
    const { calls } = renderAt("/users/u_alice");
    const dialog = await openAction("Set plan");
    const until = within(dialog).getByLabelText("Valid until (UTC date, optional)");
    expect(until.getAttribute("placeholder")).toBe("YYYY-MM-DD");
    type(dialog, "Valid until (UTC date, optional)", "31/01/2027");
    type(dialog, "Seats", "0");
    type(dialog, "Reason (admin log only)", "Renewal.");
    fireEvent.click(within(dialog).getByRole("button", { name: "Review" }));
    expect(await within(dialog).findByText("Use a UTC date written as YYYY-MM-DD.")).toBeTruthy();
    expect(within(dialog).getByText("Use a number above zero.")).toBeTruthy();
    expect(bodies(calls, "/api/actions/preview")).toEqual([]);
  });

  it("says when nobody is emailed and needs no confirmation when the action asks none", async () => {
    const table = {
      ...answers(),
      "POST /api/actions/preview": json({ notices: [], confirm: null, target: "evil.example" }),
      "POST /api/actions": json({
        outcome: "refused",
        output: "That name is not blocked.",
        replayed: false,
      }),
    };
    const { calls } = renderAt("/operations", table);
    const dialog = await openAction("Unblock domain");
    type(dialog, "Name", "evil.example");
    type(dialog, "Reason (admin log only)", "Customer asked.");
    fireEvent.click(within(dialog).getByRole("button", { name: "Review" }));
    expect(await within(dialog).findByText("Nobody is emailed by this action.")).toBeTruthy();
    expect(within(dialog).queryByLabelText(/to confirm/)).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "Unblock domain" }));
    expect(await within(dialog).findByText("Refused")).toBeTruthy();
    expect(within(dialog).getByText("That name is not blocked.")).toBeTruthy();
    expect(bodies(calls, "/api/actions")[0]).not.toHaveProperty("confirm");
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
  });

  it("signs in again in a popup and then runs the same attempt by itself", async () => {
    const old = 1_000_000;
    let signedInAt = old;
    let runs = 0;
    const table = {
      ...answers(),
      "GET /api/me": () =>
        Response.json({
          email: "ops@example.com",
          signedInAt,
          canActUntil: signedInAt + 3_600_000,
        }),
      "GET /cdn-cgi/access/logout": () => {
        // Access issues a new token once the popup comes back through it.
        signedInAt = Date.now();
        return new Response("Logged out");
      },
      "POST /api/actions/preview": json({ notices: [], confirm: "remove", target: "u_alice" }),
      "POST /api/actions": () => {
        runs += 1;
        return runs === 1
          ? Response.json(
              { error: { code: "login_required", message: "Sign in again." } },
              { status: 401 },
            )
          : Response.json({ outcome: "done", output: "Removed.", replayed: false });
      },
    };
    const popup = { closed: false, close: vi.fn(), location: { href: "" } };
    const open = vi.fn(() => popup);
    vi.stubGlobal("open", open);
    const { calls } = renderAt("/users/u_alice", table);
    const dialog = await openAction("Remove plan");
    type(dialog, "Reason (admin log only)", "Contract ended.");
    fireEvent.click(within(dialog).getByRole("button", { name: "Review" }));
    await confirmWith(dialog, "remove");
    fireEvent.click(await within(dialog).findByRole("button", { name: "Remove plan" }));
    expect(await within(dialog).findByText("Sign in again to act")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Sign in again" }));
    expect(open).toHaveBeenCalledTimes(1);
    expect(await within(dialog).findByText("Done", {}, { timeout: 4000 })).toBeTruthy();
    expect(popup.location.href).toBe("/signed-in");
    expect(popup.close).toHaveBeenCalled();
    const [first, second] = bodies(calls, "/api/actions");
    expect(second?.key).toBe(first?.key);
    expect(second?.confirm).toBe("remove");
  });

  it("signs in in this tab when no popup opens, then reopens the form and retries", async () => {
    let runs = 0;
    const table = {
      ...answers(),
      "GET /cdn-cgi/access/logout": () => new Response("Logged out"),
      "POST /api/actions/preview": json({ notices: [], confirm: "remove", target: "u_alice" }),
      "POST /api/actions": () => {
        runs += 1;
        return runs === 1
          ? Response.json(
              { error: { code: "login_required", message: "Sign in again." } },
              { status: 401 },
            )
          : Response.json({ outcome: "done", output: "Removed.", replayed: false });
      },
    };
    vi.stubGlobal("open", () => null);
    const first = renderAt("/users/u_alice", table);
    const dialog = await openAction("Remove plan");
    type(dialog, "Reason (admin log only)", "Contract ended.");
    fireEvent.click(within(dialog).getByRole("button", { name: "Review" }));
    await confirmWith(dialog, "remove");
    fireEvent.click(await within(dialog).findByRole("button", { name: "Remove plan" }));
    const signIn = await within(dialog).findByRole("button", { name: "Sign in again" });
    // Only the reload is replaced: the page is already drawn.
    const reload = vi.fn();
    vi.spyOn(window, "location", "get").mockReturnValue({ reload } as unknown as Location);
    fireEvent.click(signIn);
    await waitFor(() => expect(reload).toHaveBeenCalled());
    vi.restoreAllMocks();
    const [sent] = bodies(first.calls, "/api/actions");
    first.view.unmount();
    // The page loaded again after Access: the form reopens and retries the same attempt.
    const second = renderAt("/users/u_alice", table);
    const again = await screen.findByRole("dialog", { name: "Remove plan" });
    expect(await within(again).findByText("Done")).toBeTruthy();
    expect(bodies(second.calls, "/api/actions")[0]?.key).toBe(sent?.key);
  });

  it("offers signing out of Access when it gives the earlier sign-in back", async () => {
    const table = {
      ...answers(),
      "GET /api/me": () =>
        Response.json({ email: "ops@example.com", signedInAt: 1, canActUntil: 2 }),
      "GET /cdn-cgi/access/logout": () => new Response("Logged out"),
      "POST /api/actions/preview": json({ notices: [], confirm: "remove", target: "u_alice" }),
      "POST /api/actions": json(
        { error: { code: "login_required", message: "Sign in again." } },
        401,
      ),
    };
    vi.stubGlobal("open", () => ({ closed: false, close: vi.fn(), location: { href: "" } }));
    renderAt("/users/u_alice", table);
    const dialog = await openAction("Remove plan");
    type(dialog, "Reason (admin log only)", "Contract ended.");
    fireEvent.click(within(dialog).getByRole("button", { name: "Review" }));
    await confirmWith(dialog, "remove");
    fireEvent.click(await within(dialog).findByRole("button", { name: "Remove plan" }));
    fireEvent.click(await within(dialog).findByRole("button", { name: "Sign in again" }));
    const link = await within(dialog).findByRole(
      "link",
      { name: "Sign out of Cloudflare Access" },
      { timeout: 4000 },
    );
    expect(link.getAttribute("href")).toBe("/cdn-cgi/access/logout");
  });

  it("keeps the same key for a retry of the same attempt, and a new one for a new attempt", async () => {
    let attempts = 0;
    const table = {
      ...answers(),
      "POST /api/actions/preview": json({ notices: [], confirm: "resolve", target: "rep_1" }),
      "POST /api/actions": () => {
        attempts += 1;
        return attempts === 1
          ? Response.json({ error: { code: "internal", message: "Down." } }, { status: 500 })
          : Response.json({ outcome: "done", output: "", replayed: true });
      },
    };
    const { calls } = renderAt("/moderation/reports/rep_1", table);
    let dialog = await openAction("Resolve report");
    type(dialog, "Reason (admin log only)", "Checked.");
    fireEvent.click(within(dialog).getByRole("button", { name: "Review" }));
    await confirmWith(dialog, "resolve");
    const run = await within(dialog).findByRole("button", { name: "Resolve report" });
    fireEvent.click(run);
    expect(await within(dialog).findByText("Outcome unknown")).toBeTruthy();
    fireEvent.click(run);
    expect(await within(dialog).findByText(/had already run/)).toBeTruthy();
    const [first, second] = bodies(calls, "/api/actions");
    expect(first?.key).toBe(second?.key);
    expect(first).toMatchObject({
      action: "resolve-report",
      reportId: "rep_1",
      status: "actioned",
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    dialog = await openAction("Resolve report");
    type(dialog, "Reason (admin log only)", "Again.");
    fireEvent.click(within(dialog).getByRole("button", { name: "Review" }));
    await waitFor(() => expect(bodies(calls, "/api/actions/preview")).toHaveLength(2));
    const previews = bodies(calls, "/api/actions/preview");
    expect(previews[1]?.key).not.toBe(previews[0]?.key);
  });

  it("keeps an attempt whose outcome is unknown, key and inputs, and points to the admin log", async () => {
    let runs = 0;
    const table = {
      ...answers(),
      "POST /api/actions/preview": json({ notices: [], confirm: "resolve", target: "rep_1" }),
      "POST /api/actions": () => {
        runs += 1;
        if (runs === 1) throw new TypeError("Failed to fetch");
        return Response.json(
          {
            error: {
              code: "in_progress",
              message: "This action is still running, or it never reported back.",
            },
          },
          { status: 409 },
        );
      },
    };
    const { calls } = renderAt("/moderation/reports/rep_1", table);
    let dialog = await openAction("Resolve report");
    type(dialog, "Reason (admin log only)", "Checked by hand.");
    fireEvent.click(within(dialog).getByRole("button", { name: "Review" }));
    await confirmWith(dialog, "resolve");
    fireEvent.click(await within(dialog).findByRole("button", { name: "Resolve report" }));
    // A lost answer: the action may have run.
    expect(await within(dialog).findByText("Outcome unknown")).toBeTruthy();
    expect(within(dialog).queryByText("The action did not run")).toBeNull();
    expect(dialog.textContent).toContain("check the admin log for a pending event");
    expect(within(dialog).getByRole("link", { name: "admin log" }).getAttribute("href")).toBe(
      "/log",
    );
    fireEvent.click(within(dialog).getByRole("button", { name: "Resolve report" }));
    expect(
      await within(dialog).findByText(/still running, or it never reported back/),
    ).toBeTruthy();
    expect(within(dialog).getByText("Outcome unknown")).toBeTruthy();
    // Dismissed and opened again: the same attempt, never a new key.
    fireEvent.click(within(dialog).getByRole("button", { name: "Close the form" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    dialog = await openAction("Resolve report");
    expect(within(dialog).getByText("Outcome unknown")).toBeTruthy();
    expect(dialog.textContent).toContain("earlier attempt whose outcome is unknown");
    expect(
      (within(dialog).getByLabelText("Reason (admin log only)") as HTMLTextAreaElement).value,
    ).toBe("Checked by hand.");
    fireEvent.click(within(dialog).getByRole("button", { name: "Review" }));
    await waitFor(() => expect(bodies(calls, "/api/actions/preview")).toHaveLength(2));
    const [firstRun] = bodies(calls, "/api/actions");
    expect(bodies(calls, "/api/actions/preview")[1]?.key).toBe(firstRun?.key);
    // Only on purpose does the operator start over, with a new key.
    fireEvent.click(within(dialog).getByRole("button", { name: "Back" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Start a new attempt" }));
    expect(
      (within(dialog).getByLabelText("Reason (admin log only)") as HTMLTextAreaElement).value,
    ).toBe("");
    type(dialog, "Reason (admin log only)", "New one.");
    fireEvent.click(within(dialog).getByRole("button", { name: "Review" }));
    await waitFor(() => expect(bodies(calls, "/api/actions/preview")).toHaveLength(3));
    expect(bodies(calls, "/api/actions/preview")[2]?.key).not.toBe(firstRun?.key);
  });

  it("keeps the attempt across a new sign-in", async () => {
    const table = {
      ...answers(),
      "POST /api/actions/preview": json({ notices: [], confirm: "remove", target: "u_alice" }),
      "POST /api/actions": json(
        { error: { code: "login_required", message: "Sign in again." } },
        401,
      ),
    };
    const first = renderAt("/users/u_alice", table);
    const dialog = await openAction("Remove plan");
    type(dialog, "Reason (admin log only)", "Contract ended.");
    fireEvent.click(within(dialog).getByRole("button", { name: "Review" }));
    await confirmWith(dialog, "remove");
    fireEvent.click(await within(dialog).findByRole("button", { name: "Remove plan" }));
    expect(await within(dialog).findByText("Sign in again to act")).toBeTruthy();
    const [sent] = bodies(first.calls, "/api/actions");
    // Signing in again loads the page anew: only the tab's session storage remains.
    first.view.unmount();
    const second = renderAt("/users/u_alice", table);
    const again = await openAction("Remove plan");
    expect(
      (within(again).getByLabelText("Reason (admin log only)") as HTMLTextAreaElement).value,
    ).toBe("Contract ended.");
    fireEvent.click(within(again).getByRole("button", { name: "Review" }));
    await waitFor(() => expect(bodies(second.calls, "/api/actions/preview")).toHaveLength(1));
    expect(bodies(second.calls, "/api/actions/preview")[0]?.key).toBe(sent?.key);
  });

  it("shows a preview the server refused and lets the operator go back", async () => {
    const table = {
      ...answers(),
      "POST /api/actions/preview": json(
        { error: { code: "not_found", message: "Not found." } },
        404,
      ),
    };
    renderAt("/workspaces/ws_1", table);
    const dialog = await openAction("Delete workspace");
    type(dialog, "Reason (admin log only)", "Customer left.");
    fireEvent.click(within(dialog).getByRole("button", { name: "Review" }));
    expect(await within(dialog).findByText("Not found.")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("goes back from the review to the form", async () => {
    const table = { ...answers(), "POST /api/actions/preview": json(PREVIEW) };
    renderAt("/artifacts/abcdefghij", table);
    const dialog = await openAction("Release legal hold");
    type(dialog, "Reason (admin log only)", "Order lifted.");
    fireEvent.click(within(dialog).getByRole("button", { name: "Review" }));
    fireEvent.click(await within(dialog).findByRole("button", { name: "Back" }));
    expect(within(dialog).getByLabelText("Reason (admin log only)")).toBeTruthy();
  });

  it("offers create on the workspace list and the operations on their page", async () => {
    renderAt("/workspaces");
    expect(
      await within(await screen.findByRole("region", { name: "Actions" })).findByRole("button", {
        name: "Create workspace",
      }),
    ).toBeTruthy();
  });
});

describe("the forms' bodies", () => {
  it("shape a new statement, plans, numbers and lists as the contract expects", () => {
    const statement = artifactSpecs({ id: "abcdefghij", state: "suspended", held: false }).find(
      (s) => s.action === "send-statement",
    );
    expect(statement?.shape?.({ facts: "", ground: "", source: "" })).toEqual({});
    expect(
      statement?.shape?.({ facts: "F", ground: "G", source: "notice", dataAuthors: "v_1" }),
    ).toEqual({ dataAuthors: ["v_1"], statement: { facts: "F", ground: "G", source: "notice" } });
    expect(statement?.shape?.({ facts: "F", ground: "G", source: "" })).toEqual({
      statement: { facts: "F", ground: "G" },
    });
    const setPlan = userSpecs({ id: "u_1", plan, suspended: false }).find(
      (s) => s.action === "set-plan",
    );
    expect(
      setPlan?.shape?.({ plan: "team", seats: "4", until: "", noGrace: false, note: " n " }),
    ).toEqual({ plan: "team", seats: 4, note: "n" });
    const budget = operationSpecs.find((s) => s.action === "budget-override");
    expect(budget?.shape?.({ level: "protect100", steps: "2", hours: "1.5" })).toEqual({
      level: "protect100",
      steps: 2,
      hours: 1.5,
    });
    expect(createWorkspaceSpec.shape?.({ slug: "a", region: "", plan: "team" })).toEqual({
      slug: "a",
      plan: "team",
    });
    expect(
      reportSpecs(REPORT)
        .find((s) => s.action === "resolve-report")
        ?.shape?.({ status: "dismissed", withholdNotice: true }),
    ).toEqual({ status: "dismissed", withholdNotice: true });
    const names = [
      ...userSpecs({ id: "u_1", plan, suspended: false }),
      ...workspaceSpecs("ws_1", "acme", plan),
      ...artifactSpecs({ id: "a", state: "active", held: false }),
      ...reportSpecs({ ...REPORT, id: "r" }),
      ...operationSpecs,
      createWorkspaceSpec,
    ].map((spec) => spec.action);
    // Every action of the contract is offered somewhere.
    expect(new Set(names).size).toBe(25);
  });
});

describe("lifting an owner's data limits", () => {
  const stored = plan.stored ?? { seats: 1, validUntil: null, note: null, overrides: null };
  const lifted = JSON.stringify({
    limits: { activeArtifacts: 300 },
    data: { perArtifact: UNMETERED_DATA_LIMITS },
  });

  it("keeps the stored plan, seats, end, note and other overrides and adds only the exemption", () => {
    const until = Date.UTC(2027, 0, 31);
    const spec = dataLimitsSpec(
      "u_1",
      { ...plan, row: "team", stored: { ...stored, seats: 4, validUntil: until } },
      T,
    );
    expect(spec?.label).toBe("Lift data limits");
    expect(spec?.fields).toEqual([]);
    expect(spec?.fixed).toEqual({
      owner: "u_1",
      plan: "team",
      seats: 4,
      until: "2027-01-31",
      note: "Customer since 2026",
      overrides: lifted,
    });
    // Never ends a grace: it lowers nothing a grace holds.
    expect(spec?.fixed).not.toHaveProperty("noGrace");
    const instant = Date.UTC(2027, 0, 31, 15, 30);
    expect(
      dataLimitsSpec("u_1", { ...plan, stored: { ...stored, validUntil: instant } }, T)?.fixed
        .until,
    ).toBe("2027-01-31T15:30:00.000Z");
  });

  it("restores the plan's values, dropping overrides that become empty", () => {
    const exempt = { ...plan, dataLimitsLifted: true };
    expect(
      dataLimitsSpec("u_1", { ...exempt, stored: { ...stored, overrides: lifted } }, T),
    ).toMatchObject({
      label: "Restore data limits",
      fixed: { plan: "pro", overrides: '{"limits":{"activeArtifacts":300}}' },
    });
    const only = JSON.stringify({ data: { perArtifact: UNMETERED_DATA_LIMITS } });
    const spec = dataLimitsSpec("u_1", { ...exempt, stored: { ...stored, overrides: only } }, T);
    expect(spec?.fixed).not.toHaveProperty("overrides");
  });

  it("puts an owner without a plan row on free with one seat, and is not offered for an ended or unreadable row", () => {
    expect(dataLimitsSpec("ws_1", { ...plan, row: null, stored: null }, T)?.fixed).toEqual({
      owner: "ws_1",
      plan: "free",
      seats: 1,
      overrides: JSON.stringify({ data: { perArtifact: UNMETERED_DATA_LIMITS } }),
    });
    const ended = { ...plan, stored: { ...stored, validUntil: T - 1 } };
    expect(dataLimitsSpec("u_1", ended, T)).toBeNull();
    expect(
      userSpecs({ id: "u_1", plan: ended, suspended: false }, T).map((s) => s.label),
    ).not.toContain("Lift data limits");
    const unreadable = { ...plan, stored: { ...stored, overrides: '{"nope":1}' } };
    expect(dataLimitsSpec("u_1", unreadable, T)).toBeNull();
    expect(dataLimitsSpec("u_1", { ...plan, stored: { ...stored, overrides: "{" } }, T)).toBeNull();
    expect(dataLimitsSpec("u_1", { ...plan, row: "legacy" }, T)).toBeNull();
  });

  it("shows the badge and runs set-plan with the merged overrides from the account's page", async () => {
    const table = {
      ...answers(),
      "GET /api/users/u_alice": json({ ...userDetail, plan: { ...plan } }),
      "POST /api/actions/preview": json({ notices: [], confirm: "plan", target: "u_alice" }),
      "POST /api/actions": json({
        outcome: "done",
        output: "Granted pro to u_alice.",
        replayed: false,
      }),
    };
    const { calls, view } = renderAt("/users/u_alice", table);
    const panel = await screen.findByRole("region", { name: "Plan and usage" });
    expect(within(panel).getByText("The plan's")).toBeTruthy();
    expect(within(panel).queryByText("No data limits")).toBeNull();
    const dialog = await openAction("Lift data limits");
    type(dialog, "Reason (admin log only)", "Customer pilot.");
    fireEvent.click(within(dialog).getByRole("button", { name: "Review" }));
    await confirmWith(dialog, "plan");
    expect(await axeViolations(view.container)).toEqual([]);
    fireEvent.click(within(dialog).getByRole("button", { name: "Lift data limits" }));
    expect(await within(dialog).findByText("Granted pro to u_alice.")).toBeTruthy();
    const [action] = bodies(calls, "/api/actions");
    expect(action).toMatchObject({
      action: "set-plan",
      owner: "u_alice",
      plan: "pro",
      seats: 1,
      note: "Customer since 2026",
      overrides: lifted,
      reason: "Customer pilot.",
      confirm: "plan",
    });
    expect(action).not.toHaveProperty("until");
    expect(action).not.toHaveProperty("noGrace");
  });

  it("shows an exempt owner's badge and offers to restore", async () => {
    const table = {
      ...answers(),
      "GET /api/users/u_alice": json({
        ...userDetail,
        plan: { ...plan, dataLimitsLifted: true, stored: { ...plan.stored, overrides: lifted } },
      }),
    };
    renderAt("/users/u_alice", table);
    const panel = await screen.findByRole("region", { name: "Plan and usage" });
    expect(within(panel).getByText("No data limits")).toBeTruthy();
    expect(within(panel).getByText(lifted)).toBeTruthy();
    const actions = await screen.findByRole("region", { name: "Actions" });
    expect(within(actions).getByRole("button", { name: "Restore data limits" })).toBeTruthy();
    expect(within(actions).queryByRole("button", { name: "Lift data limits" })).toBeNull();
  });

  it("starts Set plan from the stored row", async () => {
    renderAt("/users/u_alice", answers());
    const dialog = await openAction("Set plan");
    expect((within(dialog).getByLabelText("Seats") as HTMLInputElement).value).toBe("1");
    expect((within(dialog).getByLabelText(/Note on the plan/) as HTMLInputElement).value).toBe(
      "Customer since 2026",
    );
    expect((within(dialog).getByLabelText(/Overrides/) as HTMLTextAreaElement).value).toBe(
      '{"limits":{"activeArtifacts":300}}',
    );
  });
});

describe("actions by state", () => {
  it("groups an artifact's actions and turns off those that do not fit, with the reason", async () => {
    const { artifactDetail } = await import("./test-support.tsx");
    const table = answers();
    table["GET /api/artifacts/abcdefghij"] = json({ ...artifactDetail, state: "suspended" });
    const { view } = renderAt("/artifacts/abcdefghij", table);
    const actions = await screen.findByRole("region", { name: "Actions" });
    const groups = within(actions)
      .getAllByRole("heading", { level: 3 })
      .map((heading) => heading.textContent);
    expect(groups).toEqual(["Moderation", "Legal hold", "Attachments"]);
    const suspend = within(actions).getByRole("button", { name: "Suspend artifact" });
    expect((suspend as HTMLButtonElement).disabled).toBe(true);
    expect(suspend.getAttribute("aria-describedby")).toBeTruthy();
    expect(within(actions).getByText("The artifact is already suspended.")).toBeTruthy();
    // A hold keeps it suspended, so reinstating waits for its release, which comes first.
    expect(
      (within(actions).getByRole("button", { name: "Reinstate artifact" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(within(actions).getByText(/A legal hold keeps it suspended/)).toBeTruthy();
    const holdGroup = within(actions).getByRole("heading", { name: "Legal hold" }).parentElement;
    if (!holdGroup) throw new Error("no hold group");
    const holdButtons = within(holdGroup)
      .getAllByRole("button")
      .map((button) => button.textContent);
    expect(holdButtons).toEqual(["Release legal hold", "Move the hold's release"]);
    expect(await axeViolations(view.container)).toEqual([]);
  });

  it("orders an active artifact's fitting actions first", async () => {
    const { artifactDetail } = await import("./test-support.tsx");
    const table = answers();
    table["GET /api/artifacts/abcdefghij"] = json({ ...artifactDetail, hold: null });
    renderAt("/artifacts/abcdefghij", table);
    const actions = await screen.findByRole("region", { name: "Actions" });
    const names = within(actions)
      .getAllByRole("button")
      .map((button) => [button.textContent, (button as HTMLButtonElement).disabled] as const);
    expect(names.slice(0, 3)).toEqual([
      ["Suspend artifact", false],
      ["Reinstate artifact", true],
      ["Send statement", true],
    ]);
    expect(within(actions).getByText("There is no legal hold.")).toBeTruthy();
    expect(within(actions).getByText(/Suspend it first/)).toBeTruthy();
  });

  it("turns off an account's lifting actions until it is suspended, and removing a missing plan", async () => {
    const specs = userSpecs({ id: "u_1", plan: { ...plan, row: null }, suspended: false });
    const off = Object.fromEntries(specs.map((spec) => [spec.label, spec.unavailable]));
    expect(off["Suspend account"]).toBeUndefined();
    expect(off["Reinstate account"]).toBe("The account is not suspended.");
    expect(off["Send statement"]).toBe("The account is not suspended.");
    expect(off["Remove plan"]).toMatch(/already on free/);
    const suspended = userSpecs({ id: "u_1", plan, suspended: true });
    expect(suspended.find((spec) => spec.label === "Suspend account")?.unavailable).toBe(
      "The account is already suspended.",
    );
    expect(suspended.find((spec) => spec.label === "Remove plan")?.unavailable).toBeUndefined();
    expect(new Set(specs.map((spec) => spec.group))).toEqual(
      new Set(["Moderation", "Plan", "Brand"]),
    );
    const workspace = workspaceSpecs("ws_1", "acme", plan).map((spec) => spec.group);
    expect(new Set(workspace)).toEqual(new Set(["Plan", "Brand", "Tokens", "Workspace"]));
  });

  it("suspends a reported artifact from the report, with its ID, category and source filled in", async () => {
    const table = {
      ...answers(),
      "POST /api/actions/preview": json({ ...PREVIEW, target: "abcdefghij" }),
    };
    const { calls } = renderAt("/moderation/reports/rep_1", table);
    await screen.findByRole("heading", { level: 1, name: "Report: phishing" });
    // The reporter's details come before the actions.
    const details = screen.getByRole("region", { name: "Details" });
    const actions = screen.getByRole("region", { name: "Actions" });
    expect(
      details.compareDocumentPosition(actions) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    const dialog = await openAction("Suspend reported artifact");
    expect((within(dialog).getByLabelText("Report ID (optional)") as HTMLInputElement).value).toBe(
      "rep_1",
    );
    type(dialog, "Facts", "Phishing page.");
    type(dialog, "Ground", "AUP.");
    type(dialog, "Reason (admin log only)", "Report rep_1.");
    fireEvent.click(within(dialog).getByRole("button", { name: "Review" }));
    await within(dialog).findByRole("region", { name: "What will run" });
    const [preview] = bodies(calls, "/api/actions/preview");
    expect(preview).toMatchObject({
      action: "suspend-artifact",
      artifactId: "abcdefghij",
      reportId: "rep_1",
      source: "notice",
      abuseReason: "phishing",
    });
  });

  it("turns off a resolved report's actions", () => {
    const specs = reportSpecs({ ...REPORT, status: "dismissed" });
    expect(specs.map((spec) => spec.unavailable)).toEqual([
      "The report is already dismissed.",
      "The report is already dismissed.",
    ]);
  });

  it("reads the workspace list again after creating one, and links to the new workspace", async () => {
    const table = {
      ...answers(),
      "POST /api/actions/preview": json({ notices: [], confirm: null, target: "beta" }),
      "POST /api/actions": json({ outcome: "done", output: "Created beta.", replayed: false }),
      "GET /api/workspaces/beta": json({
        ...(await import("./test-support.tsx")).workspaceDetail,
        slug: "beta",
        name: "Beta",
      }),
    };
    const { calls } = renderAt("/workspaces", table);
    await screen.findByRole("link", { name: "acme" });
    let dialog = await openAction("Create workspace");
    type(dialog, "Slug", "Beta");
    type(dialog, "Name", "Beta");
    type(dialog, "First admin's account ID", "u_alice");
    type(dialog, "Reason (admin log only)", "New customer.");
    fireEvent.click(within(dialog).getByRole("button", { name: "Review" }));
    fireEvent.click(await within(dialog).findByRole("button", { name: "Create workspace" }));
    await within(dialog).findByText("Done");
    const lists = () => calls.filter((call) => call.url === "/api/workspaces").length;
    const before = lists();
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(lists()).toBe(before + 1));
    expect(
      JSON.parse(calls.filter((call) => call.url === "/api/workspaces").at(-1)?.body ?? "{}"),
    ).toEqual({
      query: null,
      cursor: null,
    });
    dialog = await openAction("Create workspace");
    // A new attempt starts empty; the link appears only on a done outcome.
    expect(within(dialog).queryByRole("link", { name: "Open the workspace" })).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(createWorkspaceSpec.next?.({ slug: " Beta " })).toEqual({
      to: "/workspaces/beta",
      label: "Open the workspace",
    });
    expect(createWorkspaceSpec.next?.({ slug: "" })).toBeNull();
  });
});
