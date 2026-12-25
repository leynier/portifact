import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiFailure } from "../api.ts";
import { runTransfers, TRANSFER_LIMITS, type TransferRun } from "./transfers.ts";

interface Item {
  id: number;
  bytes: number;
}

const items = (count: number, bytes = 1_000): Item[] =>
  Array.from({ length: count }, (_, id) => ({ id, bytes }));

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

/** A network where every transfer takes 100 ms, and a record of what was in flight. */
function network(answer: (item: Item, live: number, signal: AbortSignal) => unknown = () => {}) {
  const seen = { live: 0, peak: 0, bytes: 0, started: [] as number[], width: [] as number[] };
  const transfer: TransferRun<Item>["transfer"] = async (item, { signal }) => {
    seen.live += 1;
    seen.bytes += item.bytes;
    seen.peak = Math.max(seen.peak, seen.live);
    seen.started.push(item.id);
    seen.width.push(seen.live);
    const { live } = seen;
    try {
      await new Promise((resolve) => setTimeout(resolve, 100));
      await answer(item, live, signal);
    } finally {
      seen.live -= 1;
      seen.bytes -= item.bytes;
    }
  };
  return { seen, transfer };
}

async function settle(run: Promise<void>): Promise<unknown> {
  const outcome = run.then(
    () => "done",
    (error: unknown) => error,
  );
  await vi.runAllTimersAsync();
  return outcome;
}

const bytesOf = (item: Item) => item.bytes;

