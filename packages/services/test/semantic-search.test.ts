import { env } from "cloudflare:test";
import { schema } from "@portifact/db";
import { personalActor } from "@portifact/domain";
import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { type Embed, semanticPreference, semanticSearch } from "../src/semantic-search.ts";
import { db, NOW, user, value } from "./fixtures.ts";
import { publishVersion, workspace } from "./version-support.ts";

const embed: Embed = async (texts) =>
  texts.map((text) => (/car|motor|automobile/.test(text) ? [1, 0] : [0, 1]));
const query = { mode: "semantic", query: "automobile" } as const;

describe("on demand semantic discovery", () => {
  it("requires explicit, revocable owner consent in the default region, on a free account", async () => {
    const owner = await user();
    const actor = personalActor(owner.id);
    const request = { actor, limit: 5, now: NOW, target: query };
    const spy = vi.fn(embed);
    const search = () => semanticSearch(db(), env.ARTIFACTS, spy, request);
    expect(await search()).toMatchObject({ ok: false, code: "forbidden" });
    expect(await semanticPreference(db(), { ...actor, region: "eu" }, true, true)).toMatchObject({
      ok: false,
      code: "capacity_unavailable",
    });
    expect(await semanticPreference(db(), actor, false, true)).toMatchObject({
      ok: false,
      code: "capacity_unavailable",
    });
    expect(value(await semanticPreference(db(), actor, true, true))).toEqual({
      available: true,
      enabled: true,
      canManage: true,
    });
    expect(
      await semanticSearch(db(), env.ARTIFACTS, spy, {
        ...request,
        actor: { ...actor, region: "eu" },
      }),
    ).toMatchObject({ ok: false, code: "capacity_unavailable" });
    expect(value(await search())).toEqual({ items: [], nextCursor: null });
    expect(value(await semanticPreference(db(), actor, true, false)).enabled).toBe(false);
    expect(await search()).toMatchObject({ ok: false, code: "forbidden" });
    expect(spy).not.toHaveBeenCalled();
  });
  it("only lets workspace admins opt in and keeps consent scoped to that space", async () => {
    const w = await workspace(user);
    const actor = { ...personalActor(w.admin.id), ownerId: w.id };
    expect(
      await semanticPreference(db(), { ...actor, userId: w.editor.id, role: "editor" }, true, true),
    ).toMatchObject({ ok: false, code: "forbidden" });
    expect(
      await semanticPreference(db(), { ...actor, userId: w.member.id, role: "member" }, true),
    ).toMatchObject({ ok: false, code: "forbidden" });
    expect(value(await semanticPreference(db(), actor, true, true)).enabled).toBe(true);
    expect(value(await semanticPreference(db(), personalActor(w.admin.id), true)).enabled).toBe(
      false,
    );
  });
  it("ranks by meaning, excludes the source, hidden HTML, private sources and other owners, and refuses invalid cursors", async () => {
    const owner = await user();
    const actor = personalActor(owner.id);
    const alien = await user();
    await publishVersion(alien.id, { "index.html": "motor outsider" });
    const car = await publishVersion(owner.id, {
      "index.html": "<script>secret</script>car",
      "raw.md": { body: "source", kind: "source" },
    });
    const motor = await publishVersion(owner.id, { "index.html": "motor" });
    await publishVersion(owner.id, { "index.html": "plants" });
    value(await semanticPreference(db(), actor, true, true));
    const spy = vi.fn(embed);
    const request = { actor, limit: 1, now: NOW, target: query };
    const page = value(await semanticSearch(db(), env.ARTIFACTS, spy, request));
    expect(page.nextCursor).toBe("1");
    const page2 = value(
      await semanticSearch(db(), env.ARTIFACTS, spy, { ...request, cursor: "1" }),
    );
    expect([page.items[0]?.artifact.id, page2.items[0]?.artifact.id].sort()).toEqual(
      [car.artifactId, motor.artifactId].sort(),
    );
    expect(spy.mock.calls[0]?.[0].join(" ")).not.toMatch(/secret|outsider|source/);
    expect(
      await semanticSearch(db(), env.ARTIFACTS, spy, { ...request, cursor: "bad" }),
    ).toMatchObject({ ok: false, code: "invalid_input" });
    const related = value(
      await semanticSearch(db(), env.ARTIFACTS, spy, {
        ...request,
        target: { mode: "related", artifactId: car.artifactId },
      }),
    );
    expect(related.items.map((item) => item.artifact.id)).toEqual([motor.artifactId]);
    expect(
      await semanticSearch(db(), env.ARTIFACTS, spy, {
        ...request,
        target: { mode: "related", artifactId: "missing" },
      }),
    ).toMatchObject({ ok: false, code: "not_found" });
    expect(await semanticSearch(db(), env.ARTIFACTS, async () => [], request)).toMatchObject({
      ok: false,
      code: "capacity_unavailable",
    });
    expect(
      await semanticSearch(
        db(),
        env.ARTIFACTS,
        async (texts) => {
          await semanticPreference(db(), actor, true, false);
          return embed(texts);
        },
        request,
      ),
    ).toMatchObject({ ok: false, code: "forbidden" });
  });
  it("never sends artifacts outside a token’s reach, including related sources", async () => {
    const w = await workspace(user);
    const admin = { ...personalActor(w.admin.id), ownerId: w.id };
    const doc = await publishVersion(w.admin.id, { "index.html": "motor" }, { ownerId: w.id });
    value(await semanticPreference(db(), admin, true, true));
    const actor = {
      ...admin,
      userId: "different",
      token: {
        restriction: { kind: "own" as const },
        label: "limited",
        scopes: ["artifacts:read" as const],
        createdAt: NOW,
      },
    };
    expect(await semanticPreference(db(), actor, true, false)).toMatchObject({
      ok: false,
      code: "forbidden",
    });
    const spy = vi.fn(embed);
    const request = { actor, limit: 1, now: NOW };
    expect(
      value(await semanticSearch(db(), env.ARTIFACTS, spy, { ...request, target: query })).items,
    ).toEqual([]);
    expect(
      await semanticSearch(db(), env.ARTIFACTS, spy, {
        ...request,
        target: { mode: "related", artifactId: doc.artifactId },
      }),
    ).toMatchObject({ ok: false, code: "not_found" });
    expect(spy).not.toHaveBeenCalled();
  });
  it("rechecks workspace membership before releasing model results", async () => {
    const w = await workspace(user);
    const admin = { ...personalActor(w.admin.id), ownerId: w.id };
    const actor = { ...admin, userId: w.editor.id, role: "editor" as const };
    await publishVersion(w.admin.id, { "index.html": "motor" }, { ownerId: w.id });
    value(await semanticPreference(db(), admin, true, true));
    const request = { actor, limit: 1, now: NOW, target: query };
    expect(
      await semanticSearch(
        db(),
        env.ARTIFACTS,
        async (texts) => {
          await db()
            .global.delete(schema.workspaceMembers)
            .where(eq(schema.workspaceMembers.userId, w.editor.id));
          return embed(texts);
        },
        request,
      ),
    ).toMatchObject({ ok: false, code: "forbidden" });
    const spy = vi.fn(embed);
    expect(await semanticSearch(db(), env.ARTIFACTS, spy, request)).toMatchObject({
      ok: false,
      code: "forbidden",
    });
    expect(spy).not.toHaveBeenCalled();
  });
  it("limits requests across modes and stops before reading new text", async () => {
    const actor = personalActor((await user()).id);
    value(await semanticPreference(db(), actor, true, true));
    for (let i = 0; i < 8; i++)
      value(
        await semanticSearch(db(), env.ARTIFACTS, embed, {
          actor,
          now: NOW,
          target: query,
          limit: 1,
        }),
      );
    expect(
      await semanticSearch(db(), env.ARTIFACTS, embed, {
        actor,
        now: NOW,
        target: { mode: "hybrid", query: "car" },
        limit: 1,
      }),
    ).toMatchObject({ ok: false, code: "rate_limited" });
  });
});
