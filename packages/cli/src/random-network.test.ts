// publish, pull and export on networks drawn at random: slow and fast, that take a few connections
// and are silent, reset or refuse beyond them, that forget connections halfway, lose answers now and
// then, on a slow disk, with a login that ends in the middle. Whatever happens, the command ends
// with every file moved right, and never asks more of the network than its limits say. A seed that
// fails gives the same network again.
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FEW_CONNECTIONS_ENV } from "./ramp.ts";
import { SafeFolder } from "./safe-folder.ts";
import { type FakeServer, startFakeServer } from "./testing/fake-server.ts";
import { createHarness, type Harness } from "./testing/harness.ts";
import { Connections, networkOf } from "./testing/network.ts";
import { TRANSFER_LIMITS } from "./transfers.ts";

/** Short ones in which most commands open extras and meet the limit; any other number will do. */
const SEEDS = [6, 11, 12, 19];

const { anySize, small, smallBytes } = TRANSFER_LIMITS;

/** Connections each command always had: four for files, and what it asks the API at once. */
const ALWAYS = { publish: 5, pull: 5, export: 11 } as const;
type Command = keyof typeof ALWAYS;

/** Time between the pieces of a download. */
const PIECE_MS = 250;

let server: FakeServer;
let h: Harness;

beforeEach(async () => {
  server = await startFakeServer();
  h = await createHarness({ server });
  h.signIn();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await h.cleanup();
  await server.close();
});

const sha = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");

/** The same numbers for the same seed (mulberry32). */
function randomFrom(seed: number) {
  let state = seed * 7_919 + 1;
  const random = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  const between = (from: number, to: number) => Math.floor(from + random() * (to - from + 1));
  return {
    between,
    chance: (share: number) => random() < share,
    pick: <T>(of: readonly T[]) => of[between(0, of.length - 1)] as T,
  };
}
type Random = ReturnType<typeof randomFrom>;

const lost = () => new TypeError("The socket connection was closed unexpectedly.");

/** Files none like another, all of them small unless they are `mixed`. */
function contentsOf(random: Random, name: string, count: number, mixed: boolean) {
  const size = () => {
    if (mixed && random.chance(0.03)) return random.between(smallBytes / 2, 2 * smallBytes);
    if (mixed && random.chance(0.12)) return random.between(50_000, 400_000);
    return random.between(0, 3_000);
  };
  return Object.fromEntries(
    Array.from({ length: count }, (_, i) => [
      i === 0 ? "index.html" : `d${i % 3}/f${i}.txt`,
      `${name} ${i} `.padEnd(size(), "x"),
    ]),
  );
}

