// MCP inputs of approval reviews (decision 0013): the API's bodies plus the artifact. Kept apart
// from approval-reviews.ts, which the audit catalog imports, so it does not import publishing.
import { z } from "zod";
import { APPROVALS, ApprovalNote, ApprovalVerdict, RequiredApprovals } from "./approval-reviews.ts";
import { ArtifactIdArg, Email } from "./core.ts";
import { IdempotencyKey } from "./publishing.ts";

// MCP inputs, the same shapes as the API's bodies plus the artifact.

const idempotencyKey = IdempotencyKey.describe(
  "A unique key for this change, such as a UUID; pass the same key again when you retry, so it is not applied twice.",
);

export const RequestReviewToolInput = z.strictObject({
  artifactId: ArtifactIdArg,
  action: z
    .enum(["request", "change", "cancel"])
    .optional()
    .describe(
      "request (the default) starts a review with reviewers; change changes the open one with add, remove, requiredApprovals or showStatus; cancel cancels it.",
    ),
  reviewers: z
    .array(Email)
    .max(APPROVALS.reviewersPerRequest)
    .optional()
    .describe(
      `With request: the reviewers' email addresses, 1 to ${APPROVALS.reviewersPerRequest}, people who can already open and comment on the artifact.`,
    ),
  add: z
    .array(Email)
    .max(APPROVALS.reviewersPerRequest)
    .optional()
    .describe("With change: email addresses of reviewers to add."),
  remove: z
    .array(Email)
    .max(APPROVALS.reviewersPerRequest)
    .optional()
    .describe("With change: email addresses of reviewers to remove."),
  requiredApprovals: RequiredApprovals.nullable()
    .optional()
    .describe(
      "How many approvals decide the review. null or omitted on request means every reviewer; with change, null goes back to every reviewer and omitted keeps the current number.",
    ),
  showStatus: z
    .boolean()
    .optional()
    .describe(
      "true lets everyone else who can open the artifact see the overall status in the viewer; off by default, and omitted with change keeps it.",
    ),
  idempotencyKey: idempotencyKey.optional(),
});
export type RequestReviewToolInput = z.infer<typeof RequestReviewToolInput>;

export const SubmitReviewToolInput = z.strictObject({
  artifactId: ArtifactIdArg,
  verdict: ApprovalVerdict.describe(
    "approve, or changes to request changes: the verdict the user chose, never your own.",
  ),
  note: ApprovalNote.optional(),
  versionId: z
    .string()
    .min(1)
    .max(64)
    .optional()
    .describe(
      "The version you showed the user, from get_review_status; refused once another is current.",
    ),
  idempotencyKey,
});
export type SubmitReviewToolInput = z.infer<typeof SubmitReviewToolInput>;

export const GetReviewStatusToolInput = z.strictObject({ artifactId: ArtifactIdArg });
export type GetReviewStatusToolInput = z.infer<typeof GetReviewStatusToolInput>;
