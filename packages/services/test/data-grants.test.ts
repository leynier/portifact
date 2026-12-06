import { env } from "cloudflare:test";
import { DATA_GRANT, TERMS_VERSION } from "@portifact/contracts";
import {
  aliasBinding,
  globalDb,
  type RegionalDb,
  regionalDb,
  regionsFromEnv,
  schema,
} from "@portifact/db";
import { journalKey } from "@portifact/domain/artifact-data";
import { eq, isNull } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  applyTombstones,
  claimVisitorId,
  dataGrantControl,
  endSignedOutDataGrants,
  exportTombstones,
  issueDataGrantCode,
  journalVisitorId,
  listDataGrants,
  nonceDigest,
  pruneDataGrants,
  redeemDataGrantCode,
  renewDataGrant,
  retireJournalEntry,
  revokeDataGrants,
} from "../src/index.ts";
import { recording } from "./recording.ts";

const ID = "k7d2qm4xab";
const NO_DATA = "p3n5wq7yzc";
const NOW = Date.UTC(2026, 10, 13, 12);
const DAY = 86_400_000;
const HOST = `${ID}.portifact.dev`;
const OWNER = "u_owner";
const READER = "u_reader";
const STRANGER = "u_stranger";
const regions = () => regionsFromEnv(env);
const db = () => regions().get("default").db;

const appSession = (userId: string) => `as_${userId}`;

async function seed() {
  for (const table of [
    "data_grant_codes",
    "data_grants",
    "artifact_data",
    "artifact_readers",
    "artifacts",
    "sessions",
    "users",
    "tombstones",
    "rate_limits",
  ]) {
    await env.DB.exec(`DELETE FROM ${table}`);
  }
  const listed = await env.ARTIFACTS.list({ prefix: "system/" });
  for (const object of listed.objects) await env.ARTIFACTS.delete(object.key);
  const at = new Date(NOW - 30 * DAY);
  await db()
    .insert(schema.users)
    .values(
      [
        { id: OWNER, name: "Owner", email: "owner@example.com" },
        { id: READER, name: "Rea Der", email: "reader@example.com" },
        { id: STRANGER, name: "Stranger", email: "stranger@example.com" },
      ].map((user) => ({
        ...user,
        emailVerified: true,
        termsVersion: TERMS_VERSION,
        createdAt: at,
        updatedAt: at,
      })),
    );
  await db()
    .insert(schema.sessions)
    .values(
      [OWNER, READER, STRANGER].map((userId) => ({
        id: appSession(userId),
        token: `token-${userId}`,
        userId,
        expiresAt: new Date(NOW + 7 * DAY),
        createdAt: at,
        updatedAt: at,
      })),
    );
  for (const id of [ID, NO_DATA]) {
    await db()
      .insert(schema.artifacts)
      .values({
        id,
        ownerId: OWNER,
        type: "site",
        name: "Board",
        state: "active",
        accessMode: "restricted",
        currentVersionId: "v1",
        expiresAt: NOW + 60 * DAY,
      });
  }
  await db().insert(schema.artifactReaders).values({ artifactId: ID, email: "reader@example.com" });
  await db().insert(schema.artifactData).values({ artifactId: ID, updatedAt: NOW });
}

const target = (userId = READER, artifactId = ID, requestedHost: string | null = null) => ({
  artifactId,
  userId,
  requestedHost,
  contentDomain: "portifact.dev",
  customDomains: false,
  now: NOW,
});

async function issue(userId = READER, nonce = "n".repeat(43), artifactId = ID) {
  return issueDataGrantCode(db(), env.ARTIFACTS, {
    ...target(userId, artifactId),
    authSessionId: appSession(userId),
    nonceHash: await nonceDigest(nonce),
  });
}

async function issued(userId = READER, nonce = "n".repeat(43)) {
  const result = await issue(userId, nonce);
  if (!result.ok) throw new Error(`issue failed: ${result.code}`);
  return result.value.code;
}

async function redeem(code: string, nonce: string | null = "n".repeat(43), now = NOW + 1000) {
  return redeemDataGrantCode(db(), {
    code,
    artifactId: ID,
    nonceHash: nonce === null ? null : await nonceDigest(nonce),
    host: HOST,
    now,
  });
}

