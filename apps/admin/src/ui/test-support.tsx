// A stubbed admin API for the screens' tests: fixed answers by path, every call recorded.
import type {
  AdminArtifactDetail,
  AdminArtifactItem,
  AdminBudget,
  AdminHome,
  AdminPlan,
  AdminReportDetail,
  AdminUserDetail,
  AdminWorkspaceDetail,
} from "@portifact/contracts/admin";
import { render } from "@testing-library/react";
import { vi } from "vitest";
import { App } from "./app.tsx";

export const T = Date.UTC(2026, 11, 6, 12);

export const plan: AdminPlan = {
  row: "pro",
  plan: "pro",
  seats: 1,
  validUntil: null,
  grantedBy: "operator",
  features: ["pin", "analytics"],
  graceUntil: null,
  stored: {
    seats: 1,
    validUntil: null,
    note: "Customer since 2026",
    overrides: '{"limits":{"activeArtifacts":300}}',
  },
  dataLimitsLifted: false,
  usage: {
    activeArtifacts: 2,
    activeLimit: 200,
    storedBytes: 1_500_000,
    bytesLimit: 25_000_000_000,
    comments: 3,
    commentsLimit: 10_000,
  },
};

export const artifact: AdminArtifactItem = {
  id: "abcdefghij",
  name: "Launch plan",
  type: "site",
  state: "active",
  ownerId: "u_alice",
  region: "default",
  accessMode: "restricted",
  bytes: 2048,
  createdAt: T,
  updatedAt: T,
  expiresAt: null,
};

export const budget: AdminBudget = {
  cycleStart: T,
  measuredAt: T,
  projectedUsd: 12.5,
  automatic: "alert25",
  effective: "alert50",
  actions: ["email_alert"],
  overridden: true,
  override: { level: "alert50", until: null, note: "drill" },
  alerts: [{ createdAt: T, kind: "alert25", projectedUsd: 12.5, notified: false }],
};

export const home: AdminHome = {
  accounts: 12,
  workspaces: 3,
  activeArtifacts: 40,
  storedBytes: 5_000_000,
  traffic: { cycleStart: T, requests: 1234, bytes: 99_000 },
  regions: [
    {
      region: "default",
      activeArtifacts: 38,
      storedBytes: 4_000_000,
      requests: 1200,
      bytes: 90_000,
    },
    { region: "eu", activeArtifacts: 2, storedBytes: 1_000_000, requests: 34, bytes: 9_000 },
  ],
  budget,
};

export const userDetail: AdminUserDetail = {
  id: "u_alice",
  name: "Alice",
  email: "alice@example.com",
  createdAt: T,
  emailVerified: true,
  termsVersion: "2026-12-06",
  activeSessions: 2,
  suspension: null,
  plan,
  workspaces: [{ id: "ws_1", slug: "acme", name: "Acme", region: "eu", role: "admin" }],
  artifacts: [artifact],
  artifactsNext: "next",
};

export const workspaceDetail: AdminWorkspaceDetail = {
  id: "ws_1",
  slug: "acme",
  name: "Acme",
  region: "eu",
  createdAt: T,
  members: 1,
  createdBy: "u_alice",
  memberList: [{ userId: "u_alice", name: "Alice", email: "alice@example.com", role: "admin" }],
  membersMore: true,
  invitations: 1,
  artifacts: 4,
  plan: {
    ...plan,
    row: null,
    plan: "free",
    features: [],
    validUntil: T,
    graceUntil: T,
    stored: null,
  },
};

export const artifactDetail: AdminArtifactDetail = {
  ...artifact,
  owner: { kind: "account", label: "alice@example.com", name: "Alice" },
  annotations: "open",
  bar: true,
  pinned: false,
  customHost: null,
  suspensionReason: null,
  archivedAt: null,
  purgeAt: null,
  hold: { since: T, until: null },
  currentVersion: { number: 2, publishedBytes: 2048, sourceBytes: 0, committedAt: T },
  versions: 2,
  counts: { readers: 1, shareLinks: 0, threads: 4, messages: 9, openings: 3, views: 10 },
  data: { bytes: 512, writers: "signed_in" },
};

export const reportDetail: AdminReportDetail = {
  id: "rep_1",
  createdAt: T,
  status: "open",
  artifactId: "abcdefghij",
  reason: "phishing",
  confirmed: true,
  hasEmail: true,
  address: "https://abcdefghij.portifact.dev/",
  reporterName: "Rita",
  details: "It asks for passwords.",
  locale: null,
  resolvedAt: null,
  outcomeNotice: null,
};

const page = (items: unknown[], next: string | null = null) => ({ items, next });