describe("runTransfers", () => {
  it("starts with the usual few and widens as they come through, in order", async () => {
    const { seen, transfer } = network();
    expect(await settle(runTransfers(items(100), { lanes: 1, bytesOf, transfer }))).toBe("done");
    expect(seen.started).toEqual(items(100).map(({ id }) => id));
    expect(seen.width.slice(0, 7)).toEqual([1, 1, 2, 2, 3, 3, 4]);
    expect(seen.peak).toBe(TRANSFER_LIMITS.small);
  });

  it("keeps large files to the usual few, with nothing beside them", async () => {
    const mixed = items(40).map((item) => (item.id % 5 === 4 ? { ...item, bytes: 5e6 } : item));
    for (const lanes of [1, 3]) {
      const { seen, transfer } = network();
      const run: TransferRun<Item>["transfer"] = async (item, use) => {
        const sent = transfer(item, use);
        if (seen.live > lanes) expect(seen.bytes).toBeLessThanOrEqual(TRANSFER_LIMITS.smallBytes);
        await sent;
      };
      expect(await settle(runTransfers(mixed, { lanes, bytesOf, transfer: run }))).toBe("done");
      expect(seen.started).toHaveLength(40);
    }
  });

  it("puts no more in flight than the network moves in a few seconds", async () => {
    // 10 KB in 2 seconds each: a pace of 5 KB/s at first, so few of them fit beside each other.
    const held: number[] = [];
    let live = 0;
    const transfer = async () => {
      live += 1;
      held.push(live);
      await new Promise((resolve) => setTimeout(resolve, 2_000 * live));
      live -= 1;
    };
    await settle(runTransfers(items(40, 10_000), { lanes: 1, bytesOf, transfer }));
    expect(Math.max(...held)).toBeLessThanOrEqual(6);
  });

  it("goes back to the usual few at the first failure and runs again what failed", async () => {
    const { seen, transfer } = network((_, live) => {
      if (live > 4) throw new Error("refused");
    });
    expect(await settle(runTransfers(items(60), { lanes: 3, bytesOf, transfer }))).toBe("done");
    expect(new Set(seen.started).size).toBe(60);
    // Only what was in flight at the refusal is sent twice, and nothing is crowded afterwards.
    expect(seen.started.length).toBeLessThanOrEqual(60 + TRANSFER_LIMITS.small);
    expect(Math.max(...seen.width.slice(-40))).toBe(3);
  });

  it("stops at the first failure without extra transfers, and tells that one", async () => {
    const { seen, transfer } = network((item) => {
      if (item.id < 3) throw new Error(`broken ${item.id}`);
    });
    const failed = await settle(runTransfers(items(60), { lanes: 3, bytesOf, transfer }));
    expect(failed).toEqual(new Error("broken 0"));
    expect(seen.started).toEqual([0, 1, 2]);
  });

  it("stops when what failed beside others fails again", async () => {
    const { seen, transfer } = network((item) => {
      if (item.id === 20) throw new Error("broken 20");
    });
    const failed = await settle(runTransfers(items(200), { lanes: 1, bytesOf, transfer }));
    expect(failed).toEqual(new Error("broken 20"));
    expect(seen.started.filter((id) => id === 20)).toHaveLength(2);
    expect(seen.started.length).toBeLessThan(60);
  });

  /**
   * A network that takes `cap` transfers at once and does `rest` with the others. An aborted one
   * frees its place.
   */
  function narrowNetwork(cap: number, rest: "stall" | "queue" | "reset") {
    const queue: (() => void)[] = [];
    const seen = { taken: 0, sent: [] as number[], resent: 0 };
    const transfer: TransferRun<Item>["transfer"] = async (item, { signal, moved }) => {
      if (seen.sent.includes(item.id)) seen.resent += 1;
      seen.sent.push(item.id);
      const aborted = new Promise<never>((_, reject) => {
        signal.addEventListener("abort", () => reject(new Error("aborted")));
      });
      if (seen.taken >= cap) {
        if (rest === "reset") throw new Error("reset");
        if (rest === "stall") await aborted;
        await Promise.race([new Promise<void>((resolve) => queue.push(resolve)), aborted]);
      }
      seen.taken += 1;
      await new Promise((resolve) => setTimeout(resolve, 100));
      moved();
      seen.taken -= 1;
      queue.shift()?.();
    };
    return { seen, transfer };
  }

  // Downloads start at 1 and uploads at 3; the network takes just that, or more for a while.
  for (const rest of ["stall", "queue", "reset"] as const) {
    for (const [lanes, cap] of [
      [1, 1],
      [3, 3],
      [1, 6],
      [3, 6],
      [3, 13],
    ] as const) {
      it(`finishes from ${lanes} on a network that takes ${cap} and does ${rest} with more`, async () => {
        const { seen, transfer } = narrowNetwork(cap, rest);
        const startedAt = Date.now();
        const run = runTransfers(items(200), { lanes, bytesOf, transfer });
        expect(await settle(run)).toBe("done");
        expect(new Set(seen.sent).size).toBe(200);
        // One round of waiting, however many were given up; queued ones are not given up at all.
        const today = Math.ceil(200 / lanes) * 100;
        const waiting = TRANSFER_LIMITS.stallMs + TRANSFER_LIMITS.againMs + 2_000;
        expect(Date.now() - startedAt).toBeLessThan(today + (rest === "queue" ? 1 : waiting));
        expect(seen.resent).toBeLessThanOrEqual(rest === "queue" ? 0 : TRANSFER_LIMITS.small);
      });
    }
  }

  it("never gives up a small transfer that moves, however slow", async () => {
    let slow = 0;
    const transfer: TransferRun<Item>["transfer"] = async (item, { signal, moved }) => {
      // After the first ones the network slows down to a crawl.
      const steps = item.id < 20 ? 1 : 30;
      if (steps > 1) slow += 1;
      for (let step = 0; step < steps; step += 1) {
        await new Promise((resolve) => setTimeout(resolve, steps > 1 ? 5_000 : 100));
        if (signal.aborted) throw new Error("aborted");
        moved();
      }
    };
    expect(await settle(runTransfers(items(60), { lanes: 1, bytesOf, transfer }))).toBe("done");
    expect(slow).toBe(40);
  });

  it("sends again a large file nobody answers after extra ones, but never one that has moved", async () => {
    const mixed = items(40).map((item) => (item.id >= 30 ? { ...item, bytes: 5e6 } : item));
    const sent: number[] = [];
    const transfer: TransferRun<Item>["transfer"] = async (item, { signal, moved }) => {
      const first = !sent.includes(item.id);
      sent.push(item.id);
      if (item.id === 32 && first) {
        await new Promise((_, reject) => {
          signal.addEventListener("abort", () => reject(new Error("aborted")));
        });
      }
      moved();
      // A download tells only that a large file began: the rest may take minutes.
      await new Promise((resolve) => setTimeout(resolve, item.id >= 30 ? 300_000 : 100));
      if (signal.aborted) throw new Error("aborted");
    };
    let outcome: unknown;
    void runTransfers(mixed, { lanes: 3, bytesOf, transfer }).then(() => {
      outcome = "done";
    });
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(outcome).toBe("done");
    expect(sent.filter((id) => id >= 30).sort()).toEqual([
      30, 31, 32, 32, 33, 34, 35, 36, 37, 38, 39,
    ]);
  });

  it("never repeats a transfer whose API call failed, even beside others", async () => {
    const refused = new ApiFailure("network", 0);
    const { seen, transfer } = network((item) => {
      if (item.id === 30) throw refused;
    });
    const failed = await settle(runTransfers(items(200), { lanes: 1, bytesOf, transfer }));
    expect(seen.peak).toBeGreaterThan(1);
    expect(failed).toBe(refused);
    expect(seen.started.filter((id) => id === 30)).toHaveLength(1);
  });

  it("waits longer each time for an answer that is only slow", async () => {
    let sent = 0;
    const transfer: TransferRun<Item>["transfer"] = async (item, { signal }) => {
      if (item.id === 30) sent += 1;
      await new Promise((resolve) => setTimeout(resolve, item.id === 30 ? 30_000 : 100));
      if (signal.aborted) throw new Error("aborted");
    };
    expect(await settle(runTransfers(items(60), { lanes: 3, bytesOf, transfer }))).toBe("done");
    expect(sent).toBeGreaterThan(1);
    expect(sent).toBeLessThanOrEqual(4);
  });

  it("never gives up anything while there are only the usual few", async () => {
    let aborted = 0;
    const transfer: TransferRun<Item>["transfer"] = async (_item, { signal }) => {
      signal.addEventListener("abort", () => {
        aborted += 1;
      });
      await new Promise((resolve) => setTimeout(resolve, 600_000));
    };
    await settle(runTransfers(items(3), { lanes: 3, bytesOf, transfer }));
    expect(aborted).toBe(0);
  });

  it("aborts everything in flight and starts nothing more when it is cancelled", async () => {
    const controller = new AbortController();
    const { seen, transfer } = network((item, _live, signal) => {
      if (item.id === 30) controller.abort();
      if (signal.aborted) throw new Error("aborted");
    });
    const { signal } = controller;
    const run = runTransfers(items(200), { lanes: 1, bytesOf, transfer, signal });
    expect(await settle(run)).toEqual(new Error("aborted"));
    expect(seen.started.length).toBeLessThan(60);
    expect(seen.live).toBe(0);
  });

  it("tells a transfer to retry by itself only while there were no others beside it", async () => {
    const answers: boolean[] = [];
    let fail = true;
    const { transfer } = network();
    const run: TransferRun<Item>["transfer"] = async (item, use) => {
      await transfer(item, use);
      if (item.id !== 30 && !(item.id === 40 && fail)) return;
      if (item.id === 40) fail = false;
      const may = use.mayRetry();
      answers.push(may);
      if (!may) throw new Error("again");
    };
    expect(await settle(runTransfers(items(80), { lanes: 3, bytesOf, transfer: run }))).toBe(
      "done",
    );
    expect(answers[0]).toBe(false);
    expect(answers.slice(1)).toContain(true);
  });

  it("does nothing for no items", async () => {
    const { seen, transfer } = network();
    expect(await settle(runTransfers([], { lanes: 3, bytesOf, transfer }))).toBe("done");
    expect(seen.started).toEqual([]);
  });
});