describe("data grants", () => {
  beforeEach(() => seed());

  it("draws the control for a reader: host, owner and the name the page learns", async () => {
    const control = await dataGrantControl(db(), target());
    expect(control).toEqual({
      ok: true,
      value: {
        artifactId: ID,
        artifactName: "Board",
        host: HOST,
        owner: { kind: "user", name: "Owner" },
        displayName: "Rea Der",
        grantDays: 30,
      },
    });
  });

  it("answers a stranger, an artifact without data and a foreign host like a missing artifact", async () => {
    for (const input of [
      target(STRANGER),
      target(READER, NO_DATA),
      target(READER, ID, "evil.example"),
    ]) {
      const result = await dataGrantControl(db(), input);
      expect(result).toMatchObject({ ok: false, code: "not_found" });
    }
    expect(await issue(STRANGER)).toMatchObject({ ok: false, code: "not_found" });
    expect(await db().select().from(schema.dataGrants)).toHaveLength(0);
  });

  it("draws the control on a custom host only for the attachment the artifact is bound with", async () => {
    const custom = `docs-${crypto.randomUUID().slice(0, 8)}.example.com`;
    const bind = async (token: string | null) =>
      db()
        .update(schema.artifacts)
        .set({ customHost: custom, customHostToken: token })
        .where(eq(schema.artifacts.id, ID));
    await regions().global.insert(schema.customDomains).values({
      hostname: custom,
      ownerId: OWNER,
      artifactId: ID,
      region: "default",
      state: "active",
      token: "attachment-now",
      verifiedAt: NOW,
      checkedAt: NOW,
    });
    const onCustom = { ...target(READER, ID, custom), customDomains: true };
    await bind("attachment-now");
    expect(await dataGrantControl(db(), onCustom)).toMatchObject({
      ok: true,
      value: { host: custom },
    });
    // A binding from before the token column is the active row's, whatever its token.
    await bind(null);
    expect(await dataGrantControl(db(), onCustom)).toMatchObject({
      ok: true,
      value: { host: custom },
    });
    // A binding an earlier attachment of the same name left behind is not served.
    await bind("attachment-before");
    expect((await dataGrantControl(db(), onCustom)).ok).toBe(false);
  });

  it("redeems a code once, in the browser that began, into the reader's visitor ID", async () => {
    const code = await issued();
    const first = await redeem(code);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.value).toMatchObject({ userId: READER, name: "Rea Der", write: true });
    expect(first.value.visitorId).toMatch(/^v_[A-Za-z0-9_-]{24}$/);
    expect(first.value.expiresAt).toBe(NOW + DATA_GRANT.grantTtlSeconds * 1000);
    // A second use, whatever the nonce, gets nothing.
    expect(await redeem(code)).toMatchObject({ ok: false, code: "invalid_input" });
  });

  it("refuses a code with another browser's nonce, without one, on another host or late", async () => {
    const code = await issued();
    expect(await redeem(code, "m".repeat(43))).toMatchObject({ ok: false });
    expect(await redeem(code, null)).toMatchObject({ ok: false });
    expect(
      await redeemDataGrantCode(db(), {
        code,
        artifactId: ID,
        nonceHash: await nonceDigest("n".repeat(43)),
        host: "p3n5wq7yzc.portifact.dev",
        now: NOW + 1000,
      }),
    ).toMatchObject({ ok: false });
    expect(await redeem(code, "n".repeat(43), NOW + 61_000)).toMatchObject({ ok: false });
    // None of them spent it: the right browser, in time, still redeems.
    expect((await redeem(code)).ok).toBe(true);
  });

  it("gives every grant of a person on an artifact the same visitor ID", async () => {
    const first = await redeem(await issued());
    const second = await redeem(await issued(READER, "o".repeat(43)), "o".repeat(43));
    expect(first.ok && second.ok).toBe(true);
    if (!first.ok || !second.ok) return;
    expect(second.value.visitorId).toBe(first.value.visitorId);
    expect(second.value.grantId).not.toBe(first.value.grantId);
  });

  it("refuses a grant once the person's journal entry is retired", async () => {
    await retireJournalEntry(env.ARTIFACTS, READER, ID, NOW - 1);
    expect(await issue()).toMatchObject({ ok: false, code: "not_found" });
    expect(await db().select().from(schema.dataGrants)).toHaveLength(0);
  });

  it("keeps the first claim when two first grants race", async () => {
    const [a, b] = await Promise.all([
      claimVisitorId(env.ARTIFACTS, READER, ID, NOW),
      claimVisitorId(env.ARTIFACTS, READER, ID, NOW),
    ]);
    expect(a.ok && b.ok).toBe(true);
    if (!a.ok || !b.ok) return;
    expect(a.value).toBe(b.value);
    const stored = (await (await env.ARTIFACTS.get(journalKey(READER, ID)))?.json()) as {
      visitorId: string;
    };
    expect(stored.visitorId).toBe(a.value);
  });

  it("limits codes per person and artifact a minute", async () => {
    for (let i = 0; i < DATA_GRANT.codesPerMinute; i++) expect((await issue()).ok).toBe(true);
    expect(await issue()).toMatchObject({ ok: false, code: "rate_limited" });
  });

  it("stops renewing once the grant is revoked, the app session ends or access is lost", async () => {
    const granted = await redeem(await issued());
    if (!granted.ok) throw new Error("redeem failed");
    const renew = (now = NOW + 61_000) =>
      renewDataGrant(db(), { grantId: granted.value.grantId, artifactId: ID, now });
    expect((await renew()).ok).toBe(true);

    await db().delete(schema.artifactReaders).where(eq(schema.artifactReaders.artifactId, ID));
    expect(await renew()).toMatchObject({ ok: false });
    await db()
      .insert(schema.artifactReaders)
      .values({ artifactId: ID, email: "reader@example.com" });
    expect((await renew()).ok).toBe(true);

    await db().delete(schema.sessions).where(eq(schema.sessions.userId, READER));
    expect(await renew()).toMatchObject({ ok: false });
  });

  it("renews without write while the account has not accepted the current terms", async () => {
    const granted = await redeem(await issued());
    if (!granted.ok) throw new Error("redeem failed");
    await db().update(schema.users).set({ termsVersion: "old" }).where(eq(schema.users.id, READER));
    const renewed = await renewDataGrant(db(), {
      grantId: granted.value.grantId,
      artifactId: ID,
      now: NOW + 61_000,
    });
    expect(renewed).toMatchObject({ ok: true, value: { write: false } });
  });

  it("ends at its 30 days", async () => {
    const granted = await redeem(await issued());
    if (!granted.ok) throw new Error("redeem failed");
    const renewed = await renewDataGrant(db(), {
      grantId: granted.value.grantId,
      artifactId: ID,
      now: NOW + DATA_GRANT.grantTtlSeconds * 1000,
    });
    expect(renewed).toMatchObject({ ok: false });
  });

  it("revokes only the person's grants on the artifact, with a tombstone a restore re-applies", async () => {
    const granted = await redeem(await issued());
    if (!granted.ok) throw new Error("redeem failed");
    const markers = await exportTombstones(regions());
    expect(await revokeDataGrants(db(), { userId: STRANGER, artifactId: ID, now: NOW })).toEqual({
      revoked: 0,
    });
    expect(
      await revokeDataGrants(db(), { userId: READER, artifactId: ID, now: NOW + 2000 }),
    ).toEqual({ revoked: 1 });
    const renew = () =>
      renewDataGrant(db(), { grantId: granted.value.grantId, artifactId: ID, now: NOW + 3000 });
    expect(await renew()).toMatchObject({ ok: false });

    // A restore to before the revocation brings the open grant back; the exported marker ends it.
    const after = await exportTombstones(regions());
    expect(after.filter((marker) => marker.kind === "data_grant")).toEqual([
      { kind: "data_grant", id: granted.value.grantId, deletedAt: NOW + 2000 },
    ]);
    await db()
      .update(schema.dataGrants)
      .set({ revokedAt: null })
      .where(eq(schema.dataGrants.id, granted.value.grantId));
    await env.DB.exec("DELETE FROM tombstones");
    expect(markers.filter((marker) => marker.kind === "data_grant")).toHaveLength(0);
    const applied = await applyTombstones(regions(), after, NOW + 4000);
    expect(applied.dataGrants).toBe(1);
    expect(await renew()).toMatchObject({ ok: false });
  });

  it("lists the artifacts a person shared data with, and only theirs", async () => {
    await redeem(await issued());
    // A code that never redeemed is not a grant.
    await issued(READER, "o".repeat(43));
    const { items, next } = await listDataGrants(db(), env.ARTIFACTS, {
      userId: READER,
      contentDomain: "portifact.dev",
      now: NOW + 2000,
    });
    expect(next).toBeNull();
    expect(items).toEqual([
      {
        artifactId: ID,
        artifactName: "Board",
        host: HOST,
        openGrants: 1,
        firstGrantedAt: new Date(NOW).toISOString(),
        lastGrantedAt: new Date(NOW).toISOString(),
        expiresAt: new Date(NOW + DATA_GRANT.grantTtlSeconds * 1000).toISOString(),
        erasure: null,
      },
    ]);
    expect(
      await listDataGrants(db(), env.ARTIFACTS, {
        userId: STRANGER,
        contentDomain: "portifact.dev",
        now: NOW,
      }),
    ).toEqual({ items: [], next: null });
  });

  it("keeps listing what the person saved after their ended grants are pruned, never once retired", async () => {
    await redeem(await issued());
    await revokeDataGrants(db(), { userId: READER, artifactId: ID, now: NOW + 2000 });
    await pruneDataGrants(db(), NOW + 2000 + DATA_GRANT.endedKeepMs);
    expect(
      await db().select().from(schema.dataGrants).where(eq(schema.dataGrants.userId, READER)),
    ).toEqual([]);
    const later = NOW + 2000 + DATA_GRANT.endedKeepMs + 1000;
    const listed = await listDataGrants(db(), env.ARTIFACTS, {
      userId: READER,
      contentDomain: "portifact.dev",
      now: later,
    });
    expect(listed).toEqual({
      items: [
        {
          artifactId: ID,
          artifactName: "Board",
          host: HOST,
          openGrants: 0,
          firstGrantedAt: new Date(NOW).toISOString(),
          lastGrantedAt: new Date(NOW).toISOString(),
          expiresAt: null,
          erasure: null,
        },
      ],
      next: null,
    });
    // The person's erasure there shows with the artifact.
    await db()
      .insert(schema.dataOwnErasures)
      .values({
        artifactId: ID,
        visitorId: (await journalVisitorId(env.ARTIFACTS, READER, ID)) as string,
        state: "running",
        writeId: "w".repeat(32),
        requestKey: "k".repeat(32),
        documents: 7,
        edits: 1,
        requestedAt: later,
      });
    const withErasure = await listDataGrants(db(), env.ARTIFACTS, {
      userId: READER,
      contentDomain: "portifact.dev",
      now: later,
    });
    expect(withErasure.items[0]?.erasure).toEqual({
      state: "running",
      documents: 7,
      edits: 1,
      requestedAt: new Date(later).toISOString(),
      finishedAt: null,
    });
    // A journal entry the account deletion retired lists nothing.
    await retireJournalEntry(env.ARTIFACTS, READER, ID, later);
    expect(
      await listDataGrants(db(), env.ARTIFACTS, {
        userId: READER,
        contentDomain: "portifact.dev",
        now: later,
      }),
    ).toEqual({ items: [], next: null });
  });

  it("prunes spent codes, unredeemed grants and grants 30 days after they ended", async () => {
    const granted = await redeem(await issued());
    if (!granted.ok) throw new Error("redeem failed");
    await issued(READER, "o".repeat(43));
    await revokeDataGrants(db(), { userId: READER, artifactId: ID, now: NOW + 2000 });
    expect((await pruneDataGrants(db(), NOW + 3 * 60_000)).processed).toBe(3);
    expect(await db().select().from(schema.dataGrants)).toHaveLength(1);
    await pruneDataGrants(db(), NOW + 2000 + DATA_GRANT.endedKeepMs);
    expect(await db().select().from(schema.dataGrants)).toHaveLength(0);
  });
});