/** Puts a random network between the command and the server, and counts what it is asked. */
function weather(random: Random, command: Command) {
  const network = networkOf(h);
  h.runtime.sleep = (ms) => new Promise((resolve) => h.runtime.after(ms, () => resolve()));
  const trip = random.between(10, 400);
  const bytesPerMs = random.pick([50, 1_000, 20_000]);
  const pieceBytes = bytesPerMs * PIECE_MS;
  const limited = random.chance(0.8);
  const beyond = {
    takes: limited ? ALWAYS[command] + random.pick([0, 0, 1, 3, 8]) : Number.POSITIVE_INFINITY,
    /** Answers before it is so. */
    after: random.pick([0, 0, random.between(10, 80)]),
    how: random.pick(["silence", "silence", "reset", 429, 503] as const),
  };
  const unsteady = random.pick([0, 0, 0.01, 0.2]);
  /** Requests until the login ends. */
  let login = random.chance(0.4) ? random.between(5, 60) : Number.POSITIVE_INFINITY;

  const open = new Connections();
  const faults = new Map<string, number>();
  const seen = {
    answers: 0,
    /** Requests that met the limit. */
    met: 0,
    /** Files that arrived whole, and how often. */
    moved: new Map<string, number>(),
    /** Commits the server took up: one refused with a login that ended is sent again. */
    commits: 0,
    /** Requests the command cut off although their answer was on its way. */
    cut: 0,
    /** What was asked beyond the limits. */
    tooMuch: [] as string[],
    peak: 0,
    ended: false,
  };
  /** Files on their way, with their bytes. */
  const files = new Map<symbol, number>();
  /** When the command was first told of a failure. */
  let told = Number.POSITIVE_INFINITY;
  const failed = () => {
    told = Math.min(told, h.runtime.now());
  };

  /** A failure of its own now and then, never more often than a file is tried in the old lanes. */
  const fault = (key: string) => {
    const before = faults.get(key) ?? 0;
    if (before === 2 || !random.chance(unsteady)) return false;
    faults.set(key, before + 1);
    return true;
  };

  const real = h.runtime.fetch;
  h.runtime.fetch = (async (input: string, init: RequestInit = {}) => {
    const url = new URL(String(input));
    const file = url.pathname.startsWith("/r2/") ? (url.pathname.split("/").at(-1) as string) : "";
    const headers = new Headers(init.headers);
    const upload = init.method === "PUT";
    const size = upload
      ? Number(headers.get("content-length"))
      : (server.api.stored.get(file)?.length ?? 0);
    const connection = open.take(file ? "storage" : "api");
    const id = Symbol(file);
    if (file) {
      if (files.size >= anySize && h.runtime.now() > told) seen.tooMuch.push("after a failure");
      files.set(id, size);
      const bytes = [...files.values()].reduce((sum, each) => sum + each, 0);
      if (files.size > small || (files.size > anySize && bytes > smallBytes)) {
        seen.tooMuch.push(`${files.size} files of ${bytes} bytes`);
      }
      seen.peak = Math.max(seen.peak, files.size);
    }
    const { signal } = init;
    /** `answer`, or never one; either way the command may cut it off, as `fetch` does. */
    const until = <T>(answer?: Promise<T>) =>
      new Promise<T>((resolve, reject) => {
        const cut = () => {
          if (file) failed();
          if (answer) seen.cut += 1;
          reject(new DOMException("The operation was aborted.", "AbortError"));
        };
        if (signal?.aborted) return cut();
        signal?.addEventListener("abort", cut);
        answer?.then(resolve, reject).finally(() => signal?.removeEventListener("abort", cut));
      });
    const silent = () => until<never>();
    const forgotten = () => seen.answers >= beyond.after && open.before(connection) >= beyond.takes;
    const ms = (bytes: number) => trip + random.between(0, trip) + bytes / bytesPerMs;
    let stays = false;
    try {
      // Whoever refuses with an answer does so when a connection is new.
      const taken = typeof beyond.how === "number" && connection.used;
      const refusal = forgotten() && !taken ? beyond.how : undefined;
      if (refusal !== undefined) seen.met += 1;
      if (refusal === "silence") return await silent();
      login -= 1;
      if (login === 0) {
        seen.ended = true;
        for (const token of server.accessTokens.values()) token.revoked = true;
      }
      const committing = url.pathname.endsWith("/commit");
      const refresh = url.pathname.endsWith("/oauth2/token");
      // What a command never asked twice, it is not asked to.
      const steady =
        committing || refresh || /\/(grace-forecast|usage|audit\/export)$/.test(url.pathname);
      const unlucky = refusal === undefined && !steady && fault(url.pathname + url.search);
      if (refusal !== undefined || unlucky) {
        const how = refusal ?? random.pick(["before", "after", 503] as const);
        const api = !file && typeof how === "number" ? "reset" : how;
        const answer = network.answer(async () => {
          if (api === "after") await (await real(input, init)).arrayBuffer();
          else await (init.body as ReadableStream | null)?.cancel?.();
          if (file) failed();
          if (typeof api === "number") return new Response("no", { status: api });
          throw lost();
        }, ms(0));
        return await until(answer);
      }
      // A commit is waited for as long as it takes; a refresh, which works only once, 30 seconds.
      const long = random.between(0, committing ? 600_000 : refresh ? 25_000 : 0);
      const response = await until(
        network.answer(() => real(input, init), ms(upload ? size : 0) + long),
      );
      const body = Buffer.from(await response.arrayBuffer());
      seen.answers += 1;
      connection.used = true;
      if (committing && response.status !== 401) seen.commits += 1;
      const arrived = () => {
        stays = headers.get("connection") !== "close";
        if (file && response.ok) seen.moved.set(file, (seen.moved.get(file) ?? 0) + 1);
      };
      if (!file || upload || body.length === 0) {
        arrived();
        return new Response(body.length > 0 ? body : null, response);
      }
      // A download comes piece by piece, and the connection may be forgotten in the middle.
      const pieces = (async function* () {
        for (let at = 0; at < body.length; at += pieceBytes) {
          if (at > 0 && forgotten() && beyond.how === "silence") {
            seen.met += 1;
            await silent();
          }
          const piece = body.subarray(at, at + pieceBytes);
          await until(network.answer(async () => {}, piece.length / bytesPerMs));
          if (at + pieceBytes >= body.length) arrived();
          yield piece;
        }
      })();
      busy.add(id);
      return new Response(
        new ReadableStream({
          async pull(controller) {
            try {
              const piece = await pieces.next();
              if (piece.value) return controller.enqueue(new Uint8Array(piece.value));
              controller.close();
            } catch (error) {
              controller.error(error);
            }
            end();
          },
          cancel: end,
        }),
        response,
      );
      function end() {
        busy.delete(id);
        leave();
      }
    } finally {
      if (!busy.has(id)) leave();
    }
    function leave() {
      files.delete(id);
      connection.busy = false;
      if (!stays) open.close(connection);
    }
  }) as typeof fetch;
  /** Files whose body is still coming. */
  const busy = new Set<symbol>();

  if (random.chance(0.4)) {
    const { temporary } = SafeFolder.prototype;
    vi.spyOn(SafeFolder.prototype, "temporary").mockImplementation(async function (
      this: SafeFolder,
    ) {
      await h.runtime.sleep(random.between(0, 5_000));
      return temporary.call(this);
    });
  }
  return { seen, limited, unsteady };
}

