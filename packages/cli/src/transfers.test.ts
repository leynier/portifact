import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CliError } from "./errors.ts";
import { EXTRAS, Ramp, type Turn } from "./ramp.ts";
import { type FakeServer, startFakeServer } from "./testing/fake-server.ts";
import { createHarness, type Harness } from "./testing/harness.ts";
import { networkOf } from "./testing/network.ts";
import { provenRamp } from "./testing/ramp.ts";
import { runTransfers, TRANSFER_LIMITS, TransferBudget } from "./transfers.ts";

const { anySize, small, smallBytes } = TRANSFER_LIMITS;

/** Lets everything that can go on without a new event do so. */
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

const budgetOf = () => new TransferBudget(provenRamp());

/** Runs `sizes` as transfers the test ends by hand, in the order they started. */
function manual(sizes: number[], budget = budgetOf()) {
  const started: number[] = [];
  const open = new Map<number, { end: () => void; fail: (error: Error) => void }>();
  const done = runTransfers(
    sizes.map((_, index) => index),
    (index) => sizes[index] as number,
    (index) =>
      new Promise<void>((resolve, reject) => {
        started.push(index);
        open.set(index, { end: resolve, fail: reject });
      }).finally(() => open.delete(index)),
    budget,
  );
  const bytes = () => [...open.keys()].reduce((sum, index) => sum + (sizes[index] as number), 0);
  const get = (index: number) => {
    const transfer = open.get(index);
    if (!transfer) throw new Error(`transfer ${index} is not in flight`);
    return transfer;
  };
  return { started, open, done, bytes, get };
}