/** Inserts `count` redeemed, open grants of the reader on the artifact, newest first. */
async function manyGrants(count: number) {
  await env.DB.prepare(
    `with recursive n(x) as (values(1) union all select x + 1 from n where x < ?)
     insert into data_grants
       (id, artifact_id, user_id, visitor_id, auth_session_id, host, expires_at, redeemed_at, created_at)
     select 'dg_' || printf('%022d', x), ?, ?, 'v_123456789012345678901234', ?, ?, ? - x * 60000, ?,
       ? - x * 60000 from n`,
  )
    .bind(count, ID, READER, appSession(READER), HOST, NOW + 30 * DAY, NOW, NOW)
    .run();
}

describe("review of #271: revocation capacity", () => {
  beforeEach(() => seed());

  it("revokes 34 open grants, more than one statement may bind", async () => {
    await manyGrants(34);
    expect(
      await revokeDataGrants(db(), { userId: READER, artifactId: ID, now: NOW + 1000 }),
    ).toEqual({
      revoked: 34,
    });
    const markers = await db().global.select().from(schema.tombstones);
    expect(markers.filter((marker) => marker.kind === "data_grant")).toHaveLength(34);
    expect(
      await revokeDataGrants(db(), { userId: READER, artifactId: ID, now: NOW + 2000 }),
    ).toEqual({
      revoked: 0,
    });
  });

  it("revokes 250 open grants in one call", async () => {
    await manyGrants(250);
    expect(
      await revokeDataGrants(db(), { userId: READER, artifactId: ID, now: NOW + 1000 }),
    ).toEqual({
      revoked: 250,
    });
  });
});

