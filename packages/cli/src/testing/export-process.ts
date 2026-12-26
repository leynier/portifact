// `portifact export` in a process of its own, so a test can stop it for real:
// bun export-process.ts <server origin> <tokens as JSON> <now> <folder>
import { defaultRuntime } from "../runtime.ts";
import type { FakeServer } from "./fake-server.ts";
import { createHarness } from "./harness.ts";

const [origin, tokens, now, folder] = process.argv.slice(2) as [string, string, string, string];
const server = { origin, issue: () => JSON.parse(tokens) } as unknown as FakeServer;
const h = await createHarness({ server });
const { onSignal, exit, processAlive } = defaultRuntime();
Object.assign(h.runtime, { onSignal, exit, processAlive, now: () => Number(now) });
h.signIn();
const { code } = await h.invoke("export", folder);
await h.cleanup();
process.exit(code);
