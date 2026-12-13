// What every screen shares: loading one answer, paging a list, showing a failure, and the few
// pieces every page draws the same way (IDs, state badges, the plan, the page grid).

import {
  ADMIN_LIMITS,
  type AdminArtifactItem,
  type AdminEventItem,
  type AdminPlan,
  type AdminReportItem,
} from "@portifact/contracts/admin";
import {
  Badge,
  Button,
  Callout,
  CopyField,
  DetailList,
  EmptyState,
  LoadingState,
  Meter,
  PageHeader,
  Panel,
} from "@portifact/ui";
import {
  Archive,
  Ban,
  CircleCheck,
  CircleDot,
  CircleSlash,
  Clock,
  Gauge,
  Inbox,
  Lock,
  PencilLine,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "./api.ts";
import { bytes, count, date, of } from "./format.ts";
import { Link } from "./router.tsx";

type Loaded<T> =
  | { state: "loading" }
  | { state: "error"; message: string; notFound: boolean }
  | { state: "done"; value: T };

const failure = (error: unknown) => ({
  state: "error" as const,
  message: error instanceof Error ? error.message : "Something went wrong.",
  notFound: error instanceof ApiError && error.status === 404,
});

/**
 * Loads one answer whenever `key` changes, or again when `retry` is called after a failure.
 * `reload` asks again while keeping the answer on screen (`refreshing`), as after an action, and
 * resolves once the new answer is in.
 */
export function useLoad<T>(
  key: string,
  load: () => Promise<T>,
): Loaded<T> & { retry(): void; reload(): Promise<void>; refreshing: boolean } {
  const [loaded, setLoaded] = useState<Loaded<T>>({ state: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const latest = useRef(load);
  latest.current = load;
  const quiet = useRef(false);
  const waiting = useRef<(() => void)[]>([]);
  useEffect(() => {
    let live = true;
    const keep = quiet.current;
    quiet.current = false;
    if (keep) setRefreshing(true);
    else setLoaded({ state: "loading" });
    const settle = () => {
      setRefreshing(false);
      for (const resolve of waiting.current.splice(0)) resolve();
    };
    latest
      .current()
      .then((value) => {
        if (!live) return;
        setLoaded({ state: "done", value });
        settle();
      })
      .catch((error: unknown) => {
        if (!live) return;
        setLoaded(failure(error));
        settle();
      });
    return () => {
      live = false;
    };
  }, [key, attempt]);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const reload = useCallback(
    () =>
      new Promise<void>((resolve) => {
        waiting.current.push(resolve);
        quiet.current = true;
        setAttempt((n) => n + 1);
      }),
    [],
  );
  return { ...loaded, retry, reload, refreshing };
}

export interface Page<T> {
  items: T[];
  next: string | null;
}

/**
 * A list read page by page: the first page whenever `key` changes, more on request. Each `key`
 * starts a new generation; an answer or failure of an earlier one is dropped, so a "Load more"
 * still pending when the filter changed never adds its rows or its cursor to the new list.
 * `reload` reads the first page again with the same key, as after an action that added a row,
 * keeping the rows on screen until the new page arrives.
 */
export function usePaged<T>(key: string, load: (cursor: string | null) => Promise<Page<T>>) {
  const [items, setItems] = useState<T[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [status, setStatus] = useState<"loading" | "more" | "refreshing" | "idle" | "error">(
    "loading",
  );
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  /** Pages read since the first, for saying how far an empty search has looked. */
  const [pages, setPages] = useState(0);
  const latest = useRef(load);
  latest.current = load;
  const generation = useRef(0);
  const quiet = useRef(false);
  const waiting = useRef<(() => void)[]>([]);
  useEffect(() => {
    generation.current += 1;
    let live = true;
    const keep = quiet.current;
    quiet.current = false;
    if (keep) {
      setStatus("refreshing");
    } else {
      setItems([]);
      setNext(null);
      setStatus("loading");
    }
    const settle = () => {
      for (const resolve of waiting.current.splice(0)) resolve();
    };
    latest
      .current(null)
      .then((page) => {
        if (!live) return;
        setItems(page.items);
        setNext(page.next);
        setPages(1);
        setStatus("idle");
        settle();
      })
      .catch((cause: unknown) => {
        if (!live) return;
        setError(failure(cause).message);
        setStatus("error");
        settle();
      });
    return () => {
      live = false;
    };
  }, [key, attempt]);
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
        setPages((n) => n + 1);
        setStatus("idle");
      })
      .catch((cause: unknown) => {
        if (generation.current !== started) return;
        setError(failure(cause).message);
        setStatus("error");
      });
  }, [next]);
  // A failed first page loads again; a failed later page asks for that page again.
  const retry = useCallback(() => {
    if (next === null) setAttempt((n) => n + 1);
    else more();
  }, [next, more]);
  const reload = useCallback(
    () =>
      new Promise<void>((resolve) => {
        waiting.current.push(resolve);
        quiet.current = true;
        setAttempt((n) => n + 1);
      }),
    [],
  );
  return { items, next, pages, status, error, more, retry, reload };
}

