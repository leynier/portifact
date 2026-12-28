import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type FakeServer, startFakeServer } from "./testing/fake-server.ts";
import { createHarness, type Harness } from "./testing/harness.ts";
import { SLOT_WAIT } from "./upload-slots.ts";

let server: FakeServer;
let h: Harness;
let folder: string;

const PREPARE = /^\/api\/v1\/publishes$/;
const REFUSAL = "Finish or cancel your other uploads first.";
const WAITING = "Other uploads to this space are still running.";

beforeEach(async () => {
  server = await startFakeServer();
  h = await createHarness({ server });
  h.signIn();
  folder = await h.files("site", { "index.html": "<p>Hi</p>" });
});

afterEach(async () => {
  vi.restoreAllMocks();
  await h.cleanup();
  await server.close();
});

/** Refuses the next `times` prepares because every upload slot is taken. */
function busy(
  times: number,
  marked: object = { details: { reason: "open_uploads", newestUploadSeconds: 3 } },
) {
  for (let i = 0; i < times; i++) {
    server.faults.push({
      method: "POST",
      path: PREPARE,
      reply: {
        status: 429,
        body: { error: { code: "quota_exceeded", message: REFUSAL, ...marked } },
      },
    });
  }
}

const prepares = () => server.requests.filter((r) => r.method === "POST" && PREPARE.test(r.path));

describe("publishing while every upload slot is taken", () => {
  it("waits, says so once on stderr and publishes when a slot frees", async () => {
    busy(4);

    const result = await h.invoke("publish", folder, "--json");

    expect(result.code).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({ versionNumber: 1 });
    expect(result.stdout).not.toContain(WAITING);
    expect(result.stderr.split(WAITING)).toHaveLength(2);
    // A stored refusal would come back for its key, so each try has its own.
    expect(new Set(prepares().map((r) => r.headers["idempotency-key"])).size).toBe(5);
    expect(server.api.artifacts.size).toBe(1);
  });

  it("spreads its growing pauses, so jobs refused together return apart", async () => {
    const random = vi.spyOn(Math, "random");
    random.mockReturnValue(0);
    busy(6);
    await h.invoke("publish", folder);
    expect(h.sleeps).toEqual([500, 750, 1125, 1687.5, 2500, 2500]);

    h.sleeps.length = 0;
    random.mockReturnValue(0.999);
    busy(1);
    await h.invoke("publish", folder);
    expect(h.sleeps).toEqual([1499]);
  });

  it("gives up after the total wait with the API's message and exit code", async () => {
    busy(1000);

    const result = await h.invoke("publish", folder, "--json");

    expect(result.code).toBe(7);
    expect(JSON.parse(result.stdout)).toEqual({
      error: { code: "quota_exceeded", message: REFUSAL },
    });
    const waited = h.sleeps.reduce((sum, ms) => sum + ms, 0);
    expect(waited).toBeCloseTo(SLOT_WAIT.totalMs, 0);
    // A stuck slot costs the API tens of requests per job, not hundreds.
    expect(prepares().length).toBeLessThan(130);
  });

  it("stops at once when even the newest open upload looks abandoned", async () => {
    busy(1, {
      details: { reason: "open_uploads", newestUploadSeconds: SLOT_WAIT.abandonedSeconds + 1 },
    });

    const result = await h.invoke("publish", folder);

    expect(result.code).toBe(7);
    expect(result.stderr).toContain(`Error: ${REFUSAL}`);
    expect(result.stderr).not.toContain(WAITING);
    expect(prepares()).toHaveLength(1);
    expect(h.sleeps).toEqual([]);
  });

  it.each([
    ["no details, as an older server answers", {}],
    ["another reason", { details: { reason: "something_new", newestUploadSeconds: 1 } }],
    ["details without the age", { details: { reason: "open_uploads" } }],
  ])("does not wait for a refusal with %s", async (_, marked) => {
    busy(1, marked);

    const result = await h.invoke("publish", folder);

    expect(result.code).toBe(7);
    expect(prepares()).toHaveLength(1);
    expect(h.sleeps).toEqual([]);
  });

  it("reports another refusal that comes while waiting at once", async () => {
    busy(2);
    server.faults.push({
      method: "POST",
      path: PREPARE,
      reply: {
        status: 429,
        body: { error: { code: "quota_exceeded", message: "You reached 50 active artifacts." } },
      },
    });

    const result = await h.invoke("publish", folder);

    expect(result.code).toBe(7);
    expect(result.stderr).toContain("Error: You reached 50 active artifacts.");
    expect(prepares()).toHaveLength(3);
  });

  it("keeps one key for a prepare whose answer was lost while waiting", async () => {
    busy(1);
    server.faults.push({ method: "POST", path: PREPARE, drop: "after" });

    const result = await h.invoke("publish", folder);

    expect(result.code).toBe(0);
    const keys = prepares().map((r) => r.headers["idempotency-key"]);
    expect(keys).toHaveLength(3);
    expect(keys[1]).toBe(keys[2]);
    expect(keys[0]).not.toBe(keys[1]);
    expect(server.api.sessions.size).toBe(1);
  });
});
