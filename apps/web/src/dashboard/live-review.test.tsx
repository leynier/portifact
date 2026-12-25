// @vitest-environment happy-dom
import type { ViewerInfo } from "@portifact/contracts";
import { act, cleanup, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LiveControl, RENEWAL_GRACE_MS, useLiveReview } from "./review/live-review.tsx";
import { fakeServer, renderInDashboard } from "./test-support.tsx";

const INFO: ViewerInfo = {
  artifactId: "k7d2qm4xab",
  versionNumber: 1,
  origin: "https://k7d2qm4xab.portifact.dev",
  role: "owner",
  accessMode: "restricted",
  name: "Launch plan",
  type: "site",
  annotations: "open",
  brand: null,
};

class Socket {
  onopen?: () => void;
  onmessage?: (event: { data: string }) => void;
  onclose?: (event: { code: number }) => void;
  constructor() {
    sockets.push(this);
  }
  close() {}
}

let sockets: Socket[] = [];
let renders = 0;
let hidden = false;

const present = (count: number, typing = false) =>
  act(() =>
    sockets.at(-1)?.onmessage?.({
      data: JSON.stringify({
        kind: "presence",
        member: true,
        count,
        people: [{ name: "Grace", typing }],
      }),
    }),
  );
const end = (code: number) => act(() => sockets.at(-1)?.onclose?.({ code }));
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const shown = () => screen.queryByRole("button")?.textContent ?? null;

function Viewer() {
  renders += 1;
  return <LiveControl live={useLiveReview(INFO)} />;
}

beforeEach(() => {
  sockets = [];
  renders = 0;
  hidden = false;
  vi.useFakeTimers();
  vi.stubGlobal("WebSocket", Socket);
  vi.stubGlobal("location", new URL("https://app.portifact.com"));
  Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
  renderInDashboard(<Viewer />, fakeServer([]));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(document, "hidden");
});

describe("live presence in the viewer", () => {
  it("draws again only for a presence that says something new", () => {
    present(2);
    const before = renders;
    for (let i = 0; i < 5; i++) present(2);
    // React may call the component once more to find that its state did not change.
    expect(renders - before).toBeLessThanOrEqual(1);
    present(2, true);
    present(3, true);
    expect(shown()).toBe("Live review 3");
  });

  it("keeps the readers through a renewal, without a blink", async () => {
    present(2);
    const before = renders;
    end(4001);
    expect(shown()).toBe("Live review 2");
    await wait(100);
    expect(sockets).toHaveLength(2);
    present(2);
    await wait(RENEWAL_GRACE_MS * 2);
    expect(shown()).toBe("Live review 2");
    expect(renders - before).toBeLessThanOrEqual(1);
  });

  it("clears them when the renewal is refused or does not come back soon", async () => {
    present(2);
    end(4001);
    await wait(RENEWAL_GRACE_MS - 1);
    expect(shown()).toBe("Live review 2");
    await wait(1);
    expect(shown()).toBeNull();

    present(2);
    end(4001);
    await wait(100);
    end(1006);
    expect(shown()).toBeNull();
  });

  it("clears them at once on a real disconnection and when the tab is hidden", () => {
    present(2);
    end(1006);
    expect(shown()).toBeNull();
    cleanup();

    renderInDashboard(<Viewer />, fakeServer([]));
    present(2);
    hidden = true;
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect(shown()).toBeNull();
  });
});
