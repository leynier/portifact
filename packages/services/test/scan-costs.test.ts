// D1 calls of the scans, the plan grants and the restore path in today's production shape (one
// region, its database the global one). The numbers were measured once on develop (7e416a49)
// with this same scenario; a change for a separate regional database must leave them as they are
// (decision 0005, "Two-region audit").
import { env } from "cloudflare:test";
import { DEFAULT_POLICY } from "@portifact/contracts";
import { schema } from "@portifact/db";
import { storedPolicy } from "@portifact/domain";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { pruneAuditEvents } from "../src/audit.ts";
import { maintainAuditStreams, rewrapAuditStreamKeys } from "../src/audit-streams.ts";
import { applyTombstones } from "../src/backups.ts";
import { enforceCommentRetention, GUARD_SWEEP, guardKey } from "../src/comment-retention.ts";
import { dropLapsedSearchIndexes, scheduleSearchIndexing } from "../src/content-search.ts";
import { scheduleExpiryNotices } from "../src/expiry-notices.ts";
import { archiveExpired, pruneVersions, runMaintenance } from "../src/maintenance.ts";
import { scheduleGraceNotices } from "../src/plan-grace-notices.ts";
import {
  alignPlanLimits,
  getOwnerPlan,
  redateDatedPlans,
  removeOwnerPlan,
  setOwnerPlan,
  unpinLapsedPlans,
} from "../src/plans.ts";
import { webhookKeys } from "../src/webhook-keys.ts";
import { enforceWorkspacePolicies, enforceWorkspacePolicy } from "../src/workspace-policies.ts";
import { memoryBucket } from "./comment-retention-fixtures.ts";
import { DAY, db, grantPlan, NOW, publishSite, user } from "./fixtures.ts";
import { recording } from "./recording.ts";

async function counted(run: (database: ReturnType<typeof db>) => Promise<unknown>) {
  const { database, count } = recording();
  await run(database);
  return count();
}

const KEY = "test-only scan cost key for audit streams, long enough";
const OLD_KEY = "the previous test-only scan cost key, long enough";

