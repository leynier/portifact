// The spike's object reads the real clock on some paths (a fence, an erasure chunk's charge, the
// pending reads' flush), while the tests pass a fixed `NOW` (noon UTC of the day they run) to
// commands, and the two must agree on the day even when a run crosses midnight. Every test
// therefore starts with the date pinned a few hours after `NOW`, still advancing with real time; a
// test that sets its own date keeps doing so.
import { afterEach, beforeEach, vi } from "vitest";
import { NOW } from "./harness.ts";

const STARTS_AT = NOW + 6 * 3_600_000;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], shouldAdvanceTime: true, now: STARTS_AT });
});

afterEach(() => {
  vi.useRealTimers();
});
