// How many files `publish`, `pull` and `export` move at once. A small file is mostly a round trip,
// so many go together; a large one is mostly bandwidth and memory, so those keep a few at a time.
import { CliError, isTransient } from "./errors.ts";
import { Gate } from "./gate.ts";
import { OLD_LANES, Ramp, type Send, SMALL_BYTES, StartOver, type Turn } from "./ramp.ts";
import type { Runtime } from "./runtime.ts";

export const TRANSFER_LIMITS = {
  /** Transfers of any size in flight at once. */
  anySize: OLD_LANES,
  /**
   * Transfers at once while everything in flight fits in `smallBytes` and the network keeps up
   * (`Ramp`). Each is a connection of its own (HTTP/1.1), so this stays at what package managers
   * open to one host.
   */
  small: 16,
  /**
   * What more than `anySize` transfers may hold together, in memory and on the wire. At 400 kbps
   * it takes about 20 seconds, inside the 30 second margin a signed URL has left when it is used.
   */
  smallBytes: 1024 * 1024,
} as const;

/** What a transfer sends its storage requests through. */
export interface Place {
  /** Runs one request, cut off when it goes too long without an answer (`Turn.request`). */
  request<T>(run: Send<T>, upload?: boolean): Promise<T>;
  /** Tells that storage refused a link as expired, before it is renewed. */
  doubt(): void;
  /** Whether to send it again after `status` (0 for no answer), once it has waited. */
  retry(status: number): Promise<boolean>;
}

function placeOf(turn: Turn, bytes: number, inFlight: () => number): Place {
  return {
    request: (run, upload = false) => turn.request(run, { bytes, beside: inFlight(), upload }),
    doubt: () => turn.doubt(),
    retry: (status) => turn.retry(status),
  };
}

/** For one file after another, or a few at a time: the usual attempts and nothing else. */
export function plainPlace(runtime: Runtime): Place {
  const turn = new Ramp(runtime).begin();
  return placeOf(turn, 0, () => 0);
}

/**
 * The limits above for every `runTransfers` that shares one: `export` moves the files of several
 * versions side by side.
 */
export class TransferBudget {
  readonly #gate: Gate = new Gate((bytes) => {
    const { count, weight } = this.#gate;
    const { anySize, small, smallBytes } = TRANSFER_LIMITS;
    return count < anySize || (count < small && weight + bytes <= smallBytes && this.ramp.room());
  });

  constructor(readonly ramp: Ramp) {
    ramp.extras = () => Math.max(0, this.#gate.count - TRANSFER_LIMITS.anySize);
  }

  /** Waits for a place (`Gate.enter`); then `start` before the transfer and `end` after it. */
  enter(bytes: number, first = false): Promise<void> | undefined {
    return this.#gate.enter(bytes, first);
  }

  start(): Turn {
    return this.ramp.begin(() => this.#gate.check());
  }

  end(turn: Turn, bytes: number): void {
    this.ramp.end(turn);
    this.#gate.leave(bytes);
  }

  /** Gives back a place no transfer used. */
  leave(bytes: number): void {
    this.#gate.leave(bytes);
  }

  /** Bytes in flight. */
  get bytes(): number {
    return this.#gate.weight;
  }

  /** Starts no more transfers, retries included; the ones in flight go on. */
  stop(): void {
    this.#gate.stop();
  }
}

/**
 * Runs `transfer` for every item, the large ones first and otherwise in order. What is in flight is always at most `anySize`
 * transfers, or at most `small` that hold `smallBytes` together, counting every run that shares
 * `budget`. The first failure stops new transfers; the ones in flight finish before it is thrown.
 *
 * A transfer that fails while there are more than `anySize`, whatever the reason, runs once more
 * from the start, before the others and with at most `anySize`: only what fails then is a failure.
 */
export async function runTransfers<T>(
  items: readonly T[],
  bytesOf: (item: T) => number,
  transfer: (item: T, place: Place) => Promise<void>,
  budget: TransferBudget,
): Promise<void> {
  const running = new Set<Promise<void>>();
  let failure: { error: unknown } | undefined;

  const attempt = async (item: T, size: number, again: boolean): Promise<"again" | "ended"> => {
    const turn = budget.start();
    try {
      await transfer(
        item,
        placeOf(turn, size, () => budget.bytes),
      );
    } catch (error) {
      if (!again && !failure && turn.crowded && startsOver(error)) {
        if (!budget.ramp.narrowed) budget.ramp.failed(turn);
        return "again";
      }
      failure ??= { error };
    } finally {
      budget.end(turn, size);
    }
    return "ended";
  };
  const run = async (item: T, size: number) => {
    if ((await attempt(item, size, false)) === "ended") return;
    try {
      await budget.enter(size, true);
    } catch (error) {
      failure ??= { error };
      return;
    }
    if (failure) budget.leave(size);
    else await attempt(item, size, true);
  };

  // The large ones first: later, one may get a connection of the extras that the network forgot,
  // and for a large file it takes long to tell that from a slow one.
  const large = (item: T) => Number(bytesOf(item) > SMALL_BYTES);
  const ordered = budget.ramp.off ? items : [...items].sort((a, b) => large(b) - large(a));
  for (const item of ordered) {
    const size = bytesOf(item);
    try {
      const place = budget.enter(size);
      if (place) await place;
    } catch (error) {
      failure ??= { error };
      break;
    }
    if (failure) {
      budget.leave(size);
      break;
    }
    const started: Promise<void> = run(item, size).finally(() => {
      running.delete(started);
    });
    running.add(started);
  }
  await Promise.all(running);
  if (failure) throw failure.error;
}

/** What storage, or a proxy, may have refused only because there was too much at once. */
const MAYBE_CROWDED: ReadonlySet<string> = new Set([
  "download_failed",
  "upload_failed",
  "rate_limited",
]);

/**
 * Whether what ran beside it may have caused the failure. A disk that refused the file did not, and
 * neither did an answer of the API (the artifact is gone or refused): asking again changes nothing.
 */
function startsOver(error: unknown): boolean {
  if (error instanceof StartOver || isTransient(error)) return true;
  return error instanceof CliError && MAYBE_CROWDED.has(error.code);
}
