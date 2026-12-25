// Today's commit against the one before #449 (`commit-before-449.ts`), on random histories. Two
// people live the same history in the same database, one with each commit: publishes, updates,
// cancellations, deletions, moves, rollbacks, re-renders, accepted suggestions and drafts, with
// another step landing inside many of them. They must agree on every answer, version and counter
// until the old commit publishes a version with a hole or publishes a closed upload; whatever the
// new one refuses then, its person finishes by the path the clients document.
import { env } from "cloudflare:test";
import { type RegionalDb, regionsFromEnv, schema } from "@portifact/db";
import { and, eq, inArray, lte } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { saveDraft } from "../src/edit-drafts.ts";
import { deleteArtifact } from "../src/lifecycle.ts";
import {
  expireUploads,
  pruneVersions,
  rerenderDocuments,
  sweepOrphanObjects,
} from "../src/maintenance.ts";
import { runJob } from "../src/outbox.ts";
import { abortPublish, commitPublish, preparePublish, uploadProgress } from "../src/publish.ts";
import { acceptSuggestion, publishDraft } from "../src/suggestion-accept.ts";
import { planDraft, planSuggestion } from "../src/suggestion-plans.ts";
import { submitSuggestion } from "../src/suggestions.ts";
import { transferArtifact } from "../src/transfer.ts";
import { rollbackArtifact } from "../src/versions.ts";
import { createWorkspace } from "../src/workspaces.ts";
import { grantPlan, NOW, sha256, user, value } from "./fixtures.ts";
import { raceBeforeBatchWith } from "./race.ts";
import { DOMAIN, humanCheck, JOB_DEPS, PAGE, textOp } from "./suggestion-support.ts";

/** Which commit everything uses, accepted suggestions and drafts included. */
const era = vi.hoisted(() => ({ old: false }));
vi.mock("../src/publish.ts", async (original) => {
  const today = await original<typeof import("../src/publish.ts")>();
  const commit: typeof today.commitPublish = async (...args) =>
    era.old
      ? (await import("./commit-before-449.ts")).commitPublish(...args)
      : today.commitPublish(...args);
  return { ...today, commitPublish: commit };
});
afterEach(() => {
  era.old = false;
});

const MINUTE = 60_000;
const SWITCH = /update "artifacts" set .*"current_version_id"/;
const PREPARE = /insert into "upload_sessions"/;
/** Few bodies, so uploads and versions often share a file; a suggestion turns one into another. */
const WORDS = ["Second", "Next", "Later", "Other"];
const page = (word: number) => PAGE.replace("Second", WORDS[word] as string);

type Shape = "one database" | "a separate region";
const stores = {
  "one database": { d1: env.DB, bucket: env.ARTIFACTS, region: "default" as const },
  "a separate region": { d1: env.DB_EU, bucket: env.ARTIFACTS_EU, region: "eu" as const },
};

interface Artifact {
  id: string;
  type: "site" | "markdown";
}
interface Upload {
  sessionId: string;
  artifact: number;
  words: number[];
}
interface World {
  old: boolean;
  shape: Shape;
  userId: string;
  spaces: { id: string; slug: string | null }[];
  artifacts: Artifact[];
  uploads: Upload[];
}

type Inside =
  | { do: "remove"; artifact: number }
  | { do: "cancel" | "commit"; upload: number }
  | { do: "move"; artifact: number; to: number }
  | { do: "release" };
type Step =
  | {
      do: "open";
      artifact: number | null;
      space: number;
      type: "site" | "markdown";
      words: number[];
      /** A client that lost one file on the way. */
      forgets: boolean;
      inside: Inside | null;
    }
  | { do: "commit"; upload: number; inside: Inside | null }
  | { do: "cancel"; upload: number }
  /** `again`: the same files sent and committed while the storage delete is on its way. */
  | { do: "remove"; artifact: number; again: boolean; fails: boolean }
  | { do: "move"; artifact: number; to: number }
  | { do: "rollback" | "suggest" | "draft"; artifact: number; word: number }
  | { do: "rerender" | "release" | "clean" };

const dbOf = (shape: Shape): RegionalDb => regionsFromEnv(env).get(stores[shape].region).db;

