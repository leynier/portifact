// An artifact the operator holds (docs/operations.md, "Legal holds"): the server refuses its
// content to the people who manage it, and the export of everything else goes on.
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ArtifactRecords, ExportManifest } from "@portifact/contracts";
import { HELD_MESSAGE } from "@portifact/domain";
import { afterEach, beforeEach, expect, it } from "vitest";
import type { FakeArtifact } from "./testing/fake-api.ts";
import { type FakeServer, startFakeServer } from "./testing/fake-server.ts";
import { createHarness, type Harness } from "./testing/harness.ts";

let server: FakeServer;
let h: Harness;

beforeEach(async () => {
  server = await startFakeServer();
  h = await createHarness({ server });
  h.signIn();
  server.api.audit.set("personal", []);
});

afterEach(async () => {
  await h.cleanup();
  await server.close();
});

function seed(versions: number): FakeArtifact {
  const artifact = server.api.seed({ type: "site", currentVersionId: null, versions: 0 });
  for (let v = 1; v <= versions; v += 1) {
    h.advance(1_000);
    server.api.seedVersion(artifact, { published: { "index.html": `${artifact.id} ${v}` } });
  }
  return artifact;
}

/** Refuses what the services refuse of a held artifact, from its download number `from` on. */
function hold(artifact: FakeArtifact, from = 1) {
  const content =
    /\/(versions\/[^/]+\/download|access-log|stats|review\/status|annotations\/.+|changes)$/;
  let downloads = 0;
  const real = h.runtime.fetch;
  h.runtime.fetch = (async (input: string, init: RequestInit) => {
    const { pathname } = new URL(String(input));
    if (!pathname.includes(`/artifacts/${artifact.id}/`) || !content.test(pathname)) {
      return real(input, init);
    }
    if (pathname.endsWith("/download")) downloads += 1;
    if (downloads < from) return real(input, init);
    const error = { code: "forbidden", message: HELD_MESSAGE };
    return Response.json({ error }, { status: 403 });
  }) as typeof fetch;
}

async function manifestOf(out: string) {
  return ExportManifest.parse(JSON.parse(await readFile(join(out, "manifest.json"), "utf8")));
}

it("exports the rest of the space and skips the held artifact in the server's words", async () => {
  const others = [seed(2), seed(1)];
  const held = seed(3);
  others.push(seed(2));
  hold(held);
  const out = join(h.workspace, "export");
  const result = await h.invoke("export", out);

  // A refusal is a listed skip, as everywhere in the export: complete, exit 0.
  expect(result.code).toBe(0);
  expect(result.stdout).toContain(`Skipped ${held.id}: ${HELD_MESSAGE}\n`);
  expect(result.stdout + result.stderr).not.toMatch(/\bhold|\bheld|legal/i);
  const manifest = await manifestOf(out);
  expect(manifest.complete).toBe(true);
  const entry = manifest.artifacts.find((a) => a.id === held.id);
  expect(entry).toMatchObject({
    skipped: "forbidden",
    versions: [],
    accessLog: { skipped: "forbidden" },
    records: { file: `artifacts/${held.id}/records.json` },
  });
  expect(existsSync(join(out, "artifacts", held.id, "v1"))).toBe(false);
  const records = ArtifactRecords.parse(
    JSON.parse(await readFile(join(out, "artifacts", held.id, "records.json"), "utf8")),
  );
  for (const part of ["approvalReview", "analytics", "comments", "commentHistory"] as const) {
    expect(records[part], part).toEqual({ skipped: "forbidden" });
  }
  for (const other of others) {
    const exported = manifest.artifacts.find((a) => a.id === other.id);
    expect(exported?.skipped).toBeUndefined();
    expect(exported?.versions).toHaveLength(server.api.versions.get(other.id)?.length ?? 0);
  }
});

it("keeps what it had when the hold comes in the middle, and says so in --json", async () => {
  const held = seed(12);
  hold(held, 4);
  const out = join(h.workspace, "export");
  const result = await h.invoke("export", out, "--json");
  expect(result.code).toBe(0);
  expect(JSON.parse(result.stdout)).toMatchObject({
    complete: true,
    skipped: [{ id: held.id, reason: "forbidden", message: HELD_MESSAGE }],
    missing: [],
  });
  const [entry] = (await manifestOf(out)).artifacts;
  expect(entry?.skipped).toBe("forbidden");
  expect(entry?.versions).toHaveLength(3);
});
