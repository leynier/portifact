// Measures what the model reads and writes in the standard MCP mode and in code mode, for the
// tool definitions and two representative tasks run against the real Worker. The assertions keep
// code mode's advantage from silently eroding; with VITE_MEASURE_CODE_MODE=1 the payloads are
// printed (one `MEASURE ` line) for counting tokens. See docs/mcp-compatibility.md, "Code mode".
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { describe, expect, it } from "vitest";
import { CODE_TOOL, DESCRIBE_TOOL } from "../src/mcp/code-mode.ts";
import { createHarness, type Harness, ORIGIN } from "./harness.ts";
import { connect, MODERN, mcpToken, type ToolResult } from "./mcp-helpers.ts";

const ON = { MCP_CODE_MODE_ENABLED: "true" } as Partial<Cloudflare.Env>;

interface Call {
  name: string;
  input: Record<string, unknown>;
  output: string;
}

/** What a model sees of a tool: its name, description and input schema. */
function definitions(
  tools: { name: string; description?: string | undefined; inputSchema: unknown }[],
) {
  return tools.map((tool) => ({
    name: tool.name,
    description: tool.description ?? "",
    input_schema: tool.inputSchema,
  }));
}

async function connectCode(h: Harness, token: string): Promise<Client> {
  const client = new Client(
    { name: "portifact-measure", version: "1.0.0" },
    { versionNegotiation: { mode: { pin: MODERN } } },
  );
  const fetch = (input: string | URL | Request, init?: RequestInit) => {
    const request = new Request(input, init);
    request.headers.set("authorization", `Bearer ${token}`);
    return h.request(request.url, request);
  };
  await client.connect(new StreamableHTTPClientTransport(new URL(`${ORIGIN}/mcp/code`), { fetch }));
  return client;
}

function recorder(client: Client, calls: Call[]) {
  return async (name: string, input: Record<string, unknown>) => {
    const result = (await client.callTool({ name, arguments: input })) as ToolResult;
    const output = result.content.map((item) => item.text ?? "").join("");
    calls.push({ name, input, output });
    if (result.isError) throw new Error(output);
    return result.structuredContent as Record<string, unknown> & { [key: string]: never };
  };
}

const size = (calls: Call[]) =>
  calls.reduce((sum, call) => sum + JSON.stringify(call.input).length + call.output.length, 0);

/** Ten documents, two of them with two open review comments each (5 comments a minute at most). */
async function seed(standard: Client) {
  const call = recorder(standard, []);
  const ids: string[] = [];
  for (let n = 1; n <= 10; n += 1) {
    const doc = await call("publish_document", {
      type: "markdown",
      name: `Design note ${n}`,
      content: `# Design note ${n}\n\n${"Some paragraph of the design. ".repeat(20)}`,
    });
    ids.push(doc.artifactId as unknown as string);
    if (n % 5 === 0) {
      await call("set_annotations", { artifactId: doc.artifactId, mode: "open" });
      const bodies = [`Section ${n}.1 needs a diagram.`, `Is the limit in ${n}.2 per day?`];
      for (const [index, body] of bodies.entries()) {
        await call("create_annotation", {
          artifactId: doc.artifactId,
          versionId: doc.versionId,
          target: { schema: 1, path: "index.md", anchor: { kind: "document" } },
          body,
          idempotencyKey: `measure-${n}-${index}`,
        });
      }
    }
  }
  return ids;
}

describe("code mode against the standard mode", () => {
  it("costs less to define and to run multi-step tasks", async () => {
    const h = createHarness({ env: ON });
    const token = await mcpToken(
      h,
      "measure@example.test",
      "artifacts:read artifacts:write artifacts:share artifacts:delete annotations:read annotations:write annotations:moderate data:read data:write offline_access",
    );
    const standard = await connect(h, token);
    const code = await connectCode(h, token);
    await seed(standard);

    const standardDefs = definitions((await standard.listTools()).tools);
    const codeDefs = definitions((await code.listTools()).tools);

    // Task A: "Which of my artifacts have open comments, and what do they say?"
    const triageStandard: Call[] = [];
    {
      const call = recorder(standard, triageStandard);
      const page = (await call("list_artifacts", { limit: 50 })) as unknown as {
        items: { id: string; activity: { openThreads: number } }[];
      };
      for (const item of page.items.filter((a) => a.activity.openThreads > 0)) {
        await call("list_annotations", { artifactId: item.id });
      }
    }
    const triageCode: Call[] = [];
    await recorder(code, triageCode)(DESCRIBE_TOOL, {
      names: ["list_artifacts", "list_annotations"],
    });
    await recorder(code, triageCode)(CODE_TOOL, {
      code: `async () => {
  const page = await portifact.list_artifacts({ limit: 50 });
  const open = page.items.filter((a) => a.activity.openThreads > 0);
  const out = [];
  for (const a of open) {
    const list = await portifact.list_annotations({ artifactId: a.id });
    out.push({ name: a.name, comments: list.threads.filter((t) => t.state === "open").map((t) => t.messages[0].body) });
  }
  return out;
}`,
      scopes: ["annotations:read"],
    });
    expect(triageCode[1]?.output).toContain("needs a diagram");

    // Task B: "Publish these three notes with the Portifact bar off and give me their links."
    const notes = ["Standup", "Retro", "Roadmap"];
    const publishStandard: Call[] = [];
    {
      const call = recorder(standard, publishStandard);
      for (const name of notes) {
        const doc = await call("publish_document", {
          type: "text",
          name,
          content: `${name} notes.`,
        });
        await call("set_portifact_bar", { artifactId: doc.artifactId, enabled: false });
      }
    }
    const publishCode: Call[] = [];
    await recorder(code, publishCode)(DESCRIBE_TOOL, {
      names: ["publish_document", "set_portifact_bar"],
    });
    await recorder(code, publishCode)(CODE_TOOL, {
      code: `async () => {
  const links = {};
  for (const name of ${JSON.stringify(notes)}) {
    const doc = await portifact.publish_document({ type: "text", name, content: name + " notes." });
    await portifact.set_portifact_bar({ artifactId: doc.artifactId, enabled: false });
    links[name] = doc.url;
  }
  return links;
}`,
      scopes: ["artifacts:write", "artifacts:share"],
    });
    expect(publishCode[1]?.output).toContain("Roadmap");

    const report = {
      definitions: { standard: standardDefs, code: codeDefs },
      tasks: {
        triage: { standard: triageStandard, code: triageCode },
        publish: { standard: publishStandard, code: publishCode },
      },
    };
    if ((import.meta as { env?: Record<string, unknown> }).env?.VITE_MEASURE_CODE_MODE) {
      // Test output only, for counting tokens by hand; never shipped source.
      console.log(`MEASURE ${JSON.stringify(report)}`);
    }

    const defBytes = (defs: unknown) => JSON.stringify(defs).length;
    expect(defBytes(codeDefs)).toBeLessThan(defBytes(standardDefs) / 4);
    expect(triageCode.length).toBe(2);
    expect(size(triageCode)).toBeLessThan(size(triageStandard));
    expect(publishStandard.length).toBe(6);
  });
});