async function newWorld(shape: Shape, old: boolean): Promise<World> {
  const { id: userId } = await user(old ? "Before" : "Today");
  const space = async () => {
    const slug = `d-${crypto.randomUUID().slice(0, 12)}`;
    const ws = value(
      await createWorkspace(regionsFromEnv(env).global, {
        slug,
        name: "Team",
        adminUserId: userId,
        now: NOW,
        region: stores[shape].region,
      }),
    );
    await grantPlan(ws.id, "team", { seats: 5 });
    return { id: ws.id, slug };
  };
  // A move into the personal space names no workspace; that space is in the default region.
  const personal = { id: userId, slug: null };
  if (shape === "one database") await grantPlan(userId, "team");
  const spaces =
    shape === "one database" ? [personal, await space()] : [await space(), await space()];
  return { old, shape, userId, spaces, artifacts: [], uploads: [] };
}

const answer = (result: { ok: true } | { ok: false; code: string }) =>
  result.ok ? "ok" : result.code;

async function send(w: World, targets: { sha256: string; r2Key: string }[], words: number[]) {
  for (const word of new Set(words)) {
    const body = page(word);
    const hash = await sha256(body);
    const target = targets.find((upload) => upload.sha256 === hash);
    if (target) await stores[w.shape].bucket.put(target.r2Key, body, { sha256: hash });
  }
}

const current = async (w: World, artifact: number) =>
  (
    await dbOf(w.shape)
      .select()
      .from(schema.artifacts)
      .where(eq(schema.artifacts.id, w.artifacts[artifact]?.id ?? ""))
  )[0];

async function open(w: World, step: Extract<Step, { do: "open" }>, now: number, db: RegionalDb) {
  const { artifact, type, words } = step;
  const known = artifact === null ? undefined : w.artifacts[artifact];
  const row = artifact === null ? undefined : await current(w, artifact);
  const kind = known?.type ?? type;
  const names = kind === "site" ? words : words.slice(0, 1);
  const files = await Promise.all(
    names.map(async (word, i) => ({
      path: kind === "markdown" ? "index.md" : i === 0 ? "index.html" : `p${i}.html`,
      kind: "published" as const,
      sha256: await sha256(page(word)),
      size: page(word).length,
      contentType: kind === "site" ? "text/html" : "text/markdown",
    })),
  );
  const prepared = await preparePublish(db, {
    userId: w.userId,
    ...(known ? { artifactId: known.id } : { targetOwnerId: w.spaces[step.space]?.id }),
    type: kind,
    name: "Plan",
    entrypoint: files[0]?.path ?? "",
    baseVersionId: row?.currentVersionId ?? null,
    files,
    now,
  }).catch((error: unknown) => {
    // The artifact was deleted between the prepare's reads and its batch: nothing was written.
    if (!String((error as Error).cause ?? error).includes("FOREIGN KEY")) throw error;
    return { ok: false as const, code: "gone", message: "" };
  });
  if (!prepared.ok) return prepared;
  if (artifact === null) w.artifacts.push({ id: prepared.value.artifactId, type: kind });
  w.uploads.push({
    sessionId: prepared.value.sessionId,
    artifact: artifact ?? w.artifacts.length - 1,
    words: names,
  });
  await send(w, prepared.value.uploads, step.forgets ? names.slice(1) : names);
  return prepared;
}

const commit = (w: World, upload: number, now: number, db = dbOf(w.shape)) =>
  commitPublish(db, stores[w.shape].bucket, {
    userId: w.userId,
    sessionId: w.uploads[upload]?.sessionId ?? "",
    now,
  });

const remove = (w: World, artifact: number, now: number, bucket = stores[w.shape].bucket) =>
  deleteArtifact(dbOf(w.shape), bucket, {
    userId: w.userId,
    artifactId: w.artifacts[artifact]?.id ?? "",
    now,
  });

/**
 * A move, but only into a space without pending files: a move that meets a pending row of one of
 * its files has a fault of its own (`transferArtifact` keeps that row), whatever the commit does.
 */
async function move(w: World, artifact: number, to: number, now: number) {
  const o = schema.objects;
  const [pending] = await dbOf(w.shape)
    .select({ sha256: o.sha256 })
    .from(o)
    .where(and(eq(o.ownerId, w.spaces[to]?.id ?? ""), eq(o.state, "pending")))
    .limit(1);
  if (pending) return { ok: false as const, code: "skipped", message: "" };
  return transferArtifact(dbOf(w.shape), stores[w.shape].bucket, {
    userId: w.userId,
    artifactId: w.artifacts[artifact]?.id ?? "",
    workspace: w.spaces[to]?.slug ?? null,
    now,
  });
}