/** Prepares what the command moves; answers its arguments and what must be there at the end. */
async function scene(random: Random, command: Command) {
  // Extras need many small files; in the other half they meet large ones.
  const mixed = random.chance(0.4);
  if (command === "publish") {
    const contents = contentsOf(
      random,
      "p",
      random.pick([random.between(1, 40), random.between(80, 160)]),
      mixed,
    );
    const args = ["publish", await h.files("site", contents)];
    return { args, shas: Object.values(contents).map(sha), check: async () => {} };
  }
  const shas: string[] = [];
  const expected = new Map<string, string>();
  const out = join(h.workspace, "out");
  const artifacts =
    command === "pull" ? 1 : random.pick([random.between(1, 5), random.between(10, 16)]);
  server.api.audit.set("personal", []);
  let id = "";
  for (let a = 0; a < artifacts; a += 1) {
    const artifact = server.api.seed({ type: "site", currentVersionId: null, versions: 0 });
    id = artifact.id;
    const versions = command === "pull" ? 1 : random.between(1, 2);
    for (let v = 1; v <= versions; v += 1) {
      const count =
        command === "pull"
          ? random.pick([random.between(1, 40), random.between(80, 160)])
          : random.between(1, 8);
      const published = contentsOf(random, `${a} ${v}`, count, mixed);
      server.api.seedVersion(artifact, { published });
      const folder = command === "pull" ? "published" : `artifacts/${id}/v${v}/published`;
      for (const [path, content] of Object.entries(published)) {
        shas.push(sha(content));
        expected.set(`${folder}/${path}`, sha(content));
      }
    }
  }
  const check = async () => {
    const found = new Map<string, string>();
    for (const entry of await readdir(out, { recursive: true, withFileTypes: true })) {
      const path = join(entry.parentPath, entry.name);
      const name = path.slice(out.length + 1).replaceAll("\\", "/");
      if (entry.isFile() && name.includes("published/")) found.set(name, sha(await readFile(path)));
    }
    expect(found).toEqual(expected);
  };
  return { args: command === "pull" ? ["pull", id, "--out", out] : ["export", out], shas, check };
}

describe.each(["publish", "pull", "export"] as const)("%s on a random network", (command) => {
  it.each(SEEDS)("moves every file once, within its limits (seed %i)", async (seed) => {
    const random = randomFrom(seed);
    const { args, shas, check } = await scene(random, command);
    const { seen } = weather(random, command);
    const result = await h.invoke(...args);

    expect(result.stderr).not.toContain("Error");
    expect(result.code).toBe(0);
    await check();
    for (const file of shas) expect(server.api.stored.has(file)).toBe(true);
    // Each file came or went whole once, and nothing else did.
    expect([...seen.moved.keys()].sort()).toEqual([...shas].sort());
    expect(new Set(seen.moved.values())).toEqual(new Set([1]));
    expect(seen.tooMuch).toEqual([]);
    expect(seen.cut).toBe(0);
    const asked = (path: RegExp) => server.requests.filter((r) => path.test(r.path)).length;
    expect(asked(/\/oauth2\/token$/)).toBeLessThanOrEqual(1);
    expect(seen.commits).toBe(command === "publish" ? 1 : 0);
  });

  it.each(SEEDS.slice(0, 2))("ends when a file never goes through (seed %i)", async (seed) => {
    const random = randomFrom(1_000 + seed);
    const { args, shas } = await scene(random, command);
    const { seen } = weather(random, command);
    const cursed = random.pick(shas);
    const below = h.runtime.fetch;
    h.runtime.fetch = (async (input: string, init: RequestInit) => {
      if (!String(input).includes(cursed)) return below(input, init);
      await h.runtime.sleep(random.between(10, 500));
      await (init.body as ReadableStream | null)?.cancel?.();
      return new Response("no", { status: 500 });
    }) as typeof fetch;
    const result = await h.invoke(...args);
    expect(result.code).toBe(1);
    expect(result.stderr).toMatch(/Could not (up|down)load/);
    // Only extras make it worth trying without them.
    if (seen.peak > anySize) expect(result.stderr).toContain(`${FEW_CONNECTIONS_ENV}=1`);
    const asked = server.requests.filter((r) => r.path.endsWith("/commit"));
    expect(asked).toEqual([]);
    if (command === "pull") expect(existsSync(join(h.workspace, "out"))).toBe(false);
  });

  it.each(SEEDS.slice(0, 2))(
    `does as before there were extras with ${FEW_CONNECTIONS_ENV} (seed %i)`,
    async (seed) => {
      h.runtime.env = { ...h.runtime.env, [FEW_CONNECTIONS_ENV]: "1" };
      const random = randomFrom(2_000 + seed);
      const { args, shas, check } = await scene(random, command);
      const { seen } = weather(random, command);
      const result = await h.invoke(...args);
      expect(result.code).toBe(0);
      await check();
      expect([...seen.moved.keys()].sort()).toEqual([...shas].sort());
      expect(seen.met).toBe(0);
      expect(seen.peak).toBeLessThanOrEqual(anySize);
    },
  );
});
