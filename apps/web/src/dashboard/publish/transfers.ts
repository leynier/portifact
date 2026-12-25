// How many files the page sends to or reads from storage at once. A small file is mostly a round
// trip, so many go together; a large one is mostly bandwidth and memory, so those keep to the few
// they always had. More than those few start only as earlier ones come through, and never again
// after a failure or a missing answer: some networks refuse a connection too many, others take it
// and never answer. What was in flight then is sent again by the usual few.

//
// Only what is safe to repeat is sent again: a read, or a storage PUT of the same bytes. A failed
// API call is final, because one that changes something carries no idempotency key here.
import { ApiFailure } from "../api.ts";

export const TRANSFER_LIMITS = {
  /** Transfers at once while everything in flight fits in `smallBytes` (the CLI's limits too). */
  small: 16,
  /** What transfers beyond the usual few may hold together, in memory and on the wire. */
  smallBytes: 1024 * 1024,
  /** They also hold no more than the network moved in this long, so none waits long for its turn. */
  paceMs: 4_000,
  /**
   * Once there were extra transfers, a small one that moves nothing for this long, or for
   * `stallTimes` the slowest small one so far if that is more, is given up and sent again. The
   * browser itself queues what is over its own limit (6 connections over HTTP/1.1), so this is
   * well over `paceMs`; one that moves is never given up, nor a large one that has begun to.
   */
  stallMs: 8_000,
  stallTimes: 4,
  /** The pause before what failed beside extra transfers is sent again. */
  againMs: 1_000,
} as const;

export interface Transfer {
  /** Aborts with the run, or when this transfer is given up because nothing moves. */
  signal: AbortSignal;
  /** Call whenever bytes move or an answer arrives. */
  moved(): void;
  /**
   * Call before sending a request again. Answers false when there were extra transfers: fail then,
   * and the whole transfer runs again with the usual few.
   */
  mayRetry(): boolean;
}

export interface TransferRun<T> {
  /** Transfers of any size at once: what the page always did. */
  lanes: number;
  bytesOf(item: T): number;
  transfer(item: T, use: Transfer): Promise<void>;
  signal?: AbortSignal | undefined;
  now?: (() => number) | undefined;
  sleep?: ((ms: number) => Promise<void>) | undefined;
}

interface Live {
  small: boolean;
  /** Seconds without `moved`, counted by the page's own ticks so a sleeping device adds none. */
  still: number;
  begun: boolean;
  givenUp: boolean;
  controller: AbortController;
}

const TICK_MS = 1_000;

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Transfers every item, started in order. In flight there are at most `lanes`, or at most `small`
 * that hold `smallBytes` together. What fails while there were more than `lanes` runs once more
 * with at most `lanes`, unless an API call failed; any other failure stops new transfers, and the first one is thrown when
 * those in flight have ended. A run that never had more than `lanes` is never given up.
 */
export function runTransfers<T extends object>(
  items: readonly T[],
  run: TransferRun<T>,
): Promise<void> {
  const { lanes, bytesOf, signal, now = Date.now, sleep = wait } = run;
  const { small, smallBytes, paceMs, stallMs, stallTimes, againMs } = TRANSFER_LIMITS;
  const again: T[] = [];
  const live = new Set<Live>();
  const startedAt = now();
  let next = 0;
  let running = 0;
  let weight = 0;
  let movedBytes = 0;
  let slowestMs = 0;
  /** Doubles each time one of the usual few is given up too, so a slow answer gets its time. */
  let patience = 1;
  /** How many at once the network has earned. */
  let width = lanes;
  let watch: ReturnType<typeof setInterval> | undefined;
  let narrowed = false;
  let failure: { error: unknown } | undefined;

  const fits = (bytes: number) => {
    if (running < lanes) return true;
    if (narrowed || running >= width) return false;
    const pace = (movedBytes / Math.max(1, now() - startedAt)) * paceMs;
    return weight + bytes <= Math.min(smallBytes, pace);
  };

  const giveUpStill = () => {
    const limit = Math.max(stallMs, stallTimes * slowestMs) * patience;
    for (const one of live) {
      one.still += 1;
      if (one.givenUp || (one.begun && !one.small) || one.still * TICK_MS < limit) continue;
      one.givenUp = true;
      one.controller.abort();
    }
  };

  const start = async (item: T) => {
    const bytes = bytesOf(item);
    const begunAt = now();
    const controller = new AbortController();
    const self: Live = {
      small: bytes <= smallBytes,
      still: 0,
      begun: false,
      givenUp: false,
      controller,
    };
    running += 1;
    weight += bytes;
    live.add(self);
    // There are extra transfers from here on: watch all of them, because the browser decides
    // which ones get the new connections.
    if (running > lanes) watch ??= setInterval(giveUpStill, TICK_MS);
    // Started after the extra ones were given up, so it fails as transfers always did.
    const calm = narrowed;
    const crowded = () => watch !== undefined && !calm;
    const abort = () => controller.abort();
    if (signal?.aborted) abort();
    signal?.addEventListener("abort", abort, { once: true });
    try {
      await run.transfer(item, {
        signal: controller.signal,
        moved: () => {
          self.still = 0;
          self.begun = true;
        },
        mayRetry: () => {
          narrowed = true;
          return !crowded();
        },
      });
      movedBytes += bytes;
      if (self.small) slowestMs = Math.max(slowestMs, now() - begunAt);
      width = Math.min(small, width + 1);
    } catch (error) {
      narrowed = true;
      live.delete(self);
      const repeatable = !(error instanceof ApiFailure);
      if (repeatable && (crowded() || self.givenUp) && !failure && !signal?.aborted) {
        if (calm) patience *= 2;
        await sleep(againMs);
        again.push(item);
      } else {
        failure ??= { error };
      }
    } finally {
      live.delete(self);
      signal?.removeEventListener("abort", abort);
      running -= 1;
      weight -= bytes;
    }
  };

  return new Promise((resolve, reject) => {
    const fill = () => {
      while (!failure) {
        const item = again[0] ?? items[next];
        if (!item || !fits(bytesOf(item))) break;
        if (again.length > 0) again.shift();
        else next += 1;
        void start(item).then(fill);
      }
      if (running > 0) return;
      clearInterval(watch);
      if (failure) reject(failure.error);
      else resolve();
    };
    fill();
  });
}
