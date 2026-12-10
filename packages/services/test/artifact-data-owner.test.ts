// The owner side of artifact data (decision 0026, delivery 5) against the in-memory reference
// object: authorization on the artifact's owner, the switch, states, holds, the plan's data
// artifact count, every command's success and refusal, and the audit relay. The same services
// against the real Durable Object run in apps/app's tests through the API.
import { env } from "cloudflare:test";
import { DATA_OWNER_READS, PLANS } from "@portifact/contracts";
import { schema } from "@portifact/db";
import { HELD_MESSAGE } from "@portifact/domain";
import { MemoryObject } from "@portifact/domain/testing/artifact-data";
import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { clearBudgetOverride, setBudgetOverride } from "../src/budget.ts";
import {
  buildDataIndexes,
  countArtifactData,
  createDataDocument,
  createDataDocuments,
  DATA_AUDIT_DELAY_MS,
  type DataObjects,
  declareDataCollection,
  deleteAuthorData,
  deleteDataDocument,
  deleteDataDocuments,
  describeArtifactData,
  eraseArtifactData,
  exportArtifactData,
  getDataDocument,
  lifecycleId,
  type OwnerDataDeps,
  queryArtifactData,
  replaceDataDocument,
  replaceDataDocuments,
  runDataAudit,
} from "../src/index.ts";
import { placeLegalHold } from "../src/legal-holds.ts";
import { createServiceToken } from "../src/service-tokens.ts";
import { ownerRpc } from "./data-owner-rpc.ts";
import { db, grantPlan, NOW, publishSite, user, value } from "./fixtures.ts";

function harness(enabled = true) {
  const memories = new Map<string, MemoryObject>();
  const of = (id: string) => {
    let found = memories.get(id);
    if (!found) {
      found = new MemoryObject(id);
      memories.set(id, found);
    }
    return found;
  };
  const objects: DataObjects = {
    region: "default",
    createsObjects: enabled,
    object: (id) => ({ ...ownerRpc(of(id)) }) as never,
  };
  const deps: OwnerDataDeps = { objects, bucket: env.ARTIFACTS, enabled };
  return { deps, of, objects };
}

const key = () => `key-${crypto.randomUUID()}`;

async function ownedArtifact() {
  const owner = await user("Owner");
  const { artifactId } = await publishSite(owner.id);
  return { owner, artifactId };
}

async function workspace(members: [string, "admin" | "editor" | "member"][]) {
  const id = `ws_${crypto.randomUUID().replaceAll("-", "")}`;
  await db()
    .insert(schema.workspaces)
    .values({
      id,
      slug: id.slice(3, 23),
      name: "Team",
      createdBy: members[0]?.[0] ?? "x",
      updatedAt: NOW,
    });
  for (const [userId, role] of members) {
    await db()
      .insert(schema.workspaceMembers)
      .values({ workspaceId: id, userId, role, updatedAt: NOW });
  }
  return { id, slug: id.slice(3, 23) };
}

async function declared(deps: OwnerDataDeps, userId: string, artifactId: string) {
  return value(
    await declareDataCollection(db(), deps, {
      userId,
      artifactId,
      now: NOW,
      idempotencyKey: key(),
      declaration: { name: "votes", mode: "own", indexed: ["choice"] },
    }),
  );
}

async function auditJobs(artifactId: string) {
  return db()
    .select()
    .from(schema.outbox)
    .where(and(eq(schema.outbox.topic, "data_audit"), eq(schema.outbox.subject, artifactId)));
}

