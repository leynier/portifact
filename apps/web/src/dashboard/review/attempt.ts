// Following an attempt the jobs Worker runs (decision 0027). The thread list cannot bring its end:
// neither entering nor leaving `applying` changes a thread's place in the refresh cursor.
import { useRef } from "react";
import { attemptInterval } from "../refresh.ts";

/** A `refetchInterval` that polls only while `running` holds, timed from when it began to. */
export function useAttemptInterval<T>(running: (data: T | undefined) => boolean) {
  const since = useRef<number | null>(null);
  return (query: { state: { data: T | undefined; fetchFailureCount: number } }) => {
    if (!running(query.state.data)) {
      since.current = null;
      return false as const;
    }
    since.current ??= Date.now();
    return attemptInterval(Date.now() - since.current, query.state.fetchFailureCount);
  };
}
