// A network that runs on the CLI's own clock, its timers included, so that what a command finds out
// about it (how long an answer takes, that one does not come) never depends on the machine's speed.
import type { Harness } from "./harness.ts";

/** Real time to let the CLI ask for what it wants next. Longer or shorter changes no outcome. */
const QUIET_MS = 5;

/** What every answer takes on the CLI's clock. */
export const ROUND_TRIP_MS = 100;

export interface Network {
  /** Runs `ask` in the next round trip, beside whatever else was asked by then. */
  answer<T>(ask: () => Promise<T>): Promise<T>;
}

/**
 * Time passes only here: by one round trip once the answers of the last one have all arrived, or
 * up to the next timer when nothing is on its way, as while the CLI waits for a dead connection.
 */
export function networkOf(h: Harness): Network {
  const asked: (() => void)[] = [];
  const timers = new Set<{ at: number; run: () => void }>();
  let elapsed = 0;
  let arriving = 0;
  let scheduled = false;

  const pass = (ms: number) => {
    elapsed += ms;
    h.advance(ms);
    for (const timer of [...timers]) {
      if (timer.at <= elapsed && timers.delete(timer)) timer.run();
    }
  };
  const step = () => {
    scheduled = false;
    if (arriving > 0) return;
    if (asked.length > 0) {
      const round = asked.splice(0);
      arriving = round.length;
      pass(ROUND_TRIP_MS);
      for (const start of round) start();
    } else if (timers.size > 0) {
      pass(Math.min(...[...timers].map((timer) => timer.at)) - elapsed);
      next();
    }
  };
  const next = () => {
    if (scheduled) return;
    scheduled = true;
    setTimeout(step, QUIET_MS);
  };

  h.runtime.after = (ms, run) => {
    const timer = { at: elapsed + ms, run };
    timers.add(timer);
    next();
    return () => void timers.delete(timer);
  };
  return {
    async answer(ask) {
      await new Promise<void>((start) => {
        asked.push(start);
        next();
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