describe("runTransfers", () => {
  it("runs many small files at once and replaces each one that ends", async () => {
    const run = manual(Array.from({ length: 40 }, () => 1_000));
    await settle();
    expect(run.started).toHaveLength(small);
    run.get(3).end();
    await settle();
    expect(run.started).toHaveLength(small + 1);
    while (run.open.size > 0) {
      for (const transfer of [...run.open.values()]) transfer.end();
      await settle();
    }
    await run.done;
    expect(run.started).toEqual(Array.from({ length: 40 }, (_, index) => index));
  });

  it("keeps large files to the limit for any size", async () => {
    const run = manual(Array.from({ length: 9 }, () => smallBytes));
    expect(run.started).toHaveLength(anySize);
    run.get(0).end();
    await settle();
    expect(run.open.size).toBe(anySize);
    for (const transfer of [...run.open.values()]) transfer.fail(new Error("stop"));
    await expect(run.done).rejects.toThrow("stop");
  });

  it("never holds more than a few files of any size or the small budget, in any mix", async () => {
    // A fixed sequence (a linear congruential generator), so a failure repeats.
    let seed = 7;
    const random = () => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return seed / 2_147_483_648;
    };
    const sizes = Array.from({ length: 400 }, () =>
      Math.floor(random() < 0.1 ? random() * 20 * smallBytes : random() * 200_000),
    );
    const run = manual(sizes);
    while (run.open.size > 0) {
      expect(run.open.size <= anySize || run.bytes() <= smallBytes).toBe(true);
      expect(run.open.size).toBeLessThanOrEqual(small);
      // Never fewer than before small files shared the network.
      expect(run.open.size).toBeGreaterThanOrEqual(
        Math.min(anySize, sizes.length - run.started.length + run.open.size),
      );
      const running = [...run.open.values()];
      running[Math.floor(random() * running.length)]?.end();
      await settle();
    }
    await run.done;
    expect(run.started).toHaveLength(sizes.length);
  });

  it("throws the first failure once the transfers in flight ended, starting no more", async () => {
    const run = manual(Array.from({ length: 40 }, () => 1));
    await settle();
    let ended = false;
    const outcome = run.done.catch((error: Error) => {
      ended = true;
      return error.message;
    });
    run.get(5).fail(new Error("first"));
    await settle();
    run.get(2).fail(new Error("second"));
    await settle();
    expect(ended).toBe(false);
    for (const transfer of [...run.open.values()]) transfer.end();
    expect(await outcome).toBe("first");
    expect(run.started).toHaveLength(small);
  });

  it("runs what failed beside others again, first and with a few at a time", async () => {
    const run = manual(Array.from({ length: 40 }, () => 1));
    await settle();
    // A refusal of any kind: these are not even told apart.
    for (const index of [4, 9]) run.get(index).fail(new CliError("upload_failed", "Refused."));
    await settle();
    expect(run.started).toHaveLength(small);
    expect(run.open.size).toBe(small - 2);
    // Nothing starts until fewer than four are in flight, whatever they are.
    const first = [...run.open.values()];
    for (const transfer of first.slice(0, small - 2 - anySize)) transfer.end();
    await settle();
    expect(run.started).toHaveLength(small);
    for (const transfer of first) transfer.end();
    await settle();
    expect(run.started.slice(small)).toEqual([9, 4, 16, 17]);
    while (run.open.size > 0) {
      expect(run.open.size).toBeLessThanOrEqual(anySize);
      for (const transfer of [...run.open.values()]) transfer.end();
      await settle();
    }
    await run.done;
  });

  it("tells a failure that lasts, and one that is not the network's, at once", async () => {
    const lasting = manual(Array.from({ length: 20 }, () => 1));
    await settle();
    const refused = new CliError("download_failed", "Refused.");
    lasting.get(2).fail(refused);
    for (const transfer of [...lasting.open.values()]) transfer.end();
    await settle();
    lasting.get(2).fail(refused);
    for (const transfer of [...lasting.open.values()]) transfer.end();
    await expect(lasting.done).rejects.toBe(refused);
    expect(lasting.started.filter((index) => index === 2)).toHaveLength(2);

    for (const local of [new Error("ENOSPC"), new CliError("write_failed", "Disk full.")]) {
      const run = manual(Array.from({ length: 20 }, () => 1));
      await settle();
      run.get(2).fail(local);
      for (const transfer of [...run.open.values()]) transfer.end();
      await expect(run.done).rejects.toBe(local);
      expect(run.started).toHaveLength(small);
    }
  });

  it("takes an answer of the API as final, and goes on opening connections", async () => {
    for (const code of ["forbidden", "not_found", "unauthenticated"] as const) {
      const budget = budgetOf();
      const run = manual(Array(20).fill(1), budget);
      await settle();
      const refused = new CliError(code, "No.");
      run.get(2).fail(refused);
      for (const transfer of [...run.open.values()]) transfer.end();
      await expect(run.done).rejects.toBe(refused);
      expect(run.started.filter((index) => index === 2)).toHaveLength(1);
      expect(budget.ramp.narrowed).toBe(false);
    }
  });

  it("holds the limits over every run that shares a budget", async () => {
    const budget = budgetOf();
    const runs = [1, 2, 3].map(() => manual(Array(20).fill(1_000), budget));
    const inFlight = () => runs.reduce((sum, run) => sum + run.open.size, 0);
    await settle();
    expect(inFlight()).toBe(small);
    runs[0]?.get(0).fail(new CliError("download_failed", "Refused."));
    // One refusal narrows all of them.
    for (const run of runs) for (const t of [...run.open.values()].slice(1)) t.end();
    await settle();
    expect(inFlight()).toBeLessThanOrEqual(anySize);
  });

  it("starts no more in any run once the budget is stopped", async () => {
    const budget = budgetOf();
    const runs = [1, 2].map(() => manual(Array(20).fill(1_000), budget));
    await settle();
    budget.stop();
    const outcomes = Promise.allSettled(runs.map((run) => run.done));
    for (const run of runs) for (const transfer of [...run.open.values()]) transfer.end();
    expect((await outcomes).map((o) => o.status)).toEqual(["rejected", "rejected"]);
    expect(runs.reduce((sum, run) => sum + run.started.length, 0)).toBe(small);
  });

  it("does nothing without items", async () => {
    await expect(manual([]).done).resolves.toBeUndefined();
  });
});

