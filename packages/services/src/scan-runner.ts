// How a maintenance run survives a scan that fails (docs/operations.md, "Reading the Workers'
// logs"): each scan is bounded and resumes on its own, so one that throws waits for the next run
// and the others go on. Before, a single row that broke one scan stopped every later one, the
// account deletions and the other regions included, on every run until someone repaired it.
import type { Region } from "@portifact/contracts";
import { errorLabel, logEvent } from "@portifact/domain";

/** What a run says of each scan: its result, or that it failed. */
export type ScanResults<T extends Record<string, () => unknown>> = {
  [K in keyof T]: Awaited<ReturnType<T[K]>> | "failed";
};

/**
 * Runs the scans one after another, in the order they are written. A scan must not rely on an
 * earlier one having succeeded in the same run: it checks what it needs in its own statements.
 */
export async function runScans<T extends Record<string, () => unknown>>(
  region: Region,
  scans: T,
): Promise<ScanResults<T>> {
  const results: Record<string, unknown> = {};
  for (const [scan, run] of Object.entries(scans)) {
    try {
      results[scan] = await run();
    } catch (error) {
      results[scan] = "failed";
      logEvent("error", "maintenance_scan_failed", { scan, region, error: errorLabel(error) });
    }
  }
  return results as ScanResults<T>;
}
