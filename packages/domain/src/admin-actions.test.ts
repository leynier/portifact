import { ADMIN_LIMITS, AdminAction } from "@portifact/contracts";
import { describe, expect, it } from "vitest";
import {
  actionConfirmation,
  actionConfirmed,
  actionFingerprint,
  actionNotifies,
  actionOutcome,
  actionTarget,
  logOutput,
  logReason,
  operatorInvocation,
  recentLogin,
} from "./admin-actions.ts";

const base = { key: "retry-once-key-1", reason: "Checked." };
const why = { facts: "Facts.", ground: "Ground." };
const ST = `st_${"0".repeat(32)}`;
const SC = `sc_${"0".repeat(32)}`;

/** Parses a body as the API does, so every case is a real request. */
function a(fields: Record<string, unknown>): AdminAction {
  return AdminAction.parse({ ...base, ...fields });
}

/** The invocation as a command line, `--flag` for a flag without a value. */
function line(action: AdminAction): string[] {
  const { positional, options } = operatorInvocation(action);
  return [
    ...positional,
    ...[...options].flatMap(([name, value]) =>
      value === "" ? [`--${name}`] : [`--${name}`, value],
    ),
  ];
}

interface Expected {
  line: string[];
  confirm: string | null;
  target: string | null;
  notifies: boolean;
}

