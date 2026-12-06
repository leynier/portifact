// Races between detaching, proving and binding a custom domain (decision 0006, "A detach that
// races an activation" and "Attachment tokens"): no condition spans the global and regional
// databases (decision 0005), so whichever write lands last must leave no binding behind, and a
// stale actor may only ever touch its own attachment. Each interleaving runs with one database
// (the default region) and with a separate regional database (`eu`).
import { env } from "cloudflare:test";
import { txtRecordName, txtRecordValue } from "@portifact/contracts";
import { findDeliveryArtifact, regionalDb, schema } from "@portifact/db";
import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import type { DomainDeps } from "../src/cloudflare-hostnames.ts";
import {
  addCustomDomain,
  checkCustomDomains,
  clearStrayBindings,
  type DomainDbs,
  detachDomain,
  domainDbs,
  provision,
  reconcileCustomDomains,
  releaseArtifactDomains,
  releaseMovedArtifactDomains,
  releaseOwnerDomains,
  removeCustomDomain,
  runDeleteHostname,
  verifyCustomDomain,
} from "../src/custom-domains.ts";
import { reinstateArtifact, suspendArtifact } from "../src/moderation.ts";
import { runJob } from "../src/outbox.ts";
import { FakeDomains } from "../src/testing/fake-domains.ts";
import { advanceWorkspaceDeletion, deleteWorkspace } from "../src/workspaces.ts";
import { publishIn, regions, team } from "./comment-retention-fixtures.ts";
import { DAY, MINUTE, NOW, value } from "./fixtures.ts";
import {
  raceBeforeStatementIn,
  raceGlobalBeforeBatchWith,
  raceGlobalBeforeFirstWrite,
  raceGlobalBeforeStatement,
} from "./race.ts";

type RegionName = "default" | "eu";

const CONTENT = "portifact.dev";
// The binding's regional write (before and after the token column), not a clear (`= null`).
const BIND = /^update "artifacts" set "custom_host" = \?.* where .*"state"/;
const binding = (region: RegionName) => (region === "eu" ? env.DB_EU : env.DB);
const host = () => `docs-${crypto.randomUUID().slice(0, 8)}.example.com`;

/** A proven domain still `provisioning`, whose Cloudflare hostname is now active. */
async function provisioning(region: RegionName, fake = new FakeDomains(), hostname = host()) {
  const t = await team(region);
  const { artifactId } = await publishIn(t.admin.id, t.id, region);
  const claim = value(
    await addCustomDomain(regions(), fake, {
      userId: t.admin.id,
      artifactId,
      hostname,
      contentDomain: CONTENT,
      now: NOW,
    }),
  );
  fake.publishTxt(txtRecordName(hostname), txtRecordValue(claim.token));
  const proven = value(
    await verifyCustomDomain(regions(), fake, { userId: t.admin.id, hostname, now: NOW }),
  );
  expect(proven.state).toBe("provisioning");
  fake.activate(hostname);
  return { t, artifactId, fake, hostname };
}

async function domainRow(hostname: string) {
  const [row] = await regions()
    .global.select()
    .from(schema.customDomains)
    .where(eq(schema.customDomains.hostname, hostname));
  return row;
}

async function customHost(region: RegionName, artifactId: string) {
  return (await binding_(region, artifactId)).customHost;
}

async function binding_(region: RegionName, artifactId: string) {
  const [row] = await regions()
    .get(region)
    .db.select({
      customHost: schema.artifacts.customHost,
      token: schema.artifacts.customHostToken,
    })
    .from(schema.artifacts)
    .where(eq(schema.artifacts.id, artifactId));
  return { customHost: row?.customHost ?? null, token: row?.token ?? null };
}

/** Adds and proves `hostname` for an artifact of `t`, as its admin, at `now`. */
async function attach(
  t: { admin: { id: string } },
  artifactId: string,
  fake: FakeDomains,
  hostname: string,
  now: number,
) {
  const claim = value(
    await addCustomDomain(regions(), fake, {
      userId: t.admin.id,
      artifactId,
      hostname,
      contentDomain: CONTENT,
      now,
    }),
  );
  fake.publishTxt(txtRecordName(hostname), txtRecordValue(claim.token));
  return verifyCustomDomain(regions(), fake, { userId: t.admin.id, hostname, now });
}

/** Removes a domain and runs its deletion job to the end: the name is free again. */
async function removeAndDelete(
  t: { admin: { id: string } },
  fake: FakeDomains,
  hostname: string,
  now: number,
) {
  value(await removeCustomDomain(regions(), { userId: t.admin.id, hostname, now }));
  expect(await runDeleteHostname(domainDbs(regions()), fake, hostname)).toBe("done");
  expect(await domainRow(hostname)).toBeUndefined();
}

