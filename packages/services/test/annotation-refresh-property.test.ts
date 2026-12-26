// A client that walks a filter and then refreshes with its cursor holds exactly what one that is
// told of every changed thread holds, over random histories run through the real use cases.
import { env } from "cloudflare:test";
import type { AnnotationThreadState, AnnotationThreadView } from "@portifact/contracts";
import { describe, expect, it } from "vitest";
import { updateAccess } from "../src/access.ts";
import {
  createAnnotationThread,
  deleteAnnotationThread,
  deleteOwnAnnotationMessage,
  listAnnotations,
  moderateAnnotationMessage,
  replyToAnnotationThread,
  setAnnotationThreadState,
} from "../src/annotations.ts";
import { acceptSuggestion } from "../src/suggestion-accept.ts";
import { planSuggestion } from "../src/suggestion-plans.ts";
import { submitSuggestion } from "../src/suggestions.ts";
import { rollbackArtifact } from "../src/versions.ts";
import { db, MINUTE, NOW, user, value } from "./fixtures.ts";
import {
  artifactOf,
  currentText,
  DOC,
  DOMAIN,
  humanCheck,
  publishDoc,
  republish,
  runJobs,
  textOp,
  thread,
} from "./suggestion-support.ts";

/** A small seeded generator, so a failure names the seed that reproduces it. */
function random(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Filter = { version: string; state?: AnnotationThreadState };

/** What one client holds, by its own cursor. */
interface Held {
  cursor?: string;
  threads: Map<string, AnnotationThreadView>;
}

/** The client under test, and the one that filters a wider list itself. */
interface Pair {
  narrow: Held;
  wide: Held;
}

/** Follows every page from the client's cursor; `keep` is the filter a wider list applies itself. */
async function refresh(
  held: Held,
  input: { userId: string; artifactId: string; now: number; limit: number } & Filter,
  keep: (view: AnnotationThreadView, current: string | null) => boolean = () => true,
): Promise<number> {
  let dropped = 0;
  for (;;) {
    const page = value(
      await listAnnotations(db(), {
        ...input,
        ...(held.cursor === undefined ? {} : { cursor: held.cursor }),
      }),
    );
    for (const id of page.removed) if (held.threads.delete(id)) dropped++;
    for (const view of page.threads) {
      if (keep(view, page.currentVersionId)) held.threads.set(view.id, view);
      else held.threads.delete(view.id);
    }
    held.cursor = page.cursor;
    if (!page.hasMore) return dropped;
  }
}

async function history(seed: number, steps: number) {
  const rand = random(seed);
  const pick = <T>(items: readonly T[]): T | undefined => items[Math.floor(rand() * items.length)];
  const owner = await user("Owner");
  const readers = [await user("Ada"), await user("Bea")];
  let doc = await publishDoc(owner.id);
  const { artifactId } = doc;
  let now = NOW;
  const access = (change: Parameters<typeof updateAccess>[1]["change"]) =>
    updateAccess(db(), { userId: owner.id, artifactId, change, now });
  for (const reader of readers) value(await access({ addReaders: [reader.email] }));
  const versions = [doc.versionId];
  const known = new Set<string>();
  const messages = new Map<string, string>();
  let carried = 0;

  const note = (view: AnnotationThreadView) => {
    known.add(view.id);
    for (const message of view.messages) messages.set(message.id, message.author?.id ?? "");
  };
  const moved = async () => {
    const current = (await artifactOf(artifactId))?.currentVersionId as string;
    if (current !== doc.versionId) versions.push(current);
    doc = { ...doc, versionId: current };
    const before = await Promise.all([...known].map(thread));
    await runJobs("suggestion_carry", artifactId, now);
    const after = await Promise.all([...known].map(thread));
    carried += after.filter((row, i) => row?.versionId !== before[i]?.versionId).length;
  };
  /** One random action; those the rules refuse at this moment change nothing. */
  const act = async () => {
    now += 7 * MINUTE;
    const anyone = pick([owner, ...readers]) as { id: string };
    const as = { userId: anyone.id, artifactId, now };
    const mine = { ...as, userId: owner.id };
    const threadId = pick([...known]) ?? "none";
    const [messageId, author] = pick([...messages]) ?? ["none", owner.id];
    const roll = rand();
    if (roll < 0.22) {
      const made = await createAnnotationThread(db(), {
        ...as,
        humanCheck,
        versionId: doc.versionId,
        target: { schema: 1, path: doc.path, anchor: { kind: "document" } },
        body: "Comment",
      });
      if (made.ok) note(made.value);
    } else if (roll < 0.42) {
      const made = await replyToAnnotationThread(db(), {
        ...as,
        humanCheck,
        threadId,
        body: "Reply",
      });
      if (made.ok) note(made.value);
    } else if (roll < 0.54) {
      const state = rand() < 0.6 ? "resolved" : "open";
      await setAnnotationThreadState(db(), { ...mine, threadId, state });
    } else if (roll < 0.58) {
      await deleteAnnotationThread(db(), { ...mine, threadId });
    } else if (roll < 0.62) {
      await deleteOwnAnnotationMessage(db(), { ...as, userId: author, messageId });
    } else if (roll < 0.65) {
      await moderateAnnotationMessage(db(), { ...mine, messageId, action: "hide" });
    } else if (roll < 0.79) {
      const body = await currentText(artifactId, doc.path);
      if (!body.includes("Second")) return;
      const made = await submitSuggestion(db(), {
        ...as,
        humanCheck,
        versionId: doc.versionId,
        edit: { operations: [textOp(doc, body, "Second", "Next")] },
        body: "Fix",
      });
      if (!made.ok) return;
      note(made.value);
      // Planned, so a new version carries it; one never planned is outdated where it is.
      const planning = { ...mine, threadId: made.value.id, contentDomain: DOMAIN };
      const plan = await planSuggestion(db(), env.ARTIFACTS, planning);
      if (plan.ok && rand() < 0.15) {
        await acceptSuggestion(db(), env.ARTIFACTS, { ...planning, digest: plan.value.digest });
        await runJobs("suggestion_accept", artifactId, now);
        await moved();
      }
    } else if (roll < 0.89) {
      doc = { ...doc, ...(await republish(owner.id, doc, `${DOC}\nRevision ${now}.\n`, now)) };
      versions.push(doc.versionId);
      await moved();
    } else if (roll < 0.94) {
      await rollbackArtifact(db(), {
        ...mine,
        versionId: pick(versions) as string,
        baseVersionId: doc.versionId,
      });
      await moved();
    } else {
      value(await access({ commentVisibility: rand() < 0.5 ? "owner" : "everyone" }));
    }
  };

  const clients = new Map<string, Pair>();
  let dropped = 0;
  /** Refreshes a client by its filter and one that applies the filter to a wider list itself. */
  const compare = async (userId: string, filter: Filter, wider: Filter) => {
    const key = JSON.stringify([userId, filter]);
    const client: Pair = clients.get(key) ?? {
      narrow: { threads: new Map() },
      wide: { threads: new Map() },
    };
    clients.set(key, client);
    const limit = 1 + Math.floor(rand() * 4);
    const as = { userId, artifactId, now, limit };
    dropped += await refresh(client.narrow, { ...as, ...filter });
    await refresh(client.wide, { ...as, ...wider }, (view, current) => {
      const version = filter.version === "current" ? current : filter.version;
      return (
        (version === "all" || view.versionId === version) &&
        (filter.state === undefined || view.state === filter.state)
      );
    });
    const sorted = (held: Held) =>
      [...held.threads.values()].sort((a, b) => a.id.localeCompare(b.id));
    expect(sorted(client.narrow), `seed ${seed}, ${key}`).toEqual(sorted(client.wide));
    expect(client.narrow.cursor).toBe(client.wide.cursor);
  };

  for (let step = 1; step <= steps; step++) {
    await act();
    if (step % 5 !== 0) continue;
    for (const state of [undefined, "open", "resolved"] as const) {
      const of = (version: string): Filter => ({ version, ...(state ? { state } : {}) });
      // The owner may list every version, so the wider list is all of them.
      for (const version of ["current", ...versions]) {
        if (rand() < 0.6) await compare(owner.id, of(version), { version: "all" });
      }
      // A reader lists only the current version, by its ID or as `current`, which is never narrowed.
      for (const reader of readers) {
        await compare(reader.id, of(doc.versionId), { version: "current" });
      }
    }
  }
  return { carried, dropped };
}

describe("refreshing by a cursor", () => {
  it.each([1, 2, 3])("ends where a client told of every change ends, seed %i", async (seed) => {
    const { carried, dropped } = await history(seed, 30);
    // The history moved threads between versions and made clients drop some.
    expect(carried).toBeGreaterThan(0);
    expect(dropped).toBeGreaterThan(0);
  });
});
