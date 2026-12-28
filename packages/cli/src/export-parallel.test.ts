// portifact export side by side: the limits the whole run shares, a server that refuses the load,
// and a folder that is the same, and resumes the same, whatever order the answers come in.
import { createHash } from "node:crypto";
import { cpSync, existsSync, readFileSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { ExportManifest } from "@portifact/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FEW_CONNECTIONS_ENV } from "./ramp.ts";
import { READS_AT_ONCE } from "./reads.ts";
import { SafeFolder } from "./safe-folder.ts";
import { type FakeServer, startFakeServer } from "./testing/fake-server.ts";
import { createHarness, type Harness } from "./testing/harness.ts";
import { networkOf } from "./testing/network.ts";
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
  vi.restoreAllMocks();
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

/**
 * How many reads and downloads are on their way when each request is sent. `refuse` answers every
 * read sent beside another.
 */
function watch(refuse?: () => Response) {
  const seen: { reads: number; downloads: number }[] = [];
  const now = { reads: 0, downloads: 0 };
  const network = networkOf(h);
  const real = h.runtime.fetch;
  h.runtime.fetch = (async (input: string, init: RequestInit) => {
    const kind = isStorage(String(input)) ? "downloads" : "reads";
    now[kind] += 1;
    seen.push({ ...now });
    const second = kind === "reads" && now.reads > 1;
    try {
      return await network.answer(async () => (second && refuse ? refuse() : real(input, init)));
    } finally {
      now[kind] -= 1;
    }
  }) as typeof fetch;
  return seen;
}

describe("portifact export side by side", () => {
  it("reads a few artifacts at once, and downloads more as the network keeps up", async () => {
    const artifacts = seed(40, 1, 6);
    const seen = watch();
    const out = join(h.workspace, "export");
    expect((await h.invoke("export", out)).code).toBe(0);
    const peak = (of: "reads" | "downloads") => Math.max(...seen.map((r) => r[of]));
    expect(peak("reads")).toBe(READS_AT_ONCE);
    const downloads = seen.map((r) => r.downloads).filter((count) => count > 0);
    expect(Math.max(...downloads.slice(0, 2 * TRANSFER_LIMITS.anySize))).toBeLessThanOrEqual(
      TRANSFER_LIMITS.anySize,
    );
    expect(peak("downloads")).toBeGreaterThan(TRANSFER_LIMITS.anySize);
    expect(peak("downloads")).toBeLessThanOrEqual(TRANSFER_LIMITS.small);
    expect((await manifestOf(out)).totals.artifacts).toBe(artifacts.length);
  });

  it(`does one thing after another with ${FEW_CONNECTIONS_ENV}`, async () => {
    const artifacts = seed(6, 2, 9);
    h.runtime.env = { ...h.runtime.env, [FEW_CONNECTIONS_ENV]: "1" };
    const seen = watch();
    const out = join(h.workspace, "export");
    expect((await h.invoke("export", out)).code).toBe(0);
    // An artifact's files a few at a time, then the parts of its records side by side.
    expect(Math.max(...seen.map((sent) => sent.downloads))).toBe(TRANSFER_LIMITS.anySize);
    expect(seen.filter((sent) => sent.downloads > 0 && sent.reads > 0)).toEqual([]);
    const links = server.requests.flatMap(
      (r) => /artifacts\/(\w+)\/versions\/\w+\/download/.exec(r.path)?.[1] ?? [],
    );
    expect(links.filter((id, i) => id !== links[i - 1])).toHaveLength(artifacts.length);
  });

  it("does not take a slow disk for a network without answer", async () => {
    seed(30, 1, 8);
    const seen = watch();
    const { temporary } = SafeFolder.prototype;
    // Long enough for the clock to go on to whatever is waited for.
    vi.spyOn(SafeFolder.prototype, "temporary").mockImplementation(async function (
      this: SafeFolder,
    ) {
      await new Promise((resolve) => setTimeout(resolve, 25));
      return temporary.call(this);
    });
    expect((await h.invoke("export", join(h.workspace, "export"))).code).toBe(0);
    // Every file came the first time, side by side to the end.
    expect(server.api.gets).toHaveLength(30 * 8);
    expect(Math.max(...seen.map((sent) => sent.downloads))).toBeGreaterThan(8);
  });

  it("asks once for what is refused, and goes on with the rest side by side", async () => {
    const artifacts = seed(30, 2, 6);
    const held = artifacts[12]?.id as string;
    const seen = watch();
    let refused = 0;
    const real = h.runtime.fetch;
    h.runtime.fetch = (async (input: string, init: RequestInit) => {
      if (!String(input).includes(`/artifacts/${held}/versions/`)) return real(input, init);
      refused += 1;
      return Response.json({ error: { code: "forbidden", message: "No." } }, { status: 403 });
    }) as typeof fetch;
    const out = join(h.workspace, "export");
    expect((await h.invoke("export", out)).code).toBe(0);
    const { artifacts: listed, complete } = await manifestOf(out);
    expect(complete).toBe(true);
    expect(listed.filter((a) => a.skipped).map((a) => [a.id, a.skipped])).toEqual([
      [held, "forbidden"],
    ]);
    // Its two versions at most, each asked for once.
    expect(refused).toBeLessThanOrEqual(2);
    // The refusal was no sign of a network that takes less.
    const after = seen.slice(-120).map((sent) => sent.downloads);
    expect(Math.max(...after)).toBeGreaterThan(TRANSFER_LIMITS.anySize);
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

    let refused = 0;
    watch(() => {
      refused += 1;
      return new Response(JSON.stringify(body), { status });
    });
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