async function jobs(hostname: string) {
  return regions()
    .global.select()
    .from(schema.outbox)
    .where(
      and(eq(schema.outbox.topic, "delete_custom_hostname"), eq(schema.outbox.subject, hostname)),
    );
}

/** The scheduled check's handles, with `global` and the region's database replaced. */
function withHandles(
  region: RegionName,
  handles: { global?: DomainDbs["global"]; regional?: ReturnType<DomainDbs["regional"]> },
): DomainDbs {
  const real = domainDbs(regions());
  return {
    global: handles.global ?? real.global,
    regional: (name) =>
      name === region && handles.regional ? handles.regional : real.regional(name),
    regions: real.regions,
  };
}

async function expectDetached(region: RegionName, artifactId: string, hostname: string) {
  expect(await domainRow(hostname)).toMatchObject({ state: "detaching", detachReason: "removed" });
  expect(await customHost(region, artifactId)).toBeNull();
  expect(await jobs(hostname)).toHaveLength(1);
}

describe.each<RegionName>(["default", "eu"])("a detach racing an activation (%s)", (region) => {
  it("takes back a binding made after it read the row as provisioning", async () => {
    const { t, artifactId, fake, hostname } = await provisioning(region);
    // The detach reads the row while it is provisioning and clears the column; the activation
    // then turns the row active and binds the artifact before the detach's global batch.
    const raced = withHandles(region, {
      global: raceGlobalBeforeFirstWrite(async () => {
        const active = value(
          await verifyCustomDomain(regions(), fake, { userId: t.admin.id, hostname, now: NOW }),
        );
        expect(active.state).toBe("active");
        expect(await customHost(region, artifactId)).toBe(hostname);
      }),
    });
    expect(await detachDomain(raced, hostname, "removed", NOW + MINUTE)).toBe(true);
    await expectDetached(region, artifactId, hostname);
  });

  it("an activation takes back its binding when the detach committed before it", async () => {
    const { artifactId, fake, hostname } = await provisioning(region);
    // The activation turns the row active; the whole detach runs before its binding lands.
    const raced = withHandles(region, {
      regional: raceBeforeStatementIn(binding(region), BIND, async () => {
        expect(await detachDomain(domainDbs(regions()), hostname, "removed", NOW + MINUTE)).toBe(
          true,
        );
      }),
    });
    const row = await domainRow(hostname);
    expect((await provision(raced, fake, row as NonNullable<typeof row>, NOW + MINUTE)).state).toBe(
      "detaching",
    );
    await expectDetached(region, artifactId, hostname);
  });

  it("the daily check's rebinding never outlives a racing detach", async () => {
    const { t, artifactId, fake, hostname } = await provisioning(region);
    value(await verifyCustomDomain(regions(), fake, { userId: t.admin.id, hostname, now: NOW }));
    // A Worker stopped inside `activate`: the row is active, the artifact never took the host.
    await regions()
      .get(region)
      .db.update(schema.artifacts)
      .set({ customHost: null })
      .where(eq(schema.artifacts.id, artifactId));
    // The detach reads the active row and clears; the daily check rebinds before its batch.
    const raced = withHandles(region, {
      global: raceGlobalBeforeFirstWrite(async () => {
        await checkCustomDomains(domainDbs(regions()), fake, NOW + 2 * DAY);
        expect(await customHost(region, artifactId)).toBe(hostname);
      }),
    });
    expect(await detachDomain(raced, hostname, "removed", NOW + 2 * DAY)).toBe(true);
    await expectDetached(region, artifactId, hostname);
  });

  it("the daily check takes back a rebinding when the detach committed before it", async () => {
    const { t, artifactId, fake, hostname } = await provisioning(region);
    value(await verifyCustomDomain(regions(), fake, { userId: t.admin.id, hostname, now: NOW }));
    await regions()
      .get(region)
      .db.update(schema.artifacts)
      .set({ customHost: null })
      .where(eq(schema.artifacts.id, artifactId));
    const raced = withHandles(region, {
      regional: raceBeforeStatementIn(binding(region), BIND, async () => {
        expect(await detachDomain(domainDbs(regions()), hostname, "removed", NOW + 2 * DAY)).toBe(
          true,
        );
      }),
    });
    await checkCustomDomains(raced, fake, NOW + 2 * DAY);
    await expectDetached(region, artifactId, hostname);
  });
});

const STOPPED = "the Worker stopped here";
const stop = async () => {
  throw new Error(STOPPED);
};

