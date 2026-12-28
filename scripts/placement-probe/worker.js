// The throwaway Worker of docs/releasing.md, "Worker placement". It shows what an explicit
// placement does to a request before the real Workers get one. It keeps no data and has no
// binding but its own Durable Object, which stores nothing. `probe.mjs` deploys and deletes it.
import { DurableObject } from "cloudflare:workers";

/** The data center this code runs in: Cloudflare answers the trace where the request starts. */
async function colo() {
  const trace = await fetch("https://www.cloudflare.com/cdn-cgi/trace");
  return /^colo=(\w+)$/m.exec(await trace.text())?.[1] ?? null;
}

export class Room extends DurableObject {
  async fetch(request) {
    if (request.headers.get("Upgrade") !== "websocket")
      return Response.json({ colo: await colo() });
    const [client, server] = Object.values(new WebSocketPair());
    // Hibernation, as the live review rooms and artifact data use it.
    this.ctx.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(socket, message) {
    socket.send(message);
  }

  webSocketClose(socket, code) {
    // 1005 and 1006 only describe a close; they cannot be sent.
    socket.close(code === 1005 || code === 1006 ? 1000 : code);
  }
}

/** `mb` megabytes, made while they are read, so nothing is held in memory. */
function stream(mb) {
  const chunk = new Uint8Array(64 * 1024);
  let left = mb * 16;
  return new ReadableStream({
    pull(controller) {
      if (left === 0) return controller.close();
      left -= 1;
      controller.enqueue(chunk);
    },
  });
}

export default {
  async fetch(request, env) {
    const { pathname, searchParams } = new URL(request.url);
    if (pathname === "/stream") {
      const mb = Math.min(Number(searchParams.get("mb")) || 1, 100);
      return new Response(stream(mb), { headers: { "Cache-Control": "no-store" } });
    }
    if (pathname === "/room") {
      return env.ROOM.get(env.ROOM.idFromName(searchParams.get("name") ?? "room")).fetch(request);
    }
    if (request.headers.get("Upgrade") === "websocket") {
      const [client, server] = Object.values(new WebSocketPair());
      server.accept();
      server.addEventListener("message", (event) => server.send(event.data));
      return new Response(null, { status: 101, webSocket: client });
    }
    return Response.json({
      // The caller's own address, told only to the caller.
      ip: request.headers.get("CF-Connecting-IP"),
      entered: request.cf?.colo ?? null,
      ran: await colo(),
      secret: env.PROBE_SECRET === undefined ? "missing" : "set",
    });
  },
};
