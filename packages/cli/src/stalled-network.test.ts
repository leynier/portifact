// Networks that take a connection and never answer it, as some company proxies and home routers do
// past a number of them. A command that opens more connections than it used to must still end there.
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type FakeServer, startFakeServer } from "./testing/fake-server.ts";
import { createHarness, type Harness } from "./testing/harness.ts";
import { type Network, networkOf } from "./testing/network.ts";

interface Connection {
  host: "api" | "storage";
  busy: boolean;
}

let server: FakeServer;
let h: Harness;
/** How many connections the network answers, once it gave so many answers. */
let network: { takes: number; after: number };
/** Requests on a connection that got no answer. */
let unanswered: number;
let onTheWay: Network["answer"];
/** Called before the network takes a request; what it answers takes its place. */
let first: (
  path: string,
  signal: AbortSignal | undefined,
  handle: () => Promise<Response>,
) => Promise<Response> | undefined;

/**
 * The connections as Bun's client keeps them: a request takes an idle one to its host or opens one,
 * and it stays open after the answer, unless the request asked to close it or was cut off. (Tests
 * run on Node, whose client opens more than there are requests.)
 */
beforeEach(async () => {
  server = await startFakeServer();
  h = await createHarness({ server });
  h.signIn();
  network = { takes: Number.POSITIVE_INFINITY, after: 0 };
  unanswered = 0;
  first = () => undefined;
  let answers = 0;
  const open: Connection[] = [];
  const close = (connection: Connection) => open.splice(open.indexOf(connection), 1);
  const { answer } = networkOf(h);
  onTheWay = answer;
  const real = h.runtime.fetch;
  h.runtime.fetch = (async (input: string, init: RequestInit = {}) => {
    const instead = first(new URL(String(input)).pathname, init.signal ?? undefined, () =>
      real(input, init),
    );
    if (instead) return instead;
    const host = String(input).includes("/r2/") ? "storage" : "api";
    let connection = open.findLast((other) => other.host === host && !other.busy);
    if (!connection) {
      connection = { host, busy: true };
      open.push(connection);
    }
    connection.busy = true;
    // The connections that came first are the ones it goes on answering.
    if (answers >= network.after && open.indexOf(connection) >= network.takes) {
      unanswered += 1;
      const taken = connection;
      return new Promise((_, reject) => {
        init.signal?.addEventListener("abort", () => {
          close(taken);
          reject(new DOMException("The operation was aborted.", "AbortError"));
        });
      });
    }
    let stays = false;
    try {
      const response = await answer(() => real(input, init));
      const body = await response.arrayBuffer();
      stays = new Headers(init.headers).get("connection") !== "close";
      answers += 1;
      return new Response(body.byteLength > 0 ? body : null, response);
    } finally {
      connection.busy = false;
      if (!stays) close(connection);
    }
  }) as typeof fetch;
});

afterEach(async () => {
  await h.cleanup();
  await server.close();
});

const contents = (count: number) =>
  Object.fromEntries(
    Array.from({ length: count }, (_, i) => [i === 0 ? "index.html" : `f${i}.txt`, `file ${i}`]),
  );

function seed(count: number, files: number) {
  server.api.audit.set("personal", []);
  return Array.from({ length: count }, () => {
    const artifact = server.api.seed({ type: "site", currentVersionId: null, versions: 0 });
    server.api.seedVersion(artifact, { published: contents(files) });
    return artifact.id;
  });
}

/**
 * Each command and the connections it always opened: one for the API and four for storage, and for
 * `export`, which reads an artifact's records side by side, up to seven for the API.
 */
const commands: [string, number, () => Promise<string[]>][] = [
  ["publish", 5, async () => ["publish", await h.files("site", contents(400))]],
  ["pull", 5, async () => ["pull", seed(1, 400)[0] as string, "--out", join(h.workspace, "out")]],
  [
    "export",
    11,
    async () => {
      seed(50, 8);
      return ["export", join(h.workspace, "out")];
    },
  ],
];

describe.each(commands)("portifact %s", (_, always, argv) => {
  it.each([
    ["from the first one too many", { takes: always, after: 0 }],
    ["after a few more were answered", { takes: always + 3, after: 0 }],
    ["halfway, when it had answered them all", { takes: always, after: 150 }],
  ])("ends on a network that stops answering %s", async (_, takes) => {
    const args = await argv();
    network = takes;
    const result = await h.invoke(...args);
    expect(result.stderr).not.toContain("Error");
    expect(result.code).toBe(0);
    // It did meet a connection without an answer.
    expect(unanswered).toBeGreaterThan(0);
  });
});

describe("a call that must not be sent twice", () => {
  const until = (signal: AbortSignal | undefined) =>
    new Promise<never>((_, reject) => {
      const abort = () => reject(new Error("aborted"));
      if (signal?.aborted) abort();
      signal?.addEventListener("abort", abort);
    });
  const sent = (path: RegExp) => server.requests.filter((r) => path.test(r.path));

  it.each(["pull", "export"])(
    "%s sends a refresh token once when the server uses it and its answer is lost",
    async (command) => {
      const [, , argv] = commands.find(([name]) => name === command) as (typeof commands)[number];
      const args = await argv();
      let ended = false;
      first = (path, signal, handle) => {
        // Halfway, with more connections open than ever before, the access token ends.
        if (!ended && sent(/^\/r2\//).length > 200) {
          ended = true;
          for (const token of server.accessTokens.values()) token.revoked = true;
          server.api.gets.length = 0;
          h.advance(10 * 60_000);
        }
        if (!path.endsWith("/oauth2/token")) return undefined;
        return onTheWay(handle).then(() => until(signal));
      };
      const result = await h.invoke(...args);
      expect(ended).toBe(true);
      expect(result.code).toBe(1);
      expect(result.stderr).toContain("Check your connection");
      expect(sent(/\/oauth2\/token$/)).toHaveLength(1);
    },
  );

  it("waits for a commit that takes long, and sends it once", async () => {
    const folder = await h.files("site", contents(200));
    first = (path, signal, handle) => {
      if (!path.endsWith("/commit")) return undefined;
      expect(signal).toBeUndefined();
      // Longer than any other call is waited for.
      return new Promise((resolve) => h.runtime.after(600_000, () => resolve(handle())));
    };
    const result = await h.invoke("publish", folder);
    expect(result.code).toBe(0);
    expect(sent(/\/commit$/)).toHaveLength(1);
  });
});
