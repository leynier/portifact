// portifact pull --source --git: the private sources of every retained version as a local Git
// repository, one commit and tag per version from the oldest to the newest (plan section 6,
// "Historial como repo git"). It only composes the version list and the source downloads of the
// API. Every path is checked with the manifest rules before anything is written, so nothing lands
// inside `.git`. Each blob is downloaded once by SHA-256 and checked, then given to the one
// `git fast-import` that stores every blob and commit, which runs no hooks and no filters and
// leaves no ref. The work tree is updated by `read-tree -u -m`, which refuses to overwrite local
// changes or to write through a symbolic link, and one update-ref transaction moves the branch.
import { lstat, mkdir, mkdtemp, readdir, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import type { DownloadLink, VersionDownload, VersionSummary } from "@portifact/contracts";
import { isGitSegment } from "@portifact/domain";
import { parseArtifactId } from "./artifacts.ts";
import { type OutputOptions, openSession, signedInPrincipal, writeJson } from "./commands.ts";
import { CliError } from "./errors.ts";
import { blobCommand, commitCommand, importEnd, parseMarks } from "./fast-import.ts";
import type { Git, GitCallOptions, GitWriter } from "./git.ts";
import { messages } from "./messages.ts";
import {
  checkDownloadPaths,
  DOWNLOAD_CONCURRENCY,
  downloadVerified,
  exists,
  fetchLinks,
} from "./pull.ts";
import type { Io, Runtime } from "./runtime.ts";
import type { Session } from "./session.ts";
import { listAllVersions } from "./versions.ts";

export const HISTORY_BRANCH = "main";
const BRANCH_REF = `refs/heads/${HISTORY_BRANCH}`;
/** Repository setting that records which artifact a history belongs to. */
export const ARTIFACT_KEY = "portifact.artifact";
export const VERSION_TRAILER = "Portifact-Version";
export const SOURCE_COMMIT_TRAILER = "Source-Commit";

export interface HistoryOptions extends OutputOptions {
  out: string;
  source: boolean;
  published: boolean;
  version?: string | undefined;
}

/** Whether a version's commit carries its sources, or is empty and says why. */
type SourcesState = "attached" | "none" | "purged";

interface PendingVersion {
  summary: VersionSummary;
  sources: SourcesState;
  download?: VersionDownload | undefined;
}

interface Previous {
  head: string;
  tree: string;
  version: number;
}

interface Committed {
  version: PendingVersion;
  commit: string;
}

export async function pullHistory(
  io: Io,
  runtime: Runtime,
  id: string,
  options: HistoryOptions,
): Promise<void> {
  if (!options.source) throw new CliError("invalid_input", messages.errors.gitNeedsSource);
  if (options.published) throw new CliError("invalid_input", messages.errors.gitWithPublished);
  if (options.version !== undefined) {
    throw new CliError("invalid_input", messages.errors.gitWithVersion);
  }
  const artifactId = parseArtifactId(id);
  const out = resolve(options.out);
  if (out.split(sep).some(isGitSegment)) {
    throw new CliError("invalid_input", messages.errors.outInsideGit(out));
  }
  const git = runtime.git;
  await requireGit(git);
  const previous = (await exists(out)) ? await openHistory(git, out, artifactId) : undefined;

  const session = await openSession(io, runtime);
  const all = (await listAllVersions(session, artifactId)).sort((a, b) => a.number - b.number);
  const newest = all.at(-1)?.number ?? 0;
  if (previous && newest < previous.version) {
    throw new CliError(
      "invalid_input",
      messages.errors.historyDiverged(
        out,
        `it has version ${previous.version}, newer than ${artifactId}`,
      ),
    );
  }
  const pending = all.filter((version) => version.number > (previous?.version ?? 0));
  if (pending.length === 0) {
    report(io, options, artifactId, out, previous, []);
    return;
  }
  if (previous) await refuseExistingTags(git, out, pending);
  // Only the owner reads versions and only the owner publishes, so the publisher is this account.
  const author = authorName((await signedInPrincipal(session)).userId);

  // Every manifest is read and checked before anything is written.
  const versions: PendingVersion[] = [];
  for (const summary of pending) versions.push(await sourcesOf(session, artifactId, summary));

  let created = false;
  if (!previous) {
    await mkdir(dirname(out), { recursive: true });
    try {
      await mkdir(out);
    } catch {
      throw new CliError("invalid_input", messages.errors.outExists(out));
    }
    created = true;
  }
  let committed: Committed[];
  try {
    if (created) await initHistory(git, out, artifactId);
    const emptyTree = await objectId(git, ["hash-object", "-w", "-t", "tree", "--stdin"], out, {
      input: Buffer.alloc(0),
    });
    committed = await importVersions(io, session, git, out, artifactId, versions, {
      parent: previous?.head,
      author,
      emptyTree,
    });
    await publishCommits(git, out, previous?.head ?? emptyTree, previous?.head, committed);
  } catch (error) {
    // The folder is new and only this command wrote to it, so nothing else is lost.
    if (created) {
      await rm(out, { recursive: true, force: true });
      io.stderr(`${messages.errors.pullCleanedUp(out)}\n`);
    }
    throw error;
  }
  report(io, options, artifactId, out, previous, committed);
}

function report(
  io: Io,
  options: OutputOptions,
  artifactId: string,
  out: string,
  previous: Previous | undefined,
  committed: Committed[],
): void {
  const head = committed.at(-1)?.commit ?? previous?.head ?? null;
  if (options.json) {
    writeJson(io, {
      artifactId,
      out,
      branch: HISTORY_BRANCH,
      head,
      versions: committed.map(({ version, commit }) => ({
        number: version.summary.number,
        versionId: version.summary.id,
        commit,
        tag: `v${version.summary.number}`,
        sources: version.sources,
        sourceCommit: version.summary.sourceOrigin?.commit ?? null,
        files: version.download?.files.length ?? 0,
      })),
    });
    return;
  }
  const first = committed[0];
  const last = committed.at(-1);
  if (!first || !last) {
    io.stdout(
      `${previous ? messages.historyUpToDate(out, previous.version, artifactId) : messages.historyNothing(artifactId)}\n`,
    );
    return;
  }
  const lines = [
    messages.historyAdded(
      committed.length,
      first.version.summary.number,
      last.version.summary.number,
      artifactId,
      out,
    ),
  ];
  for (const reason of ["none", "purged"] as const) {
    const numbers = committed
      .filter(({ version }) => version.sources === reason)
      .map(({ version }) => version.summary.number);
    if (numbers.length > 0) lines.push(messages.historyEmptyCommits(numbers, reason));
  }
  io.stdout(`${lines.join("\n")}\n`);
}

async function requireGit(git: Git): Promise<void> {
  let code: number;
  try {
    code = (await git(["--version"], tmpdir())).code;
  } catch {
    code = -1;
  }
  if (code !== 0) throw new CliError("git_failed", messages.errors.gitMissing);
}

/**
 * The state of a history an earlier pull made: a repository at `out` (not a link, not a linked
 * work tree) marked with this artifact, on its branch, whose last commit and tag were made by
 * Portifact, and without uncommitted changes. Anything else is refused before any download.
 */
async function openHistory(git: Git, out: string, artifactId: string): Promise<Previous> {
  const notOurs = () => new CliError("invalid_input", messages.errors.historyNotOurs(out));
  const diverged = (reason: string) =>
    new CliError("invalid_input", messages.errors.historyDiverged(out, reason));
  const folder = await lstat(out);
  const dotGit = await lstat(join(out, ".git")).catch(() => undefined);
  if (!folder.isDirectory() || !dotGit?.isDirectory()) throw notOurs();
  const top = await text(git, ["rev-parse", "--show-toplevel"], out);
  if (top === undefined || resolve(top) !== (await realpath(out))) throw notOurs();
  const marker = await text(git, ["config", "--local", "--get", ARTIFACT_KEY], out);
  if (marker === undefined) throw notOurs();
  if (marker !== artifactId) {
    throw new CliError("invalid_input", messages.errors.historyOtherArtifact(out, marker));
  }
  if ((await text(git, ["symbolic-ref", "--quiet", "HEAD"], out)) !== BRANCH_REF) {
    throw diverged(`${HISTORY_BRANCH} is not the checked-out branch`);
  }
  const head = await text(git, ["rev-parse", "--verify", "--quiet", `${BRANCH_REF}^{commit}`], out);
  if (head === undefined) throw diverged(`${HISTORY_BRANCH} has no commits`);
  const body = await git(["cat-file", "commit", head], out);
  const version = body.code === 0 ? trailerVersion(body.stdout.toString("utf8")) : undefined;
  if (version === undefined) throw diverged("its last commit was not made by Portifact");
  const tagged = await text(
    git,
    ["rev-parse", "--verify", "--quiet", `refs/tags/v${version}^{commit}`],
    out,
  );
  if (tagged !== head) throw diverged(`tag v${version} does not point to its last commit`);
  const status = await git(["status", "--porcelain", "-z", "--untracked-files=no"], out);
  if (status.code !== 0) throw gitFailed("status", out);
  if (status.stdout.length > 0)
    throw new CliError("invalid_input", messages.errors.historyDirty(out));
  const tree = await text(git, ["rev-parse", "--verify", "--quiet", `${head}^{tree}`], out);
  if (tree === undefined) throw gitFailed("rev-parse", out);
  return { head, tree, version };
}

/** The `Portifact-Version` trailer of a raw commit object, from its last paragraph. */
export function trailerVersion(commit: string): number | undefined {
  const blank = commit.indexOf("\n\n");
  if (blank === -1) return undefined;
  const paragraphs = commit
    .slice(blank + 2)
    .trimEnd()
    .split(/\n\s*\n/);
  const trailers = paragraphs.at(-1) ?? "";
  const pattern = new RegExp(`^${VERSION_TRAILER}: ([1-9]\\d{0,8})$`, "gm");
  const values = [...trailers.matchAll(pattern)].map((match) => Number(match[1]));
  return values.length === 1 ? values[0] : undefined;
}

async function refuseExistingTags(git: Git, out: string, pending: VersionSummary[]) {
  for (const { number } of pending) {
    if (await text(git, ["rev-parse", "--verify", "--quiet", `refs/tags/v${number}`], out)) {
      throw new CliError(
        "invalid_input",
        messages.errors.historyDiverged(out, `tag v${number} already exists`),
      );
    }
  }
}

async function sourcesOf(
  session: Session,
  artifactId: string,
  summary: VersionSummary,
): Promise<PendingVersion> {
  if (summary.sourceFiles === 0) return { summary, sources: "none" };
  let download: VersionDownload;
  try {
    download = await fetchLinks(session, artifactId, summary.id, "source");
  } catch (error) {
    // Listed a moment ago and gone now: the version left its retention, sources and all.
    if (error instanceof CliError && error.code === "not_found") {
      return { summary, sources: "purged" };
    }
    throw error;
  }
  checkDownloadPaths(download);
  return { summary, download, sources: download.files.length > 0 ? "attached" : "none" };
}

async function initHistory(git: Git, out: string, artifactId: string): Promise<void> {
  await must(git, ["init", "--quiet"], out);
  await must(git, ["symbolic-ref", "HEAD", BRANCH_REF], out);
  await must(git, ["config", "--local", ARTIFACT_KEY, artifactId], out);
}

interface ImportBase {
  /** The commit the first new one follows; undefined in a new history. */
  parent: string | undefined;
  author: string;
  emptyTree: string;
}

/**
 * Stores every blob and commit with one `git fast-import`. Its branch is never written, so the
 * repository's refs change only in `publishCommits`, whatever happens here.
 */
async function importVersions(
  io: Io,
  session: Session,
  git: Git,
  out: string,
  artifactId: string,
  versions: PendingVersion[],
  base: ImportBase,
): Promise<Committed[]> {
  const scratch = await mkdtemp(join(tmpdir(), "portifact-history-"));
  try {
    const [, ident, encoding] = await Promise.all([
      requireAcceptedPaths(git, out, join(scratch, "index"), versions, base.emptyTree),
      authorIdent(git, out, base.author),
      commitEncoding(git, out),
    ]);
    const marksFile = join(scratch, "marks");
    const reports = new Set(await crashReports(out));
    let firstCommit = 0;
    try {
      // --done: a stream cut short is an error, never a shorter history. --depth=0: consecutive
      // blobs are unrelated files, so looking for differences between them only costs memory.
      const args = ["fast-import", "--quiet", "--done", "--date-format=raw", "--depth=0"];
      await must(git, [...args, `--export-marks=${marksFile}`], out, {
        input: async (write) => {
          try {
            const blobs = await writeBlobs(io, session, artifactId, versions, write);
            firstCommit = blobs.size + 1;
            for (const [index, version] of versions.entries()) {
              const seconds = Math.floor(Date.parse(version.summary.committedAt) / 1000);
              await write(
                commitCommand({
                  mark: firstCommit + index,
                  ident: `${ident} ${seconds} +0000`,
                  encoding,
                  message: commitMessage(version),
                  parent: index === 0 ? base.parent : undefined,
                  files:
                    version.sources === "attached"
                      ? version.download?.files.map(({ path, sha256 }) => ({
                          path,
                          mark: blobs.get(sha256) as number,
                        }))
                      : undefined,
                }),
              );
            }
          } finally {
            // After a failed download too: git ends normally and only keeps blobs nothing uses.
            await write(importEnd());
          }
        },
      });
    } catch (error) {
      // A git that failed leaves a report of its last commands in `.git`.
      for (const report of await crashReports(out)) {
        if (!reports.has(report)) await rm(join(out, ".git", report), { force: true });
      }
      throw error;
    }
    const marks = parseMarks(await readFile(marksFile, "utf8"));
    return versions.map((version, index) => {
      const commit = marks.get(firstCommit + index);
      if (commit === undefined) throw gitFailed("fast-import", out);
      return { version, commit };
    });
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

async function crashReports(out: string): Promise<string[]> {
  const names = await readdir(join(out, ".git"));
  return names.filter((name) => name.startsWith("fast_import_crash_"));
}

/**
 * Downloads every distinct blob once, checks it and writes it to the import as soon as it is
 * here, so only the downloads in flight are in memory; resolves SHA-256 to the blob's mark.
 */
async function writeBlobs(
  io: Io,
  session: Session,
  artifactId: string,
  versions: PendingVersion[],
  write: GitWriter,
): Promise<Map<string, number>> {
  const jobs = new Map<string, { versionId: string; link: DownloadLink }>();
  for (const { download } of versions) {
    if (!download) continue;
    for (const link of download.files) {
      if (!jobs.has(link.sha256)) jobs.set(link.sha256, { versionId: download.versionId, link });
    }
  }
  const queue = [...jobs.values()];
  const marks = new Map<string, number>();
  let next = 0;
  let done = 0;
  let failure: { error: unknown } | undefined;
  const worker = async () => {
    while (!failure && next < queue.length) {
      const job = queue[next] as { versionId: string; link: DownloadLink };
      next += 1;
      try {
        const bytes = await downloadVerified(
          session,
          job.link.path,
          () => job.link,
          async () => {
            const fresh = await fetchLinks(
              session,
              artifactId,
              job.versionId,
              "source",
              job.link.path,
            );
            const link = fresh.files[0];
            if (link && link.sha256 === job.link.sha256) job.link = link;
          },
        );
        const mark = marks.size + 1;
        marks.set(job.link.sha256, mark);
        // The pieces are queued in one go, so another download's blob cannot land between them.
        await Promise.all(blobCommand(mark, bytes).map(write));
        done += 1;
        io.stderr(`${messages.downloaded(done, queue.length)}\n`);
      } catch (error) {
        failure ??= { error };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(DOWNLOAD_CONCURRENCY, queue.length) }, worker));
  if (failure) throw failure.error;
  return marks;
}

/**
 * Refuses the history when git would not take one of its paths. fast-import does not check them,
 * so they go through a separate index, which does (with the repository's settings) and skips the
 * ones it considers unsafe instead of failing. Each path gets a folder of its own there: a file
 * of one version may be a folder in another.
 */
async function requireAcceptedPaths(
  git: Git,
  out: string,
  index: string,
  versions: PendingVersion[],
  object: string,
): Promise<void> {
  const paths = new Set(versions.flatMap(({ download }) => download?.files ?? []).map(pathOf));
  if (paths.size === 0) return;
  const folder = (position: number) => `${String(position).padStart(7, "0")}/`;
  const entries = [...paths].map((path, i) => `100644 ${object}\t${folder(i)}${path}\0`).join("");
  const env = { GIT_INDEX_FILE: index };
  await must(git, ["update-index", "--add", "-z", "--index-info"], out, {
    input: Buffer.from(entries, "utf8"),
    env,
  });
  const listed = await git(["ls-files", "-z"], out, { env });
  const accepted = listed.stdout.toString("utf8").split("\0").filter(Boolean);
  if (listed.code === 0 && accepted.length === paths.size) return;
  const known = new Set(accepted);
  const refused = [...paths].find((path, i) => !known.has(`${folder(i)}${path}`)) ?? "";
  throw new CliError("server_error", messages.errors.unsafePath(refused, "refused by git"));
}

const pathOf = (file: DownloadLink) => file.path;

/** `name <>` as git writes it in a commit: git drops some characters around names. */
async function authorIdent(git: Git, out: string, author: string): Promise<string> {
  const env = { GIT_AUTHOR_NAME: author, GIT_AUTHOR_EMAIL: "", GIT_AUTHOR_DATE: "@0 +0000" };
  const ident = await must(git, ["var", "GIT_AUTHOR_IDENT"], out, { env });
  const name = /^([^<>\n]* <>) 0 \+0000$/.exec(ident)?.[1];
  if (name === undefined) throw gitFailed("var", out);
  return name;
}

/** The encoding git would name in a commit: `i18n.commitEncoding`, unless it is UTF-8. */
async function commitEncoding(git: Git, out: string): Promise<string | undefined> {
  const encoding = await text(git, ["config", "--get", "i18n.commitEncoding"], out);
  if (encoding === undefined || /^utf-?8$/i.test(encoding)) return undefined;
  if (/[\r\n]/.test(encoding)) throw gitFailed("config", out);
  return encoding;
}

export function commitMessage(version: PendingVersion): string {
  const { number, sourceOrigin } = version.summary;
  const lines = [`Version ${number}`, ""];
  if (version.sources === "attached") {
    lines.push(`The private sources of version ${number}.`);
    if (sourceOrigin?.dirty) {
      lines.push("They included changes that were not committed when they were published.");
    }
  } else if (version.sources === "none") {
    lines.push(`Version ${number} has no private sources, so this commit is empty.`);
  } else {
    lines.push(
      `The private sources of version ${number} are no longer retained, so this commit is empty.`,
    );
  }
  lines.push("", `${VERSION_TRAILER}: ${number}`);
  if (sourceOrigin?.commit) lines.push(`${SOURCE_COMMIT_TRAILER}: ${sourceOrigin.commit}`);
  return `${lines.join("\n")}\n`;
}

/**
 * Updates the work tree and the index from the last commit to the new one, then moves the branch
 * and creates the tags in one transaction. read-tree refuses before writing anything when a file
 * or link is in the way; if the transaction fails, the work tree goes back.
 */
async function publishCommits(
  git: Git,
  out: string,
  from: string,
  previousHead: string | undefined,
  committed: Committed[],
): Promise<void> {
  const head = (committed.at(-1) as Committed).commit;
  const checkout = await git(["read-tree", "-u", "-m", from, head], out);
  if (checkout.code !== 0) throw new CliError("git_failed", messages.errors.historyBlocked(out));
  const lines = [
    previousHead ? `update ${BRANCH_REF} ${head} ${previousHead}` : `create ${BRANCH_REF} ${head}`,
    ...committed.map(
      ({ version, commit }) => `create refs/tags/v${version.summary.number} ${commit}`,
    ),
  ];
  const refs = await git(["update-ref", "--stdin"], out, {
    input: Buffer.from(`${lines.join("\n")}\n`, "utf8"),
  });
  if (refs.code !== 0) {
    await git(["read-tree", "-u", "-m", head, from], out);
    throw gitFailed("update-ref", out);
  }
}

/** A Git author name from the account ID; git drops `<`, `>` and line breaks from names. */
function authorName(userId: string): string {
  const name = userId.replace(/[\p{Cc}<>]/gu, "").trim();
  return name.length > 0 ? name : "Portifact";
}

function gitFailed(step: string, out: string): CliError {
  return new CliError("git_failed", messages.errors.gitFailed(step, out));
}

/** Trimmed output of a git command that must succeed. */
async function must(
  git: Git,
  args: string[],
  out: string,
  options?: GitCallOptions,
): Promise<string> {
  const result = await git(args, out, options);
  if (result.code !== 0) throw gitFailed(args[0] ?? "", out);
  return result.stdout.toString("utf8").trim();
}

/** The object ID a git command that must succeed prints. */
async function objectId(
  git: Git,
  args: string[],
  out: string,
  options?: GitCallOptions,
): Promise<string> {
  const value = await must(git, args, out, options);
  if (!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(value)) throw gitFailed(args[0] ?? "", out);
  return value;
}

/** Trimmed output of a git command that may fail; undefined when it fails or prints nothing. */
async function text(git: Git, args: string[], out: string): Promise<string | undefined> {
  const result = await git(args, out);
  const value = result.stdout.toString("utf8").trim();
  return result.code === 0 && value.length > 0 ? value : undefined;
}
