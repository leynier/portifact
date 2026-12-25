// The head start of a job someone waits for on screen: its outbox row goes to the jobs Worker's
// queue right after the write, instead of at the next minute's relay. Never waited for, and any
// failure leaves the row to that relay (`relayNow` in packages/services/src/outbox.ts).
import { errorLabel, logEvent } from "@portifact/domain";
import { relayNow } from "@portifact/services";
import type { SQL } from "drizzle-orm";
import type { ApiContext } from "./api/http.ts";
import type { artifactRegion } from "./regions.ts";

type Handles = Awaited<ReturnType<typeof artifactRegion>>;

export function headStart(c: ApiContext, { db, region }: Handles, which: SQL, now: number): void {
  const queue = c.env.JOBS;
  if (!queue) return;
  c.executionCtx.waitUntil(
    relayNow(db, queue, which, now, region).catch((error: unknown) => {
      logEvent("error", "outbox_head_start_failed", { region, error: errorLabel(error) });
    }),
  );
}
