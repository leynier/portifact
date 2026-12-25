// Live viewer sockets carry invalidations, not comment data. The existing APIs always decide
// access and filter threads on refresh. Only the app Worker can reach this binding.
import { DurableObject } from "cloudflare:workers";
import { ArtifactId, LIVE_REVIEW, type LiveReviewEvent, type Region } from "@portifact/contracts";
import { z } from "zod";
import type { Env } from "./env.ts";
import { artifactRegion } from "./regions.ts";

type Signal = Exclude<LiveReviewEvent["kind"], "presence">;
const Admission = z.object({
  user: z.string().nullable(),
  workspace: z.string().nullable(),
  name: z.string().min(1).max(80).nullable(),
  expires: z.number(),
  typingUntil: z.number(),
});

type Guest = z.infer<typeof Admission>;

/**
 * How long a reader whose lease ended may take to come back before the others hear they left.
 * Viewers renew at once, so an ordinary renewal changes nothing for anyone else.
 */
const RENEWAL_MS = 2000;

export function roomFor(rooms: DurableObjectNamespace, artifactId: string, region: Region) {
  const ns = region === "eu" ? rooms.jurisdiction("eu") : rooms;
  return ns.get(ns.idFromName(artifactId));
}

export async function notifyReview(env: Env, id: unknown, kind: Signal) {
  if (!env.REVIEW_ROOMS || typeof id !== "string" || !ArtifactId.safeParse(id).success) return;
  try {
    const { region } = await artifactRegion(env, id);
    await roomFor(env.REVIEW_ROOMS, id, region).fetch(`https://room/${kind}`, { method: "POST" });
  } catch {
    // A committed operation still succeeded. Polling reconciles any missed signal.
  }
}

export function reviewMutation(path: string): { id: string; kind: Signal } | undefined {
  const match = /^\/api\/v1\/artifacts\/([^/]+)\/(.+)$/.exec(path);
  if (!match?.[1] || !match[2]) return;
  const [, id, operation] = match;
  if (/^(rollback|draft\/publish|suggestions\/[^/]+\/accept)$/.test(operation))
    return { id, kind: "publication" };
  if (
    /^(annotations|suggestions|comment-visibility)(\/|$)/.test(operation) &&
    !operation.endsWith("/plan") &&
    !operation.startsWith("annotations/attachments")
  )
    return { id, kind: "refresh" };
}

export class ReviewRoom extends DurableObject<Env> {
  // Both only save messages: without them (after hibernation) a presence is sent once more, and
  // the alarm of the next lease announces whoever left.
  private told = new WeakMap<WebSocket, string>();
  private renewing: ReturnType<typeof setTimeout> | undefined;

  private active() {
    const now = Date.now();
    const guests = new Map<WebSocket, Guest>();
    for (const socket of this.ctx.getWebSockets()) {
      if (socket.readyState !== WebSocket.OPEN) continue;
      const info = Admission.safeParse(socket.deserializeAttachment());
      if (!info.success || info.data.expires <= now) {
        socket.close(4001, "Renew");
        this.renewing ??= setTimeout(() => {
          this.renewing = undefined;
          this.ctx.waitUntil(this.presence());
        }, RENEWAL_MS);
        continue;
      }
      guests.set(socket, info.data);
    }
    return guests;
  }

  private send(socket: WebSocket, event: LiveReviewEvent) {
    const text = JSON.stringify(event);
    if (event.kind === "presence") {
      if (this.told.get(socket) === text) return;
      this.told.set(socket, text);
    }
    try {
      socket.send(text);
    } catch {
      socket.close(1011, "Disconnected");
    }
  }

  private async presence(reaches: (socket: WebSocket, guest: Guest) => boolean = () => true) {
    const guests = this.active();
    if (!guests.size) return;
    const now = Date.now();
    const readers = new Map<string | WebSocket, Guest>();
    let next = Infinity;
    for (const [socket, guest] of guests) {
      const key = guest.user ?? socket;
      const previous = readers.get(key);
      if (!previous || guest.typingUntil > previous.typingUntil || (!previous.name && guest.name))
        readers.set(key, guest);
      next = Math.min(next, guest.expires, guest.typingUntil > now ? guest.typingUntil : Infinity);
    }
    // By name: sockets come newest first, so a renewal would reorder the roster for everyone.
    const roster = [...readers.values()].sort((a, b) =>
      (a.name ?? "") < (b.name ?? "") ? -1 : a.name === b.name ? 0 : 1,
    );
    for (const [socket, guest] of guests) {
      if (!reaches(socket, guest)) continue;
      const people: { name: string; typing: boolean }[] = [];
      if (guest.workspace) {
        for (const other of roster) {
          if (other.name && other.workspace === guest.workspace)
            people.push({ name: other.name, typing: other.typingUntil > now });
          if (people.length === LIVE_REVIEW.names) break;
        }
      }
      this.send(socket, {
        kind: "presence",
        count: readers.size,
        member: guest.workspace !== null,
        people,
      });
    }
    const alarm = await this.ctx.storage.getAlarm();
    if (alarm === null || alarm > next) await this.ctx.storage.setAlarm(next);
  }

  override async fetch(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname;
    if (request.method === "POST" && (path === "/refresh" || path === "/publication")) {
      for (const [socket, guest] of this.active()) {
        if (path === "/publication") this.send(socket, { kind: "publication" });
        else if (guest.user) this.send(socket, { kind: "refresh" });
      }
      return new Response(null, { status: 204 });
    }
    if (path !== "/join" || request.headers.get("Upgrade") !== "websocket")
      return new Response(null, { status: 400 });
    const guest = Admission.parse({
      ...JSON.parse(request.headers.get("X-Guest") ?? "{}"),
      expires: Date.now() + LIVE_REVIEW.ttlMs,
      typingUntil: 0,
    });
    const active = this.active();
    if (
      active.size >= LIVE_REVIEW.seats ||
      (guest.user &&
        [...active.values()].filter((g) => g.user === guest.user).length >= LIVE_REVIEW.perUser)
    )
      return new Response(null, { status: 429 });
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    pair[1].serializeAttachment(guest);
    // While others renew, only the newcomer is told: the rest hear the outcome once.
    await this.presence(
      this.renewing === undefined ? undefined : (socket) => socket === pair[1],
    );
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  override async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer) {
    const guest = this.active().get(socket);
    if (!guest) return;
    if (message !== "typing") {
      socket.close(1008, "Invalid signal");
      return;
    }
    const now = Date.now();
    if (!guest.name || !guest.workspace || guest.typingUntil > now + 2000) return;
    socket.serializeAttachment({ ...guest, typingUntil: now + 4000 });
    await this.presence((_, other) => other.workspace === guest.workspace);
  }
  override async webSocketClose(socket: WebSocket) {
    socket.close(1000, "Closed");
    const guest = Admission.safeParse(socket.deserializeAttachment());
    // The end of a lease is not a departure yet; `active` waits for the renewal.
    if (this.renewing !== undefined && guest.success && guest.data.expires <= Date.now()) return;
    await this.presence();
  }
  override async webSocketError(socket: WebSocket) {
    socket.close(1011, "Disconnected");
    await this.presence();
  }
  override async alarm() {
    this.active();
    // Someone who stopped typing is shown at once, even while others renew.
    await this.presence(
      this.renewing === undefined
        ? undefined
        : (socket) => this.told.get(socket)?.includes('"typing":true') ?? false,
    );
  }
}