describe.each<RegionName>(["default", "eu"])("attachment tokens (%s)", (region) => {
  it("takes back a binding that outlived its detach and deletion job when the Worker stopped", async () => {
    const { t, artifactId, fake, hostname } = await provisioning(region);
    // The activation turns the row active; the detach and its deletion job run in full before
    // its binding lands, and the Worker stops before the read that would take it back.
    const raced = withHandles(region, {
      regional: raceBeforeStatementIn(binding(region), BIND, async () => {
        expect(await detachDomain(domainDbs(regions()), hostname, "removed", NOW + MINUTE)).toBe(
          true,
        );
        expect(await runDeleteHostname(domainDbs(regions()), fake, hostname)).toBe("done");
      }),
      global: raceGlobalBeforeStatement(/^select .* from "custom_domains"/, stop),
    });
    const row = await domainRow(hostname);
    await expect(
      provision(raced, fake, row as NonNullable<typeof row>, NOW + MINUTE),
    ).rejects.toThrow();
    expect(await domainRow(hostname)).toBeUndefined();
    expect(await customHost(region, artifactId)).toBe(hostname);
    // Where the global table is in reach, the lookup already refuses to serve it.
    if (region === "default") {
      const both = regions().get("default").db;
      expect(
        await findDeliveryArtifact(both, artifactId, 0, hostname, { withPlan: true }),
      ).toBeNull();
    }
    // Another artifact of the same database can still take the name: the stale binding is
    // released instead of the new attachment being refused.
    const other = await publishIn(t.admin.id, t.id, region);
    const created = value(await attach(t, other.artifactId, fake, hostname, NOW + 2 * MINUTE));
    expect(created.state).toBe("provisioning");
    fake.activate(hostname);
    const active = value(
      await verifyCustomDomain(regions(), fake, {
        userId: t.admin.id,
        hostname,
        now: NOW + 3 * MINUTE,
      }),
    );
    expect(active.state).toBe("active");
    expect(await customHost(region, other.artifactId)).toBe(hostname);
    expect(await customHost(region, artifactId)).toBeNull();
  });

  it("the scheduled check takes back a binding whose attachment is gone", async () => {
    const { artifactId, fake, hostname } = await provisioning(region);
    const raced = withHandles(region, {
      regional: raceBeforeStatementIn(binding(region), BIND, async () => {
        await detachDomain(domainDbs(regions()), hostname, "removed", NOW + MINUTE);
        await runDeleteHostname(domainDbs(regions()), fake, hostname);
      }),
      global: raceGlobalBeforeStatement(/^select .* from "custom_domains"/, stop),
    });
    const row = await domainRow(hostname);
    await expect(
      provision(raced, fake, row as NonNullable<typeof row>, NOW + MINUTE),
    ).rejects.toThrow();
    expect(await customHost(region, artifactId)).toBe(hostname);
    let cleared = 0;
    for (let run = 0; run < 50 && (await customHost(region, artifactId)) !== null; run += 1) {
      cleared += (await checkCustomDomains(domainDbs(regions()), null, NOW + 2 * MINUTE))
        .strayBindings;
    }
    expect(cleared).toBeGreaterThanOrEqual(1);
    expect(await customHost(region, artifactId)).toBeNull();
  });

  it("gives a binding from before the token column its row's token, and keeps it", async () => {
    const { t, artifactId, fake, hostname } = await provisioning(region);
    value(await verifyCustomDomain(regions(), fake, { userId: t.admin.id, hostname, now: NOW }));
    const row = await domainRow(hostname);
    await regions()
      .get(region)
      .db.update(schema.artifacts)
      .set({ customHostToken: null })
      .where(eq(schema.artifacts.id, artifactId));
    for (let run = 0; run < 50 && (await binding_(region, artifactId)).token === null; run += 1) {
      await checkCustomDomains(domainDbs(regions()), null, NOW + MINUTE);
    }
    expect(await binding_(region, artifactId)).toEqual({ customHost: hostname, token: row?.token });
  });

  it("a delayed detach clear never takes a fresh attachment of the same name and artifact", async () => {
    const { t, artifactId, fake, hostname } = await provisioning(region);
    value(await verifyCustomDomain(regions(), fake, { userId: t.admin.id, hostname, now: NOW }));
    // The detach clears, commits its batch, then stalls before its second clear while the job
    // runs and the owner proves the same name on the same artifact again, with a fresh token.
    let calls = 0;
    const real = domainDbs(regions());
    const stalled = raceBeforeStatementIn(binding(region), /^update "artifacts"/, async () => {
      expect(await runDeleteHostname(domainDbs(regions()), fake, hostname)).toBe("done");
      value(await attach(t, artifactId, fake, hostname, NOW + 2 * MINUTE));
      fake.activate(hostname);
      const again = value(
        await verifyCustomDomain(regions(), fake, {
          userId: t.admin.id,
          hostname,
          now: NOW + 3 * MINUTE,
        }),
      );
      expect(again.state).toBe("active");
    });
    const raced: DomainDbs = {
      ...real,
      regional: (name) => (name === region && calls++ === 1 ? stalled : real.regional(name)),
    };
    expect(await detachDomain(raced, hostname, "removed", NOW + MINUTE)).toBe(true);
    const fresh = await domainRow(hostname);
    expect(fresh?.state).toBe("active");
    expect(await binding_(region, artifactId)).toEqual({
      customHost: hostname,
      token: fresh?.token,
    });
  });

  it("a delayed old binding never takes a fresh attachment of the same name and artifact", async () => {
    const { t, artifactId, fake, hostname } = await provisioning(region);
    const raced = withHandles(region, {
      regional: raceBeforeStatementIn(binding(region), BIND, async () => {
        expect(await detachDomain(domainDbs(regions()), hostname, "removed", NOW + MINUTE)).toBe(
          true,
        );
        expect(await runDeleteHostname(domainDbs(regions()), fake, hostname)).toBe("done");
        value(await attach(t, artifactId, fake, hostname, NOW + 2 * MINUTE));
        fake.activate(hostname);
        value(
          await verifyCustomDomain(regions(), fake, {
            userId: t.admin.id,
            hostname,
            now: NOW + 3 * MINUTE,
          }),
        );
      }),
    });
    const old = await domainRow(hostname);
    await provision(raced, fake, old as NonNullable<typeof old>, NOW + MINUTE);
    const fresh = await domainRow(hostname);
    expect(fresh?.state).toBe("active");
    expect(fresh?.token).not.toBe(old?.token);
    expect(await binding_(region, artifactId)).toEqual({
      customHost: hostname,
      token: fresh?.token,
    });
  });

  it("a stale provisioning check never detaches the attachment that replaced it", async () => {
    const { t, artifactId, fake, hostname } = await provisioning(region);
    const old = await domainRow(hostname);
    // The check waits on Cloudflare; meanwhile the domain is removed, deleted and proven again.
    const waiting: DomainDeps = {
      txt: fake.txt,
      apex: fake.apex,
      pointing: fake.pointing,
      hostnames: {
        ...fake.hostnames,
        status: async (id) => {
          await removeAndDelete(t, fake, hostname, NOW + MINUTE);
          value(await attach(t, artifactId, fake, hostname, NOW + 2 * MINUTE));
          return fake.hostnames.status(id);
        },
      },
    };
    await provision(domainDbs(regions()), waiting, old as NonNullable<typeof old>, NOW + MINUTE);
    const fresh = await domainRow(hostname);
    expect(fresh?.token).not.toBe(old?.token);
    expect(fresh?.state).toBe("provisioning");
  });

  it("a detach that started before a deletion and a fresh proof never detaches the new one", async () => {
    const { t, artifactId, fake, hostname } = await provisioning(region);
    value(await verifyCustomDomain(regions(), fake, { userId: t.admin.id, hostname, now: NOW }));
    const raced = withHandles(region, {
      global: raceGlobalBeforeFirstWrite(async () => {
        await removeAndDelete(t, fake, hostname, NOW + MINUTE);
        value(await attach(t, artifactId, fake, hostname, NOW + 2 * MINUTE));
        fake.activate(hostname);
        value(
          await verifyCustomDomain(regions(), fake, {
            userId: t.admin.id,
            hostname,
            now: NOW + 3 * MINUTE,
          }),
        );
      }),
    });
    expect(await detachDomain(raced, hostname, "removed", NOW + MINUTE)).toBe(false);
    const fresh = await domainRow(hostname);
    expect(fresh?.state).toBe("active");
    expect(await binding_(region, artifactId)).toEqual({
      customHost: hostname,
      token: fresh?.token,
    });
  });

  it("the deletion job clears the binding in the row's own region", async () => {
    const { t, artifactId, fake, hostname } = await provisioning(region);
    value(await verifyCustomDomain(regions(), fake, { userId: t.admin.id, hostname, now: NOW }));
    const row = await domainRow(hostname);
    expect(await detachDomain(domainDbs(regions()), hostname, "removed", NOW + MINUTE)).toBe(true);
    // A binding that landed after both clears, as a racing binding whose Worker stopped would.
    await regions()
      .get(region)
      .db.update(schema.artifacts)
      .set({ customHost: hostname, customHostToken: row?.token ?? null })
      .where(eq(schema.artifacts.id, artifactId));
    const [job] = await jobs(hostname);
    // The job is in the global outbox, which is the default region's; it runs there.
    const outcome = await runJob(
      regions().get("default").db,
      env.ARTIFACTS,
      { id: job?.id as number, topic: "delete_custom_hostname", region: "default" },
      NOW + 2 * MINUTE,
      { domains: fake, regions: regions() },
    );
    expect(outcome).toBe("done");
    expect(await domainRow(hostname)).toBeUndefined();
    expect(await customHost(region, artifactId)).toBeNull();
  });

  it("a workspace deletion detaches its domains in their own region", async () => {
    const { t, artifactId, fake, hostname } = await provisioning(region);
    value(await verifyCustomDomain(regions(), fake, { userId: t.admin.id, hostname, now: NOW }));
    expect(await customHost(region, artifactId)).toBe(hostname);
    value(await deleteWorkspace(regions(), { workspaceId: t.id, now: NOW + MINUTE }));
    await advanceWorkspaceDeletion(regions(), t.id, NOW + MINUTE);
    expect((await domainRow(hostname))?.state).toBe("detaching");
    expect(await customHost(region, artifactId)).toBeNull();
  });

  it("finds and deletes a Cloudflare hostname whose ID was never stored", async () => {
    const t = await team(region);
    const { artifactId } = await publishIn(t.admin.id, t.id, region);
    const fake = new FakeDomains();
    const hostname = host();
    // Cloudflare creates the hostname, then the Worker stops before storing its ID; finding it
    // again fails too, so the row keeps no ID.
    const stopping: DomainDeps = {
      txt: fake.txt,
      apex: fake.apex,
      pointing: fake.pointing,
      hostnames: {
        ...fake.hostnames,
        create: async (name) => {
          await fake.hostnames.create(name);
          throw new Error(STOPPED);
        },
        find: async () => {
          throw new Error(STOPPED);
        },
      },
    };
    value(await attach(t, artifactId, fake, hostname, NOW));
    const row = await domainRow(hostname);
    // The proof created and stored one; drop it to stand for the crash, then provision again.
    await fake.hostnames.remove(row?.cfHostnameId as string);
    await regions()
      .global.update(schema.customDomains)
      .set({ cfHostnameId: null })
      .where(eq(schema.customDomains.hostname, hostname));
    await provision(
      domainDbs(regions()),
      stopping,
      { ...(row as NonNullable<typeof row>), cfHostnameId: null },
      NOW,
    );
    expect((await domainRow(hostname))?.cfHostnameId).toBeNull();
    expect(fake.idOf(hostname)).toBeDefined();
    await removeAndDelete(t, fake, hostname, NOW + MINUTE);
    expect(fake.idOf(hostname)).toBeUndefined();
  });

  it("takes over a Cloudflare hostname created by a request that stopped before storing it", async () => {
    const t = await team(region);
    const { artifactId } = await publishIn(t.admin.id, t.id, region);
    const fake = new FakeDomains();
    const hostname = host();
    value(await attach(t, artifactId, fake, hostname, NOW));
    const row = await domainRow(hostname);
    const id = row?.cfHostnameId as string;
    await regions()
      .global.update(schema.customDomains)
      .set({ cfHostnameId: null })
      .where(eq(schema.customDomains.hostname, hostname));
    fake.activate(hostname);
    const after = await provision(
      domainDbs(regions()),
      fake,
      { ...(row as NonNullable<typeof row>), cfHostnameId: null },
      NOW + MINUTE,
    );
    expect(after.cfHostnameId).toBe(id);
    expect(after.state).toBe("active");
  });

  it("reinstating after an interrupted suspension never brings the domain back", async () => {
    const { t, artifactId, fake, hostname } = await provisioning(region);
    value(await verifyCustomDomain(regions(), fake, { userId: t.admin.id, hostname, now: NOW }));
    // The suspension's batch clears the host; the Worker stops before the domain's release.
    const home = regions().get(region).db;
    const stopped = regionalDb(
      home.$client,
      raceGlobalBeforeBatchWith(/^update "custom_domains" set "state"/, stop),
    );
    await expect(
      suspendArtifact(stopped, { artifactId, reason: "phishing", now: NOW + MINUTE }),
    ).rejects.toThrow(STOPPED);
    expect(await customHost(region, artifactId)).toBeNull();
    expect((await domainRow(hostname))?.state).toBe("active");
    value(await reinstateArtifact(home, { artifactId, now: NOW + 2 * MINUTE }));
    await checkCustomDomains(domainDbs(regions()), fake, NOW + 2 * DAY);
    expect((await domainRow(hostname))?.state).toBe("detaching");
    expect(await customHost(region, artifactId)).toBeNull();
  });
});

