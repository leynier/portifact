// A detach that races an activation (decision 0006, "A detach that races an activation"): no
// condition spans the global and regional databases (decision 0005), so whichever of the two
// writes last must leave no binding behind. Each interleaving runs with one database (the
// default region) and with a separate regional database (`eu`).
import { env } from "cloudflare:test";
import { txtRecordName, txtRecordValue } from "@portifact/contracts";
import { schema } from "@portifact/db";
import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  addCustomDomain,
  checkCustomDomains,
  type DomainDbs,
  detachDomain,
  domainDbs,
  provision,
  verifyCustomDomain,
} from "../src/custom-domains.ts";
import { FakeDomains } from "../src/testing/fake-domains.ts";
import { publishIn, regions, team } from "./comment-retention-fixtures.ts";
import { DAY, MINUTE, NOW, value } from "./fixtures.ts";
import { raceBeforeStatementIn, raceGlobalBeforeFirstWrite } from "./race.ts";

type RegionName = "default" | "eu";

const CONTENT = "portifact.dev";
const BIND = /^update "artifacts" set "custom_host" = \? where .*"state"/;
const binding = (region: RegionName) => (region === "eu" ? env.DB_EU : env.DB);
const host = () => `docs-${crypto.randomUUID().slice(0, 8)}.example.com`;

/** A proven domain still `provisioning`, whose Cloudflare hostname is now active. */
async function provisioning(region: RegionName) {
  const t = await team(region);
  const { artifactId } = await publishIn(t.admin.id, t.id, region);
  const fake = new FakeDomains();
  const hostname = host();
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
  const [row] = await regions()
    .get(region)
    .db.select({ customHost: schema.artifacts.customHost })
    .from(schema.artifacts)
    .where(eq(schema.artifacts.id, artifactId));
  return row?.customHost ?? null;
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