/** The release jobs due for this person's spaces, as the relay and the queue run them. */
async function release(w: World, now: number) {
  const o = schema.outbox;
  const db = dbOf(w.shape);
  const due = await db
    .select({ id: o.id, topic: o.topic })
    .from(o)
    .where(
      and(
        inArray(o.topic, ["release_objects", "delete_objects"]),
        inArray(
          o.subject,
          w.spaces.map((space) => space.id),
        ),
        lte(o.availableAt, now),
      ),
    );
  for (const job of due) await runJob(db, stores[w.shape].bucket, job, now);
  return "ok";
}

async function inside(w: World, action: Inside, now: number): Promise<string> {
  if (action.do === "remove") return answer(await remove(w, action.artifact, now));
  if (action.do === "move") return answer(await move(w, action.artifact, action.to, now));
  if (action.do === "release") return release(w, now);
  if (action.do === "commit") return answer(await commit(w, action.upload, now));
  const sessionId = w.uploads[action.upload]?.sessionId ?? "";
  return answer(await abortPublish(dbOf(w.shape), { userId: w.userId, sessionId, now }));
}

/** Storage whose first delete runs `during` first, and fails when asked to. */
function deleting(w: World, during: () => Promise<void>, fails: boolean) {
  let first = true;
  return new Proxy(stores[w.shape].bucket, {
    get(target, property) {
      if (property === "delete") {
        return async (keys: string | string[]) => {
          if (first) {
            first = false;
            await during();
          }
          if (fails) throw new Error("R2 is down");
          return target.delete(keys);
        };
      }
      const real = Reflect.get(target, property, target);
      return typeof real === "function" ? real.bind(target) : real;
    },
  });
}

/** Accepts a suggestion, or publishes a draft, that turns the page into another of the pool. */
async function serverPublish(
  w: World,
  step: { do: "suggest" | "draft"; artifact: number; word: number },
  now: number,
) {
  const { bucket } = stores[w.shape];
  const db = dbOf(w.shape);
  const row = await current(w, step.artifact);
  if (row?.state !== "active" || row.type !== "site") return "skipped";
  const [file] = await db
    .select({ sha256: schema.versionFiles.sha256 })
    .from(schema.versionFiles)
    .where(
      and(
        eq(schema.versionFiles.versionId, row.currentVersionId ?? ""),
        eq(schema.versionFiles.path, "index.html"),
      ),
    );
  const hashes = await Promise.all(WORDS.map((_, word) => sha256(page(word))));
  const from = hashes.indexOf(file?.sha256 ?? "");
  if (from < 0 || from === step.word) return "skipped";
  await db
    .update(schema.artifacts)
    .set({ annotations: "open" })
    .where(eq(schema.artifacts.id, row.id));
  const before = WORDS[from] as string;
  const site = { type: "site" as const, path: "index.html" };
  const edit = { operations: [textOp(site, page(from), before, WORDS[step.word] as string)] };
  const input = { userId: w.userId, artifactId: row.id, now };
  const own = { ...input, contentDomain: DOMAIN };
  const versionId = row.currentVersionId ?? "";
  if (step.do === "suggest") {
    const sent = await submitSuggestion(db, { ...input, versionId, edit, body: "Fix", humanCheck });
    if (!sent.ok) return `submit ${sent.code}`;
    const threadId = sent.value.id;
    const plan = await planSuggestion(db, bucket, { ...own, threadId });
    if (!plan.ok) return `plan ${plan.code}`;
    const started = await acceptSuggestion(db, bucket, {
      ...own,
      threadId,
      digest: plan.value.digest,
    });
    if (!started.ok) return `accept ${started.code}`;
  } else {
    const saved = await saveDraft(db, {
      ...input,
      baseVersionId: versionId,
      edit,
      baseRevision: null,
      baseIncarnation: null,
    });
    if (!saved.ok) return `save ${saved.code}`;
    const plan = await planDraft(db, bucket, own);
    if (!plan.ok) return `plan ${plan.code}`;
    const started = await publishDraft(db, bucket, { ...own, digest: plan.value.digest });
    if (!started.ok) return `publish ${started.code}`;
  }
  const o = schema.outbox;
  const topic = step.do === "suggest" ? ("suggestion_accept" as const) : ("draft_publish" as const);
  const jobs = await db
    .select({ id: o.id })
    .from(o)
    .where(and(eq(o.topic, topic), eq(o.subject, row.id)));
  for (const { id } of jobs) await runJob(db, bucket, { id, topic }, now, JOB_DEPS);
  const after = await current(w, step.artifact);
  return after?.currentVersionId === versionId ? "not published" : "published";
}

