import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type FakeServer, startFakeServer } from "./testing/fake-server.ts";
import { createHarness, type Harness } from "./testing/harness.ts";
import { type Pause, runTransfers, TRANSFER_LIMITS, TransferBudget } from "./transfers.ts";

const { anySize, small, smallBytes } = TRANSFER_LIMITS;

/** Lets everything that can go on without a new event do so. */
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

/** Runs `sizes` as transfers the test ends by hand, in the order they started. */
function manual(sizes: number[], budget?: TransferBudget) {
  const started: number[] = [];
  const open = new Map<number, { end: () => void; fail: (error: Error) => void; pause: Pause }>();
  const done = runTransfers(
    sizes.map((_, index) => index),
    (index) => sizes[index] as number,
    (index, pause) =>
      new Promise<void>((resolve, reject) => {
        started.push(index);
        open.set(index, { end: resolve, fail: reject, pause });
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

  it("keeps to the limit for any size after a retry, retries included", async () => {
    const run = manual(Array.from({ length: 40 }, () => 1));
    let resumed = 0;
    // All but four are refused at once, and their waits end at once.
    for (let index = anySize; index < small; index++) {
      void run
        .get(index)
        .pause(Promise.resolve())
        .then(() => {
          resumed += 1;
        });
    }
    await settle();
    expect(resumed).toBe(0);
    run.get(0).end();
    await settle();
    expect(resumed).toBe(1);
    run.get(1).end();
    run.get(2).end();
    run.get(3).end();
    await settle();
    expect(resumed).toBe(anySize);
    expect(run.started).toHaveLength(small);
    // The refused ones are still in flight, so nothing new starts until fewer than four are left.
    while (run.open.size > 0) {
      const [first] = run.open.values();
      first?.end();
      await settle();
      if (run.started.length > small) expect(run.open.size).toBeLessThanOrEqual(anySize);
    }
    await run.done;
    expect(run.started).toHaveLength(40);
  });

  it("holds the limits over every run that shares a budget", async () => {
    const budget = new TransferBudget();
    const runs = [1, 2, 3].map(() => manual(Array(20).fill(1_000), budget));
    const inFlight = () => runs.reduce((sum, run) => sum + run.open.size, 0);
    await settle();
    expect(inFlight()).toBe(small);
    void runs[0]?.get(0).pause(new Promise(() => {}));
    // One refusal narrows all of them: nothing starts until fewer than four are in flight.
    for (const run of runs) for (const t of [...run.open.values()].slice(1)) t.end();
    await settle();
    expect(inFlight()).toBeLessThanOrEqual(anySize);
  });

  it("starts no more in any run once the budget is stopped", async () => {
    const budget = new TransferBudget();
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
    await h.cleanup();
    await server.close();
  });

  /** Counts storage requests in flight; past `limit`, storage or a proxy answers `status`. */
  function storage(limit = Number.POSITIVE_INFINITY, status = 429) {
    const seen = { peak: 0, refused: 0 };
    let inFlight = 0;
    const real = h.runtime.fetch;
    h.runtime.fetch = (async (input: string, init: RequestInit) => {
      if (!String(input).includes("/r2/")) return real(input, init);
      inFlight += 1;
      seen.peak = Math.max(seen.peak, inFlight);
      try {
        if (inFlight > limit) {
          seen.refused += 1;
          await settle();
          return new Response("SlowDown", { status });
        }
        return await real(input, init);
      } finally {
        inFlight -= 1;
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

  it("moves small files together and large ones a few at a time", async () => {
    const together = storage();
    expect((await h.invoke("publish", await h.files("many", contents(60)))).code).toBe(0);
    expect(together.peak).toBe(small);
    together.peak = 0;
    expect((await pull(seed(contents(60)))).code).toBe(0);
    expect(together.peak).toBe(small);

    together.peak = 0;
    const large = contents(8, smallBytes / 2);
    expect((await h.invoke("publish", await h.files("large", large))).code).toBe(0);
    expect(together.peak).toBe(anySize);
    together.peak = 0;
    const result = await h.invoke("pull", seed(large), "--out", `${h.workspace}/large-out`);
    expect(result.code).toBe(0);
    expect(together.peak).toBe(anySize);
  });

  it.each([429, 503])(
    "still finishes when only four connections are taken and the rest get %i",
    async (status) => {
      const strict = storage(anySize, status);
      const files = contents(60);

      const published = await h.invoke("publish", await h.files("strict", files));

      expect(published.code).toBe(0);
      expect(server.api.puts).toHaveLength(60);
      // Only the first burst is refused: each of those waits once and is then taken.
      expect(strict.refused).toBe(small - anySize);
      expect(h.sleeps).toEqual(Array(small - anySize).fill(1_000));

      strict.refused = 0;
      const pulled = await pull(seed(files));
      expect(pulled.code).toBe(0);
      expect(pulled.stderr).toContain("60 of 60");
      expect(strict.refused).toBe(small - anySize);
    },
  );
});
