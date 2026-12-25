// portifact export side by side: the limits the whole run shares, a server that refuses the load,
// and a folder that is the same, and resumes the same, whatever order the answers come in.
import { createHash } from "node:crypto";
import { cpSync, existsSync, readFileSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { ExportManifest } from "@portifact/contracts";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { READS_AT_ONCE } from "./reads.ts";
import { type FakeServer, startFakeServer } from "./testing/fake-server.ts";
import { createHarness, type Harness } from "./testing/harness.ts";
import { TRANSFER_LIMITS } from "./transfers.ts";

let server: FakeServer;
let h: Harness;
let onFetch: (url: string) => void;

beforeEach(async () => {
  onFetch = () => {};
  server = await startFakeServer();
  h = await createHarness({
    server,
    // A copied folder holds the lock of the run it was copied from, as a killed run leaves it.
    processAlive: () => false,
    beforeFetch: (url) => onFetch(url),
  });
  h.signIn();
});

afterEach(async () => {
  await h.cleanup();
  await server.close();
});

const sha = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");
const isStorage = (url: string) => url.includes("/r2/");

/** `count` artifacts, each with `versions` versions of `files` files. */
function seed(count: number, versions = 1, files = 1) {
  server.api.audit.set("personal", []);
  return Array.from({ length: count }, (_, a) => {
    const artifact = server.api.seed({ type: "site", currentVersionId: null, versions: 0 });
    for (let v = 0; v < versions; v += 1) {
      h.advance(1_000);
      const published = Object.fromEntries(
        Array.from({ length: files }, (_, f) => [f ? `f${f}.txt` : "index.html", `${a} ${v} ${f}`]),
      );
      server.api.seedVersion(artifact, {
        published,
        ...(v % 2 ? { source: { "src/a.md": `source ${a} ${v}` } } : {}),
      });
    }
    server.api.accessLogs.set(
      artifact.id,
      Array.from({ length: a % 3 }, (_, i) => ({
        email: `reader${i}@example.com`,
        openedAt: "2026-11-10T10:00:00.000Z",
      })),
    );
    return artifact;
  });
}

/** Every file under `out` with its bytes' SHA-256. */
async function tree(out: string): Promise<Record<string, string>> {
  const entries = await readdir(out, { recursive: true, withFileTypes: true });
  const files: Record<string, string> = {};
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    files[path.slice(out.length + 1)] = sha(await readFile(path));
  }
  return files;
}

async function manifestOf(out: string) {
  return ExportManifest.parse(JSON.parse(await readFile(join(out, "manifest.json"), "utf8")));
}

/** Counts requests `matches` picks, and holds them until `together` are in flight, once. */
function hold(matches: (url: string) => boolean, together: number) {
  const seen = { peak: 0 };
  let inFlight = 0;
  let open: () => void = () => {};
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  const real = h.runtime.fetch;
  h.runtime.fetch = (async (input: string, init: RequestInit) => {
    if (!matches(String(input))) return real(input, init);
    inFlight += 1;
    seen.peak = Math.max(seen.peak, inFlight);
    if (inFlight === together) open();
    try {
      await opened;
      return await real(input, init);
    } finally {
      inFlight -= 1;
    }
  }) as typeof fetch;
  return seen;
}

