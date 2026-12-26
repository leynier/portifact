// An export that says it is complete is: its folder is the one a one-at-a-time export writes, also
// after being killed, and anything that goes missing on the way is named and exits 8.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, rmSync, truncateSync } from "node:fs";
import { mkdir, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ExportManifest, OAuthScope } from "@portifact/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Intended, missingFromExport } from "./export-check.ts";
import { SafeFolder } from "./safe-folder.ts";
import { listItemOf } from "./testing/fake-api.ts";
import { type FakeServer, startFakeServer } from "./testing/fake-server.ts";
import { createHarness, type Harness } from "./testing/harness.ts";
import { plainExport } from "./testing/plain-export.ts";

let server: FakeServer;
let h: Harness;
let onFetch: (url: string) => void;

beforeEach(async () => {
  onFetch = () => {};
  server = await startFakeServer();
  h = await createHarness({ server, beforeFetch: (url) => onFetch(url) });
  h.signIn();
  server.api.audit.set("personal", []);
});

afterEach(async () => {
  vi.restoreAllMocks();
  await h.cleanup();
  await server.close();
});

const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

/** A fixed sequence (a linear congruential generator), so a failure repeats. */
function numbers(seed: number) {
  let state = seed;
  return (below: number) => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return Math.floor((state / 2_147_483_648) * below);
  };
}

/** A space with a bit of everything an export holds, different for each seed. */
function mixedSpace(seed: number, count: number) {
  const below = numbers(seed);
  const bytes = (max: number) => Buffer.alloc(below(max), `${below(1e9)} `);
  return Array.from({ length: count }, (_, a) => {
    const artifact = server.api.seed({ type: "site", currentVersionId: null, versions: 0 });
    for (let v = below(4); v >= 0; v -= 1) {
      h.advance(1_000);
      const published: Record<string, Buffer> = { "index.html": bytes(400) };
      for (let f = below(6); f > 0; f -= 1)
        published[`${["", "a/", "a/b c/"][f % 3]}${f}.txt`] = bytes(9_000);
      server.api.seedVersion(artifact, {
        published,
        ...(below(3) === 0 ? { source: { "src/index.md": bytes(300) } } : {}),
      });
    }
    server.api.accessLogs.set(
      artifact.id,
      Array.from({ length: below(3) * 60 }, (_, i) => ({
        email: `reader${i}@example.com`,
        openedAt: "2026-11-01T10:00:00.000Z",
      })),
    );
    if (a % 3 === 0)
      comment(artifact.id, artifact.currentVersionId ?? "", bytes(5_000), a % 2 === 0);
    if (a % 4 === 1) server.changes.forbidden.add(artifact.id);
    if (a % 5 === 2) {
      server.annotations.history.set(
        artifact.id,
        Array.from({ length: 400 + below(400) }, (_, i) => ({
          seq: i + 1,
          threadId: "th_1",
          messageId: null,
          kind: "thread_created" as const,
          actor: null,
          at: "2026-11-01T00:00:00.000Z",
        })),
      );
    }
    return artifact;
  });
}

/** A thread with a file, and with another one the server no longer has. */
function comment(artifactId: string, versionId: string, bytes: Buffer, withLost: boolean) {
  const author = { id: "u_ada", name: "Ada", image: null };
  const at = "2026-11-01T00:00:00.000Z";
  const view = {
    id: `att_${artifactId}`,
    name: "notes.txt",
    contentType: "text/plain" as const,
    size: bytes.length,
    sha256: sha(bytes),
  };
  const lost = { ...view, id: `lost_${artifactId}` };
  server.annotations.attachments.set(view.id, { artifactId, view, bytes });
  server.annotations.threads.set(`th_${artifactId}`, {
    artifactId,
    seq: 1,
    id: `th_${artifactId}`,
    versionId,
    current: true,
    path: "index.html",
    target: { schema: 1, path: "index.html", anchor: { kind: "document" } },
    state: "open",
    author,
    own: false,
    byOwner: false,
    revision: 1,
    createdAt: at,
    updatedAt: at,
    resolvedAt: null,
    messages: [
      {
        id: `m_${artifactId}`,
        author,
        own: false,
        state: "visible",
        body: "See the file",
        revision: 1,
        createdAt: at,
        editedAt: null,
        attachments: withLost ? [view, lost] : [view],
      },
    ],
  });
}

