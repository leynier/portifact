// Places given in the order asked, for work that runs side by side under one limit.

/** Why work that was waiting did not run: something else failed, and that error is the one told. */
export class Stopped extends Error {}

interface Waiting {
  weight: number;
  start: () => void;
  stop: (error: Error) => void;
}

/** Lets work in while `fits` says its weight does, beside the `count` and `weight` already in. */
export class Gate {
  count = 0;
  weight = 0;
  #stopped = false;
  readonly #waiting: Waiting[] = [];

  constructor(private readonly fits: (weight: number) => boolean) {}

  /**
   * Takes a place: at once (answering nothing) or when the promise resolves. `first` goes before
   * everyone who waits. Each place taken is given back with `leave`.
   */
  enter(weight: number, first = false): Promise<void> | undefined {
    this.check();
    if ((first || this.#waiting.length === 0) && this.fits(weight)) {
      this.#take(weight);
      return undefined;
    }
    return new Promise((start, stop) => {
      this.#waiting[first ? "unshift" : "push"]({ weight, start, stop });
    });
  }

  leave(weight: number): void {
    this.count -= 1;
    this.weight -= weight;
    for (let next = this.#waiting[0]; next && this.fits(next.weight); next = this.#waiting[0]) {
      this.#waiting.shift();
      this.#take(next.weight);
      next.start();
    }
  }

  /** Lets nobody else in: who waits, or asks later, gets `Stopped`. */
  stop(): void {
    this.#stopped = true;
    for (const waiting of this.#waiting.splice(0)) waiting.stop(new Stopped());
  }

  /** Throws `Stopped` after `stop`. */
  check(): void {
    if (this.#stopped) throw new Stopped();
  }

  #take(weight: number): void {
    this.count += 1;
    this.weight += weight;
  }
}

/**
 * Runs `run` for every item, at most `limit` at once and started in order, and answers the results
 * in the items' order. The first failure calls `stop`, starts nothing more and is thrown once
 * everything that was running ended; a `Stopped` that got here before it is never the one told.
 */
export async function atOnce<T, R>(
  items: readonly T[],
  limit: number,
  run: (item: T) => Promise<R>,
  stop: () => void = () => {},
): Promise<R[]> {
  const results: R[] = [];
  const failed: { error: unknown }[] = [];
  let next = 0;
  const worker = async () => {
    while (failed.length === 0 && next < items.length) {
      const index = next;
      next += 1;
      try {
        results[index] = await run(items[index] as T);
      } catch (error) {
        failed.push({ error });
        stop();
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  const told = failed.find(({ error }) => !(error instanceof Stopped)) ?? failed[0];
  if (told) throw told.error;
  return results;
}
