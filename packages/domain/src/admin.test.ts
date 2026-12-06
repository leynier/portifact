import { ADMIN_LIMITS } from "@portifact/contracts";
import { describe, expect, it } from "vitest";
import {
  accessApplication,
  adminEventCutoff,
  adminQuery,
  decodeCursor,
  encodeCursor,
  isAdminEmail,
  parseAdminEmails,
} from "./admin.ts";

const AUD = "78661118f0d376bb76a195d39c9eee0e90b54f77a9dde2d9ae6fd3f8637886d6";

describe("parseAdminEmails", () => {
  it("reads addresses separated by commas or white space, lowercase and once", () => {
    expect(parseAdminEmails(" Ops@Example.com, second@example.org\nops@example.com ")).toEqual([
      "ops@example.com",
      "second@example.org",
    ]);
  });

  it("fails closed: missing, empty or any entry that is not an address gives nobody", () => {
    expect(parseAdminEmails(undefined)).toEqual([]);
    expect(parseAdminEmails("")).toEqual([]);
    expect(parseAdminEmails("   ")).toEqual([]);
    expect(parseAdminEmails("ops@example.com, everyone")).toEqual([]);
    // A pattern is only a literal address, never a wildcard.
    expect(isAdminEmail("a@example.com", parseAdminEmails("*@example.com"))).toBe(false);
  });
});

describe("isAdminEmail", () => {
  const list = ["ops@example.com"];
  it("allows exactly the listed address, whatever its case", () => {
    expect(isAdminEmail("ops@example.com", list)).toBe(true);
    expect(isAdminEmail("OPS@example.com", list)).toBe(true);
  });
  it("refuses anything else", () => {
    expect(isAdminEmail("ops@example.com.evil", list)).toBe(false);
    expect(isAdminEmail("other@example.com", list)).toBe(false);
    expect(isAdminEmail(undefined, list)).toBe(false);
    expect(isAdminEmail(42, list)).toBe(false);
    expect(isAdminEmail("ops@example.com", [])).toBe(false);
  });
});

describe("accessApplication", () => {
  it("builds the issuer and the keys' URL from the team domain", () => {
    expect(accessApplication("https://team.cloudflareaccess.com", AUD)).toEqual({
      issuer: "https://team.cloudflareaccess.com",
      audience: AUD,
      certsUrl: "https://team.cloudflareaccess.com/cdn-cgi/access/certs",
    });
  });
  it("is null for a missing or unusable configuration", () => {
    expect(accessApplication(undefined, AUD)).toBeNull();
    expect(accessApplication("https://team.cloudflareaccess.com", undefined)).toBeNull();
    expect(accessApplication("http://team.cloudflareaccess.com", AUD)).toBeNull();
    expect(accessApplication("https://team.cloudflareaccess.com.evil.test", AUD)).toBeNull();
    expect(accessApplication("https://team.cloudflareaccess.com/", AUD)).toBeNull();
    expect(accessApplication("https://team.cloudflareaccess.com", "short")).toBeNull();
    expect(accessApplication("https://team.cloudflareaccess.com", AUD.toUpperCase())).toBeNull();
  });
});

describe("cursors", () => {
  it("round-trip the keys of the shape they were made for", () => {
    const cursor = encodeCursor([1_700_000_000_000, "id_é/+"]);
    expect(cursor).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeCursor(cursor, ["n", "s"])).toEqual([1_700_000_000_000, "id_é/+"]);
  });

  it("refuses another shape, a bad value or text that is not a cursor", () => {
    const cursor = encodeCursor([1, "a"]);
    expect(decodeCursor(cursor, ["s", "s"])).toBeNull();
    expect(decodeCursor(cursor, ["n"])).toBeNull();
    expect(decodeCursor(encodeCursor([1.5]), ["n"])).toBeNull();
    expect(decodeCursor(encodeCursor(["x".repeat(301)]), ["s"])).toBeNull();
    expect(decodeCursor(btoa('{"a":1}'), ["s"])).toBeNull();
    expect(decodeCursor("%%%", ["s"])).toBeNull();
    expect(decodeCursor("", ["s"])).toBeNull();
    expect(decodeCursor(null, ["s"])).toBeNull();
    expect(decodeCursor(undefined, ["s"])).toBeNull();
    expect(decodeCursor("a".repeat(513), ["s"])).toBeNull();
  });
});

describe("adminQuery", () => {
  it("trims and bounds a search, keeping its case for IDs", () => {
    expect(adminQuery("  Ops@Example.COM ")).toBe("Ops@Example.COM");
    expect(adminQuery("x".repeat(ADMIN_LIMITS.queryMax + 10))).toHaveLength(ADMIN_LIMITS.queryMax);
  });
  it("is null for no search", () => {
    expect(adminQuery(null)).toBeNull();
    expect(adminQuery(undefined)).toBeNull();
    expect(adminQuery("   ")).toBeNull();
  });
});

it("keeps admin log events two years", () => {
  const now = Date.parse("2026-12-06T00:00:00Z");
  expect(adminEventCutoff(now)).toBe(now - 730 * 86_400_000);
});