/** The calls each path made on develop, with the scenario below. */
const DEVELOP = {
  // Plan grace (decision 0022): a grant and a removal read the row they decide the grace from,
  // one call each on the operator's path; no request path reads more.
  setOwnerPlan: 5,
  getOwnerPlan: 3,
  removeOwnerPlan: 5,
  alignPlanLimits: 5,
  unpinLapsedPlans: 3,
  // One more plan row here: the removal above keeps the grantee's row while its grace runs.
  // One more when a run has versions to delete: which of them any artifact points at, read once for
  // the run instead of over every artifact in each delete.
  pruneVersions: 13,
  scheduleExpiryNotices: 4,
  scheduleSearchIndexing: 3,
  dropLapsedSearchIndexes: 4,
  pruneAuditEvents: 2,
  applyTombstones: 3,
  // 52 measured on develop before issue integrations, plus their one requeue scan (`requeueThreadIssues`).
  // Plus plan grace (decision 0022): the grace scan's one call (`maintainPlanGraces`: the saved
  // cursor and its first page in one batch, nothing due here), the held row's page in the version
  // prune, and the re-dating pass's two calls on its first run (one on every later run).
  // Plus the one global read of "SSO required"'s suspension scan (`syncSsoRequirementStates`).
  // Plus the stale-cap sweep of the maximum life (decision 0023): with nothing capped, one call,
  // its saved cursor and its first page together.
  // Plus the grace emails (decision 0022, third delivery): the scan's one call (its saved cursor
  // and first page together), and here one batch (the job and the mark) for the grantee whose
  // removal above started a hold.
  // Plus comment retention's one global call while no workspace of the region sets it (decision
  // 0023): its cursor, its workspaces and the guard record sweep's cursor in one batch (the
  // sweep's R2 list finds nothing here, so it adds no D1 call).
  // Plus the prunes of expired GitHub run credentials and of used GitHub ID tokens (decision
  // 0024): one delete of at most 500 each.
  // Plus the prune of Slack connections started and never completed (decision 0025): one delete.
  // Plus history retention (docs/operations.md, "History retention"): the purged artifacts'
  // cursor, page and one batch, one batch of upload and usage history and one delete of stale
  // findings; and the cleanup of expired sign-in records, one batch.
  // And the legal holds whose release date came (`releaseDueHolds`), one batch.
  // And the leftover journal scan positions of ended account deletions (`pruneJournalCursors`,
  // decision 0026): with one database, one delete of at most 50 eligible rows, returning them.
  // Plus edit suggestions (decision 0027), each selection through its own index: the overdue
  // attempts' two reads (deliveries, age), the retention sweeps' cursors and their three pages and
  // one batch of deletes, and the drafts scan's cursor and its page.
  // Plus the prune of preview codes (decision 0027): one read of due rows (its R2 listing adds
  // no D1 call; the delete runs only when a row is due).
  // Plus the prune of artifact data grants (decision 0026): one batch of two deletes.
  // One more for the prune of unattached comment attachment uploads (decision 0029).
  // One more for the author journal cleanup (decision 0026): its cursor and the reconciliation
  // check in one batch (its R2 listing adds no D1 call; nothing is due here).
  // One more for the scan of grants whose app session ended: its cursor and first page in one
  // batch.
  // One more for the prune of settled rights requests and own erasures (decision 0026): one batch.
  // One more for the admin panel's log prune (decision 0030): one bounded delete.
  // One more on the re-render scan's first run only: it records that its catch-up pass ended
  // (`rerender_passes`), as it does twice after `SECURE_RENDERER_VERSION` changes.
  // One more for the holds about to end without their last warning (decision 0022): one read.
  runMaintenance: 91,
  // The grace email scan alone once nothing is due: one call.
  scheduleGraceNotices: 1,
  // Of those, the one-time re-dating pass (decision 0022, `redateDatedPlans`): its first run reads
  // the cursor with its first page in one call and marks itself done in another; every later run
  // costs one call, the cursor read.
  redateDatedPlansDone: 1,
  // Audit streams (decision 0019): one batch per region and run (prune the log, arm streams that
  // lost their job), whatever the number of owners or streams. Run by the jobs Worker only while
  // streams are switched on, outside `runMaintenance`, which it leaves as it was.
  maintainAuditStreams: 1,
  // The key re-seal reads nothing without a previous key (`WEBHOOK_KEY_PREVIOUS`), so it costs
  // nothing every 15 minutes outside a rotation; during one, a read and a count per region plus
  // one update per stream it re-seals (none here).
  rewrapAuditStreamKeys: 0,
  rewrapAuditStreamKeysRotating: 2,
};

