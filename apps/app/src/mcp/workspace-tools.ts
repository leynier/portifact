// MCP tools for workspaces (premium plan T1): list_workspaces, the same body as
// GET /api/v1/workspaces, and transfer_artifact, the same as POST /api/v1/artifacts/:id/transfer.
// Managing members and invitations has no tool: it answers only the dashboard's session.
import {
  ArtifactSummary,
  ListGroupsInput,
  ListWorkspacesInput,
  type OAuthScope,
  type RequestRefusal,
  TransferArtifactInput,
  WorkspaceGroupList,
  WorkspaceList,
} from "@portifact/contracts";
import { describePolicy } from "@portifact/domain";
import { listUserWorkspaces, listWorkspaceGroups, transferArtifact } from "@portifact/services";
import { groupListView, workspaceListView } from "../api/workspaces.ts";
import { artifactStorage, ownerOf, regionsOf } from "../regions.ts";
import { artifactSummary } from "./present.ts";
import { failure, type RegisterTool, success, type ToolContext } from "./tools.ts";

export const WORKSPACE_TOOL_SCOPES: [string, OAuthScope][] = [
  ["list_workspaces", "artifacts:read"],
  ["list_groups", "artifacts:read"],
  ["transfer_artifact", "artifacts:write"],
];

/** What the user does to lift each request policy that blocks a workspace (decisions 0020, 0021). */
const BLOCKED_FIX: Record<RequestRefusal, string> = {
  network: "the user connects from one of the workspace's approved networks",
  session_age: "the user reconnects this app to Portifact, which signs them in again",
  client:
    "a workspace admin allows apps connected through OAuth; until then the user can use the dashboard",
  sso: "the user signs in to Portifact through the workspace's single sign-on, then reconnects this app",
};

export function registerWorkspaceTools(register: RegisterTool, context: ToolContext): void {
  register(
    "list_workspaces",
    {
      title: "List workspaces",
      description:
        "List the workspaces the user belongs to (slug, name, role: admin, editor or member). Admins and editors publish and manage a workspace's artifacts; members only read and comment on what is shared with them. Pass a slug as workspace to the tools that create or list. Each item's policy is set by the workspace's admins and binds everyone, admins included; the result text explains the policies that are set, so tell the user before trying something one refuses (policy_refused). blocked true means every call there answers policy_refused until the user fixes it (blockedBy says how; the text gives the fix). When the user has any workspace and did not say where to publish, ask them which space to use first.",
      inputSchema: ListWorkspacesInput,
      outputSchema: WorkspaceList,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => {
      const body = workspaceListView(
        await listUserWorkspaces(regionsOf(context.env).global, context.userId),
      );
      const lines = body.items.map((item) => {
        const policy = describePolicy(item.policy);
        const blocked = item.blocked
          ? ` BLOCKED: every call there answers policy_refused until ${BLOCKED_FIX[item.blockedBy ?? "network"]}.`
          : "";
        return `- ${item.slug} "${item.name}": ${item.role}${policy.length > 0 ? `; policies: ${policy.join("; ")}` : ""}.${blocked}`;
      });
      return success(
        [
          body.items.length === 0
            ? "The user belongs to no workspace; everything goes to their personal space."
            : `${body.items.length} workspace(s), besides the user's personal space. If the user did not say where to publish, ask them which space to use.`,
          ...lines,
        ].join("\n"),
        body,
      );
    },
  );

  register(
    "list_groups",
    {
      title: "List a workspace's groups",
      description:
        "List the groups of a workspace (its slug from list_workspaces): their ID, name and member count, never who the members are. Admins and editors see them, to use with add_group on the workspace's restricted artifacts; members get forbidden. Groups are created and filled by the workspace's admins in the Portifact dashboard, never here. available is false while the workspace's plan does not include workspace sharing: groups then let nobody read.",
      inputSchema: ListGroupsInput,
      outputSchema: WorkspaceGroupList,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (args: ListGroupsInput) => {
      const result = await listWorkspaceGroups(regionsOf(context.env).global, {
        userId: context.userId,
        slug: args.workspace,
        now: context.now(),
      });
      if (!result.ok) return failure(result.code, result.message);
      const body = groupListView(result.value);
      const lines = body.items.map(
        (item) => `- ${item.id} "${item.name}": ${item.members} member(s)`,
      );
      return success(
        [
          body.items.length === 0
            ? `${args.workspace} has no groups; its admins create them in the dashboard.`
            : `${body.items.length} group(s) in ${args.workspace}.`,
          ...lines,
          ...(body.available
            ? []
            : [
                "The workspace's plan does not include workspace sharing now: groups let nobody read.",
              ]),
        ].join("\n"),
        body,
      );
    },
  );

  register(
    "transfer_artifact",
    {
      title: "Move an artifact to another space",
      description:
        "Move an artifact between the user's personal space and a workspace, or between two workspaces (workspace: a slug from list_workspaces, or null for the personal space). Moving in takes an admin or editor of the target; moving out of a workspace takes its admin. The artifact keeps its ID, URL, versions, readers and comments; its slot, storage and comment usage move to the target, whose plan must have room (including the per-artifact size). The target's managers will see who opened it before the move. Open read, review and share link sessions end, access workspace or domain becomes restricted, and the old workspace's groups are dropped. A target policy refuses an artifact that breaks it (policy_refused): narrow it first. If the target's policy has artifactMaxDays, the artifact is archived at the latest that many days after the move (or after artifactMaxDaysFrom, if later) unless a new version is published, and it is unpinned and cannot be pinned there. It changes who manages the artifact: tell the user what of this applies and ask before moving. The result's expiresAt is the date after the move.",
      inputSchema: TransferArtifactInput,
      outputSchema: ArtifactSummary,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args: TransferArtifactInput) => {
      const result = await transferArtifact(
        ...(await artifactStorage(context.env, args.artifactId)),
        {
          userId: context.userId,
          artifactId: args.artifactId,
          workspace: args.workspace,
          now: context.now(),
        },
      );
      if (!result.ok) return failure(result.code, result.message);
      const body = artifactSummary(
        context.env,
        result.value,
        await ownerOf(context.env, result.value.ownerId),
      );
      const where =
        body.owner.kind === "workspace"
          ? `the workspace ${body.owner.slug} "${body.owner.name}"`
          : "the user's personal space";
      return success(
        `${body.id} "${body.name}" is in ${where}. URL: ${body.url}. The people who manage it there now also see who opened it before the move.`,
        body,
      );
    },
  );
}