const CASES: [Record<string, unknown>, Expected][] = [
  [
    {
      action: "set-plan",
      owner: "u_1",
      plan: "team",
      seats: 3,
      until: "2027-01-31",
      note: "Deal 7",
      overrides: '{"limits":{}}',
      noGrace: true,
    },
    {
      line: [
        "set-plan",
        "u_1",
        "team",
        "--seats",
        "3",
        "--until",
        "2027-01-31",
        "--note",
        "Deal 7",
        "--overrides",
        '{"limits":{}}',
        "--no-grace",
      ],
      confirm: "plan",
      target: "u_1",
      notifies: false,
    },
  ],
  [
    { action: "set-plan", owner: "u_1", plan: "pro" },
    { line: ["set-plan", "u_1", "pro"], confirm: "plan", target: "u_1", notifies: false },
  ],
  [
    { action: "remove-plan", owner: "ws_1", noGrace: false },
    { line: ["remove-plan", "ws_1"], confirm: "remove", target: "ws_1", notifies: false },
  ],
  [
    { action: "remove-plan", owner: "ws_1", noGrace: true },
    {
      line: ["remove-plan", "ws_1", "--no-grace"],
      confirm: "remove",
      target: "ws_1",
      notifies: false,
    },
  ],
  [
    {
      action: "suspend-artifact",
      artifactId: "abc",
      abuseReason: "spam",
      ...why,
      source: "notice",
      reportId: "rep_1",
      note: "n",
      dataAuthors: ["v_1", "u_2"],
    },
    {
      line: [
        "suspend-artifact",
        "abc",
        "--reason",
        "spam",
        "--facts",
        "Facts.",
        "--ground",
        "Ground.",
        "--source",
        "notice",
        "--report",
        "rep_1",
        "--note",
        "n",
        "--data-author",
        "v_1,u_2",
      ],
      confirm: "suspend",
      target: "abc",
      notifies: true,
    },
  ],
  [
    {
      action: "suspend-artifact",
      artifactId: "abc",
      abuseReason: "spam",
      ...why,
      withholdNotice: true,
      dataAuthors: [],
    },
    {
      line: [
        "suspend-artifact",
        "abc",
        "--reason",
        "spam",
        "--facts",
        "Facts.",
        "--ground",
        "Ground.",
        "--withhold-notice",
      ],
      confirm: "suspend",
      target: "abc",
      notifies: false,
    },
  ],
  [
    { action: "reinstate-artifact", artifactId: "abc", facts: "Fixed.", dataAuthors: ["v_1"] },
    {
      line: ["reinstate-artifact", "abc", "--facts", "Fixed.", "--data-author", "v_1"],
      confirm: "reinstate",
      target: "abc",
      notifies: true,
    },
  ],
  [
    { action: "suspend-account", userId: "u_1", abuseReason: "spam", ...why, note: "x" },
    {
      line: [
        "suspend-account",
        "u_1",
        "--reason",
        "spam",
        "--facts",
        "Facts.",
        "--ground",
        "Ground.",
        "--note",
        "x",
      ],
      confirm: "suspend",
      target: "u_1",
      notifies: true,
    },
  ],
  [
    {
      action: "reinstate-account",
      userId: "u_1",
      facts: "Fixed.",
      source: "review",
      withholdNotice: true,
    },
    {
      line: [
        "reinstate-account",
        "u_1",
        "--facts",
        "Fixed.",
        "--source",
        "review",
        "--withhold-notice",
      ],
      confirm: "reinstate",
      target: "u_1",
      notifies: false,
    },
  ],
  [
    { action: "suspend-brand", ownerId: "ws_1", abuseReason: "impersonation", ...why },
    {
      line: [
        "suspend-brand",
        "ws_1",
        "--reason",
        "impersonation",
        "--facts",
        "Facts.",
        "--ground",
        "Ground.",
      ],
      confirm: "suspend",
      target: "ws_1",
      notifies: true,
    },
  ],
  [
    { action: "reinstate-brand", ownerId: "ws_1", facts: "Fixed." },
    {
      line: ["reinstate-brand", "ws_1", "--facts", "Fixed."],
      confirm: "reinstate",
      target: "ws_1",
      notifies: true,
    },
  ],
  [
    { action: "send-statement", targetKind: "brand", targetId: "ws_1" },
    {
      line: ["send-statement", "brand", "ws_1"],
      confirm: "send",
      target: "ws_1",
      notifies: true,
    },
  ],
  [
    {
      action: "send-statement",
      targetKind: "artifact",
      targetId: "abc",
      statement: { ...why, source: "notice" },
      dataAuthors: ["v_1"],
    },
    {
      line: [
        "send-statement",
        "artifact",
        "abc",
        "--facts",
        "Facts.",
        "--ground",
        "Ground.",
        "--source",
        "notice",
        "--data-author",
        "v_1",
      ],
      confirm: "send",
      target: "abc",
      notifies: true,
    },
  ],
  [
    {
      action: "withhold-attachment",
      artifactId: "abc",
      attachmentId: "att_1",
      abuseReason: "copyright",
      ...why,
    },
    {
      line: [
        "withhold-attachment",
        "abc",
        "att_1",
        "--reason",
        "copyright",
        "--facts",
        "Facts.",
        "--ground",
        "Ground.",
      ],
      confirm: "withhold",
      target: "abc/att_1",
      notifies: true,
    },
  ],
  [
    {
      action: "reinstate-attachment",
      artifactId: "abc",
      attachmentId: "att_1",
      facts: "Fixed.",
      withholdNotice: true,
    },
    {
      line: ["reinstate-attachment", "abc", "att_1", "--facts", "Fixed.", "--withhold-notice"],
      confirm: "reinstate",
      target: "abc/att_1",
      notifies: false,
    },
  ],
  [
    { action: "remove-attachment", artifactId: "abc", attachmentId: "att_1" },
    {
      line: ["remove-attachment", "abc", "att_1"],
      confirm: "remove",
      target: "abc/att_1",
      notifies: false,
    },
  ],
  [
    { action: "hold-artifact", artifactId: "abc", ground: "Order.", until: "2027-11-12T10:00:00Z" },
    {
      line: ["hold-artifact", "abc", "--ground", "Order.", "--until", "2027-11-12T10:00:00Z"],
      confirm: "hold",
      target: "abc",
      notifies: false,
    },
  ],
  [
    { action: "release-hold", artifactId: "abc" },
    { line: ["release-hold", "abc"], confirm: "release", target: "abc", notifies: false },
  ],
  [
    { action: "resolve-report", reportId: "rep_1", status: "actioned" },
    {
      line: ["resolve-report", "rep_1", "actioned"],
      confirm: "resolve",
      target: "rep_1",
      notifies: true,
    },
  ],
  [
    { action: "resolve-report", reportId: "rep_1", status: "dismissed", withholdNotice: true },
    {
      line: ["resolve-report", "rep_1", "dismissed", "--withhold-notice"],
      confirm: "resolve",
      target: "rep_1",
      notifies: false,
    },
  ],
  [
    {
      action: "workspace-create",
      slug: "acme",
      name: "Acme",
      adminUserId: "u_1",
      region: "eu",
      plan: "enterprise",
      seats: 5,
      until: "2027-01-01",
      note: "Deal",
    },
    {
      line: [
        "workspace-create",
        "acme",
        "--name",
        "Acme",
        "--admin",
        "u_1",
        "--region",
        "eu",
        "--plan",
        "enterprise",
        "--seats",
        "5",
        "--until",
        "2027-01-01",
        "--note",
        "Deal",
      ],
      confirm: null,
      target: "acme",
      notifies: false,
    },
  ],
  [
    { action: "workspace-delete", slug: "acme", confirm: "delete" },
    {
      line: ["workspace-delete", "acme", "--confirm", "acme"],
      confirm: "delete",
      target: "acme",
      notifies: false,
    },
  ],
  [
    { action: "lift-email-suppression", email: "ana@example.com" },
    {
      line: ["lift-email-suppression", "ana@example.com"],
      confirm: null,
      target: null,
      notifies: false,
    },
  ],
  [
    { action: "revoke-service-token", tokenId: ST },
    { line: ["revoke-service-token", ST], confirm: "revoke", target: ST, notifies: false },
  ],
  [
    { action: "revoke-scim-token", tokenId: SC },
    { line: ["revoke-scim-token", SC], confirm: "revoke", target: SC, notifies: false },
  ],
  [
    { action: "detach-domain", hostname: "docs.example.com" },
    {
      line: ["detach-domain", "docs.example.com"],
      confirm: "detach",
      target: "docs.example.com",
      notifies: false,
    },
  ],
  [
    { action: "block-domain", name: "evil.example" },
    {
      line: ["block-domain", "evil.example", "--note", "Checked."],
      confirm: "block",
      target: "evil.example",
      notifies: false,
    },
  ],
  [
    { action: "unblock-domain", name: "evil.example" },
    {
      line: ["unblock-domain", "evil.example"],
      confirm: null,
      target: "evil.example",
      notifies: false,
    },
  ],
  [
    { action: "budget-override", level: "protect100", steps: 2, hours: 1.5 },
    {
      line: [
        "budget-override",
        "protect100",
        "--note",
        "Checked.",
        "--steps",
        "2",
        "--hours",
        "1.5",
      ],
      confirm: "override",
      target: "protect100",
      notifies: false,
    },
  ],
  [
    { action: "budget-override", level: "clear", steps: 2 },
    { line: ["budget-override", "clear"], confirm: "override", target: "clear", notifies: false },
  ],
  [
    { action: "data-rights-resolve", requestId: "drr_1", region: "eu" },
    {
      line: ["data-rights-resolve", "drr_1", "--region", "eu"],
      confirm: "resolve",
      target: "drr_1",
      notifies: false,
    },
  ],
  [
    { action: "data-rights-resolve", requestId: "drr_1", region: "default", retry: true },
    {
      line: ["data-rights-resolve", "drr_1", "--region", "default", "--retry"],
      confirm: "resolve",
      target: "drr_1",
      notifies: true,
    },
  ],
];