describe.each<[RegionName, RegionName]>([
  ["default", "default"],
  ["eu", "eu"],
  ["default", "eu"],
  ["eu", "default"],
])("a name moving to a new owner (%s to %s)", (from, to) => {
  it("never leaves the previous artifact serving when the daily check rebinds it meanwhile", async () => {
    const fake = new FakeDomains();
    const hostname = host();
    const old = await provisioning(from, fake, hostname);
    value(
      await verifyCustomDomain(regions(), fake, { userId: old.t.admin.id, hostname, now: NOW }),
    );
    // A Worker stopped inside `activate`: the old row is active, its artifact lost the host.
    await regions()
      .get(from)
      .db.update(schema.artifacts)
      .set({ customHost: null, customHostToken: null })
      .where(eq(schema.artifacts.id, old.artifactId));
    const next = await team(to);
    const { artifactId } = await publishIn(next.admin.id, next.id, to);
    const claim = value(
      await addCustomDomain(regions(), fake, {
        userId: next.admin.id,
        artifactId,
        hostname,
        contentDomain: CONTENT,
        now: NOW + 2 * DAY,
      }),
    );
    fake.publishTxt(txtRecordName(hostname), txtRecordValue(claim.token));
    // The new owner's proof clears the old artifact; the daily check rebinds it, reading the old
    // row still active, before the proof's batch moves the row.
    const all = regions();
    const raced = {
      ...all,
      global: raceGlobalBeforeFirstWrite(async () => {
        await checkCustomDomains(domainDbs(regions()), fake, NOW + 2 * DAY);
        expect(await customHost(from, old.artifactId)).toBe(hostname);
      }),
    };
    const proven = value(
      await verifyCustomDomain(raced, fake, {
        userId: next.admin.id,
        hostname,
        now: NOW + 2 * DAY,
      }),
    );
    expect(proven.ownerId).toBe(next.id);
    expect(proven.state).toBe("active");
    expect(await customHost(from, old.artifactId)).toBeNull();
    expect(await customHost(to, artifactId)).toBe(hostname);
  });
});