describe("owner document API", () => {
  it("declares, writes, reads, queries, counts and deletes as the owner", async () => {
    const { deps } = harness();
    const { owner, artifactId } = await ownedArtifact();
    const input = { userId: owner.id, artifactId, now: NOW };

    const before = value(await describeArtifactData(db(), deps, input));
    expect(before.exists).toBe(false);
    expect(before.collections).toEqual([]);

    const collection = await declared(deps, owner.id, artifactId);
    expect(collection.collection).toMatchObject({ name: "votes", mode: "own" });
    expect(collection.building).toBe(0);

    const doc = value(
      await createDataDocument(db(), deps, {
        ...input,
        idempotencyKey: key(),
        collection: "votes",
        body: { choice: "a" },
      }),
    );
    expect(doc).toMatchObject({ choice: "a", _by: "owner" });
    const id = doc._id;

    expect(
      value(await getDataDocument(db(), deps, { ...input, collection: "votes", id })),
    ).toMatchObject({ _id: id, choice: "a" });

    const replaced = value(
      await replaceDataDocument(db(), deps, {
        ...input,
        idempotencyKey: key(),
        collection: "votes",
        id,
        body: { choice: "b" },
      }),
    );
    expect(replaced.choice).toBe("b");

    const page = value(
      await queryArtifactData(db(), deps, {
        ...input,
        query: { collection: "votes", equals: { field: "choice", value: "b" } },
      }),
    );
    expect(page.documents.map((item) => item._id)).toEqual([id]);

    expect(
      value(await countArtifactData(db(), deps, { ...input, count: { collection: "votes" } })),
    ).toEqual({ documents: 1 });

    const described = value(await describeArtifactData(db(), deps, input));
    expect(described.exists).toBe(true);
    expect(described.collections[0]).toMatchObject({ name: "votes", documents: 1 });
    expect(described.limits.bytesPerArtifact).toBe(5_000_000);

    expect(
      value(
        await deleteDataDocument(db(), deps, {
          ...input,
          idempotencyKey: key(),
          collection: "votes",
          id,
        }),
      ),
    ).toEqual({ id });
    const missing = await getDataDocument(db(), deps, { ...input, collection: "votes", id });
    expect(missing).toMatchObject({ ok: false, code: "not_found" });
  });

  it("writes and deletes in bulk, all or nothing", async () => {
    const { deps } = harness();
    const { owner, artifactId } = await ownedArtifact();
    const input = { userId: owner.id, artifactId, now: NOW };
    await declared(deps, owner.id, artifactId);
    const { ids } = value(
      await createDataDocuments(db(), deps, {
        ...input,
        idempotencyKey: key(),
        collection: "votes",
        documents: [{ choice: "a" }, { choice: "b" }, { choice: "c" }],
      }),
    );
    expect(ids).toHaveLength(3);
    expect(
      value(
        await replaceDataDocuments(db(), deps, {
          ...input,
          idempotencyKey: key(),
          collection: "votes",
          documents: ids.map((id) => ({ id, body: { choice: "z" } })),
        }),
      ),
    ).toEqual({ replaced: 3 });
    const refused = await deleteDataDocuments(db(), deps, {
      ...input,
      idempotencyKey: key(),
      collection: "votes",
      ids: [...ids, "AAAAAAAAAAAAAAAA"],
    });
    expect(refused.ok).toBe(false);
    expect(
      value(await countArtifactData(db(), deps, { ...input, count: { collection: "votes" } })),
    ).toEqual({ documents: 3 });
    expect(
      value(
        await deleteDataDocuments(db(), deps, {
          ...input,
          idempotencyKey: key(),
          collection: "votes",
          ids,
        }),
      ),
    ).toEqual({ removed: 3 });
  });

  it("answers a retried write with the same document, applied once", async () => {
    const { deps } = harness();
    const { owner, artifactId } = await ownedArtifact();
    const input = { userId: owner.id, artifactId, now: NOW };
    await declared(deps, owner.id, artifactId);
    const write = { ...input, idempotencyKey: key(), collection: "votes", body: { choice: "a" } };
    const first = value(await createDataDocument(db(), deps, write));
    const again = value(await createDataDocument(db(), deps, write));
    expect(again._id).toBe(first._id);
    expect(
      value(await countArtifactData(db(), deps, { ...input, count: { collection: "votes" } })),
    ).toEqual({ documents: 1 });
    const bulk = {
      ...input,
      idempotencyKey: key(),
      collection: "votes",
      ids: [first._id],
    };
    expect(value(await deleteDataDocuments(db(), deps, bulk))).toEqual({ removed: 1 });
    expect(value(await deleteDataDocuments(db(), deps, bulk))).toEqual({ removed: 1 });
  });

  it("builds a declared index in steps the owner side asks for", async () => {
    const { deps } = harness();
    const { owner, artifactId } = await ownedArtifact();
    const input = { userId: owner.id, artifactId, now: NOW };
    expect(await buildDataIndexes(db(), deps, { ...input, idempotencyKey: key() })).toMatchObject({
      ok: false,
      code: "not_found",
    });
    await declared(deps, owner.id, artifactId);
    expect(value(await buildDataIndexes(db(), deps, { ...input, idempotencyKey: key() }))).toEqual({
      building: 0,
    });
  });

  it("exports pages with the header's collections and the stored bodies", async () => {
    const { deps } = harness();
    const { owner, artifactId } = await ownedArtifact();
    const input = { userId: owner.id, artifactId, now: NOW };
    const empty = value(await exportArtifactData(db(), deps, { ...input, after: null }));
    expect(empty).toMatchObject({ rows: [], next: null, header: { collections: [] } });
    await declared(deps, owner.id, artifactId);
    await createDataDocument(db(), deps, {
      ...input,
      idempotencyKey: key(),
      collection: "votes",
      body: { choice: "a", n: 1 },
    });
    const page = value(await exportArtifactData(db(), deps, { ...input, after: null }));
    expect(page.header?.collections).toEqual([
      { name: "votes", mode: "own", uniqueKey: null, indexed: ["choice"] },
    ]);
    expect(page.header?.revision).toBe(page.revision);
    expect(page.rows).toHaveLength(1);
    expect(JSON.parse(page.rows[0]?.body ?? "")).toEqual({ choice: "a", n: 1 });
    const later = value(
      await exportArtifactData(db(), deps, {
        ...input,
        after: { collection: "votes", id: page.rows[0]?.id ?? "" },
      }),
    );
    expect(later.header).toBeNull();
    expect(later.rows).toEqual([]);
  });
});