describe("each action", () => {
  for (const [fields, expected] of CASES) {
    const name = `${String(fields.action)} ${JSON.stringify(fields).length}`;
    it(`${name}: runs its operator command and names what to confirm`, () => {
      const action = a(fields);
      expect(line(action)).toEqual(expected.line);
      expect(actionConfirmation(action)).toBe(expected.confirm);
      expect(actionTarget(action)).toBe(expected.target);
      expect(actionNotifies(action)).toBe(expected.notifies);
    });
  }

  it("covers every action the contract offers", () => {
    const names = new Set(CASES.map(([fields]) => fields.action));
    expect([...names].sort()).toEqual(AdminAction.options.map((o) => o.shape.action.value).sort());
  });

  it("keeps a value that starts with -- one value of its option", () => {
    const action = a({ action: "reinstate-account", userId: "u_1", facts: "--withhold-notice" });
    const { options } = operatorInvocation(action);
    expect(options.get("facts")).toBe("--withhold-notice");
    expect(options.has("withhold-notice")).toBe(false);
  });
});

describe("confirmation", () => {
  const suspend = { action: "suspend-account", userId: "u_1", abuseReason: "spam", ...why };

  it("needs the action's keyword typed exactly", () => {
    expect(actionConfirmed(a({ ...suspend, confirm: "suspend" }))).toBe(true);
    expect(actionConfirmed(a(suspend))).toBe(false);
    expect(actionConfirmed(a({ ...suspend, confirm: "u_1" }))).toBe(false);
    expect(actionConfirmed(a({ ...suspend, confirm: "Suspend" }))).toBe(false);
    expect(actionConfirmed(a({ ...suspend, confirm: " suspend" }))).toBe(false);
    expect(actionConfirmed(a({ ...suspend, confirm: "" }))).toBe(false);
  });

  it("passes the slug to the operator tool's own confirmation of a workspace deletion", () => {
    const action = a({ action: "workspace-delete", slug: "acme", confirm: "delete" });
    expect(operatorInvocation(action).options.get("confirm")).toBe("acme");
  });

  it("is not asked of an action that harms nobody", () => {
    expect(actionConfirmed(a({ action: "unblock-domain", name: "a.example" }))).toBe(true);
    expect(actionConfirmed(a({ action: "unblock-domain", name: "a.example", confirm: "x" }))).toBe(
      true,
    );
  });
});

