// What every screen shares: loading one answer, paging a list, and showing a failure.

import type { AdminPlan } from "@portifact/contracts/admin";
import { Button, Callout, DetailList, LoadingState, Panel } from "@portifact/ui";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "./api.ts";
import { bytes, count, date } from "./format.ts";

type Loaded<T> =
  | { state: "loading" }
  | { state: "error"; message: string; notFound: boolean }
  | { state: "done"; value: T };

const failure = (error: unknown) => ({
  state: "error" as const,
  message: error instanceof Error ? error.message : "Something went wrong.",
  notFound: error instanceof ApiError && error.status === 404,
});

/** Loads one answer whenever `key` changes. */
export function useLoad<T>(key: string, load: () => Promise<T>): Loaded<T> {
  const [loaded, setLoaded] = useState<Loaded<T>>({ state: "loading" });
  const latest = useRef(load);
  latest.current = load;
  useEffect(() => {
    let live = true;
    setLoaded({ state: "loading" });
    latest
      .current()
      .then((value) => live && setLoaded({ state: "done", value }))
      .catch((error: unknown) => live && setLoaded(failure(error)));
    return () => {
      live = false;
    };
  }, [key]);
  return loaded;
}

export interface Page<T> {
  items: T[];
  next: string | null;
}

/**
 * A list read page by page: the first page whenever `key` changes, more on request. Each `key`
 * starts a new generation; an answer or failure of an earlier one is dropped, so a "Load more"
 * still pending when the filter changed never adds its rows or its cursor to the new list.
 */
export function usePaged<T>(key: string, load: (cursor: string | null) => Promise<Page<T>>) {
  const [items, setItems] = useState<T[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [status, setStatus] = useState<"loading" | "more" | "idle" | "error">("loading");
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(load);
  latest.current = load;
  const generation = useRef(0);
  useEffect(() => {
    generation.current += 1;
    let live = true;
    setItems([]);
    setNext(null);
    setStatus("loading");
    latest
      .current(null)
      .then((page) => {
        if (!live) return;
        setItems(page.items);
        setNext(page.next);
        setStatus("idle");
      })
      .catch((cause: unknown) => {
        if (!live) return;
        setError(failure(cause).message);
        setStatus("error");
      });
    return () => {
      live = false;
    };
  }, [key]);
  const more = useCallback(() => {
    if (next === null) return;
    const started = generation.current;
    setStatus("more");
    latest
      .current(next)
      .then((page) => {
        if (generation.current !== started) return;
        setItems((before) => [...before, ...page.items]);
        setNext(page.next);
        setStatus("idle");
      })
      .catch((cause: unknown) => {
        if (generation.current !== started) return;
        setError(failure(cause).message);
        setStatus("error");
      });
  }, [next]);
  return { items, next, status, error, more };
}

export function Failure({ message }: { message: string }) {
  return (
    <Callout tone="error" title="Could not load this">
      {message}
    </Callout>
  );
}

/** A paged list's states: loading, failure, nothing, the list and the "Load more" button. */
export function PagedList<T>({
  paged,
  label,
  empty,
  children,
}: {
  paged: ReturnType<typeof usePaged<T>>;
  label: string;
  empty: string;
  children(items: T[]): ReactNode;
}) {
  if (paged.status === "loading") return <LoadingState label={`Loading ${label}`} skeleton={3} />;
  return (
    <div className="flex flex-col gap-4">
      {paged.status === "error" && paged.error ? <Failure message={paged.error} /> : null}
      {paged.items.length === 0 && paged.status !== "error" ? (
        <p className="text-sm text-text-muted">{empty}</p>
      ) : paged.items.length > 0 ? (
        children(paged.items)
      ) : null}
      {paged.next !== null ? (
        <div>
          <Button intent="secondary" busy={paged.status === "more"} onClick={paged.more}>
            Load more
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/** An answer's states: loading, not found, failure or the content. */
export function Loader<T>({
  loaded,
  label,
  children,
}: {
  loaded: Loaded<T>;
  label: string;
  children(value: T): ReactNode;
}) {
  if (loaded.state === "loading") return <LoadingState label={`Loading ${label}`} skeleton={4} />;
  if (loaded.state === "error") {
    return loaded.notFound ? (
      <Callout title="Not found">Nothing has this ID.</Callout>
    ) : (
      <Failure message={loaded.message} />
    );
  }
  return <>{children(loaded.value)}</>;
}

/** An owner's plan and usage, as the operator tool's `plan` shows it. */
export function PlanPanel({ plan }: { plan: AdminPlan }) {
  const usage = plan.usage;
  return (
    <Panel title="Plan and usage">
      <DetailList
        framed={false}
        items={[
          { term: "Plan", detail: plan.row === null ? `${plan.plan} (no plan row)` : plan.plan },
          { term: "Seats", detail: count(plan.seats) },
          {
            term: "Valid until",
            detail: plan.validUntil === null ? "No end" : date(plan.validUntil),
          },
          { term: "Granted by", detail: plan.grantedBy ?? "Nobody" },
          {
            term: "Features",
            detail: plan.features.length > 0 ? plan.features.join(", ") : "None",
          },
          {
            term: "Grace",
            detail: plan.graceUntil === null ? "None" : `Until ${date(plan.graceUntil)}`,
          },
          {
            term: "Active artifacts",
            detail: `${count(usage.activeArtifacts)} of ${count(usage.activeLimit)}`,
          },
          { term: "Storage", detail: `${bytes(usage.storedBytes)} of ${bytes(usage.bytesLimit)}` },
          {
            term: "Comments",
            detail: `${count(usage.comments)} of ${count(usage.commentsLimit)}`,
          },
        ]}
      />
    </Panel>
  );
}
