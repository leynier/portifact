import { OLD_LANES, Ramp } from "../ramp.ts";
import { after, type Runtime } from "../runtime.ts";

/** The parts of a runtime a ramp needs. */
export function rampRuntime(parts: Partial<Runtime> & Pick<Runtime, "now">): Runtime {
  return { env: {}, sleep: async () => {}, after, ...parts } as Runtime;
}

/** A ramp whose network already took every extra it was asked for. */
export function provenRamp(): Ramp {
  let now = 0;
  let count = 0;
  const ramp = new Ramp(rampRuntime({ now: () => now }));
  ramp.extras = () => Math.max(0, count - OLD_LANES);
  ramp.expected = 10_000;
  for (let round = 0; round < 20; round++) {
    const turns = [];
    while (count < OLD_LANES || ramp.room()) {
      count += 1;
      const turn = ramp.begin();
      ramp.sends(turn);
      turns.push(turn);
    }
    now += 1_000;
    for (const turn of turns) {
      turn.answered = true;
      ramp.answered(1_000, 1_000);
      ramp.arrived(turn);
      ramp.end(turn);
      count -= 1;
    }
  }
  return ramp;
}