describe("review of #271: grant prune read bound", () => {
  beforeEach(() => seed());

  it("does not scan fresh grants to prune nothing", async () => {
    await manyGrants(2000);
    let reads = 0;
    const measured = aliasBinding(
      new Proxy(env.DB, {
        get(target, key) {
          if (key === "batch") {
            return async (statements: D1PreparedStatement[]) => {
              const result = await target.batch(statements);
              reads += result.reduce((n, row) => n + row.meta.rows_read, 0);
              return result;
            };
          }
          const value = Reflect.get(target, key, target);
          return typeof value === "function" ? value.bind(target) : value;
        },
      }),
      env.DB,
    );
    const database = regionalDb(measured, globalDb(measured));
    expect(await pruneDataGrants(database, NOW + 1000, 20)).toEqual({ processed: 0 });
    expect(reads).toBeLessThanOrEqual(40);
  });
});

describe("review of #271: shared-data completeness", () => {
  beforeEach(() => seed());

  it("keeps the oldest of 201 artifacts reachable through the pages", async () => {
    const alphabet = "abcdefghijklmnopqrstuvwxyz234567";
    for (let n = 0; n < 201; n++) {
      const id = `aaaaaaa${alphabet[(n >> 10) & 31]}${alphabet[(n >> 5) & 31]}${alphabet[n & 31]}`;
      await db()
        .insert(schema.artifacts)
        .values({
          id,
          ownerId: `owner-${n}`,
          type: "site",
          name: `Board ${n}`,
          state: "active",
          accessMode: "public",
          currentVersionId: "v1",
          expiresAt: NOW + 60 * DAY,
        });
      await db()
        .insert(schema.dataGrants)
        .values({
          id: `dg_${String(n).padStart(22, "0")}`,
          artifactId: id,
          userId: READER,
          visitorId: "v_123456789012345678901234",
          authSessionId: appSession(READER),
          host: `${id}.portifact.dev`,
          expiresAt: NOW + 30 * DAY,
          redeemedAt: NOW,
          createdAt: NOW + n,
        });
      await env.ARTIFACTS.put(
        journalKey(READER, id),
        JSON.stringify({ visitorId: "v_123456789012345678901234", firstGrantAt: NOW + n }),
      );
    }
    const seen: string[] = [];
    let after: string | null = null;
    for (let page = 0; page < 10; page++) {
      const result = await listDataGrants(db(), env.ARTIFACTS, {
        userId: READER,
        contentDomain: "portifact.dev",
        now: NOW + 1000,
        after,
      });
      seen.push(...result.items.map((row) => row.artifactId));
      after = result.next;
      if (after === null) break;
    }
    expect(seen).toContain("aaaaaaaaaa");
    expect(new Set(seen).size).toBe(201);
  });
});