describe("D1 calls of the scans and plan paths, one region", () => {
  it("are what develop makes", async () => {
    // A team owner with an expiring artifact, a lapsed owner with a pinned one, a free owner
    // with two versions, and an indexed owner whose plan lost search.
    const team = await user("Team");
    await grantPlan(team.id, "team", { seats: 2 });
    const expiring = await publishSite(team.id);
    await db()
      .update(schema.artifacts)
      .set({ expiresAt: NOW + 2 * DAY })
      .where(eq(schema.artifacts.id, expiring.artifactId));
    const lapsed = await user("Lapsed");
    // Lapsed past its grace (decision 0022), so its pins and versions go as they always did.
    await grantPlan(lapsed.id, "pro", { validUntil: NOW - 61 * DAY });
    const pinned = await publishSite(lapsed.id);
    await db()
      .update(schema.artifacts)
      .set({ pinned: true, expiresAt: null })
      .where(eq(schema.artifacts.id, pinned.artifactId));
    const free = await user("Free");
    const first = await publishSite(free.id, { "index.html": "<p>one</p>" }, NOW - 40 * DAY);
    await publishSite(free.id, { "index.html": "<p>two</p>" }, NOW - 35 * DAY, first);
    await db()
      .insert(schema.searchArtifacts)
      .values({
        artifactId: pinned.artifactId,
        ownerId: lapsed.id,
        versionId: pinned.versionId,
        textBytes: 1,
        partial: false,
        nextFile: null,
        indexedAt: NOW,
      })
      .onConflictDoNothing();

    const grantee = await user("Grantee");
    const costs = {
      setOwnerPlan: await counted((d) =>
        setOwnerPlan(d, {
          ownerId: grantee.id,
          plan: "pro",
          seats: 1,
          validUntil: null,
          overrides: null,
          grantedBy: "test",
          note: null,
          now: NOW,
        }),
      ),
      getOwnerPlan: await counted((d) => getOwnerPlan(d, grantee.id, NOW)),
      removeOwnerPlan: await counted((d) => removeOwnerPlan(d, { ownerId: grantee.id, now: NOW })),
      alignPlanLimits: await counted((d) => alignPlanLimits(d, NOW)),
      unpinLapsedPlans: await counted((d) => unpinLapsedPlans(d, NOW)),
      pruneVersions: await counted((d) => pruneVersions(d, env.ARTIFACTS, NOW)),
      scheduleExpiryNotices: await counted((d) => scheduleExpiryNotices(d, NOW)),
      scheduleSearchIndexing: await counted((d) => scheduleSearchIndexing(d, NOW)),
      dropLapsedSearchIndexes: await counted((d) => dropLapsedSearchIndexes(d, NOW)),
      pruneAuditEvents: await counted((d) => pruneAuditEvents(d, d.global, NOW)),
      applyTombstones: await counted((d) =>
        applyTombstones(d, [{ kind: "artifact", id: "gonegonego", deletedAt: NOW }], NOW),
      ),
      runMaintenance: await counted((d) => runMaintenance(d, env.ARTIFACTS, NOW + DAY)),
      redateDatedPlansDone: await counted((d) => redateDatedPlans(d, NOW + DAY)),
      scheduleGraceNotices: await counted((d) => scheduleGraceNotices(d, NOW + DAY)),
      maintainAuditStreams: await counted((d) => maintainAuditStreams(d, NOW)),
      rewrapAuditStreamKeys: await counted(async (d) =>
        rewrapAuditStreamKeys(d, await webhookKeys({ current: KEY })),
      ),
      rewrapAuditStreamKeysRotating: await counted(async (d) =>
        rewrapAuditStreamKeys(d, await webhookKeys({ current: KEY, previous: OLD_KEY })),
      ),
    };
    expect(costs).toEqual(DEVELOP);
  });
});

/**
 * The maximum life of artifacts (decision 0023), measured when it was added, one region: the
 * scan finds the workspace in its one regional query and runs one step; the step is one batch for
 * the maximum life after the workspace's read (no access policy to apply); archiving an artifact
 * that reached it is one batch with its audit event instead of the bare update, after one read of
 * the plan and the policy together.
 */
const MAX_LIFE = {
  // The cursor, the workspaces, the violations, the step (its read and batch), the cursor's write,
  // and the stale-cap sweep's one call (the workspace has a maximum, so it is not swept).
  enforceWorkspacePolicies: 7,
  // Clean: the step's two calls are gone.
  enforceWorkspacePoliciesClean: 5,
  // After the maximum is removed and its job lost: the scan's cursor, workspaces and cursor
  // write (three; no workspace has a policy to step), then the sweep finds the owner (one call
  // with its cursor; with one database it decides there that the owner sets no maximum, so no
  // global read) and gives back (one batch); its pass ends where it started, so no cursor write.
  enforceWorkspacePoliciesStale: 5,
  enforceWorkspacePolicy: 2,
  // The due read, the plan and policy, the archive's batch, the lifecycle event.
  archiveExpired: 4,
};

