import type { GalleryEntry, GalleryQuery, WorkspacePolicy } from "@portifact/contracts";

export const GALLERY_LIMIT = 20;
export const GALLERY_PAGE_SIZE = 18;

export function galleryPolicyAllows(policy?: WorkspacePolicy): boolean {
  return !policy || (policy.publicAccess !== "forbidden" && policy.ipAllowlist === null);
}

/** Spotlight on popular new work, across regions. No owner or operator can buy placement. */
export function galleryRank(order: GalleryQuery["order"], left: GalleryEntry, right: GalleryEntry) {
  if (order !== "newest" && left.opens !== right.opens) return right.opens - left.opens;
  return (
    right.listedAt - left.listedAt ||
    (left.artifactId < right.artifactId ? 1 : left.artifactId === right.artifactId ? 0 : -1)
  );
}