describe("owner document API refusals", () => {
  it("answers a stranger and a member exactly like a missing artifact or a role refusal", async () => {
    const { deps } = harness();
    const { artifactId } = await ownedArtifact();
    const stranger = await user("Stranger");
    expect(
      await describeArtifactData(db(), deps, { userId: stranger.id, artifactId, now: NOW }),
    ).toMatchObject({ ok: false, code: "not_found", message: "Artifact not found." });
    expect(
      await describeArtifactData(db(), deps, {
        userId: stranger.id,
        artifactId: "zzzzzzzzzz",
        now: NOW,
      }),
    ).toMatchObject({ ok: false, code: "not_found", message: "Artifact not found." });

    const admin = await user("Admin");
    const editor = await user("Editor");
    const member = await user("Member");
    const space = await workspace([
      [admin.id, "admin"],
      [editor.id, "editor"],
      [member.id, "member"],
    ]);
    const { artifactId: shared } = await publishSite(admin.id);
    await db()
      .update(schema.artifacts)
      .set({ ownerId: space.id })
      .where(eq(schema.artifacts.id, shared));
    expect(
      await describeArtifactData(db(), deps, { userId: member.id, artifactId: shared, now: NOW }),
    ).toMatchObject({ ok: false, code: "forbidden" });
    expect(
      (await describeArtifactData(db(), deps, { userId: editor.id, artifactId: shared, now: NOW }))
        .ok,
    ).toBe(true);
  });

  it("lets a service token act only with a token's role on its own workspace", async () => {
    const { deps } = harness();
    const admin = await user("Admin");
    const space = await workspace([[admin.id, "admin"]]);
    const { artifactId } = await publishSite(admin.id);
    await db()
      .update(schema.artifacts)
      .set({ ownerId: space.id })
      .where(eq(schema.artifacts.id, artifactId));
    await grantPlan(space.id, "team");
    const token = value(
      await createServiceToken(db().global, {
        userId: admin.id,
        slug: space.slug,
        body: {
          label: "CI",
          role: "editor",
          scopes: ["data:read", "data:write"],
          expiresInDays: 30,
          restriction: { kind: "none" },
        },
        now: NOW,
      }),
    ).token.id;
    await declared(deps, token, artifactId);
    const doc = value(
      await createDataDocument(db(), deps, {
        userId: token,
        artifactId,
        now: NOW,
        idempotencyKey: key(),
        collection: "votes",
        body: { choice: "a" },
      }),
    );
    expect(doc._by).toBe("owner");
  });

  it("answers not_found while artifact data is off, except the export", async () => {
    const { deps } = harness(false);
    const { owner, artifactId } = await ownedArtifact();
    const input = { userId: owner.id, artifactId, now: NOW };
    expect(await describeArtifactData(db(), deps, input)).toMatchObject({
      ok: false,
      code: "not_found",
      message: "Artifact data is not available.",
    });
    const declare = await declareDataCollection(db(), deps, {
      ...input,
      idempotencyKey: key(),
      declaration: { name: "votes", mode: "own" },
    });
    expect(declare).toMatchObject({ ok: false, code: "not_found" });
    expect(await auditJobs(artifactId)).toEqual([]);
    const page = value(await exportArtifactData(db(), deps, { ...input, after: null }));
    expect(page.rows).toEqual([]);
    // Nothing was registered or created.
    const [row] = await db()
      .select()
      .from(schema.artifactData)
      .where(eq(schema.artifactData.artifactId, artifactId));
    expect(row).toBeUndefined();
  });

  it("refuses writes before any collection exists and on archived artifacts", async () => {
    const { deps } = harness();
    const { owner, artifactId } = await ownedArtifact();
    const input = { userId: owner.id, artifactId, now: NOW };
    expect(
      await createDataDocument(db(), deps, {
        ...input,
        idempotencyKey: key(),
        collection: "votes",
        body: {},
      }),
    ).toMatchObject({ ok: false, code: "not_found", message: "No such collection." });
    expect(
      await queryArtifactData(db(), deps, { ...input, query: { collection: "votes" } }),
    ).toMatchObject({ ok: false, code: "not_found" });
    await declared(deps, owner.id, artifactId);
    await db()
      .update(schema.artifacts)
      .set({ state: "archived" })
      .where(eq(schema.artifacts.id, artifactId));
    expect(
      await createDataDocument(db(), deps, {
        ...input,
        idempotencyKey: key(),
        collection: "votes",
        body: {},
      }),
    ).toMatchObject({ ok: false, code: "artifact_archived" });
    // An archived artifact's data is still read and exported.
    expect((await describeArtifactData(db(), deps, input)).ok).toBe(true);
    await db()
      .update(schema.artifacts)
      .set({ state: "suspended" })
      .where(eq(schema.artifacts.id, artifactId));
    expect(
      await deleteDataDocument(db(), deps, {
        ...input,
        idempotencyKey: key(),
        collection: "votes",
        id: "AAAAAAAAAAAAAAAA",
      }),
    ).toMatchObject({ ok: false, code: "forbidden" });
  });

  it("refuses everything on a held artifact without saying why", async () => {
    const { deps } = harness();
    const { owner, artifactId } = await ownedArtifact();
    await declared(deps, owner.id, artifactId);
    await db()
      .update(schema.artifacts)
      .set({ state: "suspended" })
      .where(eq(schema.artifacts.id, artifactId));
    value(await placeLegalHold(db(), { artifactId, ground: "case-1", releaseAt: null, now: NOW }));
    const input = { userId: owner.id, artifactId, now: NOW };
    expect(await describeArtifactData(db(), deps, input)).toEqual({
      ok: false,
      code: "forbidden",
      message: HELD_MESSAGE,
    });
    expect(await exportArtifactData(db(), deps, { ...input, after: null })).toMatchObject({
      ok: false,
      message: HELD_MESSAGE,
    });
  });

  it("refuses a second data artifact beyond the Free plan's one, and allows it on Pro", async () => {
    const { deps } = harness();
    const owner = await user("Owner");
    const { artifactId: first } = await publishSite(owner.id);
    const { artifactId: second } = await publishSite(owner.id);
    await declared(deps, owner.id, first);
    const refused = await declareDataCollection(db(), deps, {
      userId: owner.id,
      artifactId: second,
      now: NOW,
      idempotencyKey: key(),
      declaration: { name: "votes", mode: "own" },
    });
    expect(refused).toMatchObject({
      ok: false,
      code: "quota_exceeded",
      message: "Your plan allows data on 1 artifact.",
    });
    await grantPlan(owner.id, "pro");
    expect((await declared(deps, owner.id, second)).collection.name).toBe("votes");
  });

  it("maps the object's refusals to the API's errors", async () => {
    const { deps } = harness();
    const { owner, artifactId } = await ownedArtifact();
    const input = { userId: owner.id, artifactId, now: NOW };
    await declared(deps, owner.id, artifactId);
    const big = await createDataDocument(db(), deps, {
      ...input,
      idempotencyKey: key(),
      collection: "votes",
      body: { text: "x".repeat(20_000) },
    });
    expect(big.ok).toBe(false);
    const unknown = await queryArtifactData(db(), deps, {
      ...input,
      query: { collection: "votes", equals: { field: "missing", value: 1 } },
    });
    expect(unknown).toMatchObject({ ok: false, code: "invalid_input" });
    const none = await createDataDocument(db(), deps, {
      ...input,
      idempotencyKey: key(),
      collection: "absent",
      body: {},
    });
    expect(none).toMatchObject({ ok: false, code: "not_found" });
  });

  it("answers unavailable without the binding", async () => {
    const { owner, artifactId } = await ownedArtifact();
    const deps: OwnerDataDeps = { objects: null, bucket: env.ARTIFACTS, enabled: true };
    await db()
      .insert(schema.artifactData)
      .values({ artifactId, generation: 0, epoch: 0, updatedAt: NOW });
    expect(
      await describeArtifactData(db(), deps, { userId: owner.id, artifactId, now: NOW }),
    ).toMatchObject({ ok: false, code: "capacity_unavailable" });
  });
});

