// How many more files than before a command may move at once. The four lanes files always had stay as
// they were; this decides about the transfers beside them, the extras. Some networks (a company
// proxy, a home router) take only a few connections, and refuse the next one, or take it and never
// answer. So extras start once files came through, a few more each time, and end for good at the
// first failure of any kind; and what failed or got no answer beside them starts over in the old
// lanes with all its attempts. Such a network costs at most a few files sent twice.
import { RETRY_ATTEMPTS, RETRY_BASE_MS } from "./api.ts";
import { CliError, Unanswered } from "./errors.ts";
import { messages } from "./messages.ts";
import type { Runtime, WhenUnanswered } from "./runtime.ts";

/**
 * The way back for a network where any of this goes wrong: set, a command opens the connections it
 * had before there were extras, one thing after another where it did so, and waits for each answer.
 */
export const FEW_CONNECTIONS_ENV = "PORTIFACT_FEW_CONNECTIONS";

/** Unset, empty, `0` and `false` leave the mode off: a CI job may have to set it either way. */
function fewConnections(set = ""): boolean {
  return !["", "0", "false"].includes(set.trim().toLowerCase());
}

/** What a network that takes few connections may end in. */
const NETWORK_FAILURES: ReadonlySet<string> = new Set([
  "network_error",
  "upload_failed",
  "download_failed",
]);

/** Files a command always moved at once. */
export const OLD_LANES = 4;

/** Extras at once after each step: the first finds out with one connection. */
export const EXTRAS = [1, 4, 12] as const;

/** Answers before the first extra: two rounds, so the second shows a round trip on its own. */
const WARM_UP = 2 * OLD_LANES;

/**
 * How long a file may go without a byte once there were extras: some times the slowest small answer
 * so far, and more by its size. A download gets the time a proxy that scans files holds it back, at
 * 4 Mbps. Nothing tells how far an upload is, so it gets the time that everything in flight takes
 * at the speed so far.
 */
const PATIENCE = { times: 4, atLeastMs: 1_000, scannedBytesPerMs: 500 } as const;

/** The longest a file is waited for in the old lanes, in times the first wait. */
const LONGEST_WAIT = 256;

/** Answers up to this size tell how long a round trip takes. */
export const SMALL_BYTES = 256 * 1024;

/** The same for an API call. The API had its connections before the extras, so this is rare. */
const API_MS = 30_000;

/** How to send one request. */
export interface Sending {
  signal: AbortSignal;
  headers: Record<string, string>;
  /** Tells that bytes of the answer came, and waits for more. */
  progress: () => void;
  /** Waits for nothing until `progress`: a disk that takes long is not a network without answer. */
  pause: () => void;
  /** Reads the answer's body whole, telling its progress where that matters. */
  body: (response: Response) => Promise<Buffer>;
}
export type Send<T> = (how: Sending) => Promise<T>;

/** The bytes of an answer chunk by chunk, telling `progress` as they come; `size` is what it should have. */
async function bodyOf(response: Response, progress: () => void, size = 0): Promise<Buffer> {
  let bytes = Buffer.allocUnsafe(Math.min(size, MOST_AHEAD_BYTES));
  let used = 0;
  const reader = response.body?.getReader();
  for (;;) {
    const chunk = await reader?.read();
    if (!chunk || chunk.done) return bytes.subarray(0, used);
    progress();
    const needed = used + chunk.value.byteLength;
    if (needed > bytes.length) {
      const larger = Buffer.allocUnsafe(Math.max(needed, 2 * bytes.length));
      bytes.copy(larger, 0, 0, used);
      bytes = larger;
    }
    bytes.set(chunk.value, used);
    used = needed;
  }
}
const MOST_AHEAD_BYTES = 256 * 1024 * 1024;

/** Ends an attempt that failed beside extras. */
export class StartOver extends Error {}

/** One for everything a command asks the network. */
export class Ramp {
  /** The runtime the command goes on with: its API calls go by their rule (`WhenUnanswered`). */
  readonly runtime: Runtime;
  /** Transfers to come: something new is only tried when enough of them are left. */
  expected = 0;
  /** Tells how many extras are in flight. */
  extras: () => number = () => 0;

  /** `FEW_CONNECTIONS_ENV` is on: no extras, no timer, and API calls go straight to the network. */
  readonly off: boolean;
  /** There were extras, so a failure may be theirs. */
  widened = false;
  /** No more extras, ever. */
  narrowed: boolean;

