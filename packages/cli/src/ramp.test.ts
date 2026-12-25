import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CliError } from "./errors.ts";
import { EXTRAS, FEW_CONNECTIONS_ENV, Ramp, type Sending, StartOver, type Turn } from "./ramp.ts";
import { after, type WhenUnanswered } from "./runtime.ts";
import { rampRuntime } from "./testing/ramp.ts";

const LANES = 4;

describe("Ramp", () => {
  let now: number;
  let ramp: Ramp;
  let turns: Turn[];
  /** What the lane let in. */
  let count: number;
  beforeEach(() => {
    now = 0;
    turns = [];
    count = 0;
    ramp = new Ramp(rampRuntime({ now: () => now }));
    ramp.extras = () => Math.max(0, count - LANES);
    ramp.expected = 10_000;
  });

  /** Starts as much as fits beside what is in flight, and tells how many are. */
  function fill(): number {
    while (count < LANES || ramp.room()) {
      count += 1;
      const turn = ramp.begin();
      ramp.sends(turn);
      turns.push(turn);
    }
    return count;
  }
  function end(turn: Turn, answered = true) {
    if (answered) {
      turn.answered = true;
      ramp.answered(1_000, 1_000);
    }
    ramp.arrived(turn);
    ramp.end(turn);
    count -= 1;
    turns.splice(turns.indexOf(turn), 1);
  }
  function fail() {
    const turn = ramp.begin();
    ramp.failed(turn);
    ramp.end(turn);
  }
  /** Everything in flight ends a second later; tells how many that was. */
  function round(): number {
    const size = fill();
    now += 1_000;
    for (const turn of [...turns]) end(turn);
    return size;
  }

  it("adds one, then a few, then all, each after the last came through", () => {
    const sizes = Array.from({ length: 12 }, () => round() - LANES);
    expect(sizes.slice(0, 2)).toEqual([0, 0]);
    expect([...new Set(sizes)]).toEqual([0, ...EXTRAS]);
  });

  it("does not go on while anything asked beside the extra has no answer", () => {
    round();
    round();
    // Whichever of the five got the new connection: here it is not the one that came last.
    expect(fill()).toBe(LANES + 1);
    const stuck = turns[1] as Turn;
    for (let i = 0; i < 50; i++) {
      now += 100;
      end(turns.find((turn) => turn !== stuck) as Turn);
      expect(fill()).toBe(LANES + 1);
    }
    end(stuck);
    expect(fill()).toBe(LANES + 4);
  });

  it("does not go on while one of them is at the disk, so that no connection was tried", () => {
    round();
    round();
    const start = () => {
      count += 1;
      const turn = ramp.begin();
      ramp.sends(turn);
      turns.push(turn);
      return turn;
    };
    for (let i = 0; i < 20; i++) {
      const [written] = Array.from({ length: LANES }, start);
      // Its answer came, and its file is being written when the fifth is sent.
      ramp.arrived(written as Turn);
      expect(ramp.room()).toBe(true);
      start();
      expect(ramp.room()).toBe(false);
      now += 1_000;
      for (const turn of [...turns]) end(turn);
    }
    // With all five on the wire it does.
    round();
    expect(fill()).toBe(LANES + 4);
  });

  it("learns nothing from work that never used the network", () => {
    round();
    round();
    for (let i = 0; i < 20; i++) {
      expect(fill()).toBe(LANES + 1);
      for (const turn of [...turns]) end(turn, false);
    }
  });

  it("tries nothing new near the end, where no answer would cost time", () => {
    const short = new Ramp(rampRuntime({ now: () => now }));
    short.expected = 8 + 15;
    for (let i = 0; i < 8; i++) {
      const turn = short.begin();
      now += 1_000;
      short.answered(1_000, 1_000);
      short.end(turn);
    }
    // 15 left take four lanes under four seconds; an answer is waited for that long.
    expect(short.room()).toBe(false);
    short.expected += 1;
    expect(short.room()).toBe(true);
  });

  it("never adds any again after a failure", () => {
    for (let i = 0; i < 12; i++) round();
    fail();
    for (let i = 0; i < 12; i++) expect(round()).toBe(LANES);
  });

  describe("a request without an answer", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    /** Never answers, as a network that takes a connection and forgets it; counts the times. */
    function silent(answersAt = 0) {
      const seen = { asked: 0 };
      const ask = ({ signal }: Sending) => {
        seen.asked += 1;
        return new Promise<string>((resolve, reject) => {
          if (seen.asked === answersAt) resolve("answer");
          signal.addEventListener("abort", () => reject(new Error("aborted")));
        });
      };
      return { seen, ask };
    }

    it("is waited for as always while there were no extras", async () => {
      const { seen, ask } = silent();
      let settled = false;
      const turn = ramp.begin();
      void turn.request(ask).finally(() => {
        settled = true;
      });
      await vi.advanceTimersByTimeAsync(3_600_000);
      expect({ settled, ...seen }).toEqual({ settled: false, asked: 1 });
    });

    it("is cut off too when the first extra came after it", async () => {
      round();
      round();
      count = 4;
      const before = ramp.begin();
      const { seen, ask } = silent();
      const outcome = before.request(ask).catch((error) => error);
      await vi.advanceTimersByTimeAsync(3_600_000);
      expect(seen.asked).toBe(1);
      count = 5;
      ramp.begin();
      await vi.advanceTimersByTimeAsync(8_000);
      expect(await outcome).toBeInstanceOf(StartOver);
    });

    it("starts over beside extras, and later is asked again without using an attempt", async () => {
      round();
      round();
      fill();
      const cut = silent();
      const outcome = (turns[4] as Turn).request(cut.ask).catch((error) => error);
      await vi.advanceTimersByTimeAsync(3_999);
      expect(cut.seen.asked).toBe(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(await outcome).toBeInstanceOf(StartOver);

      fail();
      const calm = silent(6);
      const answer = ramp.begin().request(calm.ask);
      // Four waits of 4 seconds, since it may meet a few dead connections, then a longer one.
      await vi.advanceTimersByTimeAsync(4 * 4_000 + 8_000 - 1);
      expect(calm.seen.asked).toBe(5);
      await vi.advanceTimersByTimeAsync(1);
      expect(await answer).toBe("answer");
    });

    it("does not send a file again forever", async () => {
      round();
      round();
      fill();
      fail();
      let sent = 0;
      const outcome = ramp
        .begin()
        .request(({ signal }) => {
          sent += 1;
          return new Promise((_, reject) => {
            signal.addEventListener("abort", () => reject(new Error("aborted")));
          });
        })
        .catch((error: Error) => error.message);
      await vi.advanceTimersByTimeAsync(3_600_000);
      expect(await outcome).toBe("no answer");
      expect(sent).toBe(12);
    });

    it("waits as always for a large body that began before there were extras", async () => {
      const large = { bytes: 10_000_000 };
      const slow = () =>
        new Response(
          new ReadableStream({
            start: (stream) =>
              void setTimeout(() => {
                stream.enqueue(new Uint8Array([1, 2, 3]));
                stream.close();
              }, 3_600_000),
          }),
        );
      const answer = ramp.begin().request(({ body }) => body(slow()), large);
      await vi.advanceTimersByTimeAsync(1_000);
      ramp.widened = true;
      await vi.advanceTimersByTimeAsync(3_600_000);
      expect([...(await answer)]).toEqual([1, 2, 3]);
    });

    it("goes on waiting for a small file while its bytes keep coming", async () => {
      ramp.widened = true;
      let cut = false;
      const answer = ramp.begin().request(
        ({ body, signal }) => {
          signal.addEventListener("abort", () => {
            cut = true;
          });
          let sent = 0;
          const slow = new ReadableStream<Uint8Array>({
            async pull(stream) {
              await new Promise((resolve) => setTimeout(resolve, 900));
              sent += 1;
              stream.enqueue(new Uint8Array([sent]));
              if (sent === 10) stream.close();
            },
          });
          return body(new Response(slow));
        },
        { bytes: 10 },
      );
      await vi.advanceTimersByTimeAsync(9_000);
      expect([...(await answer)]).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
      expect(cut).toBe(false);
    });

    it("gives a large file more time, counted from its last byte, and an upload by the speed so far", async () => {
      for (let i = 0; i < 12; i++) round();
      fill();
      const speed = 1 / ramp.timeOf(1);
      const seen = { stalled: 0, moving: 0, upload: 0 };
      const never =
        (name: keyof typeof seen, move = false) =>
        (how: Sending) => {
          seen[name] += 1;
          if (move) for (let at = 1; at <= 10; at++) after(at * 20_000, how.progress);
          return new Promise<string>((_, reject) => {
            how.signal.addEventListener("abort", () => reject(new Error("aborted")));
          });
        };
      const ended: string[] = [];
      const start = (turn: number, name: keyof typeof seen, sizes: object, move = false) =>
        void (turns[turn] as Turn)
          .request(never(name, move), sizes)
          .catch((error) => ended.push(`${name} ${error.constructor.name}`));
      start(0, "stalled", { bytes: 10_000_000 });
      start(1, "moving", { bytes: 10_000_000 }, true);
      start(2, "upload", { bytes: 200_000, beside: speed * 600_000, upload: true });
      // Four times the slowest answer, and 10 MB at 4 Mbps.
      await vi.advanceTimersByTimeAsync(23_999);
      expect(ended).toEqual([]);
      await vi.advanceTimersByTimeAsync(1);
      expect(ended).toEqual(["stalled StartOver"]);
      // Its last byte came at 200 seconds, and what is beside the upload takes 600.
      await vi.advanceTimersByTimeAsync(199_999);
      expect(ended).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(ended).toEqual(["stalled StartOver", "moving StartOver"]);
      await vi.advanceTimersByTimeAsync(379_999);
      expect(ended).toHaveLength(2);
      await vi.advanceTimersByTimeAsync(1);
      expect(ended).toHaveLength(3);
    });
  });

  /** The requests of `count` turns that close their connection. */
  async function closing(count: number): Promise<number> {
    let closed = 0;
    for (let i = 0; i < count; i++) {
      const turn = ramp.begin();
      await turn.request(async ({ headers }) => {
        if (headers.connection === "close") closed += 1;
      });
      ramp.end(turn);
    }
    return closed;
  }

  it("closes the connections the extras opened, once they are not needed", async () => {
    for (let i = 0; i < 12; i++) round();
    expect(await closing(100)).toBe(0);
    fail();
    // One is gone with the request that failed.
    expect(await closing(100)).toBe(Math.max(...EXTRAS) - 1);
  });

  it("closes them near the end of a run without failures", async () => {
    ramp = new Ramp(rampRuntime({ now: () => now }));
    ramp.extras = () => Math.max(0, count - LANES);
    ramp.expected = 300;
    for (let i = 0; i < 12; i++) round();
    // Whatever is left of the 300, only the last ones close theirs.
    expect(await closing(300)).toBe(Math.max(...EXTRAS));
  });

  describe("an API call without an answer", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    /** Asks an API that never answers, by `rule`; tells how it ended. */
    function ask(rule: WhenUnanswered) {
      const seen = { ended: "" };
      const never = (signal?: AbortSignal) =>
        new Promise<Response>((_, reject) => {
          signal?.addEventListener("abort", () => reject(new Error("aborted")));
        });
      ramp.runtime.api?.(rule, never).catch((error) => {
        seen.ended = error.constructor.name;
      });
      return seen;
    }

    it("is waited for as always while there were no extras", async () => {
      const all = (["wait", "repeat", "fail"] as const).map(ask);
      await vi.advanceTimersByTimeAsync(3_600_000);
      expect(all.map((seen) => seen.ended)).toEqual(["", "", ""]);
    });

    it("ends by its rule once there were, and ends them", async () => {
      ramp.widened = true;
      const all = (["wait", "repeat", "fail"] as const).map(ask);
      await vi.advanceTimersByTimeAsync(29_999);
      expect(all.map((seen) => seen.ended)).toEqual(["", "", ""]);
      await vi.advanceTimersByTimeAsync(1);
      expect(all.map((seen) => seen.ended)).toEqual(["", "Error", "Unanswered"]);
      expect(ramp.narrowed).toBe(true);
      await vi.advanceTimersByTimeAsync(3_600_000);
      expect(all[0]?.ended).toBe("");
    });

    it("counts from the last byte of its answer", async () => {
      ramp.widened = true;
      const body = (chunks: number) =>
        new ReadableStream<Uint8Array>({
          async start(stream) {
            for (let i = 0; i < chunks; i++) {
              await new Promise((resolve) => setTimeout(resolve, 20_000));
              stream.enqueue(new Uint8Array([97 + i]));
            }
            if (chunks === 5) stream.close();
          },
        });
      const slow = (chunks: number) =>
        ramp.runtime.api?.("repeat", async (signal) => {
          const stream = body(chunks);
          const cut = new Promise<never>((_, reject) => {
            signal?.addEventListener("abort", () => reject(new Error("aborted")));
          });
          cut.catch(() => {});
          const reader = stream.getReader();
          const guarded = new ReadableStream<Uint8Array>({
            async pull(out) {
              const next = await Promise.race([reader.read(), cut]);
              if (next.done) out.close();
              else out.enqueue(next.value);
            },
          });
          return new Response(guarded, { status: 201 });
        }) as Promise<Response>;
      const whole = slow(5);
      const half = slow(2).catch((error: Error) => error.message);
      await vi.advanceTimersByTimeAsync(100_000);
      const answer = await whole;
      expect([answer.status, await answer.text()]).toEqual([201, "abcde"]);
      expect(await half).toBe("aborted");
    });

    it.each([429, 503])("ends the extras when it is refused with %i", async (status) => {
      ramp.widened = true;
      const answer = await ramp.runtime.api?.("wait", async () => new Response("no", { status }));
      expect(answer?.status).toBe(status);
      expect(ramp.narrowed).toBe(true);
    });
  });

  it(`adds nothing, times nothing and leaves API calls alone with ${FEW_CONNECTIONS_ENV}`, async () => {
    let timers = 0;
    const after = () => {
      timers += 1;
      return () => {};
    };
    const runtime = rampRuntime({ now: () => now, after, env: { [FEW_CONNECTIONS_ENV]: "1" } });
    ramp = new Ramp(runtime);
    ramp.extras = () => Math.max(0, count - LANES);
    ramp.expected = 10_000;
    expect(ramp.runtime).toBe(runtime);
    for (let i = 0; i < 12; i++) expect(round()).toBe(LANES);
    const headers = await ramp.begin().request(async (how) => how.headers);
    expect(headers).toEqual({});
    expect(timers).toBe(0);
  });

  it.each([
    [undefined, false],
    ["", false],
    ["  ", false],
    ["0", false],
    [" 0 ", false],
    ["false", false],
    ["FALSE", false],
    [" False\n", false],
    ["1", true],
    ["true", true],
    ["yes", true],
    ["no", true],
    ["00", true],
  ])(`reads ${FEW_CONNECTIONS_ENV} %j as %s`, (set, off) => {
    const env = set === undefined ? {} : { [FEW_CONNECTIONS_ENV]: set };
    const runtime = rampRuntime({ now: () => now, env });
    const read = new Ramp(runtime);
    expect(read.off).toBe(off);
    // On, everything goes straight to the network, as before there were extras.
    expect(read.runtime === runtime).toBe(off);
  });

  it("names the way to do without extras only when they may be why the network failed", () => {
    const failure = new CliError("download_failed", "Could not download a.txt.", { reason: "x" });
    expect(ramp.explained(failure)).toBe(failure);
    ramp.widened = true;
    const told = ramp.explained(failure) as CliError;
    expect(told.message).toContain("Could not download a.txt. ");
    expect(told.message).toContain(`${FEW_CONNECTIONS_ENV}=1`);
    expect([told.code, told.details]).toEqual(["download_failed", { reason: "x" }]);
    for (const other of [new CliError("not_found", "Gone."), new Error("a bug")]) {
      expect(ramp.explained(other)).toBe(other);
    }
  });

  it("does not count a connection the extras left behind as a file's attempt", async () => {
    const waits: number[] = [];
    ramp = new Ramp(rampRuntime({ now: () => now, sleep: async (ms) => void waits.push(ms) }));
    ramp.extras = () => Math.max(0, count - LANES);
    ramp.expected = 10_000;
    for (let i = 0; i < 12; i++) round();
    // Its failure ends the extras; their twelve connections, less this one, stay open.
    await expect((ramp.begin() as Turn).retry(0)).rejects.toBeInstanceOf(StartOver);
    const left = Math.max(...EXTRAS) - 1;
    const turn = ramp.begin();
    // A refusal is an answer, so it is no such connection.
    expect(await turn.retry(503)).toBe(true);
    expect(waits).toEqual([1_000]);
    for (let i = 0; i < left; i++) expect(await turn.retry(0)).toBe(true);
    expect(waits).toEqual([1_000]);
    expect([await turn.retry(0), await turn.retry(0)]).toEqual([true, false]);
    expect(waits).toEqual([1_000, 2_000]);
  });

  it("closes nothing in a run that never had extras", async () => {
    ramp.expected = 0;
    expect(await closing(50)).toBe(0);
  });

  it("gives a storage failure its usual attempts, and starts over beside extras", async () => {
    const waits: number[] = [];
    const runtime = rampRuntime({
      now: () => now,
      sleep: async (ms) => void waits.push(ms),
    });
    const plain = new Ramp(runtime).begin();
    const answers = [await plain.retry(429), await plain.retry(0), await plain.retry(503)];
    expect(answers).toEqual([true, true, false]);
    expect(await plain.retry(404)).toBe(false);
    expect(waits.splice(0)).toEqual([1_000, 2_000]);

    const wide = new Ramp(runtime);
    wide.extras = () => 1;
    await expect(wide.begin().retry(429)).rejects.toBeInstanceOf(StartOver);
    expect(waits).toEqual([]);
    // The next one has all its attempts.
    const again = wide.begin();
    const later = [await again.retry(0), await again.retry(0), await again.retry(0)];
    expect(later).toEqual([true, true, false]);
  });
});
