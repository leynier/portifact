import { drizzle } from "drizzle-orm/d1";
import * as accessSchema from "./access-schema.ts";
import * as schema from "./schema.ts";

export { accessSchema, schema };

/**
 * Drizzle client for the control database, with the relational config Better Auth's adapter reads
 * (`_`, `query`). Building it walks every table, so requests use the handles of `./regions.ts`.
 */
export function createDb(d1: D1Database) {
  return drizzle(d1, { schema });
}

/**
 * What product code may use of a client: everything but the relational API, which the handles of
 * `./regions.ts` are built without.
 */
export type Db = Omit<ReturnType<typeof createDb>, "query" | "_">;

/** Drizzle client for the access log database (`portifact-access`, ./access-schema.ts). */
export function createAccessDb(d1: D1Database) {
  return drizzle(d1, { schema: accessSchema });
}

export type AccessDb = Omit<ReturnType<typeof createAccessDb>, "query" | "_">;

export * from "./delivery.ts";
export * from "./rate-limits.ts";
export * from "./region-guard.ts";
export * from "./regions.ts";
export * from "./table-homes.ts";
