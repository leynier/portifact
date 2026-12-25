import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { LIVE_REVIEW, LiveReviewEvent } from "@portifact/contracts";
import { describe, expect, it } from "vitest";
import { notifyReview, type ReviewRoom, reviewMutation, roomFor } from "../src/live-review.ts";
import { publishSite, tokenClient } from "./api-client.ts";
import { createHarness, ORIGIN } from "./harness.ts";

const read = (socket: WebSocket) =>
  new Promise<LiveReviewEvent>((resolve, reject) => {
    socket.addEventListener(
      "message",
      (event) => {
        try {
          resolve(LiveReviewEvent.parse(JSON.parse(String(event.data))));
        } catch (error) {
          reject(error);
        }
      },
      { once: true },
    );
  });

describe("live review", () => {
  it("accepts a viewer, not a stranger, cross-origin connection or a bearer", async () => {
    const h = createHarness();
    const owner = await tokenClient(
      h,
      `live-${crypto.randomUUID()}@example.test`,
      "artifacts:read artifacts:write annotations:moderate offline_access",
    );
    const id = await publishSite(owner, "Live");
    const join = (headers: Record<string, string>) =>
      h.request(`/api/v1/artifacts/${id}/viewer/live`, {
        headers: {
          origin: ORIGIN,
          Upgrade: "websocket",
          ...headers,
        },
      });
    expect((await join({})).status).toBe(404);
    expect((await join({ cookie: owner.cookie, origin: "https://elsewhere.test" })).status).toBe(
      403,
    );
    expect((await join({ cookie: owner.cookie, authorization: "Bearer other" })).status).toBe(403);
    expect((await join({ cookie: owner.cookie, "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect(
      (await join({ cookie: owner.cookie, "sec-fetch-site": "same-origin", Upgrade: "other" }))
        .status,
    ).toBe(403);
    expect((await h.request("/api/v1/artifacts/bad/viewer/live")).status).toBe(404);
    const response = await join({ cookie: owner.cookie });
    expect(response.status).toBe(101);
    const socket = response.webSocket;
    if (!socket) throw Error("Missing socket");
    const hello = read(socket);
    socket.accept();
    expect(await hello).toEqual({ kind: "presence", count: 1, people: [], member: false });
    const event = read(socket);
    const mode = await owner.call(`/api/v1/artifacts/${id}/annotations/mode`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode: "open" }),
    });
    expect(mode.status).toBe(200);
    expect(await event).toEqual({ kind: "refresh" });
    socket.close();
  });

  it("only reveals opted-in names to the same workspace and deduplicates signed-in viewers", async () => {
    if (!env.REVIEW_ROOMS) throw Error("Missing room binding");
    const room = roomFor(env.REVIEW_ROOMS, crypto.randomUUID(), "default");
    async function join(user: string | null, workspace: string | null, name: string | null) {
      const response = await room.fetch("https://room/join", {
        headers: { Upgrade: "websocket", "X-Guest": JSON.stringify({ user, workspace, name }) },
      });
      const socket = response.webSocket;
      if (!socket) throw Error("Missing socket");
      const hello = read(socket);
      socket.accept();
      return { socket, hello: await hello };
    }
    const member = await join("one", "ws", "Alice");
    const other = await join("two", "ws", null);
    const duplicate = await join("two", "ws", null);
    const stranger = await join("three", "other", null);
    const guest = await join(null, null, null);
    expect(duplicate.hello).toMatchObject({ count: 2, people: [{ name: "Alice", typing: false }] });
    expect(stranger.hello).toMatchObject({ count: 3, people: [] });
    expect(guest.hello).toMatchObject({ count: 4, people: [], member: false });
    const typing = read(other.socket);
    member.socket.send("typing");
    expect(await typing).toMatchObject({ people: [{ name: "Alice", typing: true }] });
    for (const connection of [member, other, duplicate, stranger, guest]) connection.socket.close();
  });

  it("bounds simultaneous connections per signed-in account", async () => {
    if (!env.REVIEW_ROOMS) throw Error("Missing room binding");
    const room = roomFor(env.REVIEW_ROOMS, crypto.randomUUID(), "default");
    const open = () =>
      room.fetch("https://room/join", {
        headers: {
          Upgrade: "websocket",
          "X-Guest": JSON.stringify({ user: "viewer", workspace: null, name: null }),
        },
      });
    const sockets: WebSocket[] = [];
    try {
      for (let i = 0; i < LIVE_REVIEW.perUser; i++) {
        const socket = (await open()).webSocket;
        if (!socket) throw Error("Missing socket");
        socket.accept();
        sockets.push(socket);
      }
      expect((await open()).status).toBe(429);
    } finally {
      for (const socket of sockets) socket.close();
    }
  });

  it("skips invalid notification targets, incomplete joins and unknown room commands", async () => {
    if (!env.REVIEW_ROOMS) throw Error("Missing room binding");
    await notifyReview(env, undefined, "publication");
    await notifyReview(env, "bad", "publication");
    const room = roomFor(env.REVIEW_ROOMS, crypto.randomUUID(), "default");
    expect((await room.fetch("https://room/join")).status).toBe(400);
    expect((await room.fetch("https://room/unknown", { method: "POST" })).status).toBe(400);
    await expect(
      room.fetch("https://room/join", { headers: { Upgrade: "websocket" } }),
    ).rejects.toThrow();
  });

  it("sends anonymous viewers publications but no private review signals, and rejects forged frames", async () => {
    if (!env.REVIEW_ROOMS) throw Error("Missing room binding");
    const room = roomFor(env.REVIEW_ROOMS, crypto.randomUUID(), "default");
    const socket = (
      await room.fetch("https://room/join", {
        headers: {
          Upgrade: "websocket",
          "X-Guest": JSON.stringify({ user: null, workspace: null, name: null }),
        },
      })
    ).webSocket;
    if (!socket) throw Error("Missing socket");
    const hello = read(socket);
    socket.accept();
    await hello;
    const publication = read(socket);
    socket.send("typing");
    await room.fetch("https://room/refresh", { method: "POST" });
    await room.fetch("https://room/publication", { method: "POST" });
    expect(await publication).toEqual({ kind: "publication" });
    const closed = new Promise<number>((resolve) =>
      socket.addEventListener("close", (e) => resolve(e.code), { once: true }),
    );
    socket.send(JSON.stringify({ kind: "publication" }));
    expect(await closed).toBe(1008);
  });

  it("expires invalid or stale hibernated admissions when the alarm runs", async () => {
    if (!env.REVIEW_ROOMS) throw Error("Missing room binding");
    const room = roomFor(env.REVIEW_ROOMS, crypto.randomUUID(), "default");
    const socket = (
      await room.fetch("https://room/join", {
        headers: {
          Upgrade: "websocket",
          "X-Guest": JSON.stringify({ user: "member", workspace: "ws", name: null }),
        },
      })
    ).webSocket;
    if (!socket) throw Error("Missing socket");
    const hello = read(socket);
    socket.accept();
    await hello;
    const closed = new Promise<number>((resolve) =>
      socket.addEventListener("close", (e) => resolve(e.code), { once: true }),
    );
    await runInDurableObject(room, (_, ctx) => {
      for (const peer of ctx.getWebSockets())
        peer.serializeAttachment({ ...peer.deserializeAttachment(), expires: 0 });
    });
    expect(await runDurableObjectAlarm(room)).toBe(true);
    expect(await closed).toBe(4001);
  });

  describe("renewals", () => {
    const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    // The messages of the last step have arrived; far below the time a renewal may take.
    const arrived = () => sleep(200);

    async function room() {
      if (!env.REVIEW_ROOMS) throw Error("Missing room binding");
      const stub = roomFor(env.REVIEW_ROOMS, crypto.randomUUID(), "default");
      const join = async (user: string) => {
        const response = await stub.fetch("https://room/join", {
          headers: {
            Upgrade: "websocket",
            "X-Guest": JSON.stringify({ user, workspace: "ws", name: user }),
          },
        });
        const socket = response.webSocket;
        if (!socket) throw Error("Missing socket");
        const heard: LiveReviewEvent[] = [];
        const closed: number[] = [];
        socket.addEventListener("message", (event) => {
          heard.push(LiveReviewEvent.parse(JSON.parse(String(event.data))));
        });
        socket.addEventListener("close", (event) => {
          closed.push(event.code);
          // A browser answers the close; this runtime leaves it to the code.
          socket.close(event.code);
        });
        socket.accept();
        return { socket, closed, take: () => heard.splice(0) };
      };
      /** Rewrites what the room keeps about these readers, then runs its alarm. */
      const alarm = async (users: string[], change: Record<string, number>) => {
        await runInDurableObject(stub, (_, ctx) => {
          for (const peer of ctx.getWebSockets()) {
            const guest = peer.deserializeAttachment();
            if (users.includes(guest.user)) peer.serializeAttachment({ ...guest, ...change });
          }
        });
        expect(await runDurableObjectAlarm(stub)).toBe(true);
        await arrived();
      };
      const readers = [await join("Ada"), await join("Ben"), await join("Cleo")] as const;
      await arrived();
      for (const reader of readers) reader.take();
      return { stub, join, alarm, readers };
    }
    const roster = (...names: string[]) => ({
      kind: "presence",
      count: names.length,
      member: true,
      people: names.map((name) => ({ name, typing: false })),
    });

    it("greets a renewed reader at once and tells the others nothing", async () => {
      const { join, alarm, readers } = await room();
      const [ada, ben, cleo] = readers;
      await alarm(["Cleo"], { expires: 0 });
      expect(cleo.closed).toEqual([4001]);
      const again = await join("Cleo");
      await arrived();
      expect(again.take()).toEqual([roster("Ada", "Ben", "Cleo")]);
      await sleep(2200);
      expect([ada.take(), ben.take(), again.take()]).toEqual([[], [], []]);
    });

    it("shows the same names in the same order whoever renews, above the cap too", async () => {
      const { join, alarm, readers } = await room();
      const more = [];
      for (let i = 10; i < 10 + LIVE_REVIEW.names; i++) more.push(await join(`Reader ${i}`));
      await arrived();
      const [ada] = readers;
      const before = ada.take().at(-1);
      await alarm(["Ben", "Reader 21"], { expires: 0 });
      await join("Reader 21");
      const ben = await join("Ben");
      await sleep(2200);
      expect(ada.take()).toEqual([]);
      expect(ben.take().at(-1)).toEqual(before);
    });

    it("tells the others once when a reader does not renew, and at once when one leaves", async () => {
      const { alarm, readers } = await room();
      const [ada, ben, cleo] = readers;
      await alarm(["Cleo"], { expires: 0 });
      expect([ada.take(), ben.take()]).toEqual([[], []]);
      await sleep(2200);
      expect([ada.take(), ben.take()]).toEqual([[roster("Ada", "Ben")], [roster("Ada", "Ben")]]);
      ben.socket.close();
      await arrived();
      expect(ada.take()).toEqual([roster("Ada")]);
      expect(cleo.take()).toEqual([]);
    });

    it("never holds back typing, review signals or publications during a renewal", async () => {
      const { stub, alarm, readers } = await room();
      const [ada, ben] = readers;
      await alarm(["Cleo"], { expires: 0 });
      ada.socket.send("typing");
      await arrived();
      const typing = { people: [{ name: "Ada", typing: true }, { name: "Ben" }] };
      expect(ben.take()).toMatchObject([typing]);
      await alarm(["Ada"], { typingUntil: 1 });
      expect(ben.take()).toEqual([roster("Ada", "Ben")]);
      for (const signal of ["refresh", "refresh", "publication", "publication"])
        await stub.fetch(`https://room/${signal}`, { method: "POST" });
      await arrived();
      expect(ben.take().map((event) => event.kind)).toEqual([
        "refresh",
        "refresh",
        "publication",
        "publication",
      ]);
    });
  });

  it("caps the named roster independently of the reader count and drops a failed peer", async () => {
    if (!env.REVIEW_ROOMS) throw Error("Missing room binding");
    const room = roomFor(env.REVIEW_ROOMS, crypto.randomUUID(), "default");
    const sockets: WebSocket[] = [];
    let last: LiveReviewEvent | undefined;
    try {
      for (let index = 0; index <= LIVE_REVIEW.names; index++) {
        const name = `Reader ${index}`;
        const socket = (
          await room.fetch("https://room/join", {
            headers: {
              Upgrade: "websocket",
              "X-Guest": JSON.stringify({ user: name, workspace: "ws", name }),
            },
          })
        ).webSocket;
        if (!socket) throw Error("Missing socket");
        const hello = read(socket);
        socket.accept();
        sockets.push(socket);
        last = await hello;
      }
      if (last?.kind !== "presence") throw Error("No roster");
      expect(last.count).toBe(LIVE_REVIEW.names + 1);
      expect(last.people).toHaveLength(LIVE_REVIEW.names);
      await runInDurableObject(room, async (object, ctx) => {
        const instance = object as ReviewRoom;
        const peer = ctx.getWebSockets()[0];
        if (!peer) throw Error("Missing peer");
        await instance.webSocketError(peer);
        // A final buffered message from a closed peer cannot put it back in the roster.
        await instance.webSocketMessage(peer, "typing");
        expect(peer.readyState).not.toBe(WebSocket.OPEN);
      });
    } finally {
      for (const socket of sockets) socket.close();
    }
  });

  it("selects the EU jurisdiction before deriving the room identifier", () => {
    const calls: string[] = [];
    const namespace = (region: string): DurableObjectNamespace =>
      ({
        jurisdiction: (name: string) => namespace(name),
        idFromName: (id: string) => {
          calls.push(region);
          return id;
        },
        get: (id: string) => id,
      }) as unknown as DurableObjectNamespace;
    const rooms = namespace("default");
    roomFor(rooms, "same", "eu");
    roomFor(rooms, "same", "default");
    expect(calls).toEqual(["eu", "default"]);
  });

  it("ignores previews and unrelated actions", () => {
    const base = "/api/v1/artifacts/k7d2qm4xab/";
    expect(reviewMutation(`${base}annotations/attachments/id`)).toBeUndefined();
    expect(reviewMutation(`${base}draft/plan`)).toBeUndefined();
    expect(reviewMutation(`${base}suggestions/id/plan`)).toBeUndefined();
    expect(reviewMutation(`${base}draft/publish`)?.kind).toBe("publication");
    expect(reviewMutation(`${base}suggestions/id/accept`)?.kind).toBe("publication");
    expect(reviewMutation(`${base}annotations/id/reply`)?.kind).toBe("refresh");
  });
});