describe("review of #271: refusal read shape", () => {
  beforeEach(() => seed());

  it("uses the same reads for every unavailable target, for the control and for issuing", async () => {
    const inputs = [
      target(STRANGER, "aaaaaaaaaa"),
      target(STRANGER),
      target(OWNER, NO_DATA),
      target(READER, ID, "evil.example"),
    ];
    const controls: number[] = [];
    const issues: number[] = [];
    for (const input of inputs) {
      const observed = recording();
      expect(await dataGrantControl(observed.database, input)).toMatchObject({
        ok: false,
        code: "not_found",
      });
      controls.push(observed.count());
      const issuing = recording();
      expect(
        await issueDataGrantCode(issuing.database, env.ARTIFACTS, {
          ...input,
          authSessionId: appSession(input.userId),
          nonceHash: await nonceDigest("n".repeat(43)),
        }),
      ).toMatchObject({ ok: false, code: "not_found" });
      issues.push(issuing.count());
    }
    expect(controls).toEqual(controls.map(() => controls[0]));
    expect(issues).toEqual(issues.map(() => issues[0]));
  });
});

describe("review of #271: renewal guards", () => {
  beforeEach(() => seed());

  it("refuses an expired grant even while the app session remains live", async () => {
    const granted = await redeem(await issued());
    if (!granted.ok) throw new Error(granted.code);
    await db()
      .global.update(schema.sessions)
      .set({ expiresAt: new Date(NOW + 90 * DAY) })
      .where(eq(schema.sessions.id, appSession(READER)));
    expect(
      await renewDataGrant(db(), {
        grantId: granted.value.grantId,
        artifactId: ID,
        now: NOW + 30 * DAY,
      }),
    ).toMatchObject({ ok: false });
  });

  it("does not renew an unredeemed grant", async () => {
    await issued();
    const [grant] = await db().select().from(schema.dataGrants);
    expect(
      await renewDataGrant(db(), { grantId: grant?.id ?? "", artifactId: ID, now: NOW + 1000 }),
    ).toMatchObject({ ok: false });
  });
});