// The detach's own read of the row, never a scan's select of the same table.
const DETACH_READ = /^select .* from "custom_domains" where "custom_domains"\."hostname" = \?/;

/** An artifact of `t` in `region` bound to `hostname` with no live row of its own. */
async function strayHolder(
  t: { id: string; admin: { id: string } },
  region: RegionName,
  hostname: string,
  token: string | null,
) {
  const { artifactId } = await publishIn(t.admin.id, t.id, region);
  await regions()
    .get(region)
    .db.update(schema.artifacts)
    .set({ customHost: hostname, customHostToken: token })
    .where(eq(schema.artifacts.id, artifactId));
  return artifactId;
}

describe.each<RegionName>(["default", "eu"])("bindings in flight (%s)", (region) => {
  it("an activation binds when the stale holder lets go between the refused bind and its lookup", async () => {
    const { t, artifactId, fake, hostname } = await provisioning(region);
    const holder = await strayHolder(t, region, hostname, "an-attachment-that-is-gone");
    // The bind fails on the unique index; before the activation looks the holder up, the
    // stray-binding scan (or the holder's own detach) takes it back.
    const raced = withHandles(region, {
      regional: raceBeforeStatementIn(
        binding(region),
        /^select .* from "artifacts" where .*"custom_host" = \?/,
        async () => {
          await regions()
            .get(region)
            .db.update(schema.artifacts)
            .set({ customHost: null, customHostToken: null })
            .where(eq(schema.artifacts.id, holder));
        },
      ),
    });
    const row = await domainRow(hostname);
    const after = await provision(raced, fake, row as NonNullable<typeof row>, NOW + MINUTE);
    expect(after.state).toBe("active");
    expect(await binding_(region, artifactId)).toEqual({ customHost: hostname, token: row?.token });
    expect(await customHost(region, holder)).toBeNull();
    expect(await jobs(hostname)).toHaveLength(0);
  });

  it("an activation whose row left meanwhile never takes another artifact's binding", async () => {
    const { t, artifactId, fake, hostname } = await provisioning(region);
    const holder = await strayHolder(t, region, hostname, "another-attachment");
    // The row turns active, then a detach commits before the binding's write: the stale holder is
    // no longer this activation's to release.
    const raced = withHandles(region, {
      regional: raceBeforeStatementIn(binding(region), BIND, async () => {
        expect(await detachDomain(domainDbs(regions()), hostname, "removed", NOW + MINUTE)).toBe(
          true,
        );
      }),
    });
    const row = await domainRow(hostname);
    const after = await provision(raced, fake, row as NonNullable<typeof row>, NOW + MINUTE);
    expect(after).toMatchObject({ state: "detaching", detachReason: "removed" });
    expect(await customHost(region, artifactId)).toBeNull();
    expect(await binding_(region, holder)).toEqual({
      customHost: hostname,
      token: "another-attachment",
    });
    expect(await jobs(hostname)).toHaveLength(1);
  });

  it("the daily check gives the name up when the artifact stops being servable as it rebinds", async () => {
    const { t, artifactId, fake, hostname } = await provisioning(region);
    value(await verifyCustomDomain(regions(), fake, { userId: t.admin.id, hostname, now: NOW }));
    // A Worker stopped inside `activate`: the row is active, the artifact never took the host.
    await regions()
      .get(region)
      .db.update(schema.artifacts)
      .set({ customHost: null, customHostToken: null })
      .where(eq(schema.artifacts.id, artifactId));
    // The artifact is suspended after the check read it and before its binding.
    const raced = withHandles(region, {
      regional: raceBeforeStatementIn(binding(region), BIND, async () => {
        await regions()
          .get(region)
          .db.update(schema.artifacts)
          .set({ state: "suspended" })
          .where(eq(schema.artifacts.id, artifactId));
      }),
    });
    await checkCustomDomains(raced, fake, NOW + 2 * DAY);
    expect(await domainRow(hostname)).toMatchObject({
      state: "detaching",
      detachReason: "artifact_unavailable",
    });
    expect(await customHost(region, artifactId)).toBeNull();
  });

  it("a deletion job without the row's region fails and runs again where it is", async () => {
    const { t, artifactId, fake, hostname } = await provisioning(region);
    value(await verifyCustomDomain(regions(), fake, { userId: t.admin.id, hostname, now: NOW }));
    expect(await detachDomain(domainDbs(regions()), hostname, "removed", NOW + MINUTE)).toBe(true);
    const all = regions();
    const elsewhere = domainDbs({
      global: all.global,
      all: () => all.all().filter((handle) => handle.region !== region),
    });
    expect(elsewhere.regions).not.toContain(region);
    await expect(runDeleteHostname(elsewhere, fake, hostname)).rejects.toThrow(
      `Region ${region} has no bindings here`,
    );
    expect((await domainRow(hostname))?.state).toBe("detaching");
    expect(fake.idOf(hostname)).toBeDefined();
    expect(await runDeleteHostname(domainDbs(regions()), fake, hostname)).toBe("done");
    expect(await domainRow(hostname)).toBeUndefined();
    expect(fake.idOf(hostname)).toBeUndefined();
    expect(await customHost(region, artifactId)).toBeNull();
  });

  it("a deletion job for a hostname Cloudflare never created removes nothing there", async () => {
    const t = await team(region);
    const { artifactId } = await publishIn(t.admin.id, t.id, region);
    const fake = new FakeDomains();
    const hostname = host();
    let removed = 0;
    const down: DomainDeps = {
      txt: fake.txt,
      apex: fake.apex,
      pointing: fake.pointing,
      hostnames: {
        ...fake.hostnames,
        create: async () => {
          throw new Error("Cloudflare is down");
        },
        find: async () => null,
        remove: async (id) => {
          removed += 1;
          await fake.hostnames.remove(id);
        },
      },
    };
    value(await attach(t, artifactId, fake, hostname, NOW));
    // The proof's own provisioning reached Cloudflare; stand for one that never did.
    await fake.hostnames.remove(fake.idOf(hostname) as string);
    expect(fake.idOf(hostname)).toBeUndefined();
    await regions()
      .global.update(schema.customDomains)
      .set({ cfHostnameId: null })
      .where(eq(schema.customDomains.hostname, hostname));
    const row = await domainRow(hostname);
    const after = await provision(domainDbs(regions()), down, row as NonNullable<typeof row>, NOW);
    expect(after).toMatchObject({ cfHostnameId: null, problem: "cloudflare_unavailable" });
    value(await removeCustomDomain(regions(), { userId: t.admin.id, hostname, now: NOW + MINUTE }));
    expect(await runDeleteHostname(domainDbs(regions()), down, hostname)).toBe("done");
    expect(removed).toBe(0);
    expect(await domainRow(hostname)).toBeUndefined();
  });

  it("an artifact's release counts only the domains it detached itself", async () => {
    const { t, artifactId, fake, hostname } = await provisioning(region);
    value(await verifyCustomDomain(regions(), fake, { userId: t.admin.id, hostname, now: NOW }));
    const raced = withHandles(region, {
      global: raceGlobalBeforeStatement(DETACH_READ, async () => {
        expect(await detachDomain(domainDbs(regions()), hostname, "removed", NOW + MINUTE)).toBe(
          true,
        );
      }),
    });
    expect(await releaseArtifactDomains(raced, artifactId, "suspended", NOW + MINUTE)).toBe(0);
    await expectDetached(region, artifactId, hostname);
  });

  it("an owner's release counts only the domains it detached itself", async () => {
    const { t, artifactId, fake, hostname } = await provisioning(region);
    value(await verifyCustomDomain(regions(), fake, { userId: t.admin.id, hostname, now: NOW }));
    const raced = withHandles(region, {
      global: raceGlobalBeforeStatement(DETACH_READ, async () => {
        expect(await detachDomain(domainDbs(regions()), hostname, "removed", NOW + MINUTE)).toBe(
          true,
        );
      }),
    });
    expect(await releaseOwnerDomains(raced, t.id, "operator", NOW + MINUTE)).toBe(0);
    await expectDetached(region, artifactId, hostname);
  });

  it("the domain scan detaches a moved artifact's domain once, and not again after a racing detach", async () => {
    const { t, artifactId, fake, hostname } = await provisioning(region);
    value(await verifyCustomDomain(regions(), fake, { userId: t.admin.id, hostname, now: NOW }));
    // The crash point of a move with a separate database: the artifact is another owner's, the
    // old owner's domain is still active.
    const next = await team(region);
    await regions()
      .get(region)
      .db.update(schema.artifacts)
      .set({ ownerId: next.id })
      .where(eq(schema.artifacts.id, artifactId));
    expect((await releaseMovedArtifactDomains(domainDbs(regions()), NOW, 500)).detached).toBe(1);
    expect(await domainRow(hostname)).toMatchObject({
      state: "detaching",
      detachReason: "removed",
    });
    expect(await customHost(region, artifactId)).toBeNull();

    const other = await provisioning(region);
    value(
      await verifyCustomDomain(regions(), other.fake, {
        userId: other.t.admin.id,
        hostname: other.hostname,
        now: NOW,
      }),
    );
    await regions()
      .get(region)
      .db.update(schema.artifacts)
      .set({ ownerId: next.id })
      .where(eq(schema.artifacts.id, other.artifactId));
    // A detach of its own (the owner removing it) lands after the scan read the row.
    const raced = withHandles(region, {
      global: raceGlobalBeforeStatement(DETACH_READ, async () => {
        await detachDomain(domainDbs(regions()), other.hostname, "removed", NOW + MINUTE);
      }),
    });
    expect((await releaseMovedArtifactDomains(raced, NOW + MINUTE, 500)).detached).toBe(0);
    expect(await jobs(other.hostname)).toHaveLength(1);
  });

  it("the stray-binding scan resumes along the index across runs", async () => {
    const t = await team(region);
    const prefix = `stray-${crypto.randomUUID().slice(0, 8)}`;
    const first = await strayHolder(t, region, `${prefix}-a.example.com`, "gone-a");
    const second = await strayHolder(t, region, `${prefix}-b.example.com`, null);
    const dbs = domainDbs(regions());
    let runs = 0;
    while (
      runs < 200 &&
      ((await customHost(region, first)) !== null || (await customHost(region, second)) !== null)
    ) {
      // One binding a run: the cursor carries the scan on to the next.
      expect(await clearStrayBindings(dbs, region, NOW, 1)).toBeLessThanOrEqual(1);
      runs += 1;
    }
    expect(runs).toBeGreaterThanOrEqual(2);
    expect(await binding_(region, first)).toEqual({ customHost: null, token: null });
    expect(await binding_(region, second)).toEqual({ customHost: null, token: null });
  });

  it("reconciling never reports a domain another detach took first", async () => {
    const { t, artifactId, fake, hostname } = await provisioning(region);
    value(await verifyCustomDomain(regions(), fake, { userId: t.admin.id, hostname, now: NOW }));
    // Cloudflare lost the hostname; the owner removes the domain after reconciling read the rows.
    fake.created.delete(fake.idOf(hostname) as string);
    const raced = withHandles(region, {
      global: raceGlobalBeforeStatement(DETACH_READ, async () => {
        expect(await detachDomain(domainDbs(regions()), hostname, "removed", NOW + MINUTE)).toBe(
          true,
        );
      }),
    });
    const result = await reconcileCustomDomains(raced, [regions().get(region).db], fake, NOW);
    expect(result.detached).not.toContain(hostname);
    await expectDetached(region, artifactId, hostname);
  });

  it("reconciling keeps a binding from before the token column whose row is active for it", async () => {
    const { t, artifactId, fake, hostname } = await provisioning(region);
    value(await verifyCustomDomain(regions(), fake, { userId: t.admin.id, hostname, now: NOW }));
    await regions()
      .get(region)
      .db.update(schema.artifacts)
      .set({ customHostToken: null })
      .where(eq(schema.artifacts.id, artifactId));
    const result = await reconcileCustomDomains(
      domainDbs(regions()),
      [regions().get(region).db],
      fake,
      NOW,
    );
    expect(result.cleared).not.toContain(hostname);
    expect(await binding_(region, artifactId)).toEqual({ customHost: hostname, token: null });
    // A binding of an older attachment of the same name is not this row's: it is cleared.
    await regions()
      .get(region)
      .db.update(schema.artifacts)
      .set({ customHostToken: "an-older-attachment" })
      .where(eq(schema.artifacts.id, artifactId));
    const again = await reconcileCustomDomains(
      domainDbs(regions()),
      [regions().get(region).db],
      fake,
      NOW,
    );
    expect(again.cleared).toContain(hostname);
    expect(await customHost(region, artifactId)).toBeNull();
  });
});
