// An owner may have only a couple of uploads open at once, so the jobs of a CI matrix that publish
// together find every slot taken. That passes by itself in seconds: wait for a slot and ask again.
// Any other refusal, a used-up quota included, is reported at once.
import { OpenUploadsDetails } from "@portifact/contracts";
import { CliError } from "./errors.ts";
import { messages } from "./messages.ts";
import type { Io, Runtime } from "./runtime.ts";

export const SLOT_WAIT = {
  /** After this long the refusal is reported as it came. */
  totalMs: 5 * 60_000,
  /** The first pause; each later one is half as long again, up to `maxMs`. */
  baseMs: 1_000,
  maxMs: 5_000,
  /** When even the newest open upload is older, nobody is finishing them: do not wait. */
  abandonedSeconds: 15 * 60,
} as const;

/** Runs `prepare` again while it is refused for open uploads. Each run is a new request. */
export async function waitForUploadSlot<T>(
  io: Io,
  runtime: Runtime,
  prepare: () => Promise<T>,
): Promise<T> {
  const deadline = runtime.now() + SLOT_WAIT.totalMs;
  for (let tries = 0; ; tries++) {
    try {
      return await prepare();
    } catch (error) {
      const left = deadline - runtime.now();
      if (!slotMayFree(error) || left <= 0) throw error;
      if (tries === 0) io.stderr(`${messages.waitingForUploads(SLOT_WAIT.totalMs / 60_000)}\n`);
      const pause = Math.min(SLOT_WAIT.maxMs, SLOT_WAIT.baseMs * 1.5 ** tries);
      // Half to one and a half times the pause, so jobs refused together do not return together.
      await runtime.sleep(Math.min(left, pause * (0.5 + Math.random())));
    }
  }
}

function slotMayFree(error: unknown): boolean {
  if (!(error instanceof CliError)) return false;
  const details = OpenUploadsDetails.safeParse(error.details);
  return details.success && details.data.newestUploadSeconds <= SLOT_WAIT.abandonedSeconds;
}