/** Lives one step, with what lands inside it; what everybody was answered. */
async function live(w: World, step: Step, now: number): Promise<string> {
  era.old = w.old;
  const db = dbOf(w.shape);
  const { bucket, d1 } = stores[w.shape];
  const answers: string[] = [];
  const racing = (pattern: RegExp, action: Inside | null) =>
    action === null
      ? db
      : raceBeforeBatchWith(
          pattern,
          async () => {
            answers.push(`inside ${await inside(w, action, now)}`);
          },
          d1,
        );
  switch (step.do) {
    case "open":
      answers.push(answer(await open(w, step, now, racing(PREPARE, step.inside))));
      break;
    case "commit":
      answers.push(answer(await commit(w, step.upload, now, racing(SWITCH, step.inside))));
      break;
    case "cancel":
      answers.push(await inside(w, { do: "cancel", upload: step.upload }, now));
      break;
    case "move":
      answers.push(answer(await move(w, step.artifact, step.to, now)));
      break;
    case "remove": {
      const row = await current(w, step.artifact);
      const space = w.spaces.findIndex((s) => s.id === row?.ownerId);
      const type = w.artifacts[step.artifact]?.type ?? "site";
      const slow = deleting(
        w,
        async () => {
          if (!step.again || space < 0) return;
          const words = w.uploads.findLast((u) => u.artifact === step.artifact)?.words ?? [0];
          const same = { do: "open" as const, artifact: null, space, type, words };
          const opened = await open(w, { ...same, forgets: false, inside: null }, now, db);
          answers.push(`again ${answer(opened)}`);
          if (opened.ok) answers.push(answer(await commit(w, w.uploads.length - 1, now)));
        },
        step.fails,
      );
      const result = await remove(w, step.artifact, now, slow).catch(() => "storage failed");
      answers.push(typeof result === "string" ? result : answer(result));
      break;
    }
    case "rollback": {
      const row = await current(w, step.artifact);
      const v = schema.versions;
      const [target] = await db
        .select({ id: v.id })
        .from(v)
        .where(and(eq(v.artifactId, row?.id ?? ""), eq(v.state, "committed")))
        .orderBy(v.number);
      const result = await rollbackArtifact(db, {
        userId: w.userId,
        artifactId: row?.id ?? "",
        versionId: target?.id ?? "",
        baseVersionId: row?.currentVersionId ?? "",
        now,
      });
      answers.push(answer(result));
      break;
    }
    case "suggest":
    case "draft":
      answers.push(await serverPublish(w, step as Parameters<typeof serverPublish>[1], now));
      break;
    case "rerender": {
      const v = schema.versions;
      const ids = w.artifacts.map((artifact) => artifact.id);
      await db.update(v).set({ rendererVersion: "0" }).where(inArray(v.artifactId, ids));
      await db.delete(schema.maintenanceCursors);
      await rerenderDocuments(db, bucket, now, 50);
      break;
    }
    case "release":
      await release(w, now);
      break;
    case "clean":
      await pruneVersions(db, bucket, now);
      await sweepOrphanObjects(db, bucket, now);
      break;
  }
  return answers.join(", ");
}

/** Current files without a verified row or without their bytes. */
async function holes(w: World) {
  const [a, vf, o] = [schema.artifacts, schema.versionFiles, schema.objects];
  const files = await dbOf(w.shape)
    .select({ path: vf.path, kind: vf.kind, state: o.state, key: o.r2Key })
    .from(a)
    .innerJoin(vf, eq(vf.versionId, a.currentVersionId))
    .leftJoin(o, and(eq(o.ownerId, vf.ownerId), eq(o.sha256, vf.sha256)))
    .where(
      inArray(
        a.ownerId,
        w.spaces.map((space) => space.id),
      ),
    );
  const keys = [...new Set(files.map((file) => file.key))];
  const heads = await Promise.all(keys.map((key) => stores[w.shape].bucket.head(key ?? "none")));
  const stored = new Set(keys.filter((_, i) => heads[i]));
  return files.filter((file) => file.state !== "verified" || !stored.has(file.key));
}