describe("budget protection's data step", () => {
  it("stops declarations, creates and replacements, never reads, exports or deletes", async () => {
    const { deps } = harness();
    const { owner, artifactId } = await ownedArtifact();
    const input = { userId: owner.id, artifactId, now: NOW };
    await declared(deps, owner.id, artifactId);
    const doc = value(
      await createDataDocument(db(), deps, {
        ...input,
        idempotencyKey: key(),
        collection: "votes",
        body: { choice: "a" },
      }),
    );
    const jobsBefore = (await auditJobs(artifactId)).length;
    await setBudgetOverride(db().global, {
      level: "protect100",
      steps: 2,
      until: null,
      note: null,
      now: NOW,
    });
    try {
      const paused = { ok: false, code: "capacity_unavailable" };
      expect(
        await declareDataCollection(db(), deps, {
          ...input,
          idempotencyKey: key(),
          declaration: { name: "more", mode: "own" },
        }),
      ).toMatchObject(paused);
      expect(
        await createDataDocument(db(), deps, {
          ...input,
          idempotencyKey: key(),
          collection: "votes",
          body: { choice: "b" },
        }),
      ).toMatchObject(paused);
      expect(
        await replaceDataDocument(db(), deps, {
          ...input,
          idempotencyKey: key(),
          collection: "votes",
          id: doc._id,
          body: { choice: "c" },
        }),
      ).toMatchObject(paused);
      expect(await buildDataIndexes(db(), deps, { ...input, idempotencyKey: key() })).toMatchObject(
        paused,
      );
      // A refusal writes no audit job: nothing reached the object.
      expect(await auditJobs(artifactId)).toHaveLength(jobsBefore);
      expect((await describeArtifactData(db(), deps, input)).ok).toBe(true);
      expect((await exportArtifactData(db(), deps, { ...input, after: null })).ok).toBe(true);
      expect(
        value(
          await deleteDataDocument(db(), deps, {
            ...input,
            idempotencyKey: key(),
            collection: "votes",
            id: doc._id,
          }),
        ),
      ).toEqual({ id: doc._id });
    } finally {
      await clearBudgetOverride(db().global, NOW);
    }
  });
});

describe("the audit relay", () => {
  it("records each committed owner change once, with counts only", async () => {
    const { deps, objects } = harness();
    const { owner, artifactId } = await ownedArtifact();
    const input = { userId: owner.id, artifactId, now: NOW };
    await declared(deps, owner.id, artifactId);
    await createDataDocuments(db(), deps, {
      ...input,
      idempotencyKey: key(),
      collection: "votes",
      documents: [{ choice: "a" }, { choice: "b" }],
    });
    const jobs = await auditJobs(artifactId);
    expect(jobs).toHaveLength(2);
    expect(jobs.every((job) => job.availableAt === NOW + DATA_AUDIT_DELAY_MS)).toBe(true);
    for (const job of jobs) {
      expect(await runDataAudit(db(), objects, job, NOW + DATA_AUDIT_DELAY_MS)).toBe("done");
      // A repeated delivery adds nothing.
      expect(await runDataAudit(db(), objects, job, NOW + DATA_AUDIT_DELAY_MS)).toBe("done");
    }
    const events = await db()
      .select()
      .from(schema.auditEvents)
      .where(eq(schema.auditEvents.artifactId, artifactId));
    const data = events.filter((event) => event.kind.startsWith("data."));
    expect(data.map((event) => [event.kind, event.detail, event.actorId]).sort()).toEqual([
      ["data.collection_set", {}, owner.id],
      ["data.documents_created", { documents: 2 }, owner.id],
    ]);
    expect(data.every((event) => event.ownerId === owner.id && event.at === NOW)).toBe(true);
  });

  it("records an operation that never reached the object as aborted, and nothing in D1", async () => {
    const { deps, objects, of } = harness();
    const { owner, artifactId } = await ownedArtifact();
    await declared(deps, owner.id, artifactId);
    const opId = lifecycleId(NOW);
    const [row] = await db()
      .select()
      .from(schema.artifactData)
      .where(eq(schema.artifactData.artifactId, artifactId));
    const [job] = await db()
      .insert(schema.outbox)
      .values({
        topic: "data_audit",
        payload: {
          ownerId: owner.id,
          generation: row?.generation ?? 0,
          epoch: row?.epoch ?? 0,
          actor: owner.id,
          opId,
        },
        availableAt: NOW,
        createdAt: NOW,
        subject: artifactId,
      })
      .returning();
    if (!job) throw new Error("no job");
    expect(await runDataAudit(db(), objects, job, NOW + 1_000)).toBe("done");
    const events = await db()
      .select()
      .from(schema.auditEvents)
      .where(
        and(
          eq(schema.auditEvents.artifactId, artifactId),
          eq(schema.auditEvents.kind, "data.document_created"),
        ),
      );
    expect(events).toEqual([]);
    // The late arrival of that operation cannot commit.
    const late = (await objects
      .object(artifactId)
      .ownerCommand(
        { artifactId, region: "default", ownerId: owner.id, generation: 0, epoch: 0, opId },
        owner.id,
        { kind: "create", collection: "votes", body: { choice: "a" } },
        PLANS.free.data.perArtifact,
        NOW + 2_000,
      )) as { ok: boolean };
    expect(late.ok).toBe(false);
    expect(of(artifactId).durable.documents.size).toBe(0);
  });

  it("waits on an ID from the future and ends on a malformed payload or another artifact", async () => {
    const { objects } = harness();
    const { owner, artifactId } = await ownedArtifact();
    const future = lifecycleId(NOW + 3_600_000);
    const [job] = await db()
      .insert(schema.outbox)
      .values({
        topic: "data_audit",
        payload: { ownerId: owner.id, generation: 0, epoch: 0, actor: owner.id, opId: future },
        availableAt: NOW,
        createdAt: NOW,
        subject: artifactId,
      })
      .returning();
    if (!job) throw new Error("no job");
    expect(await runDataAudit(db(), objects, job, NOW)).toBe("kept");
    expect(await runDataAudit(db(), objects, { ...job, payload: { nope: 1 } }, NOW)).toBe("stale");
    expect(await runDataAudit(db(), objects, { ...job, subject: null }, NOW)).toBe("stale");
    await expect(runDataAudit(db(), null, job, NOW)).rejects.toThrow("binding");
  });

  it("binds no empty object while artifact data is off", async () => {
    const { objects, of } = harness(false);
    const { owner, artifactId } = await ownedArtifact();
    const opId = lifecycleId(NOW);
    const [job] = await db()
      .insert(schema.outbox)
      .values({
        topic: "data_audit",
        payload: { ownerId: owner.id, generation: 0, epoch: 0, actor: owner.id, opId },
        availableAt: NOW,
        createdAt: NOW,
        subject: artifactId,
      })
      .returning();
    if (!job) throw new Error("no job");
    expect(await runDataAudit(db(), objects, job, NOW)).toBe("done");
    expect(of(artifactId).durable.control).toBeNull();
  });
});

