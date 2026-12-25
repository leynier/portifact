// MCP code mode (src/mcp/code-mode.ts): /mcp/code exists only with its switch and the sandbox's
// binding, offers one run_code tool, and every call a script makes goes through the same scope
// check, input schema, terms rule and services as the standard tool. The sandbox is the real
// Dynamic Worker loader (vitest.config.ts binds LOADER), so the network and binding checks run
// against workerd itself.
import { env } from "cloudflare:workers";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { describe, expect, it } from "vitest";
import {
  CODE_MODE_LIMITS,
  CODE_TOOL,
  CONFIRM_FIRST_TOOLS,
  codeModeTools,
  codeModeTypes,
  DESCRIBE_TOOL,
  scriptFailure,
} from "../src/mcp/code-mode.ts";
import { codeModeScopes } from "../src/mcp/routes.ts";
import { registerPortifactTools, type ToolContext } from "../src/mcp/tools.ts";
import { createHarness, type Harness, ORIGIN } from "./harness.ts";
import { MODERN, mcpToken, type ToolResult } from "./mcp-helpers.ts";

const ON = { MCP_CODE_MODE_ENABLED: "true" } as Partial<Cloudflare.Env>;
const CODE_URL = `${ORIGIN}/mcp/code`;

async function connectCode(h: Harness, token: string): Promise<Client> {
  const client = new Client(
    { name: "portifact-tests", version: "1.0.0" },
    { versionNegotiation: { mode: { pin: MODERN } } },
  );
  const fetch = (input: string | URL | Request, init?: RequestInit) => {
    const request = new Request(input, init);
    request.headers.set("authorization", `Bearer ${token}`);
    return h.request(request.url, request);
  };
  await client.connect(new StreamableHTTPClientTransport(new URL(CODE_URL), { fetch }));
  return client;
}

async function run(client: Client, code: string, scopes?: string[]): Promise<ToolResult> {
  return (await client.callTool({
    name: CODE_TOOL,
    arguments: scopes ? { code, scopes } : { code },
  })) as ToolResult;
}

function text(result: ToolResult): string {
  return result.content.map((item) => item.text ?? "").join("");
}

function rawRun(h: Harness, token: string, args: Record<string, unknown>) {
  return h.request("/mcp/code", {
    method: "POST",
    headers: {
      accept: "application/json, text/event-stream",
      "content-type": "application/json",
      "mcp-protocol-version": MODERN,
      "mcp-method": "tools/call",
      "mcp-name": CODE_TOOL,
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name: CODE_TOOL,
        arguments: args,
        _meta: {
          "io.modelcontextprotocol/protocolVersion": MODERN,
          "io.modelcontextprotocol/clientInfo": { name: "raw", version: "1.0.0" },
          "io.modelcontextprotocol/clientCapabilities": {},
        },
      },
    }),
  });
}

/** Every standard tool with its scope and annotations, as /mcp registers them. */
function standardTools() {
  const tools: { name: string; description: string; destructive: boolean; readOnly: boolean }[] =
    [];
  const context = {
    env: { ...env, SUGGESTIONS_ENABLED: "true", ATTACHMENTS_ENABLED: "true" },
    userId: "u",
    now: () => 0,
    termsAccepted: true,
  } as unknown as ToolContext;
  registerPortifactTools(context, (name, _scope, config) => {
    tools.push({
      name,
      description: config.description,
      destructive: config.annotations.destructiveHint === true,
      readOnly: config.annotations.readOnlyHint === true,
    });
  });
  return tools;
}

describe("the switch", () => {
  it("answers 404 at /mcp/code without it, even with a valid token", async () => {
    const h = createHarness();
    const token = await mcpToken(h, "code-off@example.test");
    const response = await rawRun(h, token, { code: "async () => 1" });
    expect(response.status).toBe(404);
  });

  it("answers 404 with the switch but no sandbox binding", async () => {
    const h = createHarness({ env: { ...ON, LOADER: undefined } as Partial<Cloudflare.Env> });
    const token = await mcpToken(h, "code-nobinding@example.test");
    expect((await rawRun(h, token, { code: "async () => 1" })).status).toBe(404);
  });

  it("leaves /mcp unchanged when on", async () => {
    const h = createHarness({ env: ON });
    const token = await mcpToken(h, "code-standard@example.test");
    const response = await h.request("/mcp", {
      method: "POST",
      headers: {
        accept: "application/json, text/event-stream",
        "content-type": "application/json",
        "mcp-protocol-version": MODERN,
        "mcp-method": "tools/list",
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/list",
        params: {
          _meta: {
            "io.modelcontextprotocol/protocolVersion": MODERN,
            "io.modelcontextprotocol/clientInfo": { name: "raw", version: "1.0.0" },
            "io.modelcontextprotocol/clientCapabilities": {},
          },
        },
      }),
    });
    const body = await response.json<{ result: { tools: { name: string }[] } }>();
    expect(body.result.tools.map((tool) => tool.name)).toContain("list_artifacts");
    expect(body.result.tools.map((tool) => tool.name)).not.toContain(CODE_TOOL);
  });

  it("asks for a token like /mcp, pointing at the same resource", async () => {
    const h = createHarness({ env: ON });
    const response = await h.request("/mcp/code", { method: "POST", body: "{}" });
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toContain(
      `resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource/mcp"`,
    );
  });
});