/** Everything a publish counts or changes, without the IDs, which differ between two people. */
async function state(w: World) {
  const db = dbOf(w.shape);
  const spaces = [];
  for (const { id } of w.spaces) {
    const [row] = await db
      .select()
      .from(schema.accountUsage)
      .where(eq(schema.accountUsage.ownerId, id));
    const events = await db
      .select({ kind: schema.usageEvents.kind, amount: schema.usageEvents.amount })
      .from(schema.usageEvents)
      .where(eq(schema.usageEvents.ownerId, id));
    const total = (kind: string) =>
      events.reduce((sum, event) => sum + (event.kind === kind ? event.amount : 0), 0);
    spaces.push({
      active: row?.activeArtifacts ?? 0,
      stored: row?.storedBytes ?? 0,
      reserved: row?.reservedBytes ?? 0,
      open: row?.openUploads ?? 0,
      month: row?.newObjectsThisMonth ?? 0,
      events: ["publish", "new_files", "new_bytes"].map(total),
    });
  }
  const artifacts = [];
  for (const [index] of w.artifacts.entries()) {
    const row = await current(w, index);
    const [version] = await db
      .select({ number: schema.versions.number, state: schema.versions.state })
      .from(schema.versions)
      .where(eq(schema.versions.id, row?.currentVersionId ?? ""));
    artifacts.push([row?.state, version?.number, version?.state]);
  }
  const uploads = [];
  for (const { sessionId } of w.uploads) {
    const [row] = await db
      .select({ state: schema.uploadSessions.state })
      .from(schema.uploadSessions)
      .where(eq(schema.uploadSessions.id, sessionId));
    uploads.push(row?.state);
  }
  return { spaces, artifacts, uploads };
}

/** Finishes every open upload as the clients do; none may stay refused. */
async function finish(w: World, start: number, trail: string) {
  era.old = w.old;
  for (const [index, upload] of w.uploads.entries()) {
    let last = "";
    // At once, and then after each of the two waits a document may need.
    for (const now of [start, start, start + 5 * MINUTE, start + 10 * MINUTE]) {
      const input = { userId: w.userId, sessionId: upload.sessionId, now };
      const status = await uploadProgress(dbOf(w.shape), input);
      if (!status.ok) {
        last = "closed";
        break;
      }
      await send(w, status.value.uploads, upload.words);
      last = answer(await commit(w, index, now));
      if (last !== "upload_incomplete") break;
    }
    // Closed before, published now, or beaten by a version published since its base.
    expect(["closed", "ok", "version_conflict"], `${trail}\nupload ${index}`).toContain(last);
    if (last === "version_conflict") {
      const row = await current(w, upload.artifact);
      expect(row?.currentVersionId ?? row?.state, trail).toBeTruthy();
    }
  }
  expect(await holes(w), trail).toEqual([]);
}