// The review of PR #270, its reproductions.
describe("PR #270 review", () => {
  it("does not delete payload after D1 holds it, before the object's fence arrives", async () => {
    const { raceBeforeFirstWrite } = await import("./race.ts");
    const { deps, of } = harness();
    const { owner, artifactId } = await ownedArtifact();
    await declared(deps, owner.id, artifactId);
    const input = { userId: owner.id, artifactId, now: NOW };
    const doc = value(
      await createDataDocument(db(), deps, {
        ...input,
        idempotencyKey: key(),
        collection: "votes",
        body: { evidence: "preserve" },
      }),
    );
    const raced = raceBeforeFirstWrite(async () => {
      await db()
        .update(schema.artifacts)
        .set({ state: "suspended" })
        .where(eq(schema.artifacts.id, artifactId));
      value(
        await placeLegalHold(db(), { artifactId, ground: "case-270", releaseAt: null, now: NOW }),
      );
    });
    const result = await deleteDataDocument(raced, deps, {
      ...input,
      idempotencyKey: key(),
      collection: "votes",
      id: doc._id,
    });
    expect(of(artifactId).durable.control?.hold).toBeNull();
    expect(result).toMatchObject({ ok: false, message: HELD_MESSAGE });
    expect(of(artifactId).durable.documents.size).toBe(1);
  });

  it("does not write as the former workspace after a concurrent transfer", async () => {
    const { raceBeforeFirstWrite } = await import("./race.ts");
    const { transferArtifact } = await import("../src/transfer.ts");
    const { deps } = harness();
    const admin = await user("Admin");
    const editor = await user("Editor");
    const source = await workspace([
      [admin.id, "admin"],
      [editor.id, "editor"],
    ]);
    const destination = await workspace([[admin.id, "admin"]]);
    await grantPlan(source.id, "team");
    await grantPlan(destination.id, "team");
    const { artifactId } = await publishSite(admin.id);
    await db()
      .update(schema.artifacts)
      .set({ ownerId: source.id })
      .where(eq(schema.artifacts.id, artifactId));
    await declared(deps, admin.id, artifactId);
    const raced = raceBeforeFirstWrite(async () => {
      value(
        await transferArtifact(db(), env.ARTIFACTS, {
          userId: admin.id,
          artifactId,
          workspace: destination.slug,
          now: NOW,
        }),
      );
    });
    const result = await createDataDocument(raced, deps, {
      userId: editor.id,
      artifactId,
      now: NOW,
      idempotencyKey: key(),
      collection: "votes",
      body: { injected: true },
    });
    expect(
      await describeArtifactData(db(), deps, { userId: editor.id, artifactId, now: NOW }),
    ).toMatchObject({ ok: false, code: "not_found" });
    expect(result.ok).toBe(false);
  });

  it("retries a post-commit D1 failure exactly once", async () => {
    const { raceBeforeStatement } = await import("./race.ts");
    const { deps } = harness();
    const { owner, artifactId } = await ownedArtifact();
    await declared(deps, owner.id, artifactId);
    const input = {
      userId: owner.id,
      artifactId,
      collection: "votes",
      body: { choice: "a" },
      idempotencyKey: "pf270-real-crash",
    };
    const raced = raceBeforeStatement(/^update "artifact_data"/, async () => {
      throw new Error("lost D1 storage report after object commit");
    });
    await expect(createDataDocument(raced, deps, { ...input, now: NOW })).rejects.toThrow();
    const count = (now: number) =>
      countArtifactData(db(), deps, {
        userId: owner.id,
        artifactId,
        now,
        count: { collection: "votes" },
      });
    expect(value(await count(NOW))).toEqual({ documents: 1 });
    const retried = value(await createDataDocument(db(), deps, { ...input, now: NOW + 1_000 }));
    expect(retried.choice).toBe("a");
    expect(value(await count(NOW + 1_000))).toEqual({ documents: 1 });
    // The same key for another request is refused, not applied.
    expect(
      await createDataDocument(db(), deps, { ...input, body: { choice: "b" }, now: NOW + 2_000 }),
    ).toMatchObject({ ok: false, code: "invalid_input" });
  });

  it("answers a committed declaration and a charged export page even when they spend the read class", async () => {
    const { dayOf, emptyDay } = await import("@portifact/domain/artifact-data");
    const { deps, of } = harness();
    const { owner, artifactId } = await ownedArtifact();
    await declared(deps, owner.id, artifactId);
    const object = of(artifactId);
    const limit = PLANS.free.data.perArtifact.rowsReadPerDay;
    const oneRowLeft = () => {
      object.pending = { ...object.pending, rows: 0 };
      object.durable.days.set(dayOf(NOW), { ...emptyDay(dayOf(NOW)), read: limit - 1 });
    };
    oneRowLeft();
    // The declaration's reads spend the read class; its description still comes back.
    const declaration = value(
      await declareDataCollection(db(), deps, {
        userId: owner.id,
        artifactId,
        now: NOW,
        idempotencyKey: key(),
        declaration: { name: "tags", mode: "append" },
      }),
    );
    expect(declaration.collection.name).toBe("tags");
    const input = { userId: owner.id, artifactId, now: NOW };
    // A description the caller asks for is refused: the read class is spent.
    expect(await describeArtifactData(db(), deps, input)).toMatchObject({
      ok: false,
      code: "quota_exceeded",
    });
    // An export page spends export; its header's description always comes back.
    oneRowLeft();
    object.durable.days.set(dayOf(NOW), { ...emptyDay(dayOf(NOW)), read: limit });
    const page = value(await exportArtifactData(db(), deps, { ...input, after: null }));
    expect(page.header?.collections.map((collection) => collection.name).sort()).toEqual([
      "tags",
      "votes",
    ]);
  });

  it("bounds audit work after the mutation class is exhausted", async () => {
    const { dayOf, emptyDay } = await import("@portifact/domain/artifact-data");
    const { PLANS } = await import("@portifact/contracts");
    const { deps, objects, of } = harness();
    const { owner, artifactId } = await ownedArtifact();
    await declared(deps, owner.id, artifactId);
    const object = of(artifactId);
    object.durable.days.set(dayOf(NOW), {
      ...emptyDay(dayOf(NOW)),
      growth: PLANS.free.data.perArtifact.rowsWrittenPerDay,
    });
    const before = object.durable.ops.size;
    const jobsBefore = (await auditJobs(artifactId)).length;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect(
        await createDataDocument(db(), deps, {
          userId: owner.id,
          artifactId,
          now: NOW,
          idempotencyKey: key(),
          collection: "votes",
          body: { rejected: true },
        }),
      ).toMatchObject({ ok: false, code: "quota_exceeded" });
    }
    // A definitive refusal leaves no job behind.
    const jobs = await auditJobs(artifactId);
    expect(jobs).toHaveLength(jobsBefore);
    for (const job of jobs) await runDataAudit(db(), objects, job, NOW + DATA_AUDIT_DELAY_MS);
    expect(object.durable.ops.size).toBe(before);
  });

  it("limits owner-side attempts per artifact and minute, failed ones included", async () => {
    const { DATA_OWNER_WRITES_PER_MINUTE } = await import("../src/index.ts");
    const { deps } = harness();
    const { owner, artifactId } = await ownedArtifact();
    await declared(deps, owner.id, artifactId);
    const later = NOW + 10 * 60_000;
    const attempt = () =>
      deleteDataDocument(db(), deps, {
        userId: owner.id,
        artifactId,
        now: later,
        idempotencyKey: key(),
        collection: "votes",
        id: "AAAAAAAAAAAAAAAA",
      });
    for (let n = 0; n < DATA_OWNER_WRITES_PER_MINUTE; n += 1) {
      expect(await attempt()).toMatchObject({ ok: false, code: "not_found" });
    }
    expect(await attempt()).toMatchObject({ ok: false, code: "rate_limited" });
  });

  it("hides purging and deleted artifacts' data", async () => {
    const { deps } = harness();
    const { owner, artifactId } = await ownedArtifact();
    await declared(deps, owner.id, artifactId);
    const input = { userId: owner.id, artifactId, now: NOW };
    for (const state of ["purging", "deleted"] as const) {
      await db().update(schema.artifacts).set({ state }).where(eq(schema.artifacts.id, artifactId));
      for (const result of [
        await describeArtifactData(db(), deps, input),
        await exportArtifactData(db(), deps, { ...input, after: null }),
        await queryArtifactData(db(), deps, { ...input, query: { collection: "votes" } }),
      ]) {
        expect(result, state).toMatchObject({
          ok: false,
          code: "not_found",
          message: "Artifact not found.",
        });
      }
    }
  });

  it("keeps a service token to the artifacts its restriction reaches", async () => {
    const { deps } = harness();
    const admin = await user("Admin");
    const space = await workspace([[admin.id, "admin"]]);
    await grantPlan(space.id, "team");
    const { artifactId } = await publishSite(admin.id);
    await db()
      .update(schema.artifacts)
      .set({ ownerId: space.id })
      .where(eq(schema.artifacts.id, artifactId));
    await declared(deps, admin.id, artifactId);
    const token = value(
      await createServiceToken(db().global, {
        userId: admin.id,
        slug: space.slug,
        body: {
          label: "Own only",
          role: "editor",
          scopes: ["data:read", "data:write"],
          expiresInDays: 30,
          restriction: { kind: "own" },
        },
        now: NOW,
      }),
    ).token.id;
    expect(
      await describeArtifactData(db(), deps, { userId: token, artifactId, now: NOW }),
    ).toMatchObject({ ok: false, code: "not_found" });
    expect(
      await createDataDocument(db(), deps, {
        userId: token,
        artifactId,
        now: NOW,
        idempotencyKey: key(),
        collection: "votes",
        body: {},
      }),
    ).toMatchObject({ ok: false, code: "not_found" });
  });
});

