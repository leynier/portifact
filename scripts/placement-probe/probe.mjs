// Runs the throwaway Worker of docs/releasing.md, "Worker placement": deploys it, asks it what a
// placed request sees, and deletes it, also after a failure. Needs Node 24, curl and wrangler's
// credentials (`wrangler login`, or CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID).
//
//   node scripts/placement-probe/probe.mjs                  about 5 minutes
//   node scripts/placement-probe/probe.mjs --hold 600       keeps the WebSockets open 10 minutes
//   node scripts/placement-probe/probe.mjs --check <url>    only asks a Worker that already runs
//   node scripts/placement-probe/probe.mjs --delete         only deletes it
import { execFile } from "node:child_process";
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs, promisify } from "node:util";

const run = promisify(execFile);
const NAME = "pf-exp-placement";
const WRANGLER = "wrangler@4.176.0";
/** The region under test, and a far one: from near Dallas only the far one shows a real hop. */
const REGIONS = ["gcp:us-south1", "gcp:europe-west3"];

const { values: args } = parseArgs({
  options: {
    hold: { type: "string", default: "120" },
    check: { type: "string" },
    delete: { type: "boolean", default: false },
  },
});
const failures = [];
const report = (ok, what) => {
  console.log(`${ok ? "ok  " : "FAIL"}  ${what}`);
  if (!ok) failures.push(what);
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const dir = mkdtempSync(join(tmpdir(), "pf-placement-"));
copyFileSync(join(import.meta.dirname, "worker.js"), join(dir, "worker.js"));

const wrangler = async (rest, input) => {
  const child = run("npx", ["--yes", WRANGLER, ...rest], { cwd: dir, timeout: 120_000 });
  child.child.stdin.end(input ?? "");
  return (await child).stdout;
};

async function deploy(region) {
  const config = {
    name: NAME,
    main: "worker.js",
    compatibility_date: "2026-08-01",
    workers_dev: true,
    preview_urls: false,
    observability: { enabled: false },
    ...(region ? { placement: { region } } : {}),
    durable_objects: { bindings: [{ name: "ROOM", class_name: "Room" }] },
    migrations: [{ tag: "v1", new_sqlite_classes: ["Room"] }],
  };
  writeFileSync(join(dir, "wrangler.jsonc"), JSON.stringify(config));
  const out = await wrangler(["deploy"]);
  const url = /https:\/\/\S+\.workers\.dev/.exec(out)?.[0];
  if (!url) throw new Error("wrangler printed no workers.dev address");
  return url;
}

/** One request with curl: its status, `cf-placement`, times and speed, and its body. */
async function ask(url, family = "-4") {
  const format = "\n%{http_code} %{time_starttransfer} %{speed_download} %header{cf-placement}";
  const { stdout } = await run("curl", [family, "-s", "-m", "60", "-w", format, url], {
    maxBuffer: 256 * 1024 * 1024,
    encoding: "latin1",
  });
  const at = stdout.lastIndexOf("\n");
  const [status, first, speed, placement = ""] = stdout.slice(at + 1).split(" ");
  return {
    body: stdout.slice(0, at),
    status,
    first: Number(first),
    speed: Number(speed),
    placement,
  };
}

async function ownAddress(family) {
  try {
    const { body } = await ask("https://www.cloudflare.com/cdn-cgi/trace", family);
    return /^ip=(.+)$/m.exec(body)?.[1] ?? null;
  } catch {
    return null;
  }
}

/** A new address or setting takes a while to reach every data center. */
async function until(url, expected) {
  let last;
  for (let i = 0; i < 30; i += 1) {
    last = await ask(url).catch(() => undefined);
    if (last?.status === "200" && expected(last)) return last;
    await sleep(3000);
  }
  return last;
}

/** Keeps a WebSocket open, a message every 15 seconds; answers how many came back. */
function hold(url, seconds) {
  return new Promise((resolve) => {
    const socket = new WebSocket(url.replace(/^http/, "ws"));
    let [sent, back, timer, end] = [0, 0];
    const send = () => {
      sent += 1;
      socket.send(`m${sent}`);
    };
    const done = (kept) => {
      clearInterval(timer);
      clearTimeout(end);
      resolve({ kept, sent, back });
      socket.close();
    };
    socket.onopen = () => {
      send();
      timer = setInterval(send, 15_000);
      end = setTimeout(() => done(true), seconds * 1000);
    };
    socket.onmessage = () => (back += 1);
    socket.onclose = () => done(false);
    socket.onerror = () => done(false);
  });
}

async function check(url, seconds) {
  for (const family of ["-4", "-6"]) {
    const own = await ownAddress(family);
    if (!own) {
      console.log(`--    no IPv${family.slice(1)} here, not checked`);
      continue;
    }
    const answer = await ask(`${url}/`, family);
    const seen = JSON.parse(answer.body);
    report(
      seen.ip === own,
      `IPv${family.slice(1)}: CF-Connecting-IP is ${seen.ip === own ? "" : "NOT "}the visitor's address (entered ${seen.entered}, ran in ${seen.ran}, cf-placement ${answer.placement || "absent"})`,
    );
  }
  // A new Worker's Durable Objects answer with an error for the first seconds.
  const room = JSON.parse((await until(`${url}/room?name=${Date.now()}`, () => true)).body);
  console.log(`--    a new Durable Object started in ${room.colo}`);
  const file = await ask(`${url}/stream?mb=50`);
  report(
    file.body.length === 50 * 1024 * 1024,
    `50 MiB streamed: first byte ${file.first.toFixed(2)} s, ${(file.speed / 1e6).toFixed(1)} MB/s`,
  );
  const sockets = await Promise.all([hold(`${url}/`, seconds), hold(`${url}/room`, seconds)]);
  for (const [i, { kept, sent, back }] of sockets.entries()) {
    const where = i === 0 ? "the Worker" : "a Durable Object";
    report(kept && back === sent, `WebSocket to ${where}, ${seconds} s: ${back} of ${sent} back`);
  }
}

const placed = ({ placement }) => /^(remote|local)-/.test(placement);

try {
  const seconds = Number(args.hold);
  if (args.check) {
    await check(args.check.replace(/\/$/, ""), seconds);
  } else if (!args.delete) {
    let url;
    for (const region of REGIONS) {
      console.log(`\n${region}`);
      url = await deploy(region);
      const now = await until(`${url}/`, placed);
      report(now !== undefined && placed(now), `cf-placement: ${now?.placement || "absent"}`);
      // The second region proves the hop, so it alone holds the connections for the whole time.
      await check(url, region === REGIONS.at(-1) ? seconds : 20);
    }
    console.log("\na secret set later");
    await wrangler(["secret", "put", "PROBE_SECRET"], "not-a-secret");
    const kept = await until(`${url}/`, (a) => placed(a) && a.body.includes('"set"'));
    report(kept !== undefined && placed(kept), `cf-placement: ${kept?.placement || "absent"}`);
    console.log("\nno placement (the way back)");
    await deploy(null);
    const back = await until(`${url}/`, (a) => !placed(a));
    report(back !== undefined && !placed(back), `cf-placement: ${back?.placement || "absent"}`);
  }
} catch (error) {
  report(false, `stopped: ${error.stderr || error.message}`);
} finally {
  if (!args.check) {
    try {
      await wrangler(["delete", "--name", NAME, "--force"]);
      console.log(`\n${NAME} deleted`);
    } catch (error) {
      report(false, `${NAME} may still be there, run again with --delete: ${error.message}`);
    }
  }
  rmSync(dir, { recursive: true, force: true });
}
console.log(failures.length === 0 ? "\nall checks passed" : `\n${failures.length} failed`);
process.exitCode = failures.length === 0 ? 0 : 1;
