// What the tests of the bearer token check share: a D1 binding that counts trips and can hold,
// fail or change what happens on one, and a token of each kind of client.
import { aliasBinding } from "@portifact/db";
import { expect, vi } from "vitest";
import { CLI_CLIENT_ID } from "../src/auth/config.ts";
import {
  approveDevice,
  authorizeWithPkce,
  exchangeCode,
  pollDeviceToken,
  registerMcpClient,
  requestDeviceCode,
  type TokenResponse,
} from "./flows.ts";
import type { Harness } from "./harness.ts";

const SCOPES = "artifacts:read artifacts:write offline_access";

/**
 * `env.DB`, remembering each statement run and on which trip it left: one more than the last
 * trip that had already answered, so statements waiting side by side share a trip. `before` runs
 * in place of the way to the database: it may wait, fail, or change a row on that trip.
 */
export function recording(
  binding: D1Database,
  before?: (sql: string, trip: number) => Promise<unknown> | undefined,
) {
  let calls: { sql: string; trip: number }[] = [];
  let answered = 0;
  // A refused check leaves reads it never asked for: they count for nobody after `taken`.
  let round = 0;
  const wrap = (statement: D1PreparedStatement, sql: string): D1PreparedStatement =>
    new Proxy(statement, {
      get(target, property) {
        const value = Reflect.get(target, property, target);
        if (typeof value !== "function") return value;
        if (property === "bind")
          return (...args: unknown[]) => wrap(value.apply(target, args), sql);
        if (!["all", "raw", "run", "first"].includes(String(property))) return value.bind(target);
        return async (...args: unknown[]) => {
          const trip = answered + 1;
          const started = round;
          calls.push({ sql, trip });
          try {
            await before?.(sql, trip);
            return await value.apply(target, args);
          } finally {
            if (started === round) answered = Math.max(answered, trip);
          }
        };
      },
    });
  const proxy = new Proxy(binding, {
    get(target, property) {
      if (property === "prepare") return (sql: string) => wrap(target.prepare(sql), sql);
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  return {
    database: aliasBinding(proxy, binding),
    taken() {
      const taken = { statements: calls.map((call) => call.sql), trips: answered };
      calls = [];
      answered = 0;
      round += 1;
      return taken;
    },
  };
}

export async function cliTokens(h: Harness, email: string): Promise<TokenResponse> {
  const device = await requestDeviceCode(h, CLI_CLIENT_ID, SCOPES);
  const approved = await approveDevice(h, await h.signIn(email), device.user_code);
  expect(approved.status, await approved.clone().text()).toBe(200);
  // The provider refuses a poll that comes sooner than the interval it gave.
  vi.setSystemTime(Date.now() + device.interval * 1000);
  const issued = await pollDeviceToken(h, CLI_CLIENT_ID, device.device_code);
  expect(issued.status, await issued.clone().text()).toBe(200);
  return issued.json<TokenResponse>();
}

export const cliToken = async (h: Harness, email: string) =>
  (await cliTokens(h, email)).access_token;

/** A token as an MCP client holds it, which also names the session it was granted in. */
export async function mcpToken(h: Harness, email: string, client?: string): Promise<string> {
  const clientId = client ?? (await registerMcpClient(h));
  const callback = await authorizeWithPkce(h, { clientId, cookie: await h.signIn(email) });
  const issued = await exchangeCode(h, { clientId, ...callback });
  return (await issued.json<TokenResponse>()).access_token;
}
