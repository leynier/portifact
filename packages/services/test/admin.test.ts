// The admin panel's reads and log (decision 0030): every list pages by cursor and reads a bounded
// window, regions are read one after the other on their own handles (the region guard is strict
// here), and no view carries content: the shapes hold only the contract's metadata keys.
import { env } from "cloudflare:test";
import {
  ADMIN_LIMITS,
  AdminArtifactDetail,
  AdminArtifactItem,
  AdminReportDetail,
  AdminUserDetail,
  AdminWorkspaceDetail,
  PLANS,
  type PlanOverrides,
  UNMETERED_DATA_COUNT,
} from "@portifact/contracts";
import { regionsFromEnv, schema } from "@portifact/db";
import {
  decodeCursor,
  encodeCursor,
  overridesLiftDataLimits,
  withDataLimitsLifted,
} from "@portifact/domain";
import { beforeAll, describe, expect, it } from "vitest";
import {
  type AdminPage,
  adminArtifactNoticeFacts,
  adminOwnerSlug,
  adminRightsRequestFacts,
  beginAdminAction,
  finishAdminAction,
  getAdminArtifact,
  getAdminBudget,
  getAdminHome,
  getAdminReport,
  getAdminUser,
  getAdminWorkspace,
  listAdminArtifacts,
  listAdminBlocked,
  listAdminDomains,
  listAdminEvents,
  listAdminFindings,
  listAdminHolds,
  listAdminReports,
  listAdminSuppressions,
  listAdminSuspensions,
  listAdminUsers,
  listAdminWorkspaces,
  pruneAdminEvents,
  recordAdminEvent,
} from "../src/admin.ts";
import { setBudgetOverride } from "../src/budget.ts";
import { setOwnerPlan } from "../src/plans.ts";
import { createWorkspace } from "../src/workspaces.ts";
import { DAY, NOW, publishSite, session, user } from "./fixtures.ts";

const regions = () => regionsFromEnv(env);
const global = () => regions().global;
const eu = () => regions().get("eu").db;

/** Every page of a list, following its cursors. */
async function everything<T>(read: (cursor: string | null) => Promise<AdminPage<T>>) {
  const all: T[] = [];
  let cursor: string | null = null;
  for (let pages = 0; pages < 100; pages += 1) {
    const page: AdminPage<T> = await read(cursor);
    all.push(...page.items);
    if (page.next === null) return all;
    cursor = page.next;
  }
  throw new Error("the list never ended");
}

/** The keys a view holds must all be the contract's: nothing else ever reaches the panel. */
function onlyContractKeys(value: object, shape: { shape: Record<string, unknown> }) {
  for (const key of Object.keys(value)) expect(Object.keys(shape.shape), key).toContain(key);
}

describe("the admin log", () => {
  it("records views and searches and lists them newest first, paged", async () => {
    const actor = "ops@example.com";
    for (let i = 0; i < ADMIN_LIMITS.pageSize + 3; i += 1) {
      await recordAdminEvent(global(), {
        actorEmail: actor,
        kind: i % 2 === 0 ? "view.user" : "search.users",
        targetId: i % 2 === 0 ? `u_${i}` : null,
        now: NOW + i,
      });
    }
    const first = await listAdminEvents(global(), null);
    expect(first.items).toHaveLength(ADMIN_LIMITS.pageSize);
    expect(first.items[0]).toMatchObject({
      at: NOW + ADMIN_LIMITS.pageSize + 2,
      actorEmail: actor,
    });
    expect(first.items[0]?.id).toMatch(/^ae_[0-9a-f]{32}$/);
    const all = await everything((cursor) => listAdminEvents(global(), cursor));
    const ours = all.filter((event) => event.actorEmail === actor);
    expect(ours).toHaveLength(ADMIN_LIMITS.pageSize + 3);
    expect(ours.map((event) => event.at)).toEqual([...ours.map((e) => e.at)].sort((a, b) => b - a));
    expect(
      ours.filter((event) => event.kind === "search.users").every((e) => e.targetId === null),
    ).toBe(true);
  });

  it("refuses a kind the table does not know", async () => {
    await expect(
      global()
        .insert(schema.adminEvents)
        .values({
          id: "ae_bad",
          at: NOW,
          actorEmail: "x@example.com",
          kind: "edit.user" as "view.user",
        }),
    ).rejects.toThrow();
  });

  it("prunes events older than two years, a bounded batch per run", async () => {
    const old = NOW - 731 * DAY;
    for (let i = 0; i < 3; i += 1) {
      await recordAdminEvent(global(), {
        actorEmail: "old@example.com",
        kind: "view.artifact",
        targetId: `a${i}`,
        now: old + i,
      });
    }
    await recordAdminEvent(global(), {
      actorEmail: "recent@example.com",
      kind: "view.artifact",
      targetId: "a",
      now: NOW - 729 * DAY,
    });
    expect(await pruneAdminEvents(global(), NOW, 2)).toBe(2);
    expect(await pruneAdminEvents(global(), NOW)).toBe(1);
    expect(await pruneAdminEvents(global(), NOW)).toBe(0);
    const left = await global().select().from(schema.adminEvents);
    expect(left.some((row) => row.actorEmail === "old@example.com")).toBe(false);
    expect(left.some((row) => row.actorEmail === "recent@example.com")).toBe(true);
  });
});

