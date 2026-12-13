// GET /api/v1/search (premium plan T8, decision 0012): searching inside the text of the current
// versions of a space's active artifacts, for its admins and editors (or a service token within
// its reach) on a plan with content search. `?workspace=<slug>` names the space like on
// GET /api/v1/artifacts. The MCP tool search_content and `portifact search` return the same body.
import {
  ChangeSemanticPreference,
  type OwnerView,
  RelatedArtifactsInput,
  SearchQuery,
  SearchResults,
} from "@portifact/contracts";
import {
  type Embed,
  type SearchPage,
  searchContent,
  semanticPreference,
  semanticSearch,
} from "@portifact/services";
import type { Hono } from "hono";
import { z } from "zod";
import type { Env } from "../env.ts";
import { artifactListItem } from "../mcp/present.ts";
import { ownerScope } from "../regions.ts";
import { type AccountGuarded, error, type Guarded, readJson, workspaceParam } from "./http.ts";

export function searchResults(env: Env, page: SearchPage, owner: OwnerView): SearchResults {
  return SearchResults.parse({
    items: page.items.map((hit) => ({
      artifact: artifactListItem(env, hit.artifact, owner),
      path: hit.path,
      snippet: hit.snippet,
      partial: hit.partial,
    })),
    nextCursor: page.nextCursor,
  });
}

export function embeddings(env: Pick<Env, "AI">): Embed | undefined {
  const ai = env.AI;
  if (!ai) return undefined;
  return async (text) => {
    const result = await ai.run("@cf/baai/bge-m3", { text, truncate_inputs: true });
    return z.object({ data: z.array(z.array(z.number())) }).parse(result).data;
  };
}

export function searchRoutes(
  api: Hono<{ Bindings: Env }>,
  guarded: Guarded,
  account: AccountGuarded,
  now: () => number,
) {
  for (const method of ["GET", "PATCH"]) {
    api.on(
      method,
      "/api/v1/semantic-search",
      account(async (c, caller) => {
        if (caller.via !== "dashboard" || c.req.header("authorization") !== undefined)
          return error(c, "forbidden", "Use the dashboard to configure semantic search.");
        const workspace = workspaceParam(c);
        if (!workspace.ok) return error(c, "not_found", "Workspace not found.");
        const scope = await ownerScope(c.env, caller.userId, workspace.slug);
        if (!scope.ok) return error(c, scope.code, scope.message);
        const change =
          method === "PATCH" ? await readJson(c, ChangeSemanticPreference, 128) : undefined;
        if (change && !change.ok) return change.response;
        const result = await semanticPreference(
          scope.value.db,
          scope.value.actor,
          !!embeddings(c.env),
          change?.value.enabled,
        );
        return result.ok ? c.json(result.value) : error(c, result.code, result.message);
      }),
    );
  }
  api.get(
    "/api/v1/related",
    guarded("artifacts:read", async (c, userId) => {
      const q = RelatedArtifactsInput.safeParse({
        artifactId: c.req.query("artifactId"),
        limit: c.req.query("limit") === undefined ? undefined : Number(c.req.query("limit")),
        workspace: c.req.query("workspace"),
      });
      if (!q.success) return error(c, "invalid_input", "Invalid related artifact query.");
      const scope = await ownerScope(c.env, userId, q.data.workspace);
      if (!scope.ok) return error(c, scope.code, scope.message);
      const { actor, db, owner } = scope.value;
      const page = await semanticSearch(db, c.env.ARTIFACTS, embeddings(c.env), {
        actor,
        target: { mode: "related", artifactId: q.data.artifactId },
        limit: q.data.limit,
        now: now(),
      });
      return page.ok
        ? c.json(searchResults(c.env, page.value, owner))
        : error(c, page.code, page.message);
    }),
  );
  api.get(
    "/api/v1/search",
    guarded("artifacts:read", async (c, userId) => {
      const query = SearchQuery.safeParse({
        q: c.req.query("q"),
        mode: c.req.query("mode"),
        cursor: c.req.query("cursor"),
        limit: c.req.query("limit"),
      });
      if (!query.success) return error(c, "invalid_input", "Invalid q, cursor or limit.");
      const workspace = workspaceParam(c);
      if (!workspace.ok) return error(c, "not_found", "Workspace not found.");
      const scope = await ownerScope(c.env, userId, workspace.slug);
      if (!scope.ok) return error(c, scope.code, scope.message);
      const { actor, db, owner } = scope.value;
      const mode = query.data.mode;
      const page =
        mode && mode !== "text"
          ? await semanticSearch(db, c.env.ARTIFACTS, embeddings(c.env), {
              actor,
              target: { mode, query: query.data.q },
              cursor: query.data.cursor,
              limit: query.data.limit,
              now: now(),
            })
          : await searchContent(db, {
              actor,
              query: query.data.q,
              cursor: query.data.cursor,
              limit: query.data.limit,
              now: now(),
            });
      if (!page.ok) return error(c, page.code, page.message);
      return c.json(searchResults(c.env, page.value, owner));
    }),
  );
}
