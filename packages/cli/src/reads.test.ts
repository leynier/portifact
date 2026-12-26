import { describe, expect, it } from "vitest";
import { CliError } from "./errors.ts";
import { Stopped } from "./gate.ts";
import { READS_AT_ONCE, REFUSAL_WAITS_MS, ReadLane } from "./reads.ts";

const refusal = () => new CliError("rate_limited", "Wait.");
const outage = () => new CliError("server_error", "Down.");
const turn = () => new Promise<void>((resolve) => setImmediate(resolve));

function lane() {
  const sleeps: number[] = [];
  const reads = new ReadLane({
    sleep: async (ms) => {
      sleeps.push(ms);
    },
  });
  const seen = { now: 0, peak: 0 };
  /** Runs `count` reads; `answer` gets the read's number, its attempt and how many are in flight. */
  const run = (count: number, answer: (n: number, attempt: number, together: number) => void) =>
    Promise.allSettled(
      Array.from({ length: count }, (_, n) => {
        let attempt = 0;
        return reads.run(async () => {
          attempt += 1;
          seen.now += 1;
          seen.peak = Math.max(seen.peak, seen.now);
          const together = seen.now;
          await turn();
          seen.now -= 1;
          answer(n, attempt, together);
          return n;
        });
      }),
    );
  return { reads, run, seen, sleeps };
}

describe("ReadLane", () => {
  it("runs a few reads at once and answers each its own", async () => {
    const { run, seen, sleeps } = lane();
    const results = await run(30, () => {});
    expect(results.map((r) => (r.status === "fulfilled" ? r.value : null))).toEqual(
      Array.from({ length: 30 }, (_, n) => n),
    );
    expect(seen.peak).toBe(READS_AT_ONCE);
    expect(sleeps).toEqual([]);
  });

  it("asks a refused read again alone, and reads one at a time from then on", async () => {
    const { run, seen } = lane();
    const alone: number[] = [];
    const results = await run(30, (n, attempt, together) => {
      if (n === 3 && attempt === 1) throw refusal();
      if (n === 3 || n > READS_AT_ONCE * 2) alone.push(together);
    });
    expect(results.every((r) => r.status === "fulfilled")).toBe(true);
    expect(new Set(alone)).toEqual(new Set([1]));
    seen.peak = 0;
    await run(5, () => {});
    expect(seen.peak).toBe(1);
  });

  it("waits longer each time, then the refusal is final and later ones wait no more", async () => {
    const { run, sleeps } = lane();
    const results = await run(3, () => {
      throw refusal();
    });
    expect(results.every((r) => r.status === "rejected")).toBe(true);
    expect(sleeps.filter((ms) => ms > 1_000)).toEqual(REFUSAL_WAITS_MS.slice(1));
  });

  it("halves after reads that failed together, and gives each its attempts alone", async () => {
    const { run, seen } = lane();
    const attempts: number[] = [];
    const results = await run(READS_AT_ONCE, (n, attempt) => {
      attempts[n] = attempt;
      if (attempt < 4) throw outage();
    });
    expect(results.every((r) => r.status === "fulfilled")).toBe(true);
    expect(attempts).toEqual(Array(READS_AT_ONCE).fill(4));
    seen.peak = 0;
    await run(20, () => {});
    expect(seen.peak).toBe(READS_AT_ONCE / 2);
  });

  it("throws what lasts and what no retry helps", async () => {
    const down = await lane().run(1, () => {
      throw outage();
    });
    expect(down).toMatchObject([{ status: "rejected", reason: { code: "server_error" } }]);
    let calls = 0;
    const missing = await lane().run(1, () => {
      calls += 1;
      throw new CliError("not_found", "Gone.");
    });
    expect(missing).toMatchObject([{ status: "rejected", reason: { code: "not_found" } }]);
    expect(calls).toBe(1);
  });

  it("starts nothing after stop, retries included", async () => {
    const { reads, run } = lane();
    let calls = 0;
    const results = run(20, () => {
      calls += 1;
      throw outage();
    });
    reads.stop();
    const reasons = (await results).map((r) => (r.status === "rejected" ? r.reason : null));
    expect(calls).toBe(READS_AT_ONCE);
    expect(reasons.every((reason) => reason instanceof Stopped)).toBe(true);
  });
});
