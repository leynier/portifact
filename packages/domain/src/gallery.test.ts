import { DEFAULT_POLICY, type GalleryEntry } from "@portifact/contracts";
import { expect, it } from "vitest";
import { galleryPolicyAllows, galleryRank } from "./gallery.ts";

const entry: GalleryEntry = {
  artifactId: "aaaaaaaaaa",
  title: "Work",
  type: "site",
  category: "design",
  byline: "Studio",
  profileId: "example",
  listedAt: 1,
  opens: 2,
};

it("never lists when a workspace restricts its network or public access", () => {
  expect(galleryPolicyAllows()).toBe(true);
  expect(galleryPolicyAllows(DEFAULT_POLICY)).toBe(true);
  expect(galleryPolicyAllows({ ...DEFAULT_POLICY, publicAccess: "forbidden" })).toBe(false);
  expect(galleryPolicyAllows({ ...DEFAULT_POLICY, ipAllowlist: ["192.0.2.0/24"] })).toBe(false);
});

it("merges regions by the selected order and deterministically resolves ties", () => {
  const newer = { ...entry, listedAt: 2, opens: 0 };
  expect(galleryRank("newest", entry, newer)).toBeGreaterThan(0);
  expect(galleryRank("popular", entry, newer)).toBeLessThan(0);
  expect(galleryRank("featured", newer, entry)).toBeGreaterThan(0);
  expect(galleryRank("popular", entry, entry)).toBe(0);
  const next = { ...entry, artifactId: "bbbbbbbbbb" };
  expect(galleryRank("popular", entry, next)).toBeGreaterThan(0);
  expect(galleryRank("popular", next, entry)).toBeLessThan(0);
});
