// How many files `publish` and `pull` move at once. A small file is mostly a round trip, so many
// go together; a large one is mostly bandwidth and memory, so those keep a few at a time.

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
 * Runs `transfer` for every item, started in order. What is in flight is always at most `anySize`
 * transfers, or at most `small` that hold `smallBytes` together. The first failure stops new
 * transfers; the ones in flight finish before it is thrown.
 *
 * A transfer that has to retry waits through `pause`. From then on the run keeps to `anySize`,
 * retries included: the storage or a proxy that refused may only take that many connections.
 */
export async function runTransfers<T>(
  items: readonly T[],
  bytesOf: (item: T) => number,
  transfer: (item: T, pause: Pause) => Promise<void>,
): Promise<void> {
  const { anySize, small, smallBytes } = TRANSFER_LIMITS;
  const running = new Set<Promise<void>>();
  let bytes = 0;
  let narrowed = false;
  let failure: { error: unknown } | undefined;

  // Transfers using the network: the running ones that are not paused.
  let sending = 0;
  const retries: (() => void)[] = [];
  const leave = () => {
    const retry = sending <= anySize ? retries.shift() : undefined;
    // The retry takes the place that was left, so the count stays.
    if (retry) retry();
    else sending -= 1;
  };
  const pause: Pause = async (wait) => {
    narrowed = true;
    leave();
    await wait;
    if (sending < anySize) sending += 1;
    else await new Promise<void>((resolve) => retries.push(resolve));
  };

  let next = 0;
  while (!failure && next < items.length) {
    const item = items[next] as T;
    const size = bytesOf(item);
    const fits =
      running.size < anySize || (!narrowed && running.size < small && bytes + size <= smallBytes);
    if (!fits) {
      await Promise.race(running);
      continue;
    }
    next += 1;
    bytes += size;
    sending += 1;
    const run: Promise<void> = transfer(item, pause)
      .catch((error: unknown) => {
        failure ??= { error };
      })
      .finally(() => {
        bytes -= size;
        leave();
        running.delete(run);
      });
    running.add(run);
  }
  await Promise.all(running);
  if (failure) throw failure.error;
}