/** The answer for each API path; a test replaces entries to change one. */
export function answers(): Record<string, () => Response> {
  const ok = (body: unknown) => () => Response.json(body);
  return {
    "GET /api/me": ok({ email: "ops@example.com", signedInAt: T, canActUntil: T + 3_600_000 }),
    "GET /api/home": ok(home),
    "GET /api/budget": ok({ budget }),
    "POST /api/users": ok(
      page([{ id: "u_alice", name: "Alice", email: "alice@example.com", createdAt: T }]),
    ),
    "GET /api/users/u_alice": ok(userDetail),
    "POST /api/workspaces": ok(
      page([{ id: "ws_1", slug: "acme", name: "Acme", region: "eu", createdAt: T, members: 1 }]),
    ),
    "GET /api/workspaces/ws_1": ok(workspaceDetail),
    "GET /api/artifacts": ok(page([artifact], "cursor-1")),
    "GET /api/artifacts?cursor=cursor-1": ok(
      page([{ ...artifact, id: "zzzzzzzzzz", name: "Second" }]),
    ),
    "GET /api/artifacts/abcdefghij": ok(artifactDetail),
    "GET /api/reports?status=open": ok(
      page([
        {
          id: "rep_1",
          createdAt: T,
          status: "open",
          artifactId: "abcdefghij",
          reason: "phishing",
          confirmed: true,
          hasEmail: true,
        },
      ]),
    ),
    "GET /api/reports/rep_1": ok(reportDetail),
    "GET /api/suspensions": ok(
      page([
        {
          id: "sus_1",
          region: "eu",
          kind: "artifact",
          targetId: "abcdefghij",
          reason: "phishing",
          reportId: null,
          parentId: "sus_0",
          createdAt: T,
        },
        {
          id: "sus_0",
          region: "default",
          kind: "account",
          targetId: "u_alice",
          reason: "phishing",
          reportId: "rep_1",
          parentId: null,
          createdAt: T,
        },
      ]),
    ),
    "GET /api/holds": ok(
      page([
        {
          id: "hold_1",
          region: "eu",
          artifactId: "abcdefghij",
          ownerId: "ws_1",
          reason: "phishing",
          createdAt: T,
          releaseAt: T,
          releasedAt: null,
        },
        {
          id: "hold_2",
          region: "eu",
          artifactId: "bbbbbbbbbb",
          ownerId: "ws_1",
          reason: "spam",
          createdAt: T,
          releaseAt: null,
          releasedAt: null,
        },
      ]),
    ),
    "GET /api/findings": ok(
      page([
        {
          region: "default",
          kind: "orphan",
          r2Key: "objects/u/abc",
          detail: null,
          firstSeenAt: T,
          lastSeenAt: T,
        },
      ]),
    ),
    "GET /api/suppressions": ok(
      page([
        {
          hint: "a***@example.com",
          reason: "hard_bounce",
          createdAt: T,
          updatedAt: T,
          expiresAt: T,
        },
      ]),
    ),
    "GET /api/domains": ok(
      page([
        {
          hostname: "docs.example.com",
          ownerId: "u_alice",
          artifactId: "abcdefghij",
          region: "default",
          state: "active",
          problem: "txt_missing",
          verifiedAt: T,
          checkedAt: T,
          missedChecks: 1,
        },
      ]),
    ),
    "GET /api/blocked": ok(page([{ name: "evil.test", note: null, createdAt: T }])),
    "GET /api/log": ok(
      page([
        {
          id: "ae_1",
          at: T,
          actorEmail: "ops@example.com",
          kind: "view.user",
          targetId: "u_alice",
          reason: null,
          outcome: null,
        },
        {
          id: "ae_2",
          at: T,
          actorEmail: "ops@example.com",
          kind: "search.users",
          targetId: null,
          reason: null,
          outcome: null,
        },
        {
          id: "ae_3",
          at: T,
          actorEmail: "ops@example.com",
          kind: "action.suspend-artifact",
          targetId: "abcdefghij",
          reason: "Report rep_1, phishing.",
          outcome: "done",
        },
      ]),
    ),
  };
}

export interface Call {
  method: string;
  url: string;
  body: string | null;
}

/** Renders the panel at `path` against the stubbed API. */
export function renderAt(path: string, table: Record<string, () => Response> = answers()) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init: RequestInit = {}) => {
      const method = init.method ?? "GET";
      calls.push({ method, url: input, body: typeof init.body === "string" ? init.body : null });
      const answer = table[`${method} ${input}`];
      return answer
        ? answer()
        : Response.json({ error: { code: "not_found", message: "Not found." } }, { status: 404 });
    }),
  );
  window.history.pushState(null, "", path);
  const view = render(<App />);
  return { calls, view };
}