describe("users", () => {
  let alice: { id: string; email: string };
  let workspaceId: string;
  let artifactId: string;
  const body = `<p>secret body ${crypto.randomUUID()}</p>`;

  beforeAll(async () => {
    alice = await user("Alice Admin-Panel");
    await session(alice.id);
    await session(alice.id, NOW - 30 * DAY, NOW - DAY);
    const created = await createWorkspace(global(), {
      slug: `acme-${crypto.randomUUID().slice(0, 8)}`,
      name: "Acme",
      adminUserId: alice.id,
      now: NOW,
      region: "eu",
    });
    if (!created.ok) throw new Error(created.message);
    workspaceId = created.value.id;
    artifactId = (await publishSite(alice.id, { "index.html": body })).artifactId;
  });

  it("finds an account by part of its name, its email or its exact ID", async () => {
    const byName = await listAdminUsers(global(), { query: "alice admin", cursor: null });
    expect(byName.items.map((item) => item.id)).toContain(alice.id);
    const byEmail = await listAdminUsers(global(), {
      query: alice.email.toUpperCase(),
      cursor: null,
    });
    expect(byEmail.items[0]?.id).toBe(alice.id);
    const byId = await listAdminUsers(global(), { query: alice.id, cursor: null });
    expect(byId.items[0]).toEqual({
      id: alice.id,
      name: "Alice Admin-Panel",
      email: alice.email,
      createdAt: NOW - 30 * DAY,
    });
  });

  it("pages every account once, in ID order", async () => {
    const all = await everything((cursor) => listAdminUsers(global(), { query: null, cursor }));
    const ids = all.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual([...ids].sort());
    expect(ids).toContain(alice.id);
  });

  it("reads a bounded window per search page, even when nothing matches", async () => {
    // More accounts than one window holds, inserted in one statement.
    await env.DB.prepare(
      `with recursive n(i) as (select 1 union all select i + 1 from n where i < ${ADMIN_LIMITS.scanWindow + 20})
       insert into users (id, name, email, email_verified, created_at, updated_at)
       select 'zz_' || printf('%04d', i), 'Bulk', 'bulk' || i || '@example.test', 1, ${NOW}, ${NOW} from n`,
    ).run();
    const first = await listAdminUsers(global(), { query: "nobody-matches-this", cursor: null });
    expect(first.items).toEqual([]);
    expect(first.next).not.toBeNull();
    const pages: AdminPage<unknown>[] = [first];
    let cursor = first.next;
    while (cursor !== null) {
      const page = await listAdminUsers(global(), { query: "nobody-matches-this", cursor });
      pages.push(page);
      cursor = page.next;
    }
    expect(pages.every((page) => page.items.length === 0)).toBe(true);
    // A full page of matches stops inside the window and resumes after its last match.
    const bulk = await listAdminUsers(global(), { query: "bulk", cursor: null });
    expect(bulk.items).toHaveLength(ADMIN_LIMITS.pageSize);
    const after = decodeCursor(bulk.next, ["s"]);
    expect(after?.[0]).toBe(bulk.items.at(-1)?.id);
  });

  it("lists the exact match once, first, in a slot of its own", async () => {
    // More accounts whose email contains the query than a page holds, and the exact one last.
    await env.DB.prepare(
      `with recursive n(i) as (select 1 union all select i + 1 from n where i < ${ADMIN_LIMITS.pageSize + 10})
       insert into users (id, name, email, email_verified, created_at, updated_at)
       select 'ex_' || printf('%03d', i), 'Twin', 'p' || i || 'twin@exact.test', 1, ${NOW}, ${NOW} from n`,
    ).run();
    await env.DB.prepare(
      `insert into users (id, name, email, email_verified, created_at, updated_at)
       values ('ex_999', 'Twin', 'twin@exact.test', 1, ${NOW}, ${NOW})`,
    ).run();
    const pages: AdminPage<{ id: string }>[] = [];
    let cursor: string | null = null;
    do {
      const page: AdminPage<{ id: string }> = await listAdminUsers(global(), {
        query: "twin@exact.test",
        cursor,
      });
      pages.push(page);
      cursor = page.next;
    } while (cursor !== null);
    expect(pages[0]?.items[0]?.id).toBe("ex_999");
    expect(pages.every((page) => page.items.length <= ADMIN_LIMITS.pageSize)).toBe(true);
    const ids = pages.flatMap((page) => page.items.map((item) => item.id));
    expect(ids).toHaveLength(ADMIN_LIMITS.pageSize + 11);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("shows an account's plan, usage, workspaces, artifacts and live sessions, never content", async () => {
    const detail = await getAdminUser(regions(), alice.id, NOW);
    expect(detail).not.toBeNull();
    const shown = detail as AdminUserDetail;
    expect(shown.activeSessions).toBe(1);
    expect(shown.suspension).toBeNull();
    expect(shown.plan).toMatchObject({ row: null, plan: "free", usage: { activeArtifacts: 1 } });
    expect(shown.workspaces).toEqual([
      expect.objectContaining({ id: workspaceId, name: "Acme", region: "eu", role: "admin" }),
    ]);
    expect(shown.artifacts.map((item) => item.id)).toEqual([artifactId]);
    expect(shown.artifacts[0]?.bytes).toBe(body.length);
    expect(AdminUserDetail.parse(shown)).toEqual(shown);
    onlyContractKeys(shown, AdminUserDetail);
    expect(JSON.stringify(shown)).not.toContain("secret body");
  });

  it("is null for an account that does not exist", async () => {
    expect(await getAdminUser(regions(), "u_missing", NOW)).toBeNull();
  });
});

describe("workspaces", () => {
  let admin: { id: string; email: string };
  let slug: string;
  let id: string;

  beforeAll(async () => {
    admin = await user("Wanda");
    slug = `globex-${crypto.randomUUID().slice(0, 8)}`;
    const created = await createWorkspace(global(), {
      slug,
      name: "Globex Corporation",
      adminUserId: admin.id,
      now: NOW,
      region: "eu",
    });
    if (!created.ok) throw new Error(created.message);
    id = created.value.id;
    await global()
      .insert(schema.workspaceInvitations)
      .values({
        id: `inv_${crypto.randomUUID()}`,
        workspaceId: id,
        email: "invited-person@example.test",
        role: "member",
        tokenHash: crypto.randomUUID(),
        invitedBy: admin.id,
        expiresAt: NOW + DAY,
        createdAt: NOW,
      });
    await eu()
      .insert(schema.artifacts)
      .values({ id: "eu00000001", ownerId: id, type: "site", name: "EU plan", state: "active" });
    await global()
      .insert(schema.artifactDirectory)
      .values({ id: "eu00000001", region: "eu", createdAt: NOW });
  });

  it("finds a workspace by its slug, name or ID", async () => {
    for (const query of [slug, "globex corp", id]) {
      const page = await listAdminWorkspaces(global(), { query, cursor: null });
      expect(page.items[0], query).toEqual({
        id,
        slug,
        name: "Globex Corporation",
        region: "eu",
        createdAt: NOW,
        members: 1,
      });
    }
    const none = await listAdminWorkspaces(global(), { query: "no-such-workspace", cursor: null });
    expect(none).toEqual({ items: [], next: null });
  });

  it("lists the exact workspace once, first, in a slot of its own", async () => {
    const twin = `twin-${crypto.randomUUID().slice(0, 8)}`;
    for (let i = 0; i < ADMIN_LIMITS.pageSize + 5; i += 1) {
      const created = await createWorkspace(global(), {
        slug: `${twin}-${String(i).padStart(2, "0")}`,
        name: "Twin",
        adminUserId: admin.id,
        now: NOW,
        region: "default",
      });
      if (!created.ok) throw new Error(created.message);
    }
    const exact = await createWorkspace(global(), {
      slug: twin,
      name: "Twin",
      adminUserId: admin.id,
      now: NOW,
      region: "default",
    });
    if (!exact.ok) throw new Error(exact.message);
    const all = await everything((cursor) =>
      listAdminWorkspaces(global(), { query: twin, cursor }),
    );
    const first = await listAdminWorkspaces(global(), { query: twin, cursor: null });
    expect(first.items[0]?.id).toBe(exact.value.id);
    expect(first.items).toHaveLength(ADMIN_LIMITS.pageSize);
    const ids = all.map((item) => item.id);
    expect(ids).toHaveLength(ADMIN_LIMITS.pageSize + 6);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("pages every workspace once", async () => {
    const all = await everything((cursor) =>
      listAdminWorkspaces(global(), { query: null, cursor }),
    );
    expect(all.filter((item) => item.id === id)).toHaveLength(1);
  });

  it("shows members, counts and the plan, never an invited address", async () => {
    const detail = (await getAdminWorkspace(regions(), slug, NOW)) as AdminWorkspaceDetail;
    expect(detail).toMatchObject({ id, invitations: 1, artifacts: 1, membersMore: false });
    expect(detail.memberList).toEqual([
      { userId: admin.id, name: "Wanda", email: admin.email, role: "admin" },
    ]);
    expect(detail.plan.plan).toBe("free");
    expect(JSON.stringify(detail)).not.toContain("invited-person");
    onlyContractKeys(detail, AdminWorkspaceDetail);
    expect(await getAdminWorkspace(regions(), id, NOW)).toEqual(detail);
    expect(await getAdminWorkspace(regions(), "no-such-slug", NOW)).toBeNull();
  });
});

describe("artifacts", () => {
  let owner: { id: string; email: string };
  let site: string;
  const body = `<p>private file ${crypto.randomUUID()}</p>`;

  beforeAll(async () => {
    owner = await user("Olga");
    site = (await publishSite(owner.id, { "index.html": body })).artifactId;
    const db = regions().get("default").db;
    await db
      .insert(schema.artifactReaders)
      .values({ artifactId: site, email: "reader-x@example.test" });
    await db
      .insert(schema.artifactData)
      .values({ artifactId: site, documentsBytes: 321, updatedAt: NOW });
    await eu().insert(schema.artifacts).values({
      id: "eu00000002",
      ownerId: "ws_eu",
      type: "markdown",
      name: "EU doc",
      state: "archived",
    });
    await global()
      .insert(schema.artifactDirectory)
      .values({ id: "eu00000002", region: "eu", createdAt: NOW });
  });

  it("lists every region in turn, one cursor across them", async () => {
    const all = await everything((cursor) =>
      listAdminArtifacts(regions(), { state: null, ownerId: null, region: null, cursor }),
    );
    const ids = all.map((item) => item.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain(site);
    expect(ids).toContain("eu00000002");
    expect(ids.indexOf(site)).toBeLessThan(ids.indexOf("eu00000002"));
    for (const item of all) AdminArtifactItem.parse(item);
  });

  it("filters by region, state and owner", async () => {
    const inEu = await everything((cursor) =>
      listAdminArtifacts(regions(), { state: null, ownerId: null, region: "eu", cursor }),
    );
    expect(inEu.every((item) => item.region === "eu")).toBe(true);
    expect(inEu.map((item) => item.id)).toContain("eu00000002");
    const archived = await everything((cursor) =>
      listAdminArtifacts(regions(), { state: "archived", ownerId: null, region: null, cursor }),
    );
    expect(archived.every((item) => item.state === "archived")).toBe(true);
    expect(archived.map((item) => item.id)).toContain("eu00000002");
    const owned = await listAdminArtifacts(regions(), {
      state: "active",
      ownerId: owner.id,
      region: null,
      cursor: null,
    });
    expect(owned.items.map((item) => item.id)).toEqual([site]);
  });

  it("reads nothing for a cursor that names no region", async () => {
    const page = await listAdminArtifacts(regions(), {
      state: null,
      ownerId: null,
      region: null,
      cursor: encodeCursor([9, ""]),
    });
    expect(page).toEqual({ items: [], next: null });
  });

  it("shows metadata and counts, never files, readers or documents", async () => {
    const detail = (await getAdminArtifact(regions(), site, NOW)) as AdminArtifactDetail;
    expect(detail).toMatchObject({
      id: site,
      region: "default",
      owner: { kind: "account", label: owner.email, name: "Olga" },
      currentVersion: { number: 1, publishedBytes: body.length },
      versions: 1,
      hold: null,
      data: { bytes: 321, writers: "signed_in" },
    });
    expect(detail.counts).toEqual({
      readers: 1,
      shareLinks: 0,
      threads: 0,
      messages: 0,
      openings: 0,
      views: 0,
    });
    const text = JSON.stringify(detail);
    expect(text).not.toContain("private file");
    expect(text).not.toContain("reader-x");
    onlyContractKeys(detail, AdminArtifactDetail);
    onlyContractKeys(detail.counts, AdminArtifactDetail.shape.counts);
  });

  it("finds an artifact in its own region through the directory", async () => {
    const detail = await getAdminArtifact(regions(), "eu00000002", NOW);
    expect(detail).toMatchObject({
      region: "eu",
      state: "archived",
      owner: { kind: "workspace", label: null },
      currentVersion: null,
      bytes: null,
      data: null,
    });
    expect(await getAdminArtifact(regions(), "nope000000", NOW)).toBeNull();
  });
});

describe("moderation", () => {
  beforeAll(async () => {
    for (let i = 0; i < ADMIN_LIMITS.pageSize + 1; i += 1) {
      await global()
        .insert(schema.abuseReports)
        .values({
          id: `rep_${String(i).padStart(3, "0")}`,
          artifactId: "a000000000",
          reason: "spam",
          details: `report text ${i}`,
          reporterEmail: i === 0 ? "reporter@example.test" : null,
          status: i % 2 === 0 ? "open" : "dismissed",
          createdAt: NOW + i,
        });
    }
    await regions().get("default").db.insert(schema.suspensions).values({
      id: "sus_default",
      kind: "account",
      targetId: "u_x",
      reason: "spam",
      createdAt: NOW,
    });
    await eu().insert(schema.suspensions).values({
      id: "sus_eu",
      kind: "artifact",
      targetId: "eu00000003",
      reason: "phishing",
      createdAt: NOW,
    });
    await eu()
      .insert(schema.suspensions)
      .values({
        id: "sus_lifted",
        kind: "artifact",
        targetId: "eu00000004",
        reason: "spam",
        createdAt: NOW,
        liftedAt: NOW + 1,
      });
    // A hold is only ever placed on a suspended artifact (migration 0074's trigger).
    for (const id of ["eu00000003", "eu00000005"]) {
      await eu()
        .insert(schema.artifacts)
        .values({ id, ownerId: "ws_eu", type: "site", name: "Held", state: "suspended" });
    }
    await eu().insert(schema.legalHolds).values({
      id: "hold_open",
      artifactId: "eu00000003",
      ownerId: "ws_eu",
      ownerEmail: "held-owner@example.test",
      reason: "phishing",
      ground: "court order",
      createdAt: NOW,
    });
    await eu()
      .insert(schema.legalHolds)
      .values({
        id: "hold_done",
        artifactId: "eu00000005",
        ownerId: "ws_eu",
        reason: "spam",
        ground: "ended",
        createdAt: NOW,
        releasedAt: NOW + DAY,
      });
  });

  it("lists reports newest first, by status, paged", async () => {
    const all = await everything((cursor) => listAdminReports(global(), { status: null, cursor }));
    expect(all.map((item) => item.id).slice(0, 2)).toEqual(["rep_050", "rep_049"]);
    expect(all).toHaveLength(ADMIN_LIMITS.pageSize + 1);
    const open = await everything((cursor) =>
      listAdminReports(global(), { status: "open", cursor }),
    );
    expect(open.every((item) => item.status === "open")).toBe(true);
    expect(open).toHaveLength(26);
    expect(JSON.stringify(all)).not.toContain("report text");
  });

  it("shows a report's own text but never the reporter's address", async () => {
    const detail = (await getAdminReport(global(), "rep_000")) as AdminReportDetail;
    expect(detail).toMatchObject({ details: "report text 0", hasEmail: true });
    expect(JSON.stringify(detail)).not.toContain("reporter@example.test");
    onlyContractKeys(detail, AdminReportDetail);
    expect(await getAdminReport(global(), "rep_missing")).toBeNull();
  });

  it("lists open suspensions of every region", async () => {
    const all = await everything((cursor) => listAdminSuspensions(regions(), cursor));
    expect(all.map((item) => [item.id, item.region])).toEqual([
      ["sus_default", "default"],
      ["sus_eu", "eu"],
    ]);
  });

  it("lists open holds, or all of them, without the ground or the addresses they keep", async () => {
    const open = await everything((cursor) => listAdminHolds(regions(), { all: false, cursor }));
    expect(open.map((item) => item.id)).toEqual(["hold_open"]);
    const all = await everything((cursor) => listAdminHolds(regions(), { all: true, cursor }));
    expect(all.map((item) => item.id).sort()).toEqual(["hold_done", "hold_open"]);
    expect(JSON.stringify(all)).not.toContain("held-owner");
    expect(JSON.stringify(all)).not.toContain("court order");
  });
});

describe("operations", () => {
  beforeAll(async () => {
    for (const [handles, prefix] of [
      [regions().get("default"), "d"],
      [regions().get("eu"), "e"],
    ] as const) {
      for (let i = 0; i < 3; i += 1) {
        await handles.db.insert(schema.storageFindings).values({
          kind: "orphan",
          r2Key: `objects/${prefix}/${i}`,
          firstSeenAt: NOW,
          lastSeenAt: NOW,
        });
      }
    }
    for (let i = 0; i < ADMIN_LIMITS.pageSize + 2; i += 1) {
      await global()
        .insert(schema.emailSuppressions)
        .values({
          emailHash: `${String(i).padStart(4, "0")}${"f".repeat(60)}`,
          hint: `p***${i}@example.test`,
          reason: "hard_bounce",
          createdAt: NOW + (i % 3),
          updatedAt: NOW,
          expiresAt: i === 0 ? NOW - 1 : NOW + DAY,
        });
    }
    await global().insert(schema.customDomains).values({
      hostname: "docs.example.test",
      ownerId: "u_x",
      artifactId: "a000000000",
      region: "default",
      state: "active",
      token: "secret-txt-token",
      verifiedAt: NOW,
      checkedAt: NOW,
    });
    await global().insert(schema.blockedHostnames).values({ name: "evil.test", note: "phishing" });
  });

  it("lists storage findings of every region", async () => {
    const all = await everything((cursor) => listAdminFindings(regions(), cursor));
    expect(all.map((item) => `${item.region}:${item.r2Key}`)).toEqual([
      "default:objects/d/0",
      "default:objects/d/1",
      "default:objects/d/2",
      "eu:objects/e/0",
      "eu:objects/e/1",
      "eu:objects/e/2",
    ]);
  });

  it("lists suppressions in effect by their hint, with nothing of the hash", async () => {
    const cursors: string[] = [];
    const all = await everything(async (cursor) => {
      const page = await listAdminSuppressions(global(), { now: NOW, cursor });
      if (page.next !== null) cursors.push(page.next);
      return page;
    });
    expect(all).toHaveLength(ADMIN_LIMITS.pageSize + 1);
    expect(new Set(all.map((item) => item.hint)).size).toBe(all.length);
    for (const item of all) {
      expect(Object.keys(item).sort()).toEqual([
        "createdAt",
        "expiresAt",
        "hint",
        "reason",
        "updatedAt",
      ]);
    }
    // A cursor holds only the expiry and the row's number, never a string of the hash.
    expect(cursors.length).toBeGreaterThan(0);
    for (const cursor of cursors) expect(decodeCursor(cursor, ["n", "n"])).not.toBeNull();
    const seen = JSON.stringify(all) + cursors.map((cursor) => atob(cursor)).join("");
    expect(seen).not.toMatch(/[0-9]{4}f{4}/);
  });

  it("lists custom domains without their token, and the block list", async () => {
    const domains = await listAdminDomains(global(), null);
    expect(domains.items).toEqual([
      expect.objectContaining({
        hostname: "docs.example.test",
        state: "active",
        region: "default",
      }),
    ]);
    expect(JSON.stringify(domains)).not.toContain("secret-txt-token");
    const blocked = await listAdminBlocked(global(), null);
    expect(blocked.items.map((item) => item.name)).toEqual(["evil.test"]);
    expect(await listAdminBlocked(global(), encodeCursor(["evil.test"]))).toEqual({
      items: [],
      next: null,
    });
  });

  it("totals the home page per region and shows the budget once there is one", async () => {
    const home = await getAdminHome(regions(), NOW);
    expect(home.regions.map((region) => region.region)).toEqual(["default", "eu"]);
    expect(home.accounts).toBeGreaterThan(0);
    expect(home.activeArtifacts).toBe(
      home.regions.reduce((total, region) => total + region.activeArtifacts, 0),
    );
    expect(home.budget).toBeNull();
    await setBudgetOverride(global(), {
      level: "alert50",
      steps: 1,
      until: null,
      note: "drill",
      now: NOW,
    });
    expect(await getAdminBudget(global(), NOW)).toMatchObject({
      effective: "alert50",
      overridden: true,
      override: { level: "alert50", note: "drill" },
      alerts: [],
    });
  });

  it("adds this month's traffic of every region", async () => {
    const before = await getAdminHome(regions(), NOW);
    await eu()
      .insert(schema.trafficCounters)
      .values({
        ownerId: "ws_eu",
        cycleStart: Date.UTC(2026, 10, 1),
        requests: 7,
        bytes: 70,
        updatedAt: NOW,
      });
    const after = await getAdminHome(regions(), NOW);
    expect(after.traffic.requests - before.traffic.requests).toBe(7);
    expect(after.traffic.bytes - before.traffic.bytes).toBe(70);
    expect(after.regions.find((region) => region.region === "eu")?.requests).toBeGreaterThanOrEqual(
      7,
    );
  });
});

/** A D1 binding that records each statement and its parameters, to read its query plan. */
function recording(d1: D1Database, seen: { sql: string; params: unknown[] }[]): D1Database {
  const bound = <T extends object>(target: T, prop: string | symbol) => {
    const value: unknown = Reflect.get(target, prop, target);
    return typeof value === "function" ? value.bind(target) : value;
  };
  return new Proxy(d1, {
    get(target, prop) {
      if (prop !== "prepare") return bound(target, prop);
      return (query: string) => {
        const entry = { sql: query, params: [] as unknown[] };
        seen.push(entry);
        const statement = target.prepare(query);
        return new Proxy(statement, {
          get(inner, name) {
            if (name !== "bind") return bound(inner, name);
            return (...params: unknown[]) => {
              entry.params = params;
              return inner.bind(...params);
            };
          },
        });
      };
    },
  });
}

async function plans(
  read: (regions: ReturnType<typeof regionsFromEnv>) => Promise<unknown>,
  table: string,
): Promise<string[]> {
  const seen: { sql: string; params: unknown[] }[] = [];
  await read(regionsFromEnv({ ...env, DB: recording(env.DB, seen) }));
  const mine = seen.filter((entry) => entry.sql.includes(`from "${table}"`));
  expect(mine.length).toBeGreaterThan(0);
  return Promise.all(
    mine.map(async (entry) => {
      const rows = await env.DB.prepare(`explain query plan ${entry.sql}`)
        .bind(...entry.params)
        .all<{ detail: string }>();
      return rows.results.map((row) => row.detail).join("\n");
    }),
  );
}

describe("bounded reads", () => {
  // Each list's order is one an index serves, so `LIMIT` ends the read: no table scan, no sort.
  const bounded = (plan: string, index: string) => {
    expect(plan).toContain(`USING INDEX ${index}`);
    expect(plan).not.toContain("TEMP B-TREE");
    expect(plan).not.toMatch(/SCAN /);
  };

  it("pages an owner's artifacts along the owner's index, from the first page or a cursor", async () => {
    for (const [state, cursor] of [
      [null, null],
      [null, encodeCursor([0, "active", 7])],
      ["active", null],
      ["active", encodeCursor([0, "active", 7])],
    ] as const) {
      for (const plan of await plans(
        (r) => listAdminArtifacts(r, { state, ownerId: "u_x", region: "default", cursor }),
        "artifacts",
      )) {
        bounded(plan, "artifacts_owner_state_idx");
      }
    }
  });

  it("pages reports of every status, or of one, along the status index", async () => {
    for (const status of [null, "open"] as const) {
      for (const cursor of [null, encodeCursor([NOW, 7])]) {
        for (const plan of await plans(
          (r) => listAdminReports(r.global, { status, cursor }),
          "abuse_reports",
        )) {
          bounded(plan, "abuse_reports_status_idx");
        }
      }
    }
  });

  it("pages suppressions along the expiry index", async () => {
    for (const cursor of [null, encodeCursor([NOW + DAY, 7])]) {
      for (const plan of await plans(
        (r) => listAdminSuppressions(r.global, { now: NOW, cursor }),
        "email_suppressions",
      )) {
        bounded(plan, "email_suppressions_expires_idx");
      }
    }
  });
});

it("ignores a cursor made for another list", async () => {
  const page = await listAdminUsers(global(), { query: null, cursor: encodeCursor([1, 2]) });
  expect(page.items.length).toBeGreaterThan(0);
});

it("keeps the table's kinds equal to the contract's", async () => {
  const { ADMIN_EVENT_KINDS } = await import("@portifact/contracts");
  expect([...schema.ADMIN_EVENT_KINDS]).toEqual([...ADMIN_EVENT_KINDS]);
});

it("is pruned by the maintenance scan", async () => {
  const { runMaintenance } = await import("../src/maintenance.ts");
  await recordAdminEvent(global(), {
    actorEmail: "scan@example.com",
    kind: "search.artifacts",
    targetId: null,
    now: NOW - 800 * DAY,
  });
  const result = await runMaintenance(regions().get("default").db, env.ARTIFACTS, NOW);
  expect(result.prunedAdminEvents).toBeGreaterThanOrEqual(1);
});

describe("an action's admin log event", () => {
  const start = (key: string, targetId: string | null = "abcdefghij") =>
    beginAdminAction(global(), {
      actorEmail: "ops@example.com",
      kind: "action.suspend-artifact",
      targetId,
      reason: "Report checked.",
      key,
      requestHash: "f".repeat(64),
      now: NOW,
    });

  it("is pending until finished, answers the first record for a reused key, and keeps its outcome", async () => {
    const key = `k_${crypto.randomUUID()}`;
    const first = await start(key);
    if (!first.started) throw new Error("not started");
    const again = await start(key, "other");
    expect(again).toEqual({
      started: false,
      existing: {
        id: first.id,
        kind: "action.suspend-artifact",
        targetId: "abcdefghij",
        outcome: "pending",
        actorEmail: "ops@example.com",
        requestHash: "f".repeat(64),
        output: null,
      },
    });
    await finishAdminAction(global(), first.id, "done", "Suspended.");
    // An outcome is never rewritten.
    await finishAdminAction(global(), first.id, "failed", "Other.");
    const replay = await start(key);
    expect(replay).toMatchObject({
      started: false,
      existing: { outcome: "done", output: "Suspended." },
    });
    const listed = await everything((cursor) => listAdminEvents(global(), cursor));
    const item = listed.find((event) => event.id === first.id);
    expect(item).toEqual({
      id: first.id,
      at: NOW,
      actorEmail: "ops@example.com",
      kind: "action.suspend-artifact",
      targetId: "abcdefghij",
      reason: "Report checked.",
      outcome: "done",
    });
  });

  it("refuses an outcome the table does not know", async () => {
    await expect(
      global()
        .insert(schema.adminEvents)
        .values({
          id: `ae_${crypto.randomUUID()}`,
          at: NOW,
          actorEmail: "x@example.com",
          kind: "action.release-hold",
          outcome: "maybe" as "done",
        }),
    ).rejects.toThrow();
  });
});

describe("what a notice preview reads", () => {
  it("names an artifact's region, name, owner and the owner's workspace slug", async () => {
    const owner = await user();
    const { artifactId } = await publishSite(owner.id);
    const facts = await adminArtifactNoticeFacts(regions(), artifactId);
    expect(facts).toMatchObject({
      region: "default",
      ownerId: owner.id,
      workspaceSlug: null,
      suspensionReason: null,
    });
    expect(await adminArtifactNoticeFacts(regions(), "zzzzzzzzzz")).toBeNull();
    expect(await adminOwnerSlug(global(), owner.id)).toBeNull();
    expect(await adminOwnerSlug(global(), `ws_${"9".repeat(32)}`)).toBeNull();
    const created = await createWorkspace(global(), {
      slug: `preview-${crypto.randomUUID().slice(0, 8)}`,
      name: "Preview",
      adminUserId: owner.id,
      now: NOW,
      region: "default",
    });
    if (!created.ok) throw new Error(created.message);
    expect(await adminOwnerSlug(global(), created.value.id)).toBe(created.value.slug);
  });

  it("reads a rights request in its region, and nothing in a region with no such request", async () => {
    const owner = await user();
    const { artifactId } = await publishSite(owner.id);
    const id = `drr_${crypto.randomUUID().slice(0, 8)}`;
    await regions().get("default").db.insert(schema.dataRightsRequests).values({
      id,
      artifactId,
      visitorId: "v_preview",
      kind: "erasure",
      state: "undeliverable",
      createdAt: NOW,
    });
    expect(await adminRightsRequestFacts(regions(), "default", id)).toMatchObject({
      kind: "erasure",
      visitorId: "v_preview",
      artifactId,
      artifact: { ownerId: owner.id },
    });
    expect(await adminRightsRequestFacts(regions(), "eu", id)).toBeNull();
    const oneRegion = { ...regions(), all: () => [regions().get("default")] };
    expect(await adminRightsRequestFacts(oneRegion, "eu", id)).toBeNull();
  });
});

describe("the data limits exemption on the plan panel", () => {
  it("shows the stored row and whether data limits are lifted, and toggling starts no grace", async () => {
    const owner = await user("Exempt");
    const db = regions().get("default").db;
    const until = NOW + 90 * DAY;
    const base = { limits: { activeArtifacts: 300 }, features: { webhooks: true } };
    const grant = (overrides: PlanOverrides | null, at: number) =>
      setOwnerPlan(db, {
        ownerId: owner.id,
        plan: "pro",
        seats: 2,
        validUntil: until,
        overrides,
        grantedBy: "operator",
        note: "customer",
        now: at,
      });
    expect((await grant(base, NOW)).ok).toBe(true);
    const before = (await getAdminUser(regions(), owner.id, NOW)) as AdminUserDetail;
    expect(before.plan.dataLimitsLifted).toBe(false);
    expect(before.plan.stored).toEqual({
      seats: 2,
      validUntil: until,
      note: "customer",
      overrides: JSON.stringify(base),
    });

    // What the panel's toggle sends: the same row with the exemption merged into its overrides.
    const lifted = withDataLimitsLifted(base, true);
    const on = await grant(lifted, NOW + 1);
    expect(on.ok).toBe(true);
    if (!on.ok) return;
    expect(on.value.row?.grace ?? null).toBeNull();
    expect(on.value.entitlements.grace ?? null).toBeNull();
    expect(on.value.entitlements.data.perArtifact.rowsWrittenPerDay).toBe(UNMETERED_DATA_COUNT);
    expect(on.value.entitlements.data.perArtifact.bytesPerArtifact).toBe(
      PLANS.pro.data.perArtifact.bytesPerArtifact,
    );
    const shown = (await getAdminUser(regions(), owner.id, NOW + 1)) as AdminUserDetail;
    expect(shown.plan.dataLimitsLifted).toBe(true);
    expect(overridesLiftDataLimits(JSON.parse(shown.plan.stored?.overrides ?? "null"))).toBe(true);

    // Restoring the plan's data limits lowers only them, which a grace never holds.
    const off = await grant(withDataLimitsLifted(lifted, false), NOW + 2);
    expect(off.ok).toBe(true);
    if (!off.ok) return;
    expect(off.value.row?.grace ?? null).toBeNull();
    expect(off.value.entitlements.data.perArtifact).toEqual(PLANS.pro.data.perArtifact);
    const after = (await getAdminUser(regions(), owner.id, NOW + 2)) as AdminUserDetail;
    expect(after.plan.dataLimitsLifted).toBe(false);
    expect(after.plan.stored?.overrides).toBe(JSON.stringify(base));
  });
});
