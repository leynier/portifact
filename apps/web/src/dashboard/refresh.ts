// Dashboard refresh policy (plan section 2): at most every 30 seconds while the tab is visible,
// paused in the background, with a growing wait after errors.

export const REFRESH_INTERVAL_MS = 30_000;
export const MAX_REFRESH_INTERVAL_MS = 5 * 60_000;

/** Milliseconds until the next refresh after `failures` consecutive failed refreshes. */
export function refreshInterval(failures: number): number {
  const wait = REFRESH_INTERVAL_MS * 2 ** Math.max(0, failures);
  return Math.min(wait, MAX_REFRESH_INTERVAL_MS);
}

/** Query options that apply the policy. TanStack Query pauses intervals in hidden tabs. */
export const refreshOptions = {
  staleTime: REFRESH_INTERVAL_MS,
  refetchIntervalInBackground: false,
  refetchInterval: (query: { state: { fetchFailureCount: number } }) =>
    refreshInterval(query.state.fetchFailureCount),
} as const;

/** How long after an attempt started it is asked for every second, then every five. */
const ATTEMPT_FAST_MS = 15_000;
const ATTEMPT_SLOW_MS = 2 * 60_000;

/**
 * Milliseconds until a running attempt (an accepted suggestion, a draft being published) is asked
 * for again: it usually ends in seconds, and one that does not falls back to the normal policy.
 */
export function attemptInterval(elapsed: number, failures: number): number {
  if (elapsed >= ATTEMPT_SLOW_MS) return refreshInterval(failures);
  const wait = (elapsed < ATTEMPT_FAST_MS ? 1_000 : 5_000) * 2 ** Math.max(0, failures);
  return Math.min(wait, MAX_REFRESH_INTERVAL_MS);
}