describe("portifact export side by side", () => {
  it("reads several artifacts at once, never more than the lane allows", async () => {
    const artifacts = seed(20);
    const reads = hold((url) => /\/artifacts\/[^/]+\/versions\?/.test(url), READS_AT_ONCE);
    const parts = hold((url) => /\/artifacts\/[^/?]+(\/|$)/.test(url), READS_AT_ONCE);
    const out = join(h.workspace, "export");
    expect((await h.invoke("export", out)).code).toBe(0);
    expect(reads.peak).toBe(READS_AT_ONCE);
    expect(parts.peak).toBe(READS_AT_ONCE);
    expect((await manifestOf(out)).totals.artifacts).toBe(artifacts.length);
  });

  it("moves the files of every artifact under one budget", async () => {
    seed(12, 1, 6);
    const downloads = hold(isStorage, TRANSFER_LIMITS.small);
    expect((await h.invoke("export", join(h.workspace, "export"))).code).toBe(0);
    expect(downloads.peak).toBe(TRANSFER_LIMITS.small);
  });

  it("writes the same folder whatever order the answers come in", async () => {
    const artifacts = seed(9, 3, 3);
    const first = join(h.workspace, "first");
    expect((await h.invoke("export", first)).code).toBe(0);
    const expected = await tree(first);
    const listed = (await manifestOf(first)).artifacts;
    expect(listed.map((a) => a.id).sort()).toEqual(artifacts.map((a) => a.id).sort());
    for (const artifact of listed) {
      expect(artifact.versions.map((v) => v.number)).toEqual([3, 2, 1]);
    }

    let random = 5;
    const real = h.runtime.fetch;
    h.runtime.fetch = (async (input: string, init: RequestInit) => {
      random = (random * 1_103_515_245 + 12_345) % 2_147_483_648;
      const wait = random % 12;
      const response = await real(input, init);
      await new Promise((resolve) => setTimeout(resolve, wait));
      return response;
    }) as typeof fetch;
    for (const name of ["second", "third"]) {
      const out = join(h.workspace, name);
      expect((await h.invoke("export", out)).code).toBe(0);
      expect(await tree(out)).toEqual(expected);
    }
  });

  it.each([
    ["429", 429, { error: { code: "rate_limited", message: "Wait." } }],
    ["a bare 503", 503, "busy"],
  ])("skips nothing when the server answers %s to more than one read", async (_, status, body) => {
    seed(12, 2);
    const plain = join(h.workspace, "plain");
    expect((await h.invoke("export", plain)).code).toBe(0);

    let inFlight = 0;
    let refused = 0;
    const real = h.runtime.fetch;
    h.runtime.fetch = (async (input: string, init: RequestInit) => {
      if (isStorage(String(input))) return real(input, init);
      inFlight += 1;
      try {
        if (inFlight > 1) {
          refused += 1;
          await new Promise((resolve) => setImmediate(resolve));
          return new Response(JSON.stringify(body), { status });
        }
        return await real(input, init);
      } finally {
        inFlight -= 1;
      }
    }) as typeof fetch;
    const out = join(h.workspace, "refused");
    const result = await h.invoke("export", out);
    expect(result.stderr).not.toContain("Skipped");
    expect(result.code).toBe(0);
    expect(refused).toBeGreaterThan(0);
    const { artifacts, totals, complete } = await manifestOf(out);
    expect(complete).toBe(true);
    expect(artifacts.filter((a) => a.skipped || "skipped" in a.records)).toEqual([]);
    expect(totals).toEqual((await manifestOf(plain)).totals);
  });

  it("waits out a request limit that comes back with time", async () => {
    seed(12);
    // 20 requests, then one more for every second that passes.
    const start = h.runtime.now();
    let used = 0;
    const real = h.runtime.fetch;
    h.runtime.fetch = (async (input: string, init: RequestInit) => {
      if (isStorage(String(input))) return real(input, init);
      if (used >= 20 + 6 * ((h.runtime.now() - start) / 1_000)) {
        const error = { code: "rate_limited", message: "Wait." };
        return new Response(JSON.stringify({ error }), { status: 429 });
      }
      used += 1;
      return real(input, init);
    }) as typeof fetch;
    const out = join(h.workspace, "export");
    expect((await h.invoke("export", out)).code).toBe(0);
    expect((await manifestOf(out)).artifacts.filter((a) => "skipped" in a.records)).toEqual([]);
    expect(h.sleeps.length).toBeGreaterThan(0);
  });

  it("lists in the journal only records in place, and resumes from any moment", async () => {
    seed(6, 2, 2);
    const whole = join(h.workspace, "whole");
    expect((await h.invoke("export", whole)).code).toBe(0);
    const expected = await tree(whole);

    const out = join(h.workspace, "export");
    const journal = join(out, ".portifact-export-records.json");
    const copies: string[] = [];
    let requests = 0;
    let listed = 0;
    onFetch = () => {
      requests += 1;
      if (existsSync(journal)) {
        const { records } = JSON.parse(readFileSync(journal, "utf8")) as {
          records: Record<string, { size: number; sha256: string }>;
        };
        const entries = Object.entries(records);
        // An entry once written stays: a slower write never replaces a newer one.
        expect(entries.length).toBeGreaterThanOrEqual(listed);
        listed = entries.length;
        for (const [id, entry] of entries) {
          const bytes = readFileSync(join(out, "artifacts", id, "records.json"));
          expect({ size: bytes.length, sha256: sha(bytes) }).toEqual(entry);
        }
      }
      // What a kill at this moment leaves on disk.
      if (existsSync(out) && requests % 11 === 0) {
        const copy = join(h.workspace, `killed-${requests}`);
        cpSync(out, copy, { recursive: true });
        copies.push(copy);
      }
    };
    expect((await h.invoke("export", out)).code).toBe(0);
    onFetch = () => {};
    expect(listed).toBeGreaterThan(0);
    expect(copies.length).toBeGreaterThan(5);
    for (const copy of copies) {
      expect((await h.invoke("export", copy)).code).toBe(0);
      expect(await tree(copy)).toEqual(expected);
    }
  });

  it("tells the failure that stopped it, once, whatever was waiting", async () => {
    const artifacts = seed(12, 3, 4);
    for (const broken of [0, 5, 11]) {
      const wrong = sha(`${broken} 1 2`);
      expect(artifacts[broken]).toBeDefined();
      server.faults.push({
        method: "GET",
        path: new RegExp(`^/r2/objects/.*${wrong}`),
        reply: { status: 404, body: Buffer.from("gone") },
      });
      const out = join(h.workspace, `broken-${broken}`);
      const result = await h.invoke("export", out, "--json");
      expect(result.code).toBe(1);
      expect(JSON.parse(result.stdout).error).toMatchObject({
        code: "download_failed",
        message: expect.stringContaining("f2.txt"),
      });
      expect(result.stderr.match(/run the same command again to resume/g)).toHaveLength(1);
      expect(existsSync(join(out, "manifest.json"))).toBe(false);
      expect(existsSync(join(out, ".portifact-export.lock"))).toBe(false);
      expect(await readdir(join(out, ".portifact-tmp"))).toEqual([]);
    }
  });

  it("refreshes a token that ends midway once for every read that needs it", async () => {
    seed(10);
    let revoked = false;
    onFetch = (url) => {
      if (revoked || !url.includes("/access-log")) return;
      revoked = true;
      for (const token of server.accessTokens.values()) token.revoked = true;
    };
    const out = join(h.workspace, "export");
    expect((await h.invoke("export", out)).code).toBe(0);
    expect(revoked).toBe(true);
    const refreshes = server.requests.filter((r) => r.form.grant_type === "refresh_token");
    expect(refreshes).toHaveLength(1);
    expect((await manifestOf(out)).complete).toBe(true);
  });
});
