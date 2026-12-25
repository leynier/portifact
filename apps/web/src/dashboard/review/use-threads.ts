// Threads of the version under review, refreshed incrementally: the first load walks every page and
// shows each one as it lands, later refreshes send the cursor and apply only what changed, and a
// change of access, mode, current version or the caller's comment scope (which threads they may
// see) starts over. The owner may ask for another version's threads or all of them; each choice is
// its own query. Bodies, quotes and names in threads are untrusted text; they are only ever
// rendered as text.
import type {
  AnnotationPage,
  AnnotationRole,
  AnnotationsState,
  AnnotationThreadView,
  AnnotationVersionFilter,
  CommentScope,
} from "@portifact/contracts";
import {
  keepPreviousData,
  type QueryClient,
  replaceEqualDeep,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import type { DashboardApi } from "../api.ts";
import { useDashboard } from "../context.tsx";
import { REFRESH_INTERVAL_MS, refreshOptions } from "../refresh.ts";
import { ACCOUNT_QUERY } from "../screens/shell.tsx";

export interface ThreadsState {
  annotations: AnnotationsState;
  currentVersionId: string | null;
  role: AnnotationRole;
  /** Which threads the caller sees: all, or only their own and the owner's. */
  commentScope: CommentScope;
  /** Whether the visitor's next comment needs the human check, so the viewer can start it early. */
  humanCheck: boolean;
  /** Which version's threads these are: `current`, `all` or a version ID. */
  version: AnnotationVersionFilter;
  /** Oldest first, so a thread keeps its number. */
  threads: AnnotationThreadView[];
  cursor: string;
  /**
   * False until the walk has read its last page. Pages come in change order, so until then any
   * earlier thread may still be missing: no count, number or "none" may be shown from the list.
   */
  complete: boolean;
  /** Whose threads these are, once known: `own` and what is listed depend on it. */
  account: string | null;
}

/**
 * Without `version`, the prefix of every version's query of the artifact, for invalidating and
 * updating them all at once.
 */
export const threadsQuery = (
  artifactId: string,
  version?: AnnotationVersionFilter,
  suggestions = false,
) =>
  version === undefined
    ? (["annotations", artifactId] as const)
    : suggestions
      ? (["annotations", artifactId, version, "suggestions"] as const)
      : (["annotations", artifactId, version] as const);

const byCreation = (a: AnnotationThreadView, b: AnnotationThreadView) =>
  a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);

/** What a walk over an artifact's threads reads from and where its pages land. */
export interface ThreadsWalk {
  api: DashboardApi;
  artifactId: string;
  version: AnnotationVersionFilter;
  /** With suggestions on, each thread also says its kind and carries its suggestion. */
  suggestions: boolean;
  signal: AbortSignal;
  /** The signed-in account as last read, or null while it is not known. */
  account(): string | null;
  /** The list on screen, with what the reader posted, resolved or deleted meanwhile. */
  held(): ThreadsState | undefined;
  /** Shows a list that is still missing pages; a later walk resumes from it. */
  land(partial: ThreadsState): void;
}

/** Whether two lists answer for the same access, scope, mode and current version. */
const sameTerms = (
  a: Pick<ThreadsState, "annotations" | "currentVersionId" | "role" | "commentScope">,
  b: typeof a,
) =>
  a.annotations === b.annotations &&
  a.currentVersionId === b.currentVersionId &&
  a.role === b.role &&
  a.commentScope === b.commentScope;

const otherAccount = (state: ThreadsState, account: string | null) =>
  state.account !== null && account !== null && state.account !== account;

/**
 * Reads pages from where the held list stopped to the last one. An unfinished list lands after
 * every page, so a failure costs only the page it hit; a refresh of a complete list lands once,
 * at the end, so its numbers and counts never go away for it.
 */
export async function loadThreads(walk: ThreadsWalk): Promise<ThreadsState> {
  const { api, artifactId, version } = walk;
  let state = walk.held();
  if (state && otherAccount(state, walk.account())) state = undefined;
  for (;;) {
    const page: AnnotationPage = walk.suggestions
      ? await api.suggestions.listAnnotations(artifactId, state?.cursor, version)
      : await api.listAnnotations(artifactId, state?.cursor, version);
    // Replaced by a newer walk, or nobody is looking any more.
    walk.signal.throwIfAborted();
    const account = walk.account();
    if (state && (!sameTerms(state, page) || otherAccount(state, account))) {
      state = undefined;
      continue;
    }
    // The held list is this walk's own unless a refresh or an open reply keeps an older one there.
    const held = walk.held();
    const own =
      state &&
      held &&
      sameTerms(held, state) &&
      held.cursor === state.cursor &&
      held.complete === state.complete;
    state = addPage(own ? held : state, page, version, account);
    if (!page.hasMore) return state;
    if (!state.complete) walk.land(state);
  }
}

function addPage(
  base: ThreadsState | undefined,
  page: AnnotationPage,
  version: AnnotationVersionFilter,
  account: string | null,
): ThreadsState {
  const threads = new Map(base?.threads.map((thread) => [thread.id, thread]));
  for (const id of page.removed) threads.delete(id);
  for (const thread of page.threads) threads.set(thread.id, thread);
  return {
    annotations: page.annotations,
    currentVersionId: page.currentVersionId,
    role: page.role,
    commentScope: page.commentScope,
    humanCheck: page.humanCheck,
    version,
    threads: [...threads.values()].sort(byCreation),
    cursor: page.cursor,
    complete: base?.complete === true || !page.hasMore,
    account: account ?? base?.account ?? null,
  };
}

