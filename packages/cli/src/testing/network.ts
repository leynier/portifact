// A network that runs on the CLI's own clock, its timers included, so that what a command finds out
// about it (how long an answer takes, that one does not come) never depends on the machine's speed.
import type { Harness } from "./harness.ts";

/** Real time to let the CLI ask for what it wants next. Longer or shorter changes no outcome. */
const QUIET_MS = 5;

/** What an answer takes on the CLI's clock, unless the test says otherwise. */
export const ROUND_TRIP_MS = 100;

/** Whether a file operation is under way: the CLI goes on after it, so time waits for it too. */
const atTheDisk = () => process.getActiveResourcesInfo().some((name) => /^(FS|File)/.test(name));

export interface Network {
  /** Runs `ask` once its time passed, beside whatever else is due by then. */
  answer<T>(ask: () => Promise<T>, ms?: number): Promise<T>;
}

/**
 * Time passes only here: up to the next answer or timer, once everything that was due before has
 * arrived and is on disk.
 */
export function networkOf(h: Harness): Network {
  const due = new Set<{ at: number; run: () => void }>();
  let arriving = 0;
  let scheduled = false;

  const step = () => {
    scheduled = false;
    if (arriving > 0 || due.size === 0) return;
    if (atTheDisk()) return next();
    const at = Math.min(...[...due].map((event) => event.at));
    h.advance(Math.max(0, at - h.runtime.now()));
    for (const event of [...due]) {
      if (event.at <= at && due.delete(event)) event.run();
    }
    next();
  };
  const next = () => {
    if (scheduled) return;
    scheduled = true;
    setTimeout(step, QUIET_MS);
  };

  h.runtime.after = (ms, run) => {
    const event = { at: h.runtime.now() + ms, run };
    due.add(event);
    next();
    return () => void due.delete(event);
  };
  return {
    async answer(ask, ms = ROUND_TRIP_MS) {
      await new Promise<void>((start) => {
        h.runtime.after(ms, () => {
          arriving += 1;
          start();
        });
      });
      try {
        return await ask();
      } finally {
        arriving -= 1;
        next();
      }
    },
  };
}

export interface Connection {
  host: string;
  busy: boolean;
  /** An answer came through it. */
  used: boolean;
}

/**
 * The connections as Bun's client keeps them: a request takes an idle one to its host or opens one,
 * and it stays open after the answer, unless the request asked to close it or was cut off. (Tests
 * run on Node, whose client opens more than there are requests.)
 */
export class Connections {
  readonly #open: Connection[] = [];

  take(host: string): Connection {
    let connection = this.#open.findLast((other) => other.host === host && !other.busy);
    if (!connection) {
      connection = { host, busy: true, used: false };
      this.#open.push(connection);
    }
    connection.busy = true;
    return connection;
  }

  /** How many that are open came before it: the first ones are those a network goes on answering. */
  before(connection: Connection): number {
    return this.#open.indexOf(connection);
  }

  close(connection: Connection): void {
    const index = this.#open.indexOf(connection);
    if (index !== -1) this.#open.splice(index, 1);
  }
}