describe("D1 calls of the maximum life's scans, one region", () => {
  it("are what they were measured at", async () => {
    const admin = await user("Admin");
    const id = `ws_${crypto.randomUUID().replaceAll("-", "")}`;
    await db()
      .insert(schema.workspaces)
      .values({
        id,
        slug: `c${crypto.randomUUID().slice(0, 12)}`,
        name: "Costs",
        createdBy: admin.id,
        updatedAt: NOW,
        policy: storedPolicy({
          ...DEFAULT_POLICY,
          artifactMaxDays: 30,
          artifactMaxDaysFrom: NOW - DAY,
        }),
      });
    await grantPlan(id, "enterprise", { seats: 2 });
    await db()
      .insert(schema.workspaceMembers)
      .values({ workspaceId: id, userId: admin.id, role: "admin", updatedAt: NOW });
    const old = await publishSite(admin.id, { "index.html": "<p>old</p>" }, NOW - 60 * DAY);
    await db()
      .update(schema.artifacts)
      .set({ ownerId: id, expiresAt: NOW + 20 * DAY })
      .where(eq(schema.artifacts.id, old.artifactId));
    const costs = {
      enforceWorkspacePolicies: await counted((d) => enforceWorkspacePolicies(d, NOW)),
      enforceWorkspacePoliciesClean: await counted((d) => enforceWorkspacePolicies(d, NOW)),
      enforceWorkspacePolicy: await counted((d) => enforceWorkspacePolicy(d, id, NOW)),
      archiveExpired: await counted((d) => archiveExpired(d, NOW + DAY)),
      enforceWorkspacePoliciesStale: await (async () => {
        // A second artifact, capped and still live, then the maximum removed with its job lost.
        const kept = await publishSite(admin.id, { "index.html": "<p>kept</p>" }, NOW - 60 * DAY);
        await db()
          .update(schema.artifacts)
          .set({ ownerId: id, expiresAt: NOW + 3 * DAY, uncappedExpiresAt: NOW + 20 * DAY })
          .where(eq(schema.artifacts.id, kept.artifactId));
        await db()
          .update(schema.workspaces)
          .set({ policy: null })
          .where(eq(schema.workspaces.id, id));
        return counted((d) => enforceWorkspacePolicies(d, NOW + DAY));
      })(),
    };
    expect(costs).toEqual(MAX_LIFE);
  });
});

/**
 * The sweep of comment retention guard records (decision 0023, "The sweep"), one region. Its
 * cursor rides the scan's first batch, so a region whose prefix lists no record costs no D1 call
 * beyond the scan's one, and one R2 `list` (class A). A page with an old record adds one global
 * read for the page's workspaces, then per record one R2 `get` (class B) and, for a stale one, one
 * `delete` (free); a pass that fits in one page writes no cursor.
 */
const GUARD_SWEEP_COSTS = {
  empty: { d1: 1, lists: 1, reads: 0, deleted: 0 },
  stale: { d1: 2, lists: 1, reads: 1, deleted: 1 },
};

describe("calls of the guard record sweep, one region", () => {
  it("are what they were measured at", async () => {
    const measure = async (bucket: ReturnType<typeof memoryBucket>) => {
      const { database, count } = recording();
      const run = await enforceCommentRetention(database, bucket, NOW, "default");
      return {
        d1: count(),
        lists: bucket.lists(),
        reads: bucket.reads(),
        deleted: run.guardSweep.deleted,
      };
    };
    const empty = await measure(memoryBucket());
    const bucket = memoryBucket();
    bucket.plant(
      guardKey(`ws_${crypto.randomUUID().replaceAll("-", "")}`),
      JSON.stringify({ token: "t", days: 90, from: 1 }),
      GUARD_SWEEP.minAgeMs + 60_000,
    );
    const stale = await measure(bucket);
    expect({ empty, stale }).toEqual(GUARD_SWEEP_COSTS);
  });
});