export function Failure({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <Callout
      tone="error"
      title="Could not load this"
      action={
        onRetry ? (
          <Button intent="secondary" size="sm" onClick={onRetry}>
            Try again
          </Button>
        ) : undefined
      }
    >
      {message}
    </Callout>
  );
}

/**
 * A paged list's states: loading, failure, nothing, the list and the "Load more" button. A list
 * that is the whole page (`page`) says it is empty with an empty state; one inside a panel
 * (`panel`) with a line of text, so it never draws a box inside the panel's box.
 */
export function PagedList<T>({
  paged,
  label,
  empty,
  emptyHint,
  variant = "page",
  children,
}: {
  paged: ReturnType<typeof usePaged<T>>;
  label: string;
  empty: string;
  emptyHint?: ReactNode;
  variant?: "page" | "panel";
  children(items: T[]): ReactNode;
}) {
  if (paged.status === "loading") return <LoadingState label={`Loading ${label}`} skeleton={3} />;
  const nothing = paged.items.length === 0 && paged.status !== "error";
  // The first window of a search had no match, but rows are left: say so, not "nothing".
  const windowed = nothing && paged.next !== null;
  const title = windowed
    ? `No matches in the first ${count(paged.pages * ADMIN_LIMITS.scanWindow)} rows`
    : empty;
  const hint = windowed ? undefined : emptyHint;
  return (
    <div className="flex flex-col gap-4">
      {paged.status === "error" && paged.error ? (
        <Failure message={paged.error} onRetry={paged.retry} />
      ) : null}
      {nothing ? (
        variant === "page" ? (
          <EmptyState title={title} icon={<Inbox className="size-5" />}>
            {hint}
          </EmptyState>
        ) : (
          <p className="text-sm text-text-muted">
            {title}
            {hint ? <> {hint}</> : null}
          </p>
        )
      ) : paged.items.length > 0 ? (
        children(paged.items)
      ) : null}
      {paged.items.length > 0 ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {paged.next !== null ? (
            <Button intent="secondary" busy={paged.status === "more"} onClick={paged.more}>
              Load more
            </Button>
          ) : null}
          <p className="text-xs text-text-muted tabular-nums">
            {paged.next === null
              ? `All ${count(paged.items.length)} shown`
              : `${count(paged.items.length)} shown, more to load`}
          </p>
        </div>
      ) : paged.next !== null && paged.status !== "error" ? (
        // A search reads a bounded window of rows per page: an empty window is not the end.
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Button intent="secondary" busy={paged.status === "more"} onClick={paged.more}>
            Keep searching
          </Button>
          <p className="text-xs text-text-muted">More rows are left to search.</p>
        </div>
      ) : null}
      {paged.status === "refreshing" ? <Updating /> : null}
    </div>
  );
}

