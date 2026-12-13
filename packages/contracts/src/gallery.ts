import { z } from "zod";
import { ArtifactId } from "./core.ts";

export const GALLERY_CATEGORIES = [
  "design",
  "engineering",
  "education",
  "research",
  "other",
] as const;
export const GALLERY_ORDERS = ["newest", "popular", "featured"] as const;
export const GalleryRequest = z.strictObject({
  versionId: z.string().min(1).max(128),
  category: z.enum(GALLERY_CATEGORIES),
  byline: z
    .string()
    .trim()
    .min(1)
    .max(60)
    .regex(/^[\p{L}\p{N}\p{M} _.'’-]+$/u),
});
export type GalleryRequest = z.infer<typeof GalleryRequest>;
export const GalleryEntry = z.strictObject({
  artifactId: ArtifactId,
  title: z.string(),
  type: z.enum(["site", "markdown", "text"]),
  category: z.enum(GALLERY_CATEGORIES),
  byline: GalleryRequest.shape.byline,
  profileId: z.uuid(),
  listedAt: z.number().int(),
  opens: z.number().int().nonnegative(),
});
export type GalleryEntry = z.infer<typeof GalleryEntry>;
export const GalleryStatus = z.strictObject({
  entry: GalleryEntry.nullable(),
  canList: z.boolean(),
});
export type GalleryStatus = z.infer<typeof GalleryStatus>;
export const GalleryQuery = z.object({
  order: z.enum(GALLERY_ORDERS).default("newest"),
  category: z.enum(GALLERY_CATEGORIES).optional(),
  creator: z.uuid().optional(),
  page: z.coerce.number().int().min(1).max(20).default(1),
});
export type GalleryQuery = z.infer<typeof GalleryQuery>;
export const GalleryPage = z.strictObject({ items: z.array(GalleryEntry), more: z.boolean() });
export type GalleryPage = z.infer<typeof GalleryPage>;
