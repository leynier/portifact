// Two overlapping commits of one upload: a client that lost its connection sends the commit again
// while the first still runs. One publishes; the other answers the same success, as a commit
// repeated afterwards does, and only a publish that really lost to another upload is a conflict.
import { env } from "cloudflare:test";
import { schema } from "@portifact/db";
import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { runJob } from "../src/outbox.ts";
import { type CommittedPublish, commitPublish, preparePublish } from "../src/publish.ts";
import { acceptSuggestion } from "../src/suggestion-accept.ts";
import { planSuggestion } from "../src/suggestion-plans.ts";
import { submitSuggestion } from "../src/suggestions.ts";
import { db, NOW, sha256, user, value } from "./fixtures.ts";
import { raceBeforeBatchWith } from "./race.ts";
import {
  artifactOf,
  attempts,
  DOMAIN,
  humanCheck,
  JOB_DEPS,
  jobsOf,
  PAGE,
  publishDoc,
  textOp,
  thread,
} from "./suggestion-support.ts";
import { workspace } from "./version-support.ts";

const SWITCH = /update "artifacts" set .*"current_version_id"/;

interface Upload {
  userId: string;
  body: string;
  type?: "site" | "markdown";
  ownerId?: string;
  base?: { artifactId: string; versionId: string };
}

async function open({ userId, body, type = "site", ownerId, base }: Upload) {
  const hash = await sha256(body);
  const path = type === "site" ? "index.html" : "index.md";
  const contentType = type === "site" ? "text/html" : "text/markdown";
  const prepared = value(
    await preparePublish(db(), {
      userId,
      targetOwnerId: ownerId,
      ...(base ? { artifactId: base.artifactId } : {}),
      type,
      name: "Plan",
      entrypoint: path,
      baseVersionId: base?.versionId ?? null,
      files: [{ path, kind: "published", sha256: hash, size: body.length, contentType }],
      now: NOW,
    }),
  );
  for (const target of prepared.uploads) {
    await env.ARTIFACTS.put(target.r2Key, body, { sha256: hash });
  }
  return prepared;
}

const commit = (userId: string, sessionId: string, handle = db(), bucket = env.ARTIFACTS) =>
  commitPublish(handle, bucket, { userId, sessionId, now: NOW });

async function publishes(ownerId: string) {
  const ue = schema.usageEvents;
  return (
    await db()
      .select()
      .from(ue)
      .where(and(eq(ue.ownerId, ownerId), eq(ue.kind, "publish")))
  ).length;
}

async function usage(ownerId: string) {
  const au = schema.accountUsage;
  const [row] = await db().select().from(au).where(eq(au.ownerId, ownerId));
  return row;
}

describe("two overlapping commits of one upload", () => {
  it.each(["site", "markdown"] as const)("both answer the one version (%s)", async (type) => {
    const { id } = await user();
    const upload = await open({ userId: id, body: `# Twice ${id}`, type });
    let first: CommittedPublish | undefined;
    const raced = raceBeforeBatchWith(SWITCH, async () => {
      first = value(await commit(id, upload.sessionId));
    });
    const second = value(await commit(id, upload.sessionId, raced));
    expect(second).toEqual(first);
    expect(second).toMatchObject({ versionId: upload.versionId, versionNumber: 1, created: true });
    expect(value(await commit(id, upload.sessionId))).toEqual(second);
    expect(await publishes(id)).toBe(1);
    expect(await usage(id)).toMatchObject({ openUploads: 0, reservedBytes: 0, activeArtifacts: 1 });
  });

  it("answers it too when the first took the files the second was still checking", async () => {
    const { id } = await user();
    const upload = await open({ userId: id, body: `<p>${id}</p>` });
    let first: CommittedPublish | undefined;
    // As a multipart upload's staging copy, which the first commit deletes.
    const bucket = new Proxy(env.ARTIFACTS, {
      get(target, property) {
        if (property === "head") {
          return async () => {
            first ??= value(await commit(id, upload.sessionId));
            return null;
          };
        }
        const real = Reflect.get(target, property, target);
        return typeof real === "function" ? real.bind(target) : real;
      },
    });
    expect(value(await commit(id, upload.sessionId, db(), bucket))).toEqual(first);
  });

  it("keeps a conflict for an upload that lost to another one", async () => {
    const { id } = await user();
    const base = await open({ userId: id, body: `<p>1 ${id}</p>` });
    value(await commit(id, base.sessionId));
    const lost = await open({ userId: id, body: `<p>2 ${id}</p>`, base });
    const won = await open({ userId: id, body: `<p>3 ${id}</p>`, base });
    const raced = raceBeforeBatchWith(SWITCH, async () => {
      value(await commit(id, won.sessionId));
    });
    expect(await commit(id, lost.sessionId, raced)).toMatchObject({
      ok: false,
      code: "version_conflict",
    });
    expect((await artifactOf(base.artifactId))?.currentVersionId).toBe(won.versionId);
    expect(await usage(id)).toMatchObject({ openUploads: 0, reservedBytes: 0 });
  });

  it("tells nothing to someone who left the workspace meanwhile", async () => {
    const team = await workspace(() => user());
    const upload = await open({
      userId: team.editor.id,
      ownerId: team.id,
      body: `<p>${team.id}</p>`,
    });
    const wm = schema.workspaceMembers;
    const raced = raceBeforeBatchWith(SWITCH, async () => {
      value(await commit(team.admin.id, upload.sessionId));
      await db().global.delete(wm).where(eq(wm.userId, team.editor.id));
    });
    expect(await commit(team.editor.id, upload.sessionId, raced)).toMatchObject({
      ok: false,
      code: "not_found",
    });
  });
});

describe("two overlapping deliveries of an accepted suggestion", () => {
  it("publish one version and leave the suggestion accepted", async () => {
    const owner = await user("Owner");
    const doc = await publishDoc(owner.id, { type: "site" });
    const input = { userId: owner.id, artifactId: doc.artifactId, now: NOW + 100 };
    const { id: threadId } = value(
      await submitSuggestion(db(), {
        ...input,
        versionId: doc.versionId,
        edit: { operations: [textOp(doc, PAGE, "Second", "Next")] },
        body: "Please fix",
        humanCheck,
      }),
    );
    const from = { ...input, threadId, contentDomain: DOMAIN };
    const { digest } = value(await planSuggestion(db(), env.ARTIFACTS, from));
    value(await acceptSuggestion(db(), env.ARTIFACTS, { ...from, digest }));
    const [job] = await jobsOf("suggestion_accept", doc.artifactId);
    const message = { id: job?.id ?? 0, topic: "suggestion_accept" as const };
    const deliver = (handle = db()) =>
      runJob(handle, env.ARTIFACTS, message, NOW + 2_000, JOB_DEPS);
    const raced = raceBeforeBatchWith(SWITCH, async () => {
      expect(await deliver()).toBe("done");
    });
    expect(await deliver(raced)).toBe("done");
    expect(await thread(threadId)).toMatchObject({ suggestionState: "accepted" });
    expect((await attempts(doc.artifactId))[0]).toMatchObject({ state: "done" });
    expect(await publishes(owner.id)).toBe(2);
  });
});