/** The quiet note while a page reads its answer again and keeps showing the one it has. */
export function Updating() {
  return <p className="text-xs text-text-muted">Updating</p>;
}

/**
 * An answer's states: loading, not found, failure or the content. A detail page passes its
 * `header`, so the page keeps its title and its way back while the answer loads or fails.
 */
export function Loader<T>({
  loaded,
  label,
  header,
  children,
}: {
  loaded: ReturnType<typeof useLoad<T>>;
  label: string;
  header?: { title: string; back: ReactNode };
  children(value: T): ReactNode;
}) {
  if (loaded.state === "done") {
    return (
      <>
        {loaded.refreshing ? <Updating /> : null}
        {children(loaded.value)}
      </>
    );
  }
  const top = header ? <PageHeader title={header.title} back={header.back} /> : null;
  if (loaded.state === "loading") {
    return (
      <>
        {top}
        <LoadingState label={`Loading ${label}`} skeleton={4} />
      </>
    );
  }
  return (
    <>
      {top}
      {loaded.notFound ? (
        <Callout title="Not found">Nothing has this ID.</Callout>
      ) : (
        <Failure message={loaded.message} onRetry={loaded.retry} />
      )}
    </>
  );
}

/** Panels side by side from `xl`, where each still gets room for its terms beside its details. */
export function Columns({ children }: { children: ReactNode }) {
  return <div className="grid items-start gap-6 xl:grid-cols-2">{children}</div>;
}

