import { LiveReviewEvent, type ViewerInfo } from "@portifact/contracts";
import { Avatar, Button, Checkbox, Dialog } from "@portifact/ui";
import { useQueryClient } from "@tanstack/react-query";
import { Users } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { useDashboard, useT } from "../context.tsx";
import { refreshThreads } from "./use-threads.ts";

type Presence = Extract<LiveReviewEvent, { kind: "presence" }>;

/** How long the last presence stays while the room renews this connection. */
export const RENEWAL_GRACE_MS = 5000;

// The frame and any code running inside it are never a party to this connection.
export function useLiveReview(info: ViewerInfo) {
  const client = useQueryClient();
  const { api } = useDashboard();
  const [presence, setPresence] = useState<Presence | null>(null);
  const [share, setShare] = useState(false);
  const [follow, setFollow] = useState(false);
  const [latest, setLatest] = useState<ViewerInfo | null>(null);
  const id = info.artifactId;
  useEffect(() => {
    if (typeof WebSocket === "undefined" || location.protocol !== "https:") return;
    let socket: WebSocket | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stale: ReturnType<typeof setTimeout> | undefined;
    let failures = 0;
    let disposed = false;
    let lastType = 0;
    const check = async () => {
      try {
        const value = await api.viewerInfo(id);
        if (!disposed)
          setLatest((previous) =>
            previous && previous.versionNumber > value.versionNumber ? previous : value,
          );
      } catch {
        // Existing review flows report expired and revoked sessions.
      }
    };
    const changed = (publication: boolean) => {
      if (publication) void check();
      if (timer !== undefined) return;
      timer = setTimeout(() => {
        timer = undefined;
        void refreshThreads(client, id);
        void client.invalidateQueries({ queryKey: ["artifact", id, "approval"] });
      }, 200);
    };
    function connect() {
      if (disposed || document.hidden || socket) return;
      const endpoint = new URL(
        `/api/v1/artifacts/${encodeURIComponent(id)}/viewer/live`,
        location.origin,
      );
      endpoint.protocol = "wss:";
      if (share) endpoint.searchParams.set("share", "yes");
      let current: WebSocket;
      try {
        current = new WebSocket(endpoint);
      } catch {
        return;
      }
      socket = current;
      current.onopen = () => {
        if (current !== socket) return;
        if (failures > 0 || follow) changed(true);
        failures = 0;
      };
      current.onmessage = (e) => {
        if (current !== socket || typeof e.data !== "string" || e.data.length > 8192) return;
        let decoded: unknown;
        try {
          decoded = JSON.parse(e.data);
        } catch {
          return;
        }
        const result = LiveReviewEvent.safeParse(decoded);
        if (!result.success) return;
        if (result.data.kind === "presence") {
          const next = result.data;
          clearTimeout(stale);
          // The same presence keeps its object, so the viewer does not draw again.
          setPresence((shown) => (JSON.stringify(shown) === JSON.stringify(next) ? shown : next));
        } else changed(result.data.kind === "publication");
      };
      current.onclose = (e) => {
        if (current !== socket) return;
        socket = null;
        clearTimeout(stale);
        // The room ends every connection after a minute to check access again (4001): what it
        // last said stays while that takes a moment. Any other end is a real disconnection.
        if (e.code === 4001) stale = setTimeout(() => setPresence(null), RENEWAL_GRACE_MS);
        else setPresence(null);
        retry = setTimeout(
          connect,
          e.code === 4001 ? 100 : Math.min(60_000, 2000 * 2 ** failures++) + Math.random() * 1000,
        );
      };
    }
    function disconnect() {
      clearTimeout(retry);
      clearTimeout(stale);
      const current = socket;
      socket = null;
      current?.close();
    }
    function visibility() {
      if (document.hidden) {
        disconnect();
        setPresence(null);
      } else {
        failures = 1;
        connect();
      }
    }
    function typing(event: Event) {
      if (
        !share ||
        !(event.target instanceof HTMLTextAreaElement) ||
        !event.target.closest("[data-live-comment]") ||
        socket?.readyState !== WebSocket.OPEN
      )
        return;
      if (Date.now() - lastType < 2200) return;
      lastType = Date.now();
      socket.send("typing");
    }
    document.addEventListener("visibilitychange", visibility);
    document.addEventListener("input", typing);
    connect();
    return () => {
      disposed = true;
      clearTimeout(timer);
      disconnect();
      document.removeEventListener("input", typing);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [api, client, id, share, follow]);
  const newer =
    latest && latest.artifactId === id && latest.versionNumber > info.versionNumber ? latest : null;
  function accept() {
    if (newer) client.setQueryData(["viewer", id], newer);
  }
  return { presence, share, setShare, follow, setFollow, newer, accept };
}

type Live = ReturnType<typeof useLiveReview>;

export function LiveControl({ live }: { live: Live }) {
  const t = useT();
  const title = useId();
  const [open, setOpen] = useState(false);
  const { presence } = live;
  if (!presence && !open && !live.follow && !live.share) return null;
  return (
    <>
      <Button
        intent="ghost"
        size="sm"
        aria-haspopup="dialog"
        icon={<Users className="size-4" />}
        onClick={() => setOpen(true)}
      >
        {presence ? (
          <>
            <span className="sr-only">{t("live.title")} </span>
            {presence.count}
          </>
        ) : (
          t("live.title")
        )}
      </Button>
      <Dialog
        open={open}
        labelledBy={title}
        closeLabel={t("dataGrant.close")}
        onClose={() => setOpen(false)}
      >
        <div className="flex flex-col gap-4">
          <h2 id={title} className="text-lg font-semibold">
            {t("live.title")}
          </h2>
          {presence ? (
            <p>{t("live.count", { count: presence.count })}</p>
          ) : (
            <p>{t("live.offline")}</p>
          )}
          {presence?.people.length ? (
            <ul className="flex flex-col gap-2">
              {presence.people.map((person, index) => (
                <li key={`${person.name}:${index}`} className="flex items-center gap-2">
                  <Avatar name={person.name} size="sm" letters={2} />
                  <span className="truncate">{person.name}</span>
                  {person.typing ? (
                    <span className="text-sm text-text-muted">{t("live.typing")}</span>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
          {presence?.member || live.share ? (
            <Checkbox
              label={t("live.share")}
              description={t("live.private")}
              checked={live.share}
              onChange={(e) => live.setShare(e.target.checked)}
            />
          ) : null}
          <Checkbox
            label={t("live.follow")}
            description={t("live.hint")}
            checked={live.follow}
            onChange={(e) => live.setFollow(e.target.checked)}
          />
        </div>
      </Dialog>
    </>
  );
}

/** A pending update must never tear down an open reply, suggestion, grant or verdict. */
export function maySwitch(root: Document) {
  return (
    !root.hidden &&
    !root.querySelector("dialog[open],textarea,[contenteditable=true],input[type=file]") &&
    !(root.activeElement instanceof HTMLInputElement)
  );
}

export function useFollow(live: Live, ready: boolean, blocked: boolean, advance: () => void) {
  const next = useRef(advance);
  next.current = advance;
  useEffect(() => {
    if (!live.follow || !ready || blocked) return;
    const timer = setInterval(() => {
      if (!maySwitch(document)) return;
      clearInterval(timer);
      next.current();
    }, 600);
    return () => clearInterval(timer);
  }, [live.follow, ready, blocked]);
}