/**
 * The current-version list is replaced on publication. Keep an open reply mounted until it
 * closes, but never retain threads across an access, scope or comment mode change.
 */
const keepsOpenReply = (held: ThreadsState | undefined, next: ThreadsState) =>
  held !== undefined &&
  held.currentVersionId !== next.currentVersionId &&
  sameTerms({ ...held, currentVersionId: next.currentVersionId }, next) &&
  !otherAccount(held, next.account) &&
  next.annotations === "open" &&
  document.querySelector("[data-live-comment] textarea") !== null;

/**
 * Keeps every unchanged thread the same object, matched by ID. The default matches by position, so
 * a thread landing before others would make all of them new and draw every card after it again.
 */
function shareThreads(old: unknown, next: unknown): ThreadsState {
  const held = old as ThreadsState | undefined;
  const state = next as ThreadsState;
  if (!held) return state;
  const before = new Map(held.threads.map((thread) => [thread.id, thread]));
  const threads = state.threads.map((thread) => replaceEqualDeep(before.get(thread.id), thread));
  const same =
    threads.length === held.threads.length && threads.every((t, i) => t === held.threads[i]);
  return same ? replaceEqualDeep(held, { ...state, threads: held.threads }) : { ...state, threads };
}

export function useThreads(
  artifactId: string,
  version: AnnotationVersionFilter = "current",
  enabled = true,
  suggestions = false,
) {
  const { api } = useDashboard();
  const queryClient = useQueryClient();
  const key = threadsQuery(artifactId, version, suggestions);
  return useQuery({
    queryKey: key,
    enabled,
    queryFn: async ({ signal }) => {
      const held = () => queryClient.getQueryData<ThreadsState>(key);
      const next = await loadThreads({
        api,
        artifactId,
        version,
        suggestions,
        signal,
        account: () =>
          queryClient.getQueryData<{ email: string } | null>(ACCOUNT_QUERY)?.email ?? null,
        held,
        land(partial) {
          if (!keepsOpenReply(held(), partial)) queryClient.setQueryData(key, partial);
        },
      });
      const kept = held();
      return kept && keepsOpenReply(kept, next) ? kept : next;
    },
    // Another version's threads load behind the ones on screen, so the panel never empties.
    placeholderData: keepPreviousData,
    structuralSharing: shareThreads,
    ...refreshOptions,
    // A list that stopped half way is never fresh: coming back to it resumes the walk.
    staleTime: (query) => (query.state.data?.complete === false ? 0 : REFRESH_INTERVAL_MS),
  });
}

/**
 * Refreshes the artifact's lists after a signal others can cause. A walk still reading pages goes
 * on: its next pages bring the change, and restarting it on every signal could keep it from ever
 * reaching the last one.
 */
export function refreshThreads(queryClient: QueryClient, artifactId: string): Promise<void> {
  return queryClient.invalidateQueries({
    queryKey: threadsQuery(artifactId),
    predicate: ({ state }) =>
      state.fetchStatus === "idle" || (state.data as ThreadsState | undefined)?.complete !== false,
  });
}

/** Whether a thread belongs in the threads of `version`. */
function belongs(version: AnnotationVersionFilter, thread: AnnotationThreadView): boolean {
  if (version === "all") return true;
  if (version === "current") return thread.current;
  return thread.versionId === version;
}

/** Applies a thread the API just returned to every version's list it belongs in. */
export function applyThread(
  queryClient: QueryClient,
  artifactId: string,
  thread: AnnotationThreadView,
): void {
  queryClient.setQueriesData<ThreadsState>({ queryKey: threadsQuery(artifactId) }, (state) => {
    if (!state) return state;
    const old = state.threads.find((t) => t.id === thread.id);
    if (!old && !belongs(state.version, thread)) return state;
    // A reply or a resolution answers the plain thread view: a suggestion keeps its fields.
    const next =
      old && "kind" in old && !("kind" in thread) ? { ...withKind(old), ...thread } : thread;
    return {
      ...state,
      threads: [...state.threads.filter((t) => t.id !== thread.id), next].sort(byCreation),
    };
  });
}

/**
 * Puts a suggestion's new state on its thread in every list (decision 0027): entering `applying`
 * changes no thread revision, so an incremental refresh would not bring it.
 */
export function applySuggestion(
  queryClient: QueryClient,
  artifactId: string,
  threadId: string,
  change: Record<string, unknown>,
): void {
  queryClient.setQueriesData<ThreadsState>({ queryKey: threadsQuery(artifactId) }, (state) => {
    if (!state) return state;
    return {
      ...state,
      threads: state.threads.map((thread) => {
        const suggestion = (thread as { suggestion?: Record<string, unknown> | null }).suggestion;
        return thread.id === threadId && suggestion
          ? ({ ...thread, suggestion: { ...suggestion, ...change } } as AnnotationThreadView)
          : thread;
      }),
    };
  });
}

/** Drops a thread that was deleted. */
export function dropThread(queryClient: QueryClient, artifactId: string, threadId: string): void {
  queryClient.setQueriesData<ThreadsState>({ queryKey: threadsQuery(artifactId) }, (state) =>
    state ? { ...state, threads: state.threads.filter((t) => t.id !== threadId) } : state,
  );
}

/** The suggestion fields of a thread listed with `?fields=suggestion`. */
function withKind(thread: AnnotationThreadView): Record<string, unknown> {
  const { kind, suggestion } = thread as AnnotationThreadView & {
    kind?: unknown;
    suggestion?: unknown;
  };
  return { kind, suggestion };
}