/** Every file under `out` with the SHA-256 of its bytes. */
async function tree(out: string): Promise<Record<string, string>> {
  const files: Record<string, string> = {};
  for (const entry of await readdir(out, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    files[path.slice(out.length + 1).replaceAll("\\", "/")] = sha(await readFile(path));
  }
  return files;
}

async function plainTree(): Promise<Record<string, string>> {
  const { accessToken } = server.issue([...OAuthScope.options]);
  const files = await plainExport(server.origin, accessToken, h.runtime.now());
  return Object.fromEntries([...files].map(([path, bytes]) => [path, sha(bytes)]));
}

async function manifestOf(out: string) {
  return ExportManifest.parse(JSON.parse(await readFile(join(out, "manifest.json"), "utf8")));
}

const notFound = {
  status: 404,
  body: Buffer.from(JSON.stringify({ error: { code: "not_found", message: "Gone." } })),
};

describe("a complete export", () => {
  it.each([3, 11, 29])(
    "is the folder of a one-at-a-time export, byte by byte (space %i)",
    async (seed) => {
      mixedSpace(seed, 9);
      const expected = await plainTree();
      // Answers come back in another order than they were asked for.
      const below = numbers(seed);
      const real = h.runtime.fetch;
      h.runtime.fetch = (async (input: string, init: RequestInit) => {
        const wait = below(8);
        const response = await real(input, init);
        await new Promise((resolve) => setTimeout(resolve, wait));
        return response;
      }) as typeof fetch;
      const out = join(h.workspace, "export");
      expect((await h.invoke("export", out)).code).toBe(0);
      expect(await tree(out)).toEqual(expected);
    },
  );

  it.skipIf(process.platform === "win32")(
    "is the same folder after real processes were stopped in the middle",
    async () => {
      mixedSpace(7, 9);
      const expected = await plainTree();
      const out = join(h.workspace, "export");
      const program = fileURLToPath(new URL("./testing/export-process.ts", import.meta.url));
      const tokens = JSON.stringify(server.issue([...OAuthScope.options]));
      /** Runs the command, stopped with `signal` when it sends its request number `at`. */
      const run = (signal?: NodeJS.Signals, at = 0) =>
        new Promise<number | string | null>((resolve, reject) => {
          const args = [program, server.origin, tokens, String(h.runtime.now()), out];
          const child = spawn("bun", args, { stdio: "ignore" });
          const from = server.requests.length;
          const push = server.requests.push;
          server.requests.push = (...requests) => {
            const length = push.apply(server.requests, requests);
            if (signal && length - from === at) child.kill(signal);
            return length;
          };
          child.on("error", reject);
          child.on("exit", (code, killed) => {
            server.requests.push = push;
            resolve(killed ?? code);
          });
        });

      await mkdir(h.workspace, { recursive: true });
      const below = numbers(7);
      for (const signal of ["SIGKILL", "SIGTERM", "SIGKILL", "SIGINT", "SIGKILL"] as const) {
        const ended = await run(signal, 15 + below(45));
        expect(ended).toBe({ SIGKILL: "SIGKILL", SIGTERM: 143, SIGINT: 130 }[signal]);
        const journal = join(out, ".portifact-export-records.json");
        const text = await readFile(journal, "utf8").catch(() => '{"records":{}}');
        const { records } = JSON.parse(text) as { records: Record<string, { sha256: string }> };
        for (const [id, { sha256 }] of Object.entries(records)) {
          expect(sha(readFileSync(join(out, "artifacts", id, "records.json")))).toBe(sha256);
        }
      }
      expect(await run()).toBe(0);
      expect(await tree(out)).toEqual(expected);
    },
  );
});

describe("the last check of an export", () => {
  it("names a file of any kind lost or cut short after it was written, and a rerun completes it", async () => {
    const [artifact] = mixedSpace(5, 1);
    server.api.seedVersion(artifact as NonNullable<typeof artifact>, {
      published: { "index.html": "page" },
      source: { "a.md": "source" },
    });
    const expected = await plainTree();
    const root = `artifacts/${artifact?.id}`;
    const number = server.api.versions.get(artifact?.id ?? "")?.at(-1)?.number;
    for (const [file, damage] of [
      [`${root}/v${number}/published/index.html`, "lost"],
      [`${root}/v${number}/source/a.md`, "cut"],
      [`${root}/access-log.jsonl`, "lost"],
      [`${root}/records.json`, "cut"],
      [`${root}/attachments/att_${artifact?.id}.txt`, "cut"],
      ["space.json", "lost"],
    ] as const) {
      const out = join(h.workspace, `lost-${file.replaceAll("/", "-")}`);
      // The audit log is the last thing read before the check.
      onFetch = (url) => {
        if (!url.includes("/audit/export")) return;
        if (damage === "lost") rmSync(join(out, file));
        else truncateSync(join(out, file), 1);
      };
      const first = await h.invoke("export", out);
      expect(first.code, file).toBe(8);
      expect(first.stdout).toContain(`Missing: ${file}.`);
      expect(first.stdout).toContain("The export is not complete");
      expect((await manifestOf(out)).complete).toBe(false);
      onFetch = () => {};
      expect((await h.invoke("export", out)).code, file).toBe(0);
      expect(await tree(out)).toEqual(expected);
    }
  });

  it("names a file whose writing was cut short without an error", async () => {
    mixedSpace(5, 1);
    const write = SafeFolder.prototype.writeText;
    vi.spyOn(SafeFolder.prototype, "writeText").mockImplementation(function (
      this: SafeFolder,
      segments,
      text,
    ) {
      return write.call(this, segments, segments.at(-1) === "space.json" ? text.slice(0, 9) : text);
    });
    const result = await h.invoke("export", join(h.workspace, "export"), "--json");
    expect(result.code).toBe(8);
    expect(JSON.parse(result.stdout)).toMatchObject({ complete: false, missing: ["space.json"] });
  });

  it("fails when the manifest itself cannot be written whole, and leaves none", async () => {
    mixedSpace(5, 1);
    const write = SafeFolder.prototype.writeText;
    vi.spyOn(SafeFolder.prototype, "writeText").mockImplementation(function (
      this: SafeFolder,
      segments,
      text,
    ) {
      return write.call(this, segments, segments.at(-1) === "manifest.json" ? "{" : text);
    });
    const out = join(h.workspace, "export");
    const result = await h.invoke("export", out, "--json");
    expect(result.code).toBe(1);
    expect(JSON.parse(result.stdout).error.code).toBe("write_failed");
    expect(await readdir(out)).not.toContain("manifest.json");
  });

  it("names the files a version lists and its download does not", async () => {
    const artifact = server.api.seed({ type: "site", currentVersionId: null, versions: 0 });
    server.api.seedVersion(artifact, { published: { "index.html": "a", "b.txt": "b" } });
    const real = h.runtime.fetch;
    h.runtime.fetch = (async (input: string, init: RequestInit) => {
      const response = await real(input, init);
      if (!String(input).includes("/download?")) return response;
      const body = (await response.json()) as { files: unknown[] };
      return Response.json({ ...body, files: body.files.slice(1) });
    }) as typeof fetch;
    const result = await h.invoke("export", join(h.workspace, "export"));
    expect(result.code).toBe(8);
    expect(result.stdout).toContain(
      `Missing: 1 of the 2 published files of version 1 of ${artifact.id}.`,
    );
  });

  it("finds whatever is taken out of a manifest", async () => {
    mixedSpace(3, 4);
    const out = join(h.workspace, "export");
    expect((await h.invoke("export", out)).code).toBe(0);
    const manifest = await manifestOf(out);
    const intended = new Intended();
    for (const { id, attachments } of manifest.artifacts) {
      intended.attachments.set(
        id,
        (attachments ?? []).map((file) => file.id),
      );
    }
    const planned = manifest.artifacts.map(({ id, versions }) => ({
      artifact: { id },
      versions: versions.map(({ files, ...version }) => ({
        ...version,
        publishedFiles: files.filter((file) => file.kind === "published").length,
        sourceFiles: files.filter((file) => file.kind === "source").length,
      })),
    })) as unknown as Parameters<typeof missingFromExport>[1];
    // The disk holds what the manifest lists: only the lists are compared here.
    const sizes = new Map(
      manifest.artifacts.flatMap((a) => [
        ...a.versions.flatMap((v) =>
          v.files.map((f) => [`${v.folder}/${f.kind}/${f.path}`, f.size] as const),
        ),
        ...(a.attachments ?? []).flatMap((f) => ("file" in f ? [[f.file, f.size] as const] : [])),
      ]),
    );
    const folder = {
      sizeOf: async (segments: readonly string[]) => sizes.get(segments.join("/")) ?? null,
      holds: async () => true,
    };
    for (const a of manifest.artifacts) {
      for (const part of [a.accessLog, a.records, manifest.spaceRecords, manifest.audit]) {
        if ("file" in part) intended.texts.set(part.file, { size: 0, sha256: "" });
      }
    }
    const check = (changed: ExportManifest) =>
      missingFromExport(folder, planned, changed, intended);
    expect(await check(manifest)).toEqual([]);
    let tried = 0;
    const without = async (change: (copy: ExportManifest) => void) => {
      const copy = structuredClone(manifest);
      change(copy);
      expect(await check(copy)).toHaveLength(1);
      tried += 1;
    };
    for (const [a, artifact] of manifest.artifacts.entries()) {
      await without((copy) => copy.artifacts.splice(a, 1));
      for (const [v, version] of artifact.versions.entries()) {
        await without((copy) => copy.artifacts[a]?.versions.splice(v, 1));
        for (const f of version.files.keys()) {
          await without((copy) => copy.artifacts[a]?.versions[v]?.files.splice(f, 1));
        }
      }
      for (const f of artifact.attachments?.keys() ?? []) {
        await without((copy) => copy.artifacts[a]?.attachments?.splice(f, 1));
      }
    }
    expect(tried).toBeGreaterThan(20);
  });
});

describe("a space that changes while it is exported", () => {
  it("exports the rest of an artifact when one version stops being kept, and says so", async () => {
    const artifact = server.api.seed({ type: "site", currentVersionId: null, versions: 0 });
    for (let v = 0; v < 12; v += 1) {
      h.advance(1_000);
      server.api.seedVersion(artifact, { published: { "index.html": `${v}` } });
    }
    const oldest = server.api.versions.get(artifact.id)?.[0];
    if (!oldest) throw new Error("no versions");
    onFetch = (url) => {
      if (url.includes("/download?")) oldest.expiresAt = 1;
    };
    const out = join(h.workspace, "export");
    const result = await h.invoke("export", out);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain(`Skipped version 1 of ${artifact.id}: it stopped being kept`);
    const [entry] = (await manifestOf(out)).artifacts;
    expect(entry?.versions.map((version) => version.number)).toEqual(
      Array.from({ length: 11 }, (_, i) => 12 - i),
    );
    expect(entry?.skipped).toBeUndefined();
    expect(entry?.skippedVersions).toEqual([{ id: oldest.id, number: 1, skipped: "not_found" }]);
    expect(entry?.records).toEqual({ file: `artifacts/${artifact.id}/records.json` });
  });

  it("does not take the server's word for a version it still lists", async () => {
    const artifact = server.api.seed({ type: "site", currentVersionId: null, versions: 0 });
    const version = server.api.seedVersion(artifact, { published: { "index.html": "x" } });
    server.faults.push({
      method: "GET",
      path: new RegExp(`/versions/${version.id}/download`),
      reply: notFound,
    });
    const out = join(h.workspace, "export");
    const result = await h.invoke("export", out);
    expect(result.code).toBe(8);
    expect(result.stdout).toContain(`Missing: version 1 of ${artifact.id}.`);
    expect((await h.invoke("export", out)).code).toBe(0);
  });

  it("still calls an artifact deleted on the way deleted", async () => {
    const artifact = server.api.seed({ type: "site", currentVersionId: null, versions: 0 });
    for (let v = 0; v < 3; v += 1) server.api.seedVersion(artifact, { published: { a: `${v}` } });
    onFetch = (url) => {
      if (url.includes("/download?")) artifact.state = "deleted";
    };
    const out = join(h.workspace, "export");
    const result = await h.invoke("export", out);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain(`Skipped ${artifact.id}: it was deleted or is being purged.`);
    const [entry] = (await manifestOf(out)).artifacts;
    expect(entry).toMatchObject({ skipped: "not_found", records: { skipped: "not_found" } });
    expect(entry?.skippedVersions).toBeUndefined();
  });

  it("says what kind of file was left out, and why", async () => {
    const artifact = server.api.seed({ type: "site", currentVersionId: null, versions: 0 });
    server.api.seedVersion(artifact, { published: { "index.html": "x" } });
    const refused = { error: { code: "forbidden", message: "No." } };
    server.faults.push({
      method: "GET",
      path: /access-log/,
      reply: { status: 403, body: Buffer.from(JSON.stringify(refused)) },
    });
    const result = await h.invoke("export", join(h.workspace, "export"));
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("Left out 1 access log: you may not read it.");
  });

  /** The artifact list as the service pages it: the last updated first, from the cursor's key on. */
  function pagedLikeTheService(onPage: (page: number) => void) {
    let pages = 0;
    const real = h.runtime.fetch;
    h.runtime.fetch = (async (input: string, init: RequestInit) => {
      const url = new URL(String(input));
      if (url.pathname !== "/api/v1/artifacts") return real(input, init);
      pages += 1;
      onPage(pages);
      const key = (a: { updatedAt: string; id: string }) => `${a.updatedAt} ${a.id}`;
      const cursor = url.searchParams.get("cursor");
      const rest = [...server.api.artifacts.values()]
        .map(listItemOf)
        .sort((a, b) => (key(a) < key(b) ? 1 : -1))
        .filter((a) => cursor === null || key(a) < cursor);
      const items = rest.slice(0, 100);
      const last = items.at(-1);
      return Response.json({ items, nextCursor: rest.length > 100 && last ? key(last) : null });
    }) as typeof fetch;
    return () => pages;
  }
  const seedMany = (count: number, step: number) =>
    Array.from({ length: count }, () => {
      h.advance(step);
      return server.api.seed({ updatedAt: h.runtime.now() });
    });
  const planned = async () => {
    const out = join(h.workspace, "export");
    return JSON.parse((await h.invoke("export", out, "--dry-run", "--json")).stdout).artifacts;
  };

  it("lists an artifact that is updated between two pages of the list", async () => {
    const [oldest] = seedMany(150, 1_000);
    const pages = pagedLikeTheService((page) => {
      if (page === 2 && oldest) oldest.updatedAt = h.runtime.now() + 1_000;
    });
    expect(await planned()).toBe(150);
    expect(pages()).toBe(3);
  });

  it("asks for one page more only when there is more than one, and ends when all are equal", async () => {
    seedMany(20, 1_000);
    const pages = pagedLikeTheService(() => {});
    expect(await planned()).toBe(20);
    expect(pages()).toBe(1);
    // A scan can stamp them all alike: the second pass finds nothing new and is the last.
    server.api.artifacts.clear();
    seedMany(130, 0);
    expect(await planned()).toBe(130);
    expect(pages()).toBe(1 + 2 + 2);
  });
});
