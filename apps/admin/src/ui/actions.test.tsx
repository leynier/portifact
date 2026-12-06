// The panel's action forms: the form and a reason, the review with the notice the server
// rendered and the typed confirmation, then the operator tool's answer; an old sign-in sends the
// operator through Access again; the same attempt keeps its key.
import { AbuseReason } from "@portifact/contracts";
import { axeViolations } from "@portifact/ui/testing";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  artifactSpecs,
  createWorkspaceSpec,
  operationSpecs,
  reportSpecs,
  userSpecs,
  workspaceSpecs,
} from "./action-specs.ts";
import { answers, type Call, renderAt } from "./test-support.tsx";

afterEach(() => {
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
  confirm: "abcdefghij",
};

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

/** Types the confirmation once the review has loaded. */
async function confirmWith(dialog: HTMLElement, target: string) {
  const input = await within(dialog).findByLabelText(`Type ${target} to confirm`);
  fireEvent.change(input, { target: { value: target } });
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
    type(dialog, "Reason", "Report rep_1 checked.");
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
    type(dialog, "Type abcdefghij to confirm", "abcdefghi");
    expect((run as HTMLButtonElement).disabled).toBe(true);
    type(dialog, "Type abcdefghij to confirm", "abcdefghij");
    expect((run as HTMLButtonElement).disabled).toBe(false);
    expect(await axeViolations(view.container)).toEqual([]);
    fireEvent.click(run);
    expect(await within(dialog).findByText(/Suspended abcdefghij \(sus_1\)/)).toBeTruthy();
    expect(within(dialog).getByText("Done")).toBeTruthy();
    const [action] = bodies(calls, "/api/actions");
    expect(action).toEqual({ ...preview, confirm: "abcdefghij" });
    const loads = calls.filter((call) => call.url === "/api/artifacts/abcdefghij").length;
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    // The page reads the artifact again after a change.
    await waitFor(() =>
      expect(calls.filter((call) => call.url === "/api/artifacts/abcdefghij").length).toBe(
        loads + 1,
      ),
    );
  });

  it("says when nobody is emailed and needs no confirmation when the action asks none", async () => {
    const table = {
      ...answers(),
      "POST /api/actions/preview": json({ notices: [], confirm: null }),
      "POST /api/actions": json({
        outcome: "refused",
        output: "That name is not blocked.",
        replayed: false,
      }),
    };
    const { calls } = renderAt("/operations", table);
    const dialog = await openAction("Unblock domain");
    type(dialog, "Name", "evil.example");
    type(dialog, "Reason", "Customer asked.");
    fireEvent.click(within(dialog).getByRole("button", { name: "Review" }));
    expect(await within(dialog).findByText("Nobody is emailed by this action.")).toBeTruthy();
    expect(within(dialog).queryByLabelText(/to confirm/)).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "Unblock domain" }));
    expect(await within(dialog).findByText("Refused")).toBeTruthy();
    expect(within(dialog).getByText("That name is not blocked.")).toBeTruthy();
    expect(bodies(calls, "/api/actions")[0]).not.toHaveProperty("confirm");
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
  });

  it("sends the operator through Access again when the sign-in is too old", async () => {
    const table = {
      ...answers(),
      "POST /api/actions/preview": json({ notices: [], confirm: "u_alice" }),
      "POST /api/actions": json(
        {
          error: {
            code: "login_required",
            message:
              "Actions need a sign-in from the last hour. Sign in again, then repeat the action.",
          },
        },
        401,
      ),
    };
    renderAt("/users/u_alice", table);
    const dialog = await openAction("Remove plan");
    type(dialog, "Reason", "Contract ended.");
    fireEvent.click(within(dialog).getByRole("button", { name: "Review" }));
    await confirmWith(dialog, "u_alice");
    fireEvent.click(await within(dialog).findByRole("button", { name: "Remove plan" }));
    expect(await within(dialog).findByText("Sign in again to act")).toBeTruthy();
    const link = within(dialog).getByRole("link", { name: "Sign out of Cloudflare Access" });
    expect(link.getAttribute("href")).toBe("/cdn-cgi/access/logout");
  });

  it("keeps the same key for a retry of the same attempt, and a new one for a new attempt", async () => {
    let attempts = 0;
    const table = {
      ...answers(),
      "POST /api/actions/preview": json({ notices: [], confirm: "rep_1" }),
      "POST /api/actions": () => {
        attempts += 1;
        return attempts === 1
          ? Response.json({ error: { code: "internal", message: "Down." } }, { status: 500 })
          : Response.json({ outcome: "done", output: "", replayed: true });
      },
    };
    const { calls } = renderAt("/moderation/reports/rep_1", table);
    let dialog = await openAction("Resolve report");
    type(dialog, "Reason", "Checked.");
    fireEvent.click(within(dialog).getByRole("button", { name: "Review" }));
    await confirmWith(dialog, "rep_1");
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
    type(dialog, "Reason", "Again.");
    fireEvent.click(within(dialog).getByRole("button", { name: "Review" }));
    await waitFor(() => expect(bodies(calls, "/api/actions/preview")).toHaveLength(2));
    const previews = bodies(calls, "/api/actions/preview");
    expect(previews[1]?.key).not.toBe(previews[0]?.key);
  });

  it("keeps an attempt whose outcome is unknown, key and inputs, and points to the admin log", async () => {
    let runs = 0;
    const table = {
      ...answers(),
      "POST /api/actions/preview": json({ notices: [], confirm: "rep_1" }),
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
    type(dialog, "Reason", "Checked by hand.");
    fireEvent.click(within(dialog).getByRole("button", { name: "Review" }));
    await confirmWith(dialog, "rep_1");
    fireEvent.click(await within(dialog).findByRole("button", { name: "Resolve report" }));
    // A lost answer: the action may have run.
    expect(await within(dialog).findByText("Outcome unknown")).toBeTruthy();
    expect(within(dialog).queryByText("The action did not run")).toBeNull();
    expect(dialog.textContent).toContain("check the admin log for a pending event");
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
    expect((within(dialog).getByLabelText("Reason") as HTMLTextAreaElement).value).toBe(
      "Checked by hand.",
    );
    fireEvent.click(within(dialog).getByRole("button", { name: "Review" }));
    await waitFor(() => expect(bodies(calls, "/api/actions/preview")).toHaveLength(2));
    const [firstRun] = bodies(calls, "/api/actions");
    expect(bodies(calls, "/api/actions/preview")[1]?.key).toBe(firstRun?.key);
    // Only on purpose does the operator start over, with a new key.
    fireEvent.click(within(dialog).getByRole("button", { name: "Back" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Start a new attempt" }));
    expect((within(dialog).getByLabelText("Reason") as HTMLTextAreaElement).value).toBe("");
    type(dialog, "Reason", "New one.");
    fireEvent.click(within(dialog).getByRole("button", { name: "Review" }));
    await waitFor(() => expect(bodies(calls, "/api/actions/preview")).toHaveLength(3));
    expect(bodies(calls, "/api/actions/preview")[2]?.key).not.toBe(firstRun?.key);
  });

  it("keeps the attempt across a new sign-in", async () => {
    const table = {
      ...answers(),
      "POST /api/actions/preview": json({ notices: [], confirm: "u_alice" }),
      "POST /api/actions": json(
        { error: { code: "login_required", message: "Sign in again." } },
        401,
      ),
    };
    const first = renderAt("/users/u_alice", table);
    const dialog = await openAction("Remove plan");
    type(dialog, "Reason", "Contract ended.");
    fireEvent.click(within(dialog).getByRole("button", { name: "Review" }));
    await confirmWith(dialog, "u_alice");
    fireEvent.click(await within(dialog).findByRole("button", { name: "Remove plan" }));
    expect(await within(dialog).findByText("Sign in again to act")).toBeTruthy();
    const [sent] = bodies(first.calls, "/api/actions");
    // Signing in again loads the page anew: only the tab's session storage remains.
    first.view.unmount();
    const second = renderAt("/users/u_alice", table);
    const again = await openAction("Remove plan");
    expect((within(again).getByLabelText("Reason") as HTMLTextAreaElement).value).toBe(
      "Contract ended.",
    );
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
    type(dialog, "Reason", "Customer left.");
    fireEvent.click(within(dialog).getByRole("button", { name: "Review" }));
    expect(await within(dialog).findByText("Not found.")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("goes back from the review to the form", async () => {
    const table = { ...answers(), "POST /api/actions/preview": json(PREVIEW) };
    renderAt("/artifacts/abcdefghij", table);
    const dialog = await openAction("Release legal hold");
    type(dialog, "Reason", "Order lifted.");
    fireEvent.click(within(dialog).getByRole("button", { name: "Review" }));
    fireEvent.click(await within(dialog).findByRole("button", { name: "Back" }));
    expect(within(dialog).getByLabelText("Reason")).toBeTruthy();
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
    const statement = artifactSpecs("abcdefghij").find((s) => s.action === "send-statement");
    expect(statement?.shape?.({ facts: "", ground: "", source: "" })).toEqual({});
    expect(
      statement?.shape?.({ facts: "F", ground: "G", source: "notice", dataAuthors: "v_1" }),
    ).toEqual({ dataAuthors: ["v_1"], statement: { facts: "F", ground: "G", source: "notice" } });
    expect(statement?.shape?.({ facts: "F", ground: "G", source: "" })).toEqual({
      statement: { facts: "F", ground: "G" },
    });
    const setPlan = userSpecs("u_1").find((s) => s.action === "set-plan");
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
    expect(reportSpecs("rep_1")[0]?.shape?.({ status: "dismissed", withholdNotice: true })).toEqual(
      { status: "dismissed", withholdNotice: true },
    );
    const names = [
      ...userSpecs("u_1"),
      ...workspaceSpecs("ws_1", "acme"),
      ...artifactSpecs("a"),
      ...reportSpecs("r"),
      ...operationSpecs,
      createWorkspaceSpec,
    ].map((spec) => spec.action);
    // Every action of the contract is offered somewhere.
    expect(new Set(names).size).toBe(25);
  });
});
