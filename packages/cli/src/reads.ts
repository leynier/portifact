// API reads side by side, for a command that needs thousands of them (`export`). A server that
// refuses or fails gets fewer at once, and what it refused is asked again with nothing beside it,
// so reading in parallel never loses an answer that one read after another would have got.
import { RETRY_ATTEMPTS, RETRY_BASE_MS } from "./api.ts";
import { CliError, isTransient } from "./errors.ts";
import { Gate } from "./gate.ts";
import type { Runtime } from "./runtime.ts";

/**
 * API reads in flight at once. Each one runs queries in a database that answers them one after
 * another for everyone who uses it, so one export must not fill its queue. And each is a
 * connection: `export` always read an artifact's records side by side, up to seven at once, so
 * fewer than that ask nothing new of the network.
 */
export const READS_AT_ONCE = 4;

/**
 * The waits after "too many requests", for the whole run: about a minute, the usual window of a
 * request limit, so what the first burst used up comes back. After them a refusal is final.
 */
export const REFUSAL_WAITS_MS = [1_000, 2_000, 4_000, 8_000, 16_000, 32_000] as const;

const isRefused = (error: unknown) => error instanceof CliError && error.code === "rate_limited";

export class ReadLane {
  /** Reads at once now. A refusal leaves one for good; another failure halves it. */
  #limit = READS_AT_ONCE;
  #narrowings = 0;
  #refusals = 0;
  #answers = 0;
  // A read that must run alone weighs as much as all of them.
  readonly #gate: Gate = new Gate(
    (weight) =>
      this.#gate.count === 0 || (weight === 1 && this.#gate.weight + weight <= this.#limit),
  );

  constructor(private readonly runtime: Pick<Runtime, "sleep">) {}

  /** Starts no more reads. */
  stop(): void {
    this.#gate.stop();
  }

  async run<T>(call: () => Promise<T>): Promise<T> {
    await this.#gate.enter(1);
    const shared = this.#limit > 1;
    const narrowings = this.#narrowings;
    try {
      const answer = await (shared ? call() : this.#alone(call));
      this.#answers += 1;
      return answer;
    } catch (error) {
      if (!shared || !(isRefused(error) || isTransient(error))) throw error;
      if (isRefused(error)) this.#limit = 1;
      // Reads that failed together narrow it once.
      else if (narrowings === this.#narrowings) this.#limit = Math.ceil(this.#limit / 2);
      this.#narrowings += 1;
    } finally {
      this.#gate.leave(1);
    }

    const answers = this.#answers;
    await this.#gate.enter(READS_AT_ONCE, true);
    try {
      // Unless the server has answered since, it needs a moment.
      if (this.#answers === answers) await this.#wait(RETRY_BASE_MS);
      const answer = await this.#alone(call);
      this.#answers += 1;
      return answer;
    } finally {
      this.#gate.leave(READS_AT_ONCE);
    }
  }

  /** The call with nothing beside it, with the attempts one read after another gets. */
  async #alone<T>(call: () => Promise<T>): Promise<T> {
    let failures = 0;
    for (;;) {
      try {
        return await call();
      } catch (error) {
        let wait: number | undefined;
        if (isRefused(error)) {
          wait = REFUSAL_WAITS_MS[this.#refusals];
          this.#refusals += 1;
        } else if (isTransient(error)) {
          failures += 1;
          if (failures < RETRY_ATTEMPTS) wait = RETRY_BASE_MS * 2 ** (failures - 1);
        }
        if (wait === undefined) throw error;
        await this.#wait(wait);
      }
    }
  }

  async #wait(ms: number): Promise<void> {
    await this.runtime.sleep(ms);
    this.#gate.check();
  }
}