describe("publish and pull of many files", () => {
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

  /**
   * Storage, and how many of its requests are on their way when each one is sent. Past `limit` it
   * does `refuse` instead of answering. With `wire` the code's own count decides, so that an answer
   * on its way through the CLI is not taken for a free connection. `tooMany` tells how many were sent past it before the first
   * refusal came back, and after.
   */
  function storage(
    limit = Number.POSITIVE_INFINITY,
    refuse?: (init: RequestInit) => Response,
    wire?: ReadonlySet<unknown>,
  ) {
    const seen = { together: [] as number[], refused: 0, tooMany: { before: 0, after: 0 } };
    const network = networkOf(h);
    const real = h.runtime.fetch;
    let onTheirWay = 0;
    h.runtime.fetch = (async (input: string, init: RequestInit) => {
      if (!String(input).includes("/r2/")) return real(input, init);
      onTheirWay += 1;
      const together = wire?.size ?? onTheirWay;
      seen.together.push(together);
      const over = together > limit;
      if (over) seen.tooMany[seen.refused > 0 ? "after" : "before"] += 1;
      try {
        return await network.answer(async () => {
          if (!over || !refuse) return real(input, init);
          seen.refused += 1;
          return refuse(init);
        });
      } finally {
        onTheirWay -= 1;
      }
    }) as typeof fetch;
    return seen;
  }

  const contents = (count: number, size = 20) =>
    Object.fromEntries(
      Array.from({ length: count }, (_, i) => [
        i === 0 ? "index.html" : `f${i}.txt`,
        `${i}`.padEnd(size, "."),
      ]),
    );
  const seed = (files: Record<string, string>) => {
    const artifact = server.api.seed({ type: "site", currentVersionId: null, versions: 0 });
    server.api.seedVersion(artifact, { published: files });
    return artifact.id;
  };
  const pull = (id: string) => h.invoke("pull", id, "--out", `${h.workspace}/out`);

  /** What the code itself counts: the transfers in flight, and those that wait for the network. */
  function watchRamp() {
    const steps: { live: number; answers: number; beside: number }[] = [];
    const live = new Set<Turn>();
    const wire = new Set<Turn>();
    let answers = 0;
    let most = 0;
    /** What was on the wire the last time that was more than ever before. */
    let beside = new Set<Turn>();
    const { begin, end, answered, sends, arrived } = Ramp.prototype;
    vi.spyOn(Ramp.prototype, "begin").mockImplementation(function (this: Ramp, check) {
      const turn = begin.call(this, check);
      live.add(turn);
      steps.push({ live: live.size, answers, beside: beside.size });
      return turn;
    });
    vi.spyOn(Ramp.prototype, "end").mockImplementation(function (this: Ramp, turn) {
      live.delete(turn);
      beside.delete(turn);
      end.call(this, turn);
    });
    vi.spyOn(Ramp.prototype, "answered").mockImplementation(function (this: Ramp, ms, bytes) {
      answers += 1;
      answered.call(this, ms, bytes);
    });
    vi.spyOn(Ramp.prototype, "sends").mockImplementation(function (this: Ramp, turn) {
      wire.add(turn);
      if (wire.size > most) beside = new Set(wire);
      most = Math.max(most, wire.size);
      sends.call(this, turn);
    });
    vi.spyOn(Ramp.prototype, "arrived").mockImplementation(function (this: Ramp, turn) {
      wire.delete(turn);
      arrived.call(this, turn);
    });
    return { steps, wire };
  }

  it.each(["publish", "pull"])(
    "%s starts with a few at once, adds more only as they come through, and ends with a few",
    async (command) => {
      const network = storage();
      const { steps } = watchRamp();
      const files = contents(200);
      const result =
        command === "pull"
          ? await pull(seed(files))
          : await h.invoke("publish", await h.files("many", files));
      expect(result.code).toBe(0);
      expect(steps).toHaveLength(200);
      const first = (more: number) => steps.find((step) => step.live > more);
      // Nothing extra before eight came through, and then one.
      expect(first(anySize)).toMatchObject({ live: anySize + 1 });
      expect(first(anySize)?.answers).toBeGreaterThanOrEqual(2 * anySize);
      // Each step only once everything that was in flight with the last one came through.
      for (const extras of EXTRAS.slice(0, -1)) {
        expect(first(anySize + extras)).toMatchObject({ live: anySize + extras + 1, beside: 0 });
      }
      expect(Math.max(...steps.map((step) => step.live))).toBe(small);
      // The connections beyond the first few are gone before the last files.
      expect(steps.at(-1)?.live).toBeLessThanOrEqual(anySize);
      // Storage never has more on their way than the code counts.
      expect(network.together).toHaveLength(200);
      network.together.forEach((count, i) => {
        expect(count).toBeLessThanOrEqual(steps[i]?.live as number);
      });
    },
  );

  it("asks for no more than before when few files are left to gain from it", async () => {
    const network = storage();
    expect((await h.invoke("publish", await h.files("few", contents(20)))).code).toBe(0);
    expect((await pull(seed(contents(20)))).code).toBe(0);
    expect(Math.max(...network.together)).toBe(anySize);
  });

  it("keeps large files a few at a time", async () => {
    const network = storage();
    const large = contents(30, smallBytes / 2);
    expect((await h.invoke("publish", await h.files("large", large))).code).toBe(0);
    expect(Math.max(...network.together)).toBe(anySize);
  });

  it("sends large files before it opens more connections", async () => {
    const network = storage();
    const files = {
      ...contents(120),
      ...{ "z1.bin": "1".repeat(400_000), "z2.bin": "2".repeat(400_000) },
    };
    expect((await h.invoke("publish", await h.files("mixed", files))).code).toBe(0);
    const large = server.api.puts.slice(0, anySize).filter((put) => put.bytes === 400_000);
    expect(large).toHaveLength(2);
    expect(Math.max(...network.together)).toBeGreaterThan(anySize);
  });

  const refusals: [string, (init: RequestInit) => Response][] = [
    ["429", () => new Response("SlowDown", { status: 429 })],
    ["503", () => new Response("SlowDown", { status: 503 })],
    ["403, as a filter does", () => new Response("Blocked", { status: 403 })],
    [
      "a reset",
      () => {
        throw new TypeError("connection reset");
      },
    ],
  ];
  describe.each(refusals)("a network of four that answers one more with %s", (answer, refuse) => {
    it.each(["publish", "pull"])("gets four at a time from %s once it did", async (command) => {
      const files = contents(120);
      const id = command === "pull" ? seed(files) : "";
      const folder = await h.files("strict", files);
      const network = storage(anySize, refuse, watchRamp().wire);
      const result = command === "pull" ? await pull(id) : await h.invoke("publish", folder);
      expect(result.code).toBe(0);
      const done = command === "pull" ? server.api.gets : server.api.puts;
      expect(done).toHaveLength(120);
      // It asked for one more than the network takes, and learnt it from the first refusal.
      expect(Math.max(...network.together)).toBe(anySize + 1);
      expect(network.tooMany.before).toBeGreaterThan(0);
      // A 403 may be an expired link, so such a file asks for a new one and tries that first.
      const again = answer.startsWith("403") ? network.tooMany.before : 0;
      expect(network.tooMany.after).toBeLessThanOrEqual(again);
      // What was refused starts over at once: no attempt is used up and nothing waits.
      expect(h.sleeps).toEqual([]);
    });
  });
});