  #step = -1;
  /** Transfers that wait for the network. The others are at the disk and use no connection. */
  readonly #sending = new Set<Turn>();
  /**
   * What was on its way when all of a step's connections were in use. The HTTP client chooses which
   * request gets a new one, so the step holds once every one of these was answered.
   */
  #proof: Set<Turn> | undefined;
  /** Connections the extras opened that are still there, for all this knows. */
  #open = 0;
  #answers = 0;
  #fastest = 0;
  #slowest = 0;
  /** What was moved since the first transfer began. */
  #bytes = 0;
  #since: number | undefined;

  constructor(runtime: Runtime) {
    this.off = fewConnections(runtime.env[FEW_CONNECTIONS_ENV]);
    this.narrowed = this.off;
    this.runtime = this.off ? runtime : { ...runtime, api: (rule, ask) => this.#api(rule, ask) };
  }

  /** `error`, naming the way to do without extras when they may be why the network failed. */
  explained(error: unknown): unknown {
    if (!this.widened || !(error instanceof CliError) || !NETWORK_FAILURES.has(error.code)) {
      return error;
    }
    return new CliError(
      error.code,
      `${error.message} ${messages.errors.fewConnections}`,
      error.details,
    );
  }

  /** Whether one more extra may start. */
  room(): boolean {
    const extras = this.extras();
    if (this.narrowed || (this.#ending && extras >= this.#open)) return false;
    // More than the last step only while an extra without an answer would cost no time: the old
    // lanes have work for as long as it would be waited for.
    const more = this.#proof || (this.expected / OLD_LANES) * this.#fastest >= this.patience;
    return extras < (EXTRAS[more ? this.#step : this.#step - 1] ?? 0);
  }

  /** For a transfer that was let in, until `end`; `check` throws when nothing else may start. */
  begin(check: () => void = () => {}): Turn {
    const turn = new Turn(this, this.narrowed, check);
    this.expected -= 1;
    this.#since ??= this.runtime.now();
    const extras = this.extras();
    this.widened ||= extras > 0;
    this.#open = Math.max(this.#open, this.#ending ? 0 : extras);
    return turn;
  }

  end(turn: Turn): void {
    if (this.#proof?.delete(turn)) {
      // It never used the network (the file was there already), so it showed nothing.
      if (!turn.answered) this.#proof = undefined;
      else if (this.#proof.size === 0) this.#next();
    } else if (this.#step < 0 && this.#answers >= WARM_UP) this.#next();
  }

  /** `turn` sends a request; `arrived` once it waits for the network no more. */
  sends(turn: Turn): void {
    this.#sending.add(turn);
    const all = OLD_LANES + (EXTRAS[this.#step] ?? Number.POSITIVE_INFINITY);
    if (this.#sending.size === all) this.#proof ??= new Set(this.#sending);
  }

  arrived(turn: Turn): void {
    this.#sending.delete(turn);
  }

  #next(): void {
    if (this.#step === EXTRAS.length - 1) return;
    this.#step += 1;
    this.#proof = undefined;
  }

  answered(ms: number, bytes: number): void {
    this.#bytes += bytes;
    if (bytes > SMALL_BYTES) return;
    this.#slowest = Math.max(this.#slowest, ms);
    this.#fastest = this.#answers === 0 ? ms : Math.min(this.#fastest, ms);
    this.#answers += 1;
  }

  failed(turn: Turn): void {
    if (turn.crowded) this.#open -= 1;
    this.narrowed = true;
  }

  /** The extras are over, or two rounds of the old lanes from it. */
  get #ending(): boolean {
    return this.narrowed || this.expected < this.#open + 2 * OLD_LANES;
  }

  /**
   * Whether the next transfer closes its connection. Those of the extras go before the end: left
   * idle they may be all a network takes, and the next new one (the commit's, after a long upload)
   * would never be answered.
   */
  closes(): boolean {
    return this.#ending && this.gone();
  }

  /** A connection is gone; tells whether the extras had left one more than there always were. */
  gone(): boolean {
    if (this.#open <= 0) return false;
    this.#open -= 1;
    return true;
  }

  /** How long `bytes` take at the speed so far. */
  timeOf(bytes: number): number {
    const elapsed = this.runtime.now() - (this.#since ?? 0);
    return this.#bytes > 0 ? (bytes * elapsed) / this.#bytes : 0;
  }

  /** How long the answer to a small file is waited for. */
  get patience(): number {
    return Math.max(PATIENCE.atLeastMs, PATIENCE.times * this.#slowest);
  }

  /** Aborts `signal` once there were extras and nothing came for `ms`, until `stop`. */
  quiet(ms: () => number) {
    const cut = new AbortController();
    let stop = () => {};
    const progress = () => {
      stop();
      if (this.off) return;
      stop = this.runtime.after(ms(), () => (this.widened ? cut.abort() : progress()));
    };
    progress();
    return { signal: cut.signal, progress, stop: () => stop() };
  }

  async #api(
    rule: WhenUnanswered,
    ask: (signal?: AbortSignal) => Promise<Response>,
  ): Promise<Response> {
    const quiet = rule === "wait" ? undefined : this.quiet(() => API_MS);
    try {
      const response = await ask(quiet?.signal);
      // Refused beside extras: whoever asks again should not be beside them.
      if (response.status === 429 || response.status >= 500) this.narrowed ||= this.widened;
      if (!quiet) return response;
      quiet.progress();
      const body = await bodyOf(response, quiet.progress);
      return new Response(body.length > 0 ? new Uint8Array(body) : null, response);
    } catch (error) {
      this.narrowed ||= this.widened;
      if (rule !== "fail" || !quiet?.signal.aborted) throw error;
      throw new Unanswered("network_error", "No answer.");
    } finally {
      quiet?.stop();
    }
  }
}

/** One transfer: what it asks the network, and what to do when that fails. */
export class Turn {
  /** The network answered it. */
  answered = false;
  #failures = 0;

  constructor(
    private readonly ramp: Ramp,
    /** It started after the first failure, so it runs as work always did. */
    readonly calm: boolean,
    private readonly check: () => void,
  ) {}

  /** Its failure may be the extras' doing. */
  get crowded(): boolean {
    return !this.calm && this.ramp.widened;
  }

  /**
   * Runs one request of `bytes`, beside `beside` in flight (its own included). Once there were
   * extras it is cut off when nothing comes for a while: beside them it starts over, and in the old
   * lanes it is sent again, in the end with longer waits.
   */
  async request<T>(run: Send<T>, { bytes = 0, beside = 0, upload = false } = {}): Promise<T> {
    const { ramp } = this;
    const more = () => (upload ? ramp.timeOf(beside) : bytes / PATIENCE.scannedBytesPerMs);
    for (let sent = 1; ; sent += 1) {
      // Each old lane may meet a few connections of the extras that died unnoticed.
      const times = 2 ** Math.max(0, sent - 4);
      const quiet = ramp.quiet(() => (ramp.patience + more()) * times);
      const start = ramp.runtime.now();
      ramp.sends(this);
      try {
        const answer = await run({
          signal: quiet.signal,
          headers: ramp.closes() ? { connection: "close" } : {},
          progress: quiet.progress,
          pause: () => {
            quiet.stop();
            ramp.arrived(this);
          },
          body: async (response) => {
            // Chunk by chunk takes more memory for a large file, so one waits as always before there
            // were extras. Of any other each chunk counts: a slow line is no dead connection.
            if (!ramp.off && (bytes <= SMALL_BYTES || ramp.widened))
              return bodyOf(response, quiet.progress, bytes);
            quiet.stop();
            return Buffer.from(await response.arrayBuffer());
          },
        });
        if (!quiet.signal.aborted) {
          this.answered = true;
          ramp.answered(ramp.runtime.now() - start, bytes);
          return answer;
        }
      } catch (error) {
        if (!quiet.signal.aborted) throw error;
      } finally {
        quiet.stop();
        ramp.arrived(this);
      }
      if (!this.calm) throw new StartOver();
      this.check();
      // Over eight minutes without a byte: a failure like any other, with the usual attempts.
      if (times >= LONGEST_WAIT) throw new Error("no answer");
    }
  }

  /** An answer that says a link expired, as a filter may also say of one connection too many. */
  doubt(): void {
    if (this.crowded) this.ramp.failed(this);
  }

  /**
   * After a storage answer that failed (`status` 0 when there was none): answers true to send it
   * again, in most cases after a wait, or false when that would not help or its attempts are used
   * up. Beside extras it throws `StartOver` instead.
   */
  async retry(status: number): Promise<boolean> {
    if (status !== 0 && status < 500 && status !== 429) return false;
    this.ramp.failed(this);
    if (this.crowded) throw new StartOver();
    // A network may drop every connection the extras left. A file that meets one of those has done
    // nothing wrong, and there are only so many: it is sent again at once, with all its attempts.
    if (status === 0 && this.ramp.gone()) {
      this.check();
      return true;
    }
    this.#failures += 1;
    if (this.#failures >= RETRY_ATTEMPTS) return false;
    await this.ramp.runtime.sleep(RETRY_BASE_MS * 2 ** (this.#failures - 1));
    this.check();
    return true;
  }
}
