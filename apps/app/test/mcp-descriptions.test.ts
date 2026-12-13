// What an agent reads before calling anything: the server instructions, each tool's description
// and its input schema. They stay short enough to fit many tools in a context window, and every
// tool they name exists, so an agent never calls a tool that is not there.
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { CODE_TOOL, DESCRIBE_TOOL } from "../src/mcp/code-mode.ts";
import { registerPortifactTools, SERVER_INSTRUCTIONS, type ToolContext } from "../src/mcp/tools.ts";

interface Described {
  name: string;
  description: string;
  input: string;
}

/** Every tool /mcp can register (the switched features on), with its input schema as JSON. */
function everyTool(): Described[] {
  const tools: Described[] = [];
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
      input: JSON.stringify(
        config.inputSchema["~standard"].jsonSchema.input({ target: "draft-07" }),
      ),
    });
  });
  return tools;
}

/** Descriptions allowed past the soft limit, each for a reason it states. */
const LONG_DESCRIPTIONS = new Set<string>([]);
const SOFT_LIMIT = 1200;

/** Words that read as a tool name: a verb the tools start with, an underscore and more. */
const TOOL_LIKE =
  /\b(?:list|get|create|delete|set|add|remove|publish|prepare|commit|cancel|read|reply|resolve|reopen|edit|moderate|export|request|submit|verify|revoke|archive|restore|renew|pin|unpin|rollback|transfer|diff|search|declare|replace|query|count|describe|build|erase|mark|run)_[a-z_]*[a-z]\b/g;

describe("what agents read", () => {
  const tools = everyTool();
  const names = new Set([...tools.map((tool) => tool.name), CODE_TOOL, DESCRIBE_TOOL]);

  it("keeps each tool's description under the soft limit", () => {
    const long = tools
      .filter((tool) => !LONG_DESCRIPTIONS.has(tool.name))
      .filter((tool) => tool.description.length > SOFT_LIMIT)
      .map((tool) => `${tool.name} (${tool.description.length})`);
    expect(long).toEqual([]);
  });

  it("names only tools that exist, in the instructions, descriptions and input schemas", () => {
    const texts = [
      ["instructions", SERVER_INSTRUCTIONS],
      ...tools.flatMap((tool) => [
        [tool.name, tool.description],
        [`${tool.name} input`, tool.input],
      ]),
    ] as const;
    const unknown = texts.flatMap(([where, text]) =>
      (text.match(TOOL_LIKE) ?? [])
        .filter((mention) => !names.has(mention))
        .map((mention) => `${where} names ${mention}`),
    );
    expect(unknown).toEqual([]);
  });

  it("describes every input property", () => {
    const bare = tools.flatMap((tool) => {
      const schema = JSON.parse(tool.input) as {
        properties?: Record<string, { description?: string }>;
      };
      return Object.entries(schema.properties ?? {})
        .filter(([, value]) => !value.description)
        .map(([property]) => `${tool.name}.${property}`);
    });
    expect(bare).toEqual([]);
  });
});