/** A small seeded generator, so a failure is repeatable. */
function random(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function nextStep(rand: () => number, states: Awaited<ReturnType<typeof state>>): Step {
  const pick = <T>(list: T[]): T | undefined => list[Math.floor(rand() * list.length)];
  const live = states.artifacts.flatMap(([s], i) => (s === "active" ? [i] : []));
  const waiting = states.uploads.flatMap((s, i) => (s === "uploading" || s === "ready" ? [i] : []));
  const artifact = pick(live);
  const upload = pick(waiting);
  const space = Math.floor(rand() * 2);
  const word = Math.floor(rand() * WORDS.length);
  const land = (): Inside | null => {
    const other = pick(live);
    const roll = rand();
    if (roll < 0.35 && other !== undefined) return { do: "remove", artifact: other };
    if (roll < 0.45 && other !== undefined) return { do: "move", artifact: other, to: space };
    if (roll < 0.55) return { do: "release" };
    return null;
  };
  const roll = rand();
  if (upload !== undefined && roll < 0.4) {
    const twice = rand();
    if (twice < 0.15) return { do: "commit", upload, inside: { do: "commit", upload } };
    if (twice < 0.25) return { do: "commit", upload, inside: { do: "cancel", upload } };
    return { do: "commit", upload, inside: land() };
  }
  if (upload !== undefined && roll < 0.45) return { do: "cancel", upload };
  if (artifact === undefined || (roll < 0.7 && waiting.length < 3)) {
    return {
      do: "open",
      artifact: artifact !== undefined && rand() < 0.4 ? artifact : null,
      space,
      type: rand() < 0.7 ? "site" : "markdown",
      words: Array.from({ length: 1 + Math.floor(rand() * 3) }, () =>
        Math.floor(rand() * WORDS.length),
      ),
      forgets: rand() < 0.1,
      inside: land(),
    };
  }
  if (roll < 0.78) return { do: "remove", artifact, again: rand() < 0.4, fails: rand() < 0.2 };
  if (roll < 0.82) return { do: "move", artifact, to: space };
  if (roll < 0.86) return { do: "rollback", artifact, word };
  if (roll < 0.9) return { do: "suggest", artifact, word };
  if (roll < 0.94) return { do: "draft", artifact, word };
  return { do: pick(["rerender", "release", "clean"] as const) ?? "release" };
}

const seen = { steps: 0, published: 0, holes: 0, refused: 0, better: 0, server: 0 };

async function history(shape: Shape, seed: number) {
  const rand = random(seed);
  const [today, before] = [await newWorld(shape, false), await newWorld(shape, true)];
  const trail: string[] = [`${shape}, history ${seed}`];
  let now = NOW;
  let states = await state(today);
  for (let i = 0; i < 24; i += 1) {
    now += Math.floor(rand() * 8 * MINUTE);
    const step = nextStep(rand, states);
    const mine = await live(today, step, now);
    const theirs = await live(before, step, now);
    trail.push(`${JSON.stringify(step)} -> ${mine} | before: ${theirs}`);
    const said = trail.join("\n");
    // Whatever happened, no version of today's commit lacks a file.
    expect(await holes(today), said).toEqual([]);
    const lacking = (await holes(before)).length > 0;
    states = await state(today);
    const old = await state(before);
    seen.steps += 1;
    if (!lacking && mine === theirs && JSON.stringify(states) === JSON.stringify(old)) {
      if (mine === "ok" && step.do === "commit") seen.published += 1;
      if (mine === "published") seen.server += 1;
      continue;
    }
    // They part here, and only for one of these reasons.
    if (lacking) {
      seen.holes += 1;
    } else if (mine === theirs) {
      // Both refuse a document whose source is gone; before, that closed the upload too.
      expect(mine, said).toContain("upload_incomplete");
      seen.refused += 1;
    } else if (
      step.do === "commit" &&
      mine.startsWith("inside") &&
      step.inside &&
      "upload" in step.inside
    ) {
      // Two commits of one upload both succeed now; a cancelled one no longer publishes.
      const good = step.inside.do === "commit" ? "inside ok, ok" : "inside ok, upload_incomplete";
      expect([good, "inside ok, version_conflict"], said).toContain(mine);
      if (step.inside.do === "commit") {
        expect(mine, said).toBe(good);
        expect(states, said).toEqual(old);
      }
      seen.better += 1;
    } else {
      // A refusal of a file whose bytes may still be deleted, and nothing else.
      expect(mine, said).toContain("upload_incomplete");
      const owed = await dbOf(shape)
        .select({ id: schema.outbox.id })
        .from(schema.outbox)
        .where(eq(schema.outbox.topic, "delete_objects"));
      expect(step.do === "remove" || owed.length > 0, said).toBe(true);
      seen.refused += 1;
    }
    break;
  }
  await finish(today, now, trail.join("\n"));
  // An update whose artifact was deleted has nothing to publish: it expires, and gives all back.
  while ((await expireUploads(dbOf(shape), now + 25 * 60 * MINUTE)).processed > 0);
  const finished = await state(today);
  const said = trail.join("\n");
  for (const space of finished.spaces) expect(space, said).toMatchObject({ reserved: 0, open: 0 });
}

describe.each(["one database", "a separate region"] as const)("in %s", (shape) => {
  it.each(Array.from({ length: 4 }, (_, i) => i))(
    "publishes whatever the commit before did, whole (histories %i)",
    async (group) => {
      for (let n = 0; n < 3; n += 1) await history(shape, 1_000 * (group + 1) + n);
    },
    120_000,
  );
});

it("met what sets the two commits apart on the way", () => {
  console.log(`SEEN ${JSON.stringify(seen)}`);
  expect(seen.published).toBeGreaterThan(20);
  expect(seen.holes + seen.refused).toBeGreaterThan(0);
  expect(seen.better).toBeGreaterThan(0);
});