describe("owner-side claims", () => {
  it("keep only an operation ID, and go after the object's replay window", async () => {
    const { pruneOperations } = await import("../src/idempotency.ts");
    const { ARTIFACT_DATA } = await import("@portifact/contracts");
    const { deps } = harness();
    const { owner, artifactId } = await ownedArtifact();
    await declared(deps, owner.id, artifactId);
    await createDataDocument(db(), deps, {
      userId: owner.id,
      artifactId,
      now: NOW,
      idempotencyKey: "claim-kept",
      collection: "votes",
      body: { secret: "not-stored" },
    });
    const claims = () =>
      db()
        .select()
        .from(schema.dataOperations)
        .where(
          and(
            eq(schema.dataOperations.actorId, owner.id),
            eq(schema.dataOperations.idempotencyKey, "claim-kept"),
          ),
        );
    const [claim] = await claims();
    expect(claim?.opId).toMatch(/^[0-9]{13}\./);
    expect(JSON.stringify(claim)).not.toContain("not-stored");
    await pruneOperations(db(), NOW + ARTIFACT_DATA.replayMs - 1);
    expect(await claims()).toHaveLength(1);
    await pruneOperations(db(), NOW + ARTIFACT_DATA.replayMs + 1);
    expect(await claims()).toEqual([]);
  });

  it("refuse a kept key past the object's horizon", async () => {
    const { ARTIFACT_DATA } = await import("@portifact/contracts");
    const { deps } = harness();
    const { owner, artifactId } = await ownedArtifact();
    await declared(deps, owner.id, artifactId);
    const write = {
      userId: owner.id,
      artifactId,
      idempotencyKey: "claim-expiring",
      collection: "votes",
      body: { n: 1 },
    };
    value(await createDataDocument(db(), deps, { ...write, now: NOW }));
    expect(
      await createDataDocument(db(), deps, {
        ...write,
        now: NOW + ARTIFACT_DATA.horizonMs + 1,
      }),
    ).toMatchObject({ ok: false, code: "invalid_input" });
  });
});