describe("grants ended by signing out", () => {
  beforeEach(seed);

  const grantRow = async (database: RegionalDb, grantId: string) => {
    const [row] = await database
      .select({ revokedAt: schema.dataGrants.revokedAt })
      .from(schema.dataGrants)
      .where(eq(schema.dataGrants.id, grantId));
    return row;
  };

  it("start their 30 days at the scan that finds the app session gone, with a tombstone", async () => {
    const granted = await redeem(await issued());
    if (!granted.ok) throw new Error("redeem failed");
    // While the session lives, nothing ends.
    expect(await endSignedOutDataGrants(db(), NOW + 2000)).toEqual({ ended: 0 });
    expect((await grantRow(db(), granted.value.grantId))?.revokedAt).toBeNull();

    await db()
      .delete(schema.sessions)
      .where(eq(schema.sessions.id, appSession(READER)));
    const signedOut = NOW + 5000;
    expect(await endSignedOutDataGrants(db(), signedOut)).toEqual({ ended: 1 });
    expect((await grantRow(db(), granted.value.grantId))?.revokedAt).toBe(signedOut);
    const markers = await db()
      .select()
      .from(schema.tombstones)
      .where(eq(schema.tombstones.id, granted.value.grantId));
    expect(markers).toMatchObject([{ kind: "data_grant", deletedAt: signedOut }]);
    // Once ended, a later scan leaves it as it was.
    expect(await endSignedOutDataGrants(db(), signedOut + 60_000)).toEqual({ ended: 0 });
    expect((await grantRow(db(), granted.value.grantId))?.revokedAt).toBe(signedOut);

    // Pruned 30 days after the sign-out, well before 30 days after its own expiry.
    await pruneDataGrants(db(), signedOut + DATA_GRANT.endedKeepMs - 1);
    expect(await db().select().from(schema.dataGrants)).toHaveLength(1);
    await pruneDataGrants(db(), signedOut + DATA_GRANT.endedKeepMs);
    expect(await db().select().from(schema.dataGrants)).toHaveLength(0);
  });

  it("leaves grants of a live session and revoked ones alone", async () => {
    const live = await redeem(await issued(OWNER));
    if (!live.ok) throw new Error("redeem failed");
    const revoked = await redeem(await issued(READER, "r".repeat(43)), "r".repeat(43));
    if (!revoked.ok) throw new Error("redeem failed");
    await revokeDataGrants(db(), { userId: READER, artifactId: ID, now: NOW + 2000 });
    await db()
      .delete(schema.sessions)
      .where(eq(schema.sessions.id, appSession(READER)));
    expect(await endSignedOutDataGrants(db(), NOW + 3000)).toEqual({ ended: 0 });
    expect((await grantRow(db(), revoked.value.grantId))?.revokedAt).toBe(NOW + 2000);
    expect((await grantRow(db(), live.value.grantId))?.revokedAt).toBeNull();
  });

  for (const name of ["default", "eu"] as const) {
    it(`${name}: never ends a grant whose session row exists, even expired, since a refresh can extend it`, async () => {
      const database = regions().get(name).db;
      if (name === "eu") {
        await env.DB_EU.exec("DELETE FROM data_grants");
        await env.DB_EU.exec("DELETE FROM maintenance_cursors");
        await database
          .insert(schema.artifacts)
          .values({ id: ID, ownerId: OWNER, type: "site", name: "Board", state: "active" })
          .onConflictDoNothing();
      } else {
        await env.DB.exec("DELETE FROM maintenance_cursors");
      }
      const grantId = `dg_${name}0000000000000000009`.slice(0, 25);
      await database.insert(schema.dataGrants).values({
        id: grantId,
        artifactId: ID,
        userId: READER,
        visitorId: "v_123456789012345678901234",
        authSessionId: appSession(READER),
        host: HOST,
        expiresAt: NOW + 10 * DAY,
        redeemedAt: NOW - DAY,
        createdAt: NOW - DAY,
      });
      // The session has expired but its row is there: a refresh may still extend it.
      await db()
        .update(schema.sessions)
        .set({ expiresAt: new Date(NOW) })
        .where(eq(schema.sessions.id, appSession(READER)));
      expect(await endSignedOutDataGrants(database, NOW + 1000)).toEqual({ ended: 0 });
      await db()
        .update(schema.sessions)
        .set({ expiresAt: new Date(NOW + 7 * DAY) })
        .where(eq(schema.sessions.id, appSession(READER)));
      expect((await grantRow(database, grantId))?.revokedAt).toBeNull();
      const markers = await db()
        .select()
        .from(schema.tombstones)
        .where(eq(schema.tombstones.id, grantId));
      expect(markers).toEqual([]);
      // Once the expired-record cleanup deleted the row, the grant ends.
      await db()
        .delete(schema.sessions)
        .where(eq(schema.sessions.id, appSession(READER)));
      expect(await endSignedOutDataGrants(database, NOW + 2000)).toEqual({ ended: 1 });
      expect((await grantRow(database, grantId))?.revokedAt).toBe(NOW + 2000);
      if (name === "eu") {
        await env.DB_EU.exec("DELETE FROM data_grants");
        await env.DB_EU.exec("DELETE FROM artifacts");
      }
    });
  }

  it("walks the grants in capped pages and resumes where it stopped", async () => {
    await manyGrants(70);
    await db()
      .delete(schema.sessions)
      .where(eq(schema.sessions.id, appSession(READER)));
    const caps = { pageSize: 30, maxPages: 1 };
    expect(await endSignedOutDataGrants(db(), NOW + 1000, caps)).toEqual({ ended: 30 });
    expect(await endSignedOutDataGrants(db(), NOW + 1000, caps)).toEqual({ ended: 30 });
    expect(await endSignedOutDataGrants(db(), NOW + 1000, caps)).toEqual({ ended: 10 });
    const open = await db()
      .select({ id: schema.dataGrants.id })
      .from(schema.dataGrants)
      .where(isNull(schema.dataGrants.revokedAt));
    expect(open).toHaveLength(0);
    // The pass ended: the next one starts from the beginning and finds nothing left.
    expect(await endSignedOutDataGrants(db(), NOW + 1000, caps)).toEqual({ ended: 0 });
  });

  it("works with a region whose database is not the global one", async () => {
    const eu = regions().get("eu").db;
    await env.DB_EU.exec("DELETE FROM data_grants");
    await env.DB_EU.exec("DELETE FROM maintenance_cursors");
    await eu.insert(schema.artifacts).values({
      id: ID,
      ownerId: OWNER,
      type: "site",
      name: "Board",
      state: "active",
      accessMode: "restricted",
      currentVersionId: "v1",
      expiresAt: NOW + 60 * DAY,
    });
    const row = (id: string, session: string) => ({
      id,
      artifactId: ID,
      userId: READER,
      visitorId: "v_123456789012345678901234",
      authSessionId: session,
      host: HOST,
      expiresAt: NOW + 30 * DAY,
      redeemedAt: NOW,
      createdAt: NOW,
    });
    await eu
      .insert(schema.dataGrants)
      .values([
        row("dg_eu00000000000000000001", appSession(OWNER)),
        row("dg_eu00000000000000000002", "as_gone"),
      ]);
    expect(await endSignedOutDataGrants(eu, NOW + 1000)).toEqual({ ended: 1 });
    expect((await grantRow(eu, "dg_eu00000000000000000002"))?.revokedAt).toBe(NOW + 1000);
    expect((await grantRow(eu, "dg_eu00000000000000000001"))?.revokedAt).toBeNull();
    const markers = await db()
      .select()
      .from(schema.tombstones)
      .where(eq(schema.tombstones.id, "dg_eu00000000000000000002"));
    expect(markers).toHaveLength(1);
    await env.DB_EU.exec("DELETE FROM data_grants");
    await env.DB_EU.exec("DELETE FROM artifacts");
  });
});

