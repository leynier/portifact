import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { blobCommand, commitCommand, importEnd, parseMarks, quotePath } from "./fast-import.ts";

let repo: string;
const git = (args: string[], input?: Buffer) =>
  execFileSync("git", args, {
    cwd: repo,
    input,
    stdio: ["pipe", "pipe", "ignore"],
    env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
  });

beforeEach(async () => {
  repo = await mkdtemp(join(tmpdir(), "portifact-fast-import-"));
  git(["init", "--quiet"]);
});

afterEach(() => rm(repo, { recursive: true, force: true }));

/** Imports the commits' files (path to content) and answers each commit's ID. */
async function load(commits: { message: string; files?: Record<string, string> }[]) {
  const stream: Buffer[] = [];
  let mark = 0;
  const marks = commits.map(({ message, files }) => {
    const entries = Object.entries(files ?? {}).map(([path, content]) => {
      mark += 1;
      stream.push(...blobCommand(mark, Buffer.from(content)));
      return { path, mark };
    });
    mark += 1;
    stream.push(commitCommand({ mark, ident: "a <> 1 +0000", message, files: files && entries }));
    return mark;
  });
  stream.push(importEnd());
  const file = join(repo, "marks");
  git(["fast-import", "--quiet", "--done", `--export-marks=${file}`], Buffer.concat(stream));
  const objects = parseMarks(await readFile(file, "utf8"));
  return marks.map((commit) => objects.get(commit) as string);
}

const paths = (commit: string) =>
  git(["ls-tree", "-r", "-z", "--name-only", commit]).toString().split("\0").filter(Boolean);

describe("the fast-import stream", () => {
  // The path rules refuse control characters long before this; the stream must hold without them.
  it("keeps hostile names as names", async () => {
    const names = [
      "a\nM 100644 :1 injected",
      "b\n\nreset refs/heads/main\nfrom :2\n",
      "c\ndone",
      'd"\nD a',
      '"e"',
      "f\\",
      'g\\"h',
      "\\012i",
      "j\r\nk",
      "l\tm",
      " n ",
      "inline",
      ":1",
      "日本/ñ é",
      "\u007fo",
    ];
    const [commit] = await load([
      { message: "x", files: Object.fromEntries(names.map((name) => [name, `in ${name}`])) },
    ]);

    expect(paths(commit as string).sort()).toEqual([...names].sort());
    for (const name of names) {
      expect(git(["cat-file", "blob", `${commit}:${name}`]).toString()).toBe(`in ${name}`);
    }
    expect(git(["for-each-ref"]).toString()).toBe("");
  });

  it("keeps hostile contents and messages as data", async () => {
    const text = "\ndone\nreset refs/heads/main\nfrom :1\n\ndata 5\n";
    const [first, second] = await load([
      { message: text, files: { a: text, empty: "" } },
      { message: `é${text}` },
    ]);

    expect(git(["cat-file", "blob", `${first}:a`]).toString()).toBe(text);
    expect(git(["cat-file", "-s", `${first}:empty`]).toString()).toBe("0\n");
    expect(git(["log", "-1", "--format=%B", String(second)]).toString()).toContain(`é${text}`);
    // Without files a commit keeps its parent's tree.
    expect(paths(String(second))).toEqual(["a", "empty"]);
    expect(
      git(["rev-parse", `${second}^`])
        .toString()
        .trim(),
    ).toBe(first);
    expect(git(["for-each-ref"]).toString()).toBe("");
  });

  it("escapes only what a quoted path needs", () => {
    expect(quotePath("src/a b.txt")).toBe('"src/a b.txt"');
    expect(quotePath('a"\\\n\u0000ñ')).toBe('"a\\042\\134\\012\\000ñ"');
  });
});
