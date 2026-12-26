// The head start of a job someone asked for and waits for: its outbox row goes to the jobs Worker's
// queue right after the write, instead of at the next minute's relay. Never waited for, and any
// failure leaves the row to that relay (`relayNow` in packages/services/src/outbox.ts).
import { errorLabel, logEvent } from "@portifact/domain";
import { relayNow } from "@portifact/services";
import type { SQL } from "drizzle-orm";
import type { ApiContext } from "./api/http.ts";
import type { Env } from "./env.ts";
import type { artifactRegion } from "./regions.ts";

type Handles = Awaited<ReturnType<typeof artifactRegion>>;

/** What a head start needs of the request: an MCP tool's context has it, `startOf` an API route's. */
export interface HeadStart {
  env: Pick<Env, "JOBS">;
  /** Runs a task after the answer (`waitUntil`). */
  defer: (task: Promise<unknown>) => void;
}

export const startOf = (c: ApiContext): HeadStart => ({
  env: c.env,
  defer: (task) => c.executionCtx.waitUntil(task),
});

export function headStart(
  { env, defer }: HeadStart,
  { db, region }: Handles,
  which: SQL,
  now: number,
): void {
  if (!env.JOBS) return;
  defer(
    relayNow(db, env.JOBS, which, now, region).catch((error: unknown) => {
      logEvent("error", "outbox_head_start_failed", { region, error: errorLabel(error) });
    }),
  );
}
