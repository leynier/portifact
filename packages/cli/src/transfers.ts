// How many files `publish`, `pull` and `export` move at once. A small file is mostly a round trip,
// so many go together; a large one is mostly bandwidth and memory, so those keep a few at a time.

import { Gate } from "./gate.ts";

export const TRANSFER_LIMITS = {
  /** Transfers of any size in flight at once. */
  anySize: 4,
  /**
   * Transfers at once while everything in flight fits in `smallBytes`. Each is a connection of its
   * own (HTTP/1.1), so this stays at what package managers open to one host, which home routers
   * and company proxies take.
   */
  small: 16,
  /**
   * What more than `anySize` transfers may hold together, in memory and on the wire. At 400 kbps
   * it takes about 20 seconds, inside the 30 second margin a signed URL has left when it is used.
   */
  smallBytes: 1024 * 1024,
} as const;

/** Waits before a retry (`wait`), then until the retry may use the network. */
export type Pause = (wait: Promise<void>) => Promise<void>;

/**
 * The limits above for every `runTransfers` that shares one: `export` moves the files of several
 * versions side by side.
 */
export class TransferBudget {
  #narrowed = false;
  /** Transfers using the network: the running ones that are not paused. */
  #sending = 0;
  readonly #retries: (() => void)[] = [];
  readonly #gate: Gate = new Gate((bytes) => {
    const { count, weight } = this.#gate;
    const { anySize, small, smallBytes } = TRANSFER_LIMITS;
    return count < anySize || (!this.#narrowed && count < small && weight + bytes <= smallBytes);
  });

  /** Waits for a place (`Gate.enter`); `start` and `end` go around the transfer. */
  enter(bytes: number): Promise<void> | undefined {
    return this.#gate.enter(bytes);
  }

  start(): void {
    this.#sending += 1;
  }

  end(bytes: number): void {
    this.#rest();
    this.#gate.leave(bytes);
  }

  /** Gives back a place no transfer used. */
  leave(bytes: number): void {
    this.#gate.leave(bytes);
  }

  readonly pause: Pause = async (wait) => {
    this.#narrowed = true;
    this.#rest();
    await wait;
    if (this.#sending < TRANSFER_LIMITS.anySize) this.#sending += 1;
    else await new Promise<void>((resolve) => this.#retries.push(resolve));
    this.#gate.check();
  };

  /** Starts no more transfers, retries included; the ones in flight go on. */
  stop(): void {
    this.#gate.stop();
  }

  #rest(): void {
    const retry = this.#sending <= TRANSFER_LIMITS.anySize ? this.#retries.shift() : undefined;
    // The retry takes the place that was left, so the count stays.
    if (retry) retry();
    else this.#sending -= 1;
  }
}

/**
 * Runs `transfer` for every item, started in order. What is in flight is always at most `anySize`
 * transfers, or at most `small` that hold `smallBytes` together, counting every run that shares
 * `budget`. The first failure stops new transfers; the ones in flight finish before it is thrown.
 *
 * A transfer that has to retry waits through `pause`. From then on the run keeps to `anySize`,
 * retries included: the storage or a proxy that refused may only take that many connections.
 */
export async function runTransfers<T>(
  items: readonly T[],
  bytesOf: (item: T) => number,
  transfer: (item: T, pause: Pause) => Promise<void>,
  budget = new TransferBudget(),
): Promise<void> {
  const running = new Set<Promise<void>>();
  let failure: { error: unknown } | undefined;
  for (const item of items) {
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
    budget.start();
    const run: Promise<void> = transfer(item, budget.pause)
      .catch((error: unknown) => {
        failure ??= { error };
      })
      .finally(() => {
        running.delete(run);
        budget.end(size);
      });
    running.add(run);
  }
  await Promise.all(running);
  if (failure) throw failure.error;
}