/** A page's sections, one under the other. */
export function Stack({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-6">{children}</div>;
}

/** An ID as the operator tool prints it: monospaced, so similar characters stay apart. */
export function Id({ children }: { children: string }) {
  return <code className="font-mono text-xs break-all">{children}</code>;
}

/** An ID with a button that copies it, for the header of the page it names. */
export function CopyId({ label, id }: { label: string; id: string }) {
  return <CopyField compact label={label} value={id} copyLabel="Copy ID" copiedLabel="Copied" />;
}

// Accounts are Better Auth IDs; workspaces carry `WORKSPACE_ID_PREFIX` (contracts).
const isWorkspaceId = (id: string) => id.startsWith("ws_");

/** The page of an owner: a workspace or an account, told apart by the ID's prefix. */
export function ownerPath(id: string): string {
  return isWorkspaceId(id) ? `/workspaces/${id}` : `/users/${id}`;
}

/** An owner's ID, linked to its page. */
export function OwnerLink({ id, className }: { id: string; className?: string }) {
  return (
    <Link to={ownerPath(id)} className={className}>
      <Id>{id}</Id>
    </Link>
  );
}

type Emphasis = "normal" | "strong" | "quiet" | "subtle";
const icon = "size-3.5";

// States that need the operator's attention are strong; resting ones quiet. The label is always
// the stored value, as the operator tool prints it, and the icon repeats it.
const ARTIFACT_STATES: Record<AdminArtifactItem["state"], [Emphasis, ReactNode]> = {
  draft: ["quiet", <PencilLine className={icon} />],
  active: ["normal", <CircleCheck className={icon} />],
  archived: ["quiet", <Archive className={icon} />],
  suspended: ["strong", <Ban className={icon} />],
  purging: ["strong", <Trash2 className={icon} />],
  deleted: ["quiet", <Trash2 className={icon} />],
};

export function ArtifactStateBadge({ state }: { state: AdminArtifactItem["state"] }) {
  const [emphasis, glyph] = ARTIFACT_STATES[state];
  return (
    <Badge emphasis={emphasis} icon={glyph}>
      {state}
    </Badge>
  );
}

const REPORT_STATUSES: Record<AdminReportItem["status"], [Emphasis, ReactNode]> = {
  open: ["strong", <CircleDot className={icon} />],
  actioned: ["normal", <CircleCheck className={icon} />],
  dismissed: ["quiet", <CircleSlash className={icon} />],
};

export function ReportStatusBadge({ status }: { status: AdminReportItem["status"] }) {
  const [emphasis, glyph] = REPORT_STATUSES[status];
  return (
    <Badge emphasis={emphasis} icon={glyph}>
      {status}
    </Badge>
  );
}

const OUTCOMES: Record<NonNullable<AdminEventItem["outcome"]>, [Emphasis, ReactNode]> = {
  pending: ["quiet", <Clock className={icon} />],
  done: ["normal", <CircleCheck className={icon} />],
  refused: ["quiet", <CircleSlash className={icon} />],
  failed: ["strong", <TriangleAlert className={icon} />],
};

export function OutcomeBadge({ outcome }: { outcome: NonNullable<AdminEventItem["outcome"]> }) {
  const [emphasis, glyph] = OUTCOMES[outcome];
  return (
    <Badge emphasis={emphasis} icon={glyph}>
      {outcome}
    </Badge>
  );
}

/** An open suspension or legal hold, in the page's header. */
export function SuspendedBadge({ children = "Suspended" }: { children?: string }) {
  return (
    <Badge emphasis="strong" icon={<Ban className={icon} />}>
      {children}
    </Badge>
  );
}

export function HoldBadge() {
  return (
    <Badge emphasis="strong" icon={<Lock className={icon} />}>
      Legal hold
    </Badge>
  );
}

/** A plain value next to the states, such as a region or a plan. */
export function Fact({ children }: { children: ReactNode }) {
  return <Badge emphasis="subtle">{children}</Badge>;
}

/** Short values as a row of badges, or "None". */
export function BadgeList({ items, label }: { items: readonly string[]; label: string }) {
  if (items.length === 0) return <>None</>;
  return (
    <ul aria-label={label} className="flex flex-wrap gap-1.5">
      {items.map((item) => (
        <li key={item}>
          <Fact>{item}</Fact>
        </li>
      ))}
    </ul>
  );
}

/** The "Actions" section of a detail page, near its top so the operator finds it at once. */
export function ActionsPanel({ children }: { children: ReactNode }) {
  return (
    <Panel
      title="Actions"
      description="Each runs the operator tool's own command and is recorded in the admin log."
    >
      {children}
    </Panel>
  );
}

/** An owner's plan and usage, as the operator tool's `plan` shows it. */
export function PlanPanel({ plan }: { plan: AdminPlan }) {
  const usage = plan.usage;
  const limits = { nearLimitLabel: "Near the limit", atLimitLabel: "At the limit" };
  return (
    <Panel title="Plan and usage">
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-5">
          <Meter
            label="Active artifacts"
            value={usage.activeArtifacts}
            max={usage.activeLimit}
            valueText={of(count(usage.activeArtifacts), count(usage.activeLimit))}
            {...limits}
          />
          <Meter
            label="Storage"
            value={usage.storedBytes}
            max={usage.bytesLimit}
            valueText={of(bytes(usage.storedBytes), bytes(usage.bytesLimit))}
            {...limits}
          />
          <Meter
            label="Comments"
            value={usage.comments}
            max={usage.commentsLimit}
            valueText={of(count(usage.comments), count(usage.commentsLimit))}
            {...limits}
          />
        </div>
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
              detail: <BadgeList items={plan.features} label="Features" />,
            },
            {
              term: "Grace",
              detail: plan.graceUntil === null ? "None" : `Until ${date(plan.graceUntil)}`,
            },
            {
              term: "Data limits",
              detail: plan.dataLimitsLifted ? (
                <Badge emphasis="strong" icon={<Gauge />}>
                  No data limits
                </Badge>
              ) : (
                "The plan's"
              ),
            },
            {
              term: "Overrides",
              detail:
                plan.stored?.overrides == null ? (
                  "None"
                ) : (
                  <code className="break-all font-mono text-xs">{plan.stored.overrides}</code>
                ),
            },
          ]}
        />
      </div>
    </Panel>
  );
}