describe("recent login", () => {
  const now = 10 * 60 * 60_000;
  it("allows a token issued within the last hour, the hour included", () => {
    expect(recentLogin(now, now)).toBe(true);
    expect(recentLogin(now - ADMIN_LIMITS.actionLoginMaxAgeMs, now)).toBe(true);
    expect(recentLogin(now - ADMIN_LIMITS.actionLoginMaxAgeMs - 1, now)).toBe(false);
    expect(ADMIN_LIMITS.actionLoginMaxAgeMs).toBe(3_600_000);
  });
});

describe("the logged reason", () => {
  it("masks every address and keeps the rest on one line", () => {
    expect(logReason("  Asked by Ana.Lopez@Example.com\n and bob@b.test.  ")).toBe(
      "Asked by a***@example.com and b***@b.test.",
    );
    expect(logReason("<ana@example.com>, (bo@x.io); c@y.io")).toBe(
      "<a***@example.com>, (b***@x.io); c***@y.io",
    );
    expect(logReason("no address @ here")).toBe("no address @ here");
  });

  it("masks every address of a mailto link, never letting one swallow the next", () => {
    expect(logReason("Wrote mailto:ana@x.com?cc=bob@y.com&bcc=cy@z.io, see it")).toBe(
      "Wrote mailto:a***@x.com?cc=b***@y.com&bcc=c***@z.io, see it",
    );
    expect(logReason("https://a.example/#to=dee@w.io/next")).toBe(
      "https://a.example/#to=d***@w.io/next",
    );
    expect(logReason("x@a.io;y@b.io")).toBe("x***@a.io;y***@b.io");
    expect(logReason("mailto:ana@x.com?cc=bob@y.com")).not.toMatch(/bob@|ana@/);
  });

  it("is bounded", () => {
    expect(logReason("x".repeat(ADMIN_LIMITS.reasonMax + 10))).toHaveLength(ADMIN_LIMITS.reasonMax);
  });
});

describe("the outcome", () => {
  it("is done only on a zero exit code", () => {
    expect(actionOutcome({ exitCode: 0 })).toBe("done");
    expect(actionOutcome({ exitCode: 1 })).toBe("refused");
    expect(actionOutcome({ exitCode: 2 })).toBe("refused");
    expect(actionOutcome({ exitCode: 0, changed: true })).toBe("done");
  });

  it("is failed, not refused, when the command had already changed something", () => {
    expect(actionOutcome({ exitCode: 1, changed: true })).toBe("failed");
    expect(actionOutcome({ exitCode: 1, changed: false })).toBe("refused");
  });

  it("keeps the command's output masked and bounded", () => {
    expect(logOutput("Lifted the suppression of ana@example.com.")).toBe(
      "Lifted the suppression of a***@example.com.",
    );
    expect(logOutput("x".repeat(ADMIN_LIMITS.outputMax + 10))).toHaveLength(ADMIN_LIMITS.outputMax);
  });
});

describe("the request fingerprint", () => {
  const plan = (fields: Record<string, unknown>) =>
    a({ action: "set-plan", owner: "u_1", plan: "team", ...fields });

  it("is the same for the same actor and request, whatever the key or spacing", async () => {
    const one = await actionFingerprint("ops@example.com", plan({ seats: 2 }));
    expect(one).toMatch(/^[0-9a-f]{64}$/);
    expect(
      await actionFingerprint(
        "OPS@example.com",
        a({
          action: "set-plan",
          owner: "u_1",
          plan: "team",
          seats: 2,
          key: "another-attempt-1",
          reason: " Checked. ",
        }),
      ),
    ).toBe(one);
  });

  it("differs for another actor, another argument, another reason or another address", async () => {
    const one = await actionFingerprint("ops@example.com", plan({}));
    expect(await actionFingerprint("other@example.com", plan({}))).not.toBe(one);
    expect(
      await actionFingerprint(
        "ops@example.com",
        a({ action: "set-plan", owner: "u_1", plan: "pro" }),
      ),
    ).not.toBe(one);
    expect(await actionFingerprint("ops@example.com", plan({ reason: "Other." }))).not.toBe(one);
    const lift = (email: string) =>
      actionFingerprint("ops@example.com", a({ action: "lift-email-suppression", email }));
    expect(await lift("ana@example.com")).not.toBe(await lift("bob@example.com"));
  });
});

describe("a token revocation", () => {
  it("takes only a token ID, so a pasted secret never parses", () => {
    // Shaped like the secrets at run time, never written out whole.
    const secret = (prefix: string) => `${prefix}_${"A".repeat(43)}`;
    for (const [action, value] of [
      ["revoke-service-token", secret("pfst")],
      ["revoke-scim-token", secret("pfsc")],
      ["revoke-service-token", SC],
      ["revoke-scim-token", ST],
    ] as const) {
      expect(AdminAction.safeParse({ ...base, action, tokenId: value }).success).toBe(false);
    }
  });
});