describe("owner-side read limit", () => {
  const actorKey = (id: string) => `data_read:${id}`;
  const ownerKey = (id: string) => `data_read_owner:${id}`;
  /** Sets a counter as if `count` requests were counted in a window that started at `start`. */
  async function counted(key: string, count: number, start = NOW) {
    await env.DB.prepare(
      "insert into rate_limits (key, window_start, count) values (?1, ?2, ?3) on conflict (key) do update set window_start = ?2, count = ?3",
    )
      .bind(key, start, count)
      .run();
  }
  async function counter(key: string): Promise<number> {
    const row = await env.DB.prepare("select count from rate_limits where key = ?1")
      .bind(key)
      .first<{ count: number }>();
    return row?.count ?? 0;
  }

  it("counts each read and export page once per acting account, up to the minute's limit", async () => {
    const { deps } = harness();
    const { owner, artifactId } = await ownedArtifact();
    await declared(deps, owner.id, artifactId);
    const input = { userId: owner.id, artifactId, now: NOW };
    // Writes, and the declaration's own description, count nothing.
    expect(await counter(actorKey(owner.id))).toBe(0);
    value(await describeArtifactData(db(), deps, input));
    value(await queryArtifactData(db(), deps, { ...input, query: { collection: "votes" } }));
    value(await countArtifactData(db(), deps, { ...input, count: { collection: "votes" } }));
    await getDataDocument(db(), deps, { ...input, collection: "votes", id: "AAAAAAAAAAAAAAAA" });
    // The first export page asks the object twice (the page and the header) and counts once.
    value(await exportArtifactData(db(), deps, { ...input, after: null }));
    expect(await counter(actorKey(owner.id))).toBe(5);
    expect(await counter(ownerKey(owner.id))).toBe(5);

    await counted(actorKey(owner.id), DATA_OWNER_READS.perActorPerMinute - 1);
    // The last one the minute admits, then the refusal, which says when to retry.
    expect((await describeArtifactData(db(), deps, input)).ok).toBe(true);
    const refused = await describeArtifactData(db(), deps, { ...input, now: NOW + 15_000 });
    expect(refused).toEqual({
      ok: false,
      code: "rate_limited",
      message: "Too many reads of artifact data. Try again in 45 seconds.",
      retryAfterSeconds: 45,
    });
    expect(
      await exportArtifactData(db(), deps, { ...input, now: NOW + 15_000, after: null }),
    ).toMatchObject({ ok: false, code: "rate_limited" });
    // A caller over its own minute spends nothing of the owner's day.
    expect(await counter(ownerKey(owner.id))).toBe(6);
    // The next minute admits it again.
    expect((await describeArtifactData(db(), deps, { ...input, now: NOW + 60_000 })).ok).toBe(true);
  });

  it("bounds an owner's reads per day by its plan's data artifacts, whoever reads", async () => {
    const { deps } = harness();
    const { owner, artifactId } = await ownedArtifact();
    const input = { userId: owner.id, artifactId, now: NOW };
    const free = DATA_OWNER_READS.perDataArtifactPerDay * PLANS.free.data.artifacts;
    await counted(ownerKey(owner.id), free - 1);
    expect((await describeArtifactData(db(), deps, input)).ok).toBe(true);
    const refused = await describeArtifactData(db(), deps, { ...input, now: NOW + 3_600_000 });
    expect(refused).toEqual({
      ok: false,
      code: "rate_limited",
      message: "This space has used its reads of artifact data for the day. Try again in 23 hours.",
      retryAfterSeconds: 82_800,
    });
    // Pro's ten data artifacts give ten times the reads, from the same counter.
    await grantPlan(owner.id, "pro");
    expect(DATA_OWNER_READS.perDataArtifactPerDay * PLANS.pro.data.artifacts).toBe(10_000);
    expect((await describeArtifactData(db(), deps, { ...input, now: NOW + 3_600_000 })).ok).toBe(
      true,
    );
    // A new day starts the count again.
    await grantPlan(owner.id, "free");
    await counted(ownerKey(owner.id), free + 5);
    expect((await describeArtifactData(db(), deps, { ...input, now: NOW + 86_400_000 })).ok).toBe(
      true,
    );
    expect(await counter(ownerKey(owner.id))).toBe(1);
  });

  it("keeps a token's minute apart from a person's, and shares the workspace's day", async () => {
    const { deps } = harness();
    const admin = await user("Admin");
    const space = await workspace([[admin.id, "admin"]]);
    const { artifactId } = await publishSite(admin.id);
    await db()
      .update(schema.artifacts)
      .set({ ownerId: space.id })
      .where(eq(schema.artifacts.id, artifactId));
    await grantPlan(space.id, "team");
    const token = value(
      await createServiceToken(db().global, {
        userId: admin.id,
        slug: space.slug,
        body: {
          label: "CI",
          role: "editor",
          scopes: ["data:read"],
          expiresInDays: 30,
          restriction: { kind: "none" },
        },
        now: NOW,
      }),
    ).token.id;
    await counted(actorKey(admin.id), DATA_OWNER_READS.perActorPerMinute);
    expect(
      await describeArtifactData(db(), deps, { userId: admin.id, artifactId, now: NOW }),
    ).toMatchObject({ ok: false, code: "rate_limited" });
    expect(
      (await describeArtifactData(db(), deps, { userId: token, artifactId, now: NOW })).ok,
    ).toBe(true);
    expect(await counter(actorKey(token))).toBe(1);
    // The workspace's day, not the admin's personal space's.
    expect(await counter(ownerKey(space.id))).toBe(1);
    expect(await counter(ownerKey(admin.id))).toBe(0);
    await counted(ownerKey(space.id), DATA_OWNER_READS.perDataArtifactPerDay * 50);
    expect(
      await describeArtifactData(db(), deps, { userId: token, artifactId, now: NOW }),
    ).toMatchObject({ ok: false, code: "rate_limited" });
  });

  it("spends nothing of an owner's reads for someone who may not read them", async () => {
    const { deps } = harness();
    const { owner, artifactId } = await ownedArtifact();
    const stranger = await user("Stranger");
    expect(
      await describeArtifactData(db(), deps, { userId: stranger.id, artifactId, now: NOW }),
    ).toMatchObject({ ok: false, code: "not_found" });
    expect(await counter(ownerKey(owner.id))).toBe(0);
    expect(await counter(actorKey(stranger.id))).toBe(0);
  });

  it("never stops changes, deletes, an author's deletion or the owner's erase", async () => {
    const { deps } = harness();
    const { owner, artifactId } = await ownedArtifact();
    const input = { userId: owner.id, artifactId, now: NOW };
    await counted(actorKey(owner.id), DATA_OWNER_READS.perActorPerMinute);
    await counted(ownerKey(owner.id), DATA_OWNER_READS.perDataArtifactPerDay);
    expect(await describeArtifactData(db(), deps, input)).toMatchObject({ code: "rate_limited" });
    await declared(deps, owner.id, artifactId);
    const doc = value(
      await createDataDocument(db(), deps, {
        ...input,
        idempotencyKey: key(),
        collection: "votes",
        body: { choice: "a" },
      }),
    );
    // A replayed write answers the document as it is now, with no read counted.
    const again = key();
    const write = {
      ...input,
      idempotencyKey: again,
      collection: "votes",
      id: doc._id,
      body: { choice: "b" },
    };
    value(await replaceDataDocument(db(), deps, write));
    expect(value(await replaceDataDocument(db(), deps, write))).toMatchObject({ choice: "b" });
    value(
      await createDataDocument(db(), deps, {
        ...input,
        idempotencyKey: key(),
        collection: "votes",
        body: { choice: "c" },
      }),
    );
    value(
      await deleteDataDocument(db(), deps, {
        ...input,
        idempotencyKey: key(),
        collection: "votes",
        id: doc._id,
      }),
    );
    expect(
      value(
        await deleteAuthorData(db(), deps, { ...input, idempotencyKey: key(), author: "owner" }),
      ),
    ).toEqual({ removed: 1, more: false });
    expect(
      value(await eraseArtifactData(db(), deps, { ...input, idempotencyKey: key() })),
    ).toMatchObject({ erased: true });
    expect(await counter(actorKey(owner.id))).toBe(DATA_OWNER_READS.perActorPerMinute + 1);
    expect(await counter(ownerKey(owner.id))).toBe(DATA_OWNER_READS.perDataArtifactPerDay);
  });
});