describe("review of #303: the listing reads only the person's own erasures", () => {
  beforeEach(() => seed());

  it("reads the person's erasure row by its key, whatever other visitors' rows there are", async () => {
    await redeem(await issued());
    const visitorId = (await journalVisitorId(env.ARTIFACTS, READER, ID)) as string;
    // 400 other visitors' erasures on the same artifact, and the person's own.
    await env.DB.prepare(
      `with recursive n(x) as (values(1) union all select x + 1 from n where x < 400)
       insert into data_own_erasures
         (artifact_id, visitor_id, state, write_id, request_key, documents, edits, requested_at)
       select ?, 'v_other' || printf('%020d', x), 'running', 'w', 'k', 0, 0, ? from n`,
    )
      .bind(ID, NOW)
      .run();
    await db()
      .insert(schema.dataOwnErasures)
      .values({
        artifactId: ID,
        visitorId,
        state: "running",
        writeId: "w".repeat(32),
        requestKey: "k".repeat(32),
        documents: 3,
        edits: 0,
        requestedAt: NOW,
      });
    let reads = 0;
    const measured = aliasBinding(
      new Proxy(env.DB, {
        get(target, key) {
          if (key === "batch") {
            return async (statements: D1PreparedStatement[]) => {
              const result = await target.batch(statements);
              reads += result.reduce((n, row) => n + row.meta.rows_read, 0);
              return result;
            };
          }
          const value = Reflect.get(target, key, target);
          return typeof value === "function" ? value.bind(target) : value;
        },
      }),
      env.DB,
    );
    const listed = await listDataGrants(regionalDb(measured, globalDb(measured)), env.ARTIFACTS, {
      userId: READER,
      contentDomain: "portifact.dev",
      now: NOW + 1000,
    });
    expect(listed.items[0]?.erasure).toMatchObject({ state: "running", documents: 3 });
    expect(reads).toBeLessThan(40);
  });
});