describe("run_code", () => {
  it("lists only describe_operations and run_code, indexing the offered operations", async () => {
    const h = createHarness({ env: ON });
    const client = await connectCode(h, await mcpToken(h, "code-list@example.test"));
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual([DESCRIBE_TOOL, CODE_TOOL].sort());
    const description = tools.find((tool) => tool.name === CODE_TOOL)?.description ?? "";
    expect(description).toContain("- list_artifacts (artifacts:read): List the artifacts");
    expect(description).toContain("- publish_document (artifacts:write): ");
    expect(description).not.toContain("- delete_artifact ");
    expect(description).not.toContain("- set_access ");
    expect(description).not.toContain("- create_share_link ");
  });

  it("describes the named operations with their types, and says which are not offered", async () => {
    const h = createHarness({ env: ON });
    const client = await connectCode(h, await mcpToken(h, "code-describe@example.test"));
    const result = (await client.callTool({
      name: DESCRIBE_TOOL,
      arguments: { names: ["list_artifacts", "delete_artifact", "nope"] },
    })) as ToolResult;
    expect(text(result)).toContain("declare const portifact:");
    expect(text(result)).toContain(
      "list_artifacts: (input: ListArtifactsInput) => Promise<ListArtifactsOutput>",
    );
    expect(text(result)).not.toContain("delete_artifact: (");
    expect(text(result)).toContain("Not available in code mode: delete_artifact, nope.");
    const none = (await client.callTool({
      name: DESCRIBE_TOOL,
      arguments: { names: ["nope"] },
    })) as ToolResult;
    expect(text(none)).toBe("Not available in code mode: nope.");
  });

  it("tells a script that a publish was refused for the uploads still open", async () => {
    const h = createHarness({ env: ON });
    const client = await connectCode(h, await mcpToken(h, "code-busy@example.test"));
    const result = await run(
      client,
      `async () => {
        const file = (n) => ({ type: "text", name: "Doc", entrypoint: "index.txt", files: [
          { path: "index.txt", sha256: String(n).repeat(64), size: 1, contentType: "text/plain" },
        ] });
        for (const n of [1, 2, 3]) {
          await portifact.prepare_upload({ ...file(n), idempotencyKey: "busy-upload-" + n });
        }
      }`,
      ["artifacts:write"],
    );
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toMatchObject({ error: { code: "quota_exceeded" } });
    expect(text(result)).toContain("open_uploads");
  });

  it("runs a script that publishes and reads, returning only its value", async () => {
    const h = createHarness({ env: ON });
    const client = await connectCode(h, await mcpToken(h, "code-run@example.test"));
    const result = await run(
      client,
      `async () => {
        const one = await portifact.publish_document({ type: "text", name: "One", content: "1" });
        await portifact.publish_document({ type: "markdown", name: "Two", content: "# 2" });
        const page = await portifact.list_artifacts({ limit: 10 });
        console.log("listed", page.items.length);
        return { first: one.versionNumber, names: page.items.map((a) => a.name).sort() };
      }`,
      ["artifacts:write"],
    );
    expect(result.isError).toBeFalsy();
    expect(text(result)).toBe(`{"first":1,"names":["One","Two"]}\n\nLogs:\nlisted 2`);
  });

  it("throws a failed call into the script with its error code", async () => {
    const h = createHarness({ env: ON });
    const client = await connectCode(h, await mcpToken(h, "code-fail@example.test"));
    const result = await run(
      client,
      `async () => {
        try { await portifact.get_artifact({ artifactId: "abcdefghij" }); }
        catch (error) { return error.message; }
      }`,
    );
    expect(text(result)).toMatch(/^"not_found: /);
    // Uncaught, the run answers with that code instead of invalid_input.
    const uncaught = await run(
      client,
      `async () => portifact.get_artifact({ artifactId: "abcdefghij" })`,
    );
    expect(uncaught.isError).toBe(true);
    expect((uncaught.structuredContent as { error: { code: string } }).error.code).toBe(
      "not_found",
    );
  });

  it("keeps a known code at the start of a script's error, and only a known one", () => {
    const code = (error: string) =>
      (scriptFailure(error).structuredContent as { error: { code: string; message: string } })
        .error;
    expect(code("Error: not_found: Not found.")).toEqual({
      code: "not_found",
      message: "The code failed: Not found.",
    });
    expect(code("insufficient_scope: get_usage needs the artifacts:read scope.").code).toBe(
      "insufficient_scope",
    );
    expect(code("Uncaught Error: limit_exceeded: a run may make at most 50 calls.").code).toBe(
      "limit_exceeded",
    );
    expect(code("Error: made_up_code: boom").code).toBe("invalid_input");
    expect(code("TypeError: x is not a function").code).toBe("invalid_input");
  });

  it("validates each call's input with the tool's own schema", async () => {
    const h = createHarness({ env: ON });
    const client = await connectCode(h, await mcpToken(h, "code-input@example.test"));
    const result = await run(
      client,
      `async () => {
        try { await portifact.get_artifact({ artifactId: 42 }); }
        catch (error) { return error.message; }
      }`,
    );
    expect(text(result)).toMatch(/^"invalid_input: get_artifact at artifactId: /);
    const whole = await run(
      client,
      `async () => {
        try { await portifact.get_artifact("abcdefghij"); }
        catch (error) { return error.message; }
      }`,
    );
    expect(text(whole)).toMatch(/^"invalid_input: get_artifact: /);
    const nothing = await run(client, "async () => { await portifact.get_usage(); }");
    expect(text(nothing)).toBe("undefined");
  });

  it("reports a script that throws or does not parse as an error", async () => {
    const h = createHarness({ env: ON });
    const client = await connectCode(h, await mcpToken(h, "code-throw@example.test"));
    const thrown = await run(client, `async () => { throw new Error("boom"); }`);
    expect(thrown.isError).toBe(true);
    expect(text(thrown)).toContain("boom");
    const broken = await run(client, "async () => { return (; }");
    expect(broken.isError).toBe(true);
  });

  it("cannot reach a tool code mode leaves out", async () => {
    const h = createHarness({ env: ON });
    const client = await connectCode(h, await mcpToken(h, "code-left-out@example.test"));
    const published = await run(
      client,
      `async () => (await portifact.publish_document({ type: "text", name: "Keep", content: "k" })).artifactId`,
      ["artifacts:write"],
    );
    const id = JSON.parse(text(published)) as string;
    const result = await run(
      client,
      `async () => {
        try { await portifact.delete_artifact({ artifactId: "${id}", confirm: "${id}" }); return "deleted"; }
        catch (error) { return "refused"; }
      }`,
      ["artifacts:delete"],
    );
    expect(text(result)).toBe(`"refused"`);
    const still = await run(
      client,
      `async () => (await portifact.get_artifact({ artifactId: "${id}" })).state`,
    );
    expect(text(still)).toBe(`"active"`);
  });

  it("stops a script after the call limit", async () => {
    const h = createHarness({ env: ON });
    const client = await connectCode(h, await mcpToken(h, "code-limit@example.test"));
    const result = await run(
      client,
      `async () => {
        let made = 0;
        try { for (;;) { await portifact.get_usage({}); made += 1; } }
        catch (error) { return { made, message: error.message }; }
      }`,
    );
    const body = JSON.parse(text(result)) as { made: number; message: string };
    expect(body.made).toBe(CODE_MODE_LIMITS.toolCalls);
    expect(body.message).toMatch(/^limit_exceeded: /);
  });

  it("clips a long answer", async () => {
    const h = createHarness({ env: ON });
    const client = await connectCode(h, await mcpToken(h, "code-clip@example.test"));
    const result = await run(client, `async () => "x".repeat(${CODE_MODE_LIMITS.resultChars * 2})`);
    expect(text(result).length).toBeLessThan(CODE_MODE_LIMITS.resultChars + 100);
    expect(text(result)).toContain("--- TRUNCATED");
  });
});

describe("the sandbox", () => {
  it("has no network and no bindings or secrets", async () => {
    const h = createHarness({ env: ON });
    const client = await connectCode(h, await mcpToken(h, "code-sandbox@example.test"));
    const result = await run(
      client,
      `async () => {
        let network;
        try { await fetch("https://example.com/"); network = "open"; } catch { network = "refused"; }
        return { network, env: typeof env, process: typeof process === "undefined" ? "none" : Object.keys(process.env ?? {}).length };
      }`,
    );
    expect(JSON.parse(text(result))).toEqual({ network: "refused", env: "undefined", process: 0 });
  });
});

describe("scopes", () => {
  it("refuses a call whose tool scope the token lacks, inside the script", async () => {
    const h = createHarness({ env: ON });
    const client = await connectCode(
      h,
      await mcpToken(h, "code-scope@example.test", "artifacts:read"),
    );
    const result = await run(
      client,
      `async () => {
        try { await portifact.publish_document({ type: "text", name: "No", content: "n" }); return "published"; }
        catch (error) { return error.message; }
      }`,
    );
    expect(text(result)).toMatch(
      /^"insufficient_scope: publish_document needs the artifacts:write scope/,
    );
    const listed = await run(
      client,
      "async () => (await portifact.list_artifacts({})).items.length",
    );
    expect(text(listed)).toBe("0");
  });

  it("challenges for the scopes a call lists before anything runs, like /mcp", async () => {
    const h = createHarness({ env: ON });
    const token = await mcpToken(h, "code-stepup@example.test", "artifacts:read");
    const response = await rawRun(h, token, {
      code: `async () => portifact.publish_document({ type: "text", name: "No", content: "n" })`,
      scopes: ["artifacts:write"],
    });
    expect(response.status).toBe(403);
    expect(response.headers.get("www-authenticate")).toBe(
      `Bearer error="insufficient_scope", resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource/mcp", scope="artifacts:read artifacts:write"`,
    );
  });

  it("computes the gate's scopes from run_code calls only", () => {
    expect(codeModeScopes(null)).toEqual(["artifacts:read"]);
    expect(codeModeScopes("{")).toEqual(["artifacts:read"]);
    expect(codeModeScopes(JSON.stringify({ method: "tools/list", params: {} }))).toEqual([
      "artifacts:read",
    ]);
    const call = (args: unknown) => ({
      method: "tools/call",
      params: { name: CODE_TOOL, arguments: args },
    });
    expect(codeModeScopes(JSON.stringify(call({ code: "x" })))).toEqual(["artifacts:read"]);
    expect(
      codeModeScopes(
        JSON.stringify([call({ code: "x", scopes: ["data:write", "annotations:read"] })]),
      ),
    ).toEqual(["artifacts:read", "data:write", "annotations:read"]);
    // An unknown scope (credentials:manage is never an MCP scope) asks for nothing extra.
    expect(
      codeModeScopes(JSON.stringify(call({ code: "x", scopes: ["credentials:manage"] }))),
    ).toEqual(["artifacts:read"]);
    expect(
      codeModeScopes(
        JSON.stringify({ method: "tools/call", params: { name: "publish_document" } }),
      ),
    ).toEqual(["artifacts:read"]);
  });
});

describe("the terms", () => {
  it("refuse a change inside a script and still let it read", async () => {
    const email = "code-terms@example.test";
    const h = createHarness({ env: ON });
    const client = await connectCode(h, await mcpToken(h, email));
    await env.DB.prepare("update users set terms_version = ? where email = ?")
      .bind("2000-01-01", email)
      .run();
    const result = await run(
      client,
      `async () => {
        const listed = (await portifact.list_artifacts({})).items.length;
        try { await portifact.publish_document({ type: "text", name: "No", content: "n" }); return "published"; }
        catch (error) { return { listed, refused: error.message.split(":")[0] }; }
      }`,
      ["artifacts:write"],
    );
    expect(JSON.parse(text(result))).toEqual({ listed: 0, refused: "terms_not_accepted" });
  });
});

describe("what code mode offers", () => {
  const tools = standardTools();
  const offered = new Set(
    codeModeTools({
      env: { ...env, SUGGESTIONS_ENABLED: "true", ATTACHMENTS_ENABLED: "true" },
      userId: "u",
      now: () => 0,
      termsAccepted: true,
    } as unknown as ToolContext).map((tool) => tool.name),
  );

  it("names only tools that exist in the left out list", () => {
    const names = new Set(tools.map((tool) => tool.name));
    for (const name of CONFIRM_FIRST_TOOLS) expect(names, name).toContain(name);
  });

  it("leaves out every destructive tool", () => {
    for (const tool of tools.filter((t) => t.destructive && !t.readOnly)) {
      expect(offered, tool.name).not.toContain(tool.name);
    }
  });

  it("leaves out every tool whose description asks for the user's go-ahead", () => {
    // A new tool that tells the agent to ask first must be destructive or listed in
    // CONFIRM_FIRST_TOOLS, or a script could run it without the user seeing the call.
    const asks = /ask the user|confirm with the user|confirmed|user's own judgment/i;
    for (const tool of tools.filter((t) => asks.test(t.description))) {
      expect(offered, tool.name).not.toContain(tool.name);
    }
  });

  it("types each offered tool with its scope", () => {
    const types = codeModeTypes(
      codeModeTools({
        env,
        userId: "u",
        now: () => 0,
        termsAccepted: true,
      } as unknown as ToolContext),
    );
    expect(types).toContain("(Scope: artifacts:read.)");
    expect(types).toContain("(Scope: artifacts:write.)");
  });
});
