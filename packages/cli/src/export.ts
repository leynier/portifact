// portifact export: everything a space holds, into a folder (decision 0022, second delivery).
// Every artifact and every retained version through the version download route (published files
// and, when there are any, the private sources), each artifact's access log, its records
// (`records.json`: settings, access rules, share link settings, the approval review, analytics,
// comment threads and their action history), the space's records (`space.json`) and the space's
// audit log when the caller may read them, and `manifest.json`, written last, describing what is
// there. It only uses read routes other commands use: the server never builds an archive. What
// only the dashboard's session may read (members, invitations, email domains, service tokens,
// branding and the like) is marked `dashboard_only` in `space.json`.
//
// The folder is handled by `SafeFolder`: nothing is written through a link, every file goes
// through a temporary file of its own and counts only once read back from its place with the
// right size and SHA-256. A lock file keeps two exports out of one folder, and the folder's marker
// names the owner, so another space's export is never mixed in. A second run keeps what is
// complete and verified and fetches the rest. Something the caller may not read, or that went
// away while the export ran, is recorded as skipped; something the server asked to retry later
// (a rate limit) makes the export exit 1 with everything else written, so running it again
// completes it.
//
// Artifacts, versions and the parts of a record go side by side, within limits the whole run
// shares: API reads (`ReadLane`), file downloads (`TransferBudget`) and versions in progress. What
// is written does not depend on the order things finish in.
import { createHash } from "node:crypto";
import { readdir, rm } from "node:fs/promises";
import { resolve, sep } from "node:path";
import {
  AccessLogView,
  AccessPolicyView,
  ANNOTATION_HISTORY_PAGE,
  AnnotationExport,
  AnnotationHistoryPage,
  ApprovalReviewView,
  ArtifactList,
  type ArtifactListItem,
  ArtifactRecords,
  ArtifactStatsView,
  ArtifactSummary,
  AttachmentLink,
  AUDIT_EXPORT_CURSOR_HEADER,
  CHANGE_LIST_LIMITS,
  ChangeItemList,
  type DownloadKind,
  type DownloadLink,
  EXPORT_MANIFEST_FILE,
  EXPORT_MANIFEST_FORMAT,
  type ExportedAttachment,
  type ExportedFile,
  type ExportedLog,
  type ExportedRecordFile,
  type ExportedVersion,
  ExportManifest,
  type ExportSkipReason,
  GraceForecastView,
  ShareLinkList,
  type SkippedRecord,
  SpaceRecords,
  VersionList,
  type VersionSummary,
  WebhookList,
  WorkspaceGroupList,
  WorkspaceList,
} from "@portifact/contracts";
import {
  collectArtifactRecords,
  collectSpaceRecords,
  exportPathSegments,
  exportVersionFolder,
  isGitSegment,
  isSkipped,
  type RecordPart,
  recordsRetryLater,
} from "@portifact/domain";
import { type ZodType, z } from "zod";
import { callApi, downloadApi, withRetries } from "./api.ts";
import { type OutputOptions, openSession, writeJson } from "./commands.ts";
import { CliError, EXIT } from "./errors.ts";
import { Intended, missingFromExport, type Planned } from "./export-check.ts";
import { EXPORT_LOCK, takeExportLock } from "./export-lock.ts";
import { atOnce, Gate, Stopped } from "./gate.ts";
import { messages } from "./messages.ts";
import { checkDownloadPaths, fetchLinks } from "./pull.ts";
import { Ramp, type Sending } from "./ramp.ts";
import { READS_AT_ONCE, ReadLane } from "./reads.ts";
import type { Io, Runtime } from "./runtime.ts";
import { SafeFolder, TEMP_FOLDER } from "./safe-folder.ts";
import type { Session } from "./session.ts";
import { type Place, runTransfers, TransferBudget } from "./transfers.ts";
import { URL_EXPIRY_MARGIN_MS } from "./upload.ts";
import { chosenWorkspace, workspaceQuery } from "./workspaces.ts";

/** The file that marks a folder as an export of one owner. */
export const EXPORT_MARKER = ".portifact-export";
/** The records an unfinished export already wrote and verified (see `readJournal`). */
export const RECORDS_JOURNAL = ".portifact-export-records.json";
const PAGE = 100;

/**
 * Artifacts in progress at once. Each holds its records in memory until they are written, so this
 * bounds memory whatever the space holds; their reads are enough to keep the read lane busy.
 */
const ARTIFACTS_AT_ONCE = 8;

/**
 * Versions in progress at once, and what they may hold together, unless there is only one. Their
 * storage links last 5 minutes from when they are asked for: 4 MiB takes about 90 seconds at
 * 400 kbps, so links do not expire while other versions download. A file counts for at least the
 * time of its round trip.
 */
const VERSIONS_AT_ONCE = { count: 8, bytes: 4 * 1024 * 1024, perFile: 16 * 1024 } as const;

const versionWeight = (version: VersionSummary) =>
  version.publishedBytes +
  version.sourceBytes +
  (version.publishedFiles + version.sourceFiles) * VERSIONS_AT_ONCE.perFile;

/** What everything in progress shares. */
class Shared {
  readonly transfers: TransferBudget;
  readonly versions: Gate = new Gate((weight) => {
    const { count, weight: held } = this.versions;
    return (
      count === 0 || (count < VERSIONS_AT_ONCE.count && held + weight <= VERSIONS_AT_ONCE.bytes)
    );
  });
  /** Set once a plan without access logs says so: it has none for any artifact. */
  accessLogs: "allowed" | ExportSkipReason = "allowed";
  /** Versions exported so far, for the progress lines. */
  done = 0;
  resumeTold = false;
  /** What the last check holds the folder to. */
  readonly intended = new Intended();

  constructor(
    readonly ramp: Ramp,
    private readonly reads: ReadLane,
  ) {
    this.transfers = new TransferBudget(ramp);
  }

  /** How many go side by side, where one went after another before there were extras. */
  atOnce(count: number): number {
    return this.ramp.off ? 1 : count;
  }

  /** After a failure: nothing else starts, and what waits for a turn ends with `Stopped`. */
  readonly stop = () => {
    this.reads.stop();
    this.transfers.stop();
    this.versions.stop();
  };
}

export interface ExportOptions extends OutputOptions {
  workspace?: string | undefined;
  dryRun: boolean;
  /** For tests: whether to apply Windows' file name rules (defaults to the platform's). */
  windows?: boolean | undefined;
}

/** How many missing things are named one by one in the terminal. */
const MISSING_SHOWN = 20;

/** Refusals that mean "not there to export" (or "not now") rather than a failure. */
function skipReason(error: unknown): ExportSkipReason | null {
  if (!(error instanceof CliError)) return null;
  if (
    error.code === "forbidden" ||
    error.code === "plan_required" ||
    error.code === "not_found" ||
    error.code === "rate_limited"
  ) {
    return error.code;
  }
  return null;
}

/** Answers the exit code: 0 when complete, 1 when a part must be fetched again later. */
export async function exportSpace(
  io: Io,
  outside: Runtime,
  folder: string,
  options: ExportOptions,
): Promise<number> {
  const out = resolve(folder);
  if (out.split(sep).some(isGitSegment)) {
    throw new CliError("invalid_input", messages.errors.outInsideGit(out));
  }
  const ramp = new Ramp(outside);
  const { runtime } = ramp;
  const reads = new ReadLane(runtime);
  const opened = await openSession(io, runtime);
  const session: Session = ramp.off ? opened : { ...opened, reads };
  const workspace =
    options.workspace === undefined ? undefined : await chosenWorkspace(session, options.workspace);
  const space = workspace ?? "personal";
  const forecast = await callApi(session, {
    method: "GET",
    path: `/grace-forecast${workspaceQuery(workspace)}`,
    schema: GraceForecastView,
  });
  const shared = new Shared(ramp, reads);
  const planned = await planExport(session, workspace, shared);
  const live = planned.filter((item) => item.skipped === undefined);
  const versions = live.reduce((sum, item) => sum + item.versions.length, 0);
  const sum = (pick: (version: VersionSummary) => number) =>
    live.reduce((total, item) => total + item.versions.reduce((v, x) => v + pick(x), 0), 0);
  const bytes = sum((v) => v.publishedBytes + v.sourceBytes);
  const files = sum((v) => v.publishedFiles + v.sourceFiles);

  if (options.dryRun) {
    const grace = forecast.grace ? forecast : null;
    if (options.json) {
      writeJson(io, {
        dryRun: true,
        space,
        out,
        artifacts: live.length,
        versions,
        files,
        bytes,
        grace,
      });
      return EXIT.ok;
    }
    io.stdout(`${messages.exportSpace.dryRun(space, live.length, versions, files, bytes, out)}\n`);
    for (const kind of grace?.kinds ?? []) {
      io.stdout(`${messages.exportSpace.goes(kind.kind, kind.count, kind.from)}\n`);
    }
    return EXIT.ok;
  }

  const target = await SafeFolder.open(out);
  // The lock first: nothing in the folder is read or written before this run holds it.
  const lock = await takeExportLock(target.root, out, runtime.processAlive);
  // Ctrl-C or `kill`: the lock goes, so running the command again resumes (130 and 143, the
  // shell's codes for a process stopped by SIGINT and SIGTERM).
  const stopListening = runtime.onSignal((signal) => {
    lock.releaseNow();
    io.stderr(`${messages.exportSpace.stopped(out)}\n`);
    runtime.exit(signal === "SIGINT" ? 130 : 143);
  });
  try {
    await claimFolder(target, forecast.ownerId, out);
    return await writeExport(io, session, target, out, planned, shared, {
      workspace,
      space,
      ownerId: forecast.ownerId,
      windows: options.windows ?? process.platform === "win32",
      json: options.json === true,
    });
  } catch (error) {
    throw ramp.explained(error);
  } finally {
    stopListening();
    await lock.release();
  }
}

/**
 * Claims the folder for this run, which holds its lock: refused when it holds anything but an
 * earlier export of this same owner (its marker names the owner's ID). An earlier run's manifest
 * is removed, so a run that stops before its end leaves no manifest that seems to describe it:
 * a folder without `manifest.json` holds an unfinished export.
 */
async function claimFolder(folder: SafeFolder, ownerId: string, out: string): Promise<void> {
  const marker = await folder.readText([EXPORT_MARKER]);
  const entries = (await readdir(folder.root)).filter(
    (name) => name !== TEMP_FOLDER && name !== EXPORT_LOCK,
  );
  if (marker === null ? entries.length > 0 : markerOwner(marker) !== ownerId) {
    throw new CliError("invalid_input", messages.exportSpace.notAnExport(out));
  }
  await folder.clearTemporary();
  // A run that ended complete closes its export: the next run reads every record again. Without
  // a manifest (stopped) or with one that is not complete (exit 8), the next run resumes it.
  if (await finishedExport(folder)) await folder.remove([RECORDS_JOURNAL]);
  await folder.remove([EXPORT_MANIFEST_FILE]);
  if (marker === null) {
    await folder.writeText([EXPORT_MARKER], `${JSON.stringify({ ownerId })}\n`);
  }
}

/** Whether the folder's manifest is a readable one of a complete run. */
async function finishedExport(folder: SafeFolder): Promise<boolean> {
  const text = await folder.readText([EXPORT_MANIFEST_FILE]);
  if (text === null) return false;
  try {
    const manifest = ExportManifest.safeParse(JSON.parse(text));
    // A manifest this version cannot read was written by another one: start afresh.
    return manifest.success ? manifest.data.complete : true;
  } catch {
    return true;
  }
}

/**
 * The records an unfinished export already wrote, with the size and SHA-256 of each file, so a
 * resumed run keeps them instead of reading them again. A file counts only when its bytes at
 * their place still match; anything unreadable here is ignored.
 */
const RecordsJournal = z.object({
  records: z.record(z.string(), z.object({ size: z.number().int(), sha256: z.string() })),
});
type RecordsJournal = z.infer<typeof RecordsJournal>;

class Journal {
  #writing: Promise<void> = Promise.resolve();
  #next: Promise<void> | undefined;

  private constructor(
    private readonly folder: SafeFolder,
    private readonly records: RecordsJournal["records"],
  ) {}

  static async open(folder: SafeFolder): Promise<Journal> {
    const text = await folder.readText([RECORDS_JOURNAL]);
    if (text === null) return new Journal(folder, {});
    try {
      const parsed = RecordsJournal.safeParse(JSON.parse(text));
      return new Journal(folder, parsed.success ? parsed.data.records : {});
    } catch {
      return new Journal(folder, {});
    }
  }

  get(artifactId: string) {
    return this.records[artifactId];
  }

  forget(artifactId: string): void {
    delete this.records[artifactId];
  }

  /**
   * Adds a file already verified at its place, and resolves once the journal on disk lists it.
   * One write at a time, each with every entry so far: a slower one never replaces a newer one.
   */
  add(artifactId: string, entry: RecordsJournal["records"][string]): Promise<void> {
    this.records[artifactId] = entry;
    this.#next ??= this.#writing.then(() => {
      this.#next = undefined;
      return this.folder.writeText(
        [RECORDS_JOURNAL],
        `${JSON.stringify({ records: this.records })}\n`,
      );
    });
    this.#writing = this.#next;
    return this.#next;
  }
}

function markerOwner(text: string): string | null {
  try {
    const value = JSON.parse(text) as { ownerId?: unknown };
    return typeof value.ownerId === "string" ? value.ownerId : null;
  } catch {
    return null;
  }
}

/** Writes a JSON file and notes what it must hold. */
async function writeJsonFile(
  folder: SafeFolder,
  intended: Intended,
  file: string,
  value: unknown,
): Promise<{ size: number; sha256: string }> {
  const text = `${JSON.stringify(value, null, 2)}\n`;
  const written = {
    size: Buffer.byteLength(text),
    sha256: createHash("sha256").update(text).digest("hex"),
  };
  await folder.writeText(file.split("/"), text);
  intended.texts.set(file, written);
  return written;
}

/** Writes a log part by part into its place, and notes what it must hold; its lines, counted. */
async function writeLog(
  folder: SafeFolder,
  intended: Intended,
  file: string,
  fill: (append: (text: string) => Promise<void>) => Promise<void>,
): Promise<ExportedLog> {
  const temporary = await folder.temporary();
  const hash = createHash("sha256");
  let size = 0;
  let lines = 0;
  try {
    await fill(async (text) => {
      await temporary.handle.write(text);
      hash.update(text);
      size += Buffer.byteLength(text);
      lines += text.split("\n").filter((line) => line !== "").length;
    });
  } catch (error) {
    await temporary.handle.close();
    await rm(temporary.path, { force: true });
    const skipped = skipReason(error);
    if (skipped) return { skipped };
    throw error;
  }
  await temporary.handle.close();
  await folder.place(temporary.path, file.split("/"));
  intended.texts.set(file, { size, sha256: hash.digest("hex") });
  return { file, lines };
}

interface WriteContext {
  workspace: string | undefined;
  space: string;
  ownerId: string;
  windows: boolean;
  json: boolean;
}

async function writeExport(
  io: Io,
  session: Session,
  folder: SafeFolder,
  out: string,
  planned: Planned[],
  shared: Shared,
  context: WriteContext,
): Promise<number> {
  const manifest: ExportManifest = {
    format: EXPORT_MANIFEST_FORMAT,
    space: context.space,
    ownerId: context.ownerId,
    exportedAt: new Date(session.runtime.now()).toISOString(),
    artifacts: [],
    audit: { skipped: "not_found" },
    spaceRecords: { skipped: "not_found" },
    totals: { artifacts: 0, versions: 0, files: 0, bytes: 0 },
    complete: false,
  };
  const journal = await Journal.open(folder);
  const total = planned.reduce((sum, item) => sum + item.versions.length, 0);
  shared.ramp.expected = planned
    .flatMap((item) => item.versions)
    .reduce((sum, version) => sum + version.publishedFiles + version.sourceFiles, 0);
  const exported = await atOnce(
    planned,
    shared.atOnce(ARTIFACTS_AT_ONCE),
    (item) => exportArtifact(io, session, folder, out, item, total, journal, shared, context),
    shared.stop,
  );
  manifest.artifacts = exported.map((artifact) => artifact.entry);
  const refusals = new Map(exported.map(({ entry, refusal }) => [entry.id, refusal]));
  let recordsLater = exported.some((artifact) => artifact.retryLater);
  const space = await exportSpaceRecords(
    session,
    folder,
    context.workspace,
    context.ownerId,
    shared.intended,
  );
  recordsLater ||= space.retryLater;
  manifest.spaceRecords = space.file;
  manifest.audit = await exportAudit(session, folder, context.workspace, shared.intended);
  const all = manifest.artifacts.flatMap((a) => a.versions.flatMap((v) => v.files));
  manifest.totals = {
    artifacts: manifest.artifacts.length,
    versions: manifest.artifacts.reduce((sum, a) => sum + a.versions.length, 0),
    files: all.length,
    bytes: all.reduce((sum, file) => sum + file.size, 0),
  };
  const skippedArtifacts = manifest.artifacts.filter((a) => a.skipped !== undefined);
  const logs = [...manifest.artifacts.map((a) => a.accessLog), manifest.audit];
  const retryLater =
    recordsLater ||
    [...manifest.artifacts.map((a) => a.records), manifest.spaceRecords].some(
      (file) => "skipped" in file && file.skipped === "rate_limited",
    ) ||
    skippedArtifacts.some((a) => a.skipped === "rate_limited") ||
    logs.some((log) => "skipped" in log && log.skipped === "rate_limited");
  const missing = await missingFromExport(folder, planned, manifest, shared.intended);
  manifest.complete = !retryLater && missing.length === 0;
  const { size, sha256 } = await writeJsonFile(
    folder,
    shared.intended,
    EXPORT_MANIFEST_FILE,
    ExportManifest.parse(manifest),
  );
  if (!(await folder.holds([EXPORT_MANIFEST_FILE], size, sha256))) {
    await folder.remove([EXPORT_MANIFEST_FILE]);
    throw new CliError(
      "write_failed",
      messages.exportSpace.writeFailed(EXPORT_MANIFEST_FILE, "cut short"),
    );
  }
  // A complete export needs no journal: the next run reads every record again.
  if (manifest.complete) await folder.remove([RECORDS_JOURNAL]);
  if (context.json) {
    writeJson(io, {
      out,
      ...manifest.totals,
      complete: manifest.complete,
      skipped: skippedArtifacts.map((a) => {
        const message = refusals.get(a.id);
        return { id: a.id, reason: a.skipped, ...(message === undefined ? {} : { message }) };
      }),
      skippedVersions: manifest.artifacts.flatMap((a) =>
        (a.skippedVersions ?? []).map((v) => ({ id: a.id, version: v.number, reason: v.skipped })),
      ),
      missing,
      audit: manifest.audit,
    });
  } else {
    const { artifacts, versions, files, bytes } = manifest.totals;
    io.stdout(
      `${messages.exportSpace.done(context.space, artifacts, versions, files, bytes, out)}\n`,
    );
    for (const artifact of skippedArtifacts) {
      io.stdout(
        `${messages.exportSpace.skipped(artifact.id, artifact.skipped as ExportSkipReason, refusals.get(artifact.id))}\n`,
      );
    }
    for (const artifact of manifest.artifacts) {
      for (const version of artifact.skippedVersions ?? []) {
        io.stdout(`${messages.exportSpace.skippedVersion(artifact.id, version.number)}\n`);
      }
    }
    for (const { what, reason, count } of leftOut(manifest)) {
      io.stdout(`${messages.exportSpace.leftOut(count, what, reason)}\n`);
    }
    for (const what of missing.slice(0, MISSING_SHOWN)) {
      io.stdout(`${messages.exportSpace.missing(what)}\n`);
    }
    if (missing.length > MISSING_SHOWN) {
      io.stdout(`${messages.exportSpace.missingMore(missing.length - MISSING_SHOWN)}\n`);
    }
    if ("skipped" in manifest.audit && manifest.audit.skipped === "rate_limited") {
      io.stdout(`${messages.exportSpace.auditLater}\n`);
    }
    io.stdout(
      `${context.workspace === undefined ? messages.exportSpace.dashboardOnlyPersonal : messages.exportSpace.dashboardOnly}\n`,
    );
    if (!manifest.complete) io.stdout(`${messages.exportSpace.incomplete}\n`);
  }
  return manifest.complete ? EXIT.ok : EXIT.incomplete;
}

/** Whole files left out of artifacts that are there, counted by what they are and why. */
function leftOut(manifest: ExportManifest): { what: string; reason: string; count: number }[] {
  const counts = new Map<string, { what: string; reason: string; count: number }>();
  const add = (what: string, part: object) => {
    if (!("skipped" in part) || part.skipped === "rate_limited") return;
    const reason = String(part.skipped);
    const found = counts.get(`${what} ${reason}`) ?? { what, reason, count: 0 };
    counts.set(`${what} ${reason}`, { ...found, count: found.count + 1 });
  };
  for (const artifact of manifest.artifacts) {
    if (artifact.skipped !== undefined) continue;
    add("access log", artifact.accessLog);
    add("records file", artifact.records);
    for (const file of artifact.attachments ?? []) add("comment file", file);
  }
  add("audit log", manifest.audit);
  return [...counts.values()];
}

/** One artifact: its versions, then its access log and its records with their files. */
async function exportArtifact(
  io: Io,
  session: Session,
  folder: SafeFolder,
  out: string,
  item: Planned,
  total: number,
  journal: Journal,
  shared: Shared,
  context: WriteContext,
): Promise<{
  entry: ExportManifest["artifacts"][number];
  retryLater: boolean;
  /** What the server said when it refused the artifact's files. */
  refusal: string | undefined;
}> {
  const { id, name } = item.artifact;
  let skipped = item.skipped;
  let refusal: string | undefined;
  const gone: VersionSummary[] = [];
  const versions = await atOnce(
    skipped ? [] : item.versions,
    shared.atOnce(VERSIONS_AT_ONCE.count),
    async (version): Promise<ExportedVersion | null> => {
      const weight = versionWeight(version);
      await shared.versions.enter(weight);
      try {
        if (skipped) return null;
        const exported = await exportVersion(
          io,
          session,
          folder,
          out,
          id,
          version,
          shared,
          context.windows,
        );
        shared.done += 1;
        io.stderr(`${messages.exportSpace.progress(shared.done, total, id, version.number)}\n`);
        return exported;
      } catch (error) {
        // A version that is gone may be its artifact deleted, or only that version no longer kept:
        // the others go on, and the records tell which. A request the server asked to retry later
        // stops the rest, and so does a refusal of this one artifact's content (docs/operations.md,
        // "Legal holds"), told in the server's words. What was written stays.
        const reason = skipReason(error);
        if (reason === "not_found") gone.push(version);
        else if (reason === "rate_limited") skipped ??= reason;
        else if (reason === "forbidden") {
          skipped ??= reason;
          refusal ??= (error as CliError).message;
        } else throw error;
        return null;
      } finally {
        shared.versions.leave(weight);
      }
    },
    shared.stop,
  );

  const accessLog = async (): Promise<ExportedLog> => {
    if (skipped === "not_found") return { skipped };
    if (shared.accessLogs !== "allowed") return { skipped: shared.accessLogs };
    const log = await exportAccessLog(session, folder, id, shared.intended);
    // A plan without access logs has none for any artifact; a refusal can be one artifact's
    // own (a held one is refused to the people who manage it), so the next is still asked.
    if ("skipped" in log && log.skipped === "plan_required") shared.accessLogs = log.skipped;
    return log;
  };
  const log = await accessLog();
  let records: ExportedRecordFile = { skipped: "not_found" };
  let attachments: ExportedAttachment[] = [];
  let retryLater = false;
  if (skipped !== "not_found") {
    const written = await exportArtifactRecords(session, folder, id, journal, shared.intended);
    records = written.file;
    attachments = await exportAttachments(session, folder, id, written.records, shared.transfers);
    retryLater =
      written.retryLater ||
      attachments.some(
        (attachment) => "skipped" in attachment && attachment.skipped === "rate_limited",
      );
  }
  if ("skipped" in records && records.skipped === "not_found") skipped ??= "not_found";
  const skippedVersions = skipped === "not_found" ? [] : await noLongerKept(session, id, gone);
  return {
    entry: {
      id,
      name,
      versions: versions.filter((version) => version !== null),
      ...(skippedVersions.length > 0 ? { skippedVersions } : {}),
      accessLog: log,
      records,
      ...(attachments.length > 0 ? { attachments } : {}),
      ...(skipped ? { skipped } : {}),
    },
    retryLater,
    refusal,
  };
}

/**
 * Which of the versions that answered "not found" the artifact, still there, no longer lists. One
 * it does list is left for the last check to name.
 */
async function noLongerKept(session: Session, artifactId: string, gone: VersionSummary[]) {
  if (gone.length === 0) return [];
  let listed: VersionSummary[];
  try {
    listed = await versionsOf(session, artifactId);
  } catch (error) {
    if (skipReason(error) === null) throw error;
    return [];
  }
  const kept = new Set(listed.map((version) => version.id));
  return gone
    .filter((version) => !kept.has(version.id))
    .map(({ id, number }) => ({ id, number, skipped: "not_found" as const }));
}

/**
 * Every artifact of the space and its retained versions, a page at a time. The list goes from the
 * last updated to the first, so one updated between two pages moves above the cursor and is on
 * neither: after more than one page the top is read again, down to where the pass before began,
 * until a pass finds nothing new.
 */
async function planExport(
  session: Session,
  workspace: string | undefined,
  shared: Shared,
): Promise<Planned[]> {
  const planned: Planned[] = [];
  const seen = new Set<string>();
  const plan = async (artifact: ArtifactListItem): Promise<Planned> => {
    try {
      return { artifact, versions: await versionsOf(session, artifact.id) };
    } catch (error) {
      const reason = skipReason(error);
      if (reason !== "not_found" && reason !== "rate_limited") throw error;
      return { artifact, versions: [], skipped: reason };
    }
  };
  let began: string | undefined;
  for (;;) {
    let newest: string | undefined;
    let pages = 0;
    let found = 0;
    let cursor: string | null = null;
    do {
      const query = new URLSearchParams({ limit: String(PAGE) });
      if (cursor !== null) query.set("cursor", cursor);
      const page: ArtifactList = await withRetries(session, () =>
        callApi(session, {
          method: "GET",
          path: `/artifacts${workspaceQuery(workspace, query)}`,
          schema: ArtifactList,
        }),
      );
      pages += 1;
      newest ??= page.items[0]?.updatedAt;
      const items = page.items.filter((artifact) => !seen.has(artifact.id));
      for (const artifact of items) seen.add(artifact.id);
      found += items.length;
      planned.push(...(await atOnce(items, shared.atOnce(READS_AT_ONCE), plan, shared.stop)));
      const last = page.items.at(-1);
      const done = began !== undefined && last !== undefined && last.updatedAt < began;
      cursor = done ? null : page.nextCursor;
    } while (cursor !== null);
    // One page is one answer: nothing moved while it was read.
    if (pages === 1 || found === 0) return planned;
    began = newest;
  }
}

async function versionsOf(session: Session, artifactId: string): Promise<VersionSummary[]> {
  const versions: VersionSummary[] = [];
  let cursor: string | null = null;
  do {
    const query = new URLSearchParams({ limit: String(PAGE) });
    if (cursor !== null) query.set("cursor", cursor);
    const page: VersionList = await withRetries(session, () =>
      callApi(session, {
        method: "GET",
        path: `/artifacts/${artifactId}/versions?${query}`,
        schema: VersionList,
      }),
    );
    versions.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor !== null);
  return versions;
}

async function exportVersion(
  io: Io,
  session: Session,
  folder: SafeFolder,
  out: string,
  artifactId: string,
  version: VersionSummary,
  shared: Shared,
  windows: boolean,
): Promise<ExportedVersion> {
  const kinds: DownloadKind[] = version.sourceFiles > 0 ? ["published", "source"] : ["published"];
  const files: ExportedFile[] = [];
  for (const kind of kinds) {
    const download = await fetchLinks(session, artifactId, version.id, kind);
    // The same rules as `pull`, before anything is written: canonical paths, no `.git`, and no
    // two paths a case-insensitive or normalizing file system would store as one.
    checkDownloadPaths(download, messages.exportSpace.unsafePath);
    const base = exportVersionFolder(artifactId, version.number, kind).split("/");
    const jobs = download.files.map((file) => ({
      file,
      segments: [...base, ...segmentsOf(file.path, windows)],
    }));
    const links = new Map(download.files.map((file) => [file.path, file]));
    try {
      await runTransfers(
        jobs,
        (job) => job.file.size,
        (job, place) =>
          fetchToFile(
            session,
            folder,
            job.file.path,
            job.segments,
            () => links.get(job.file.path) as DownloadLink,
            async () => {
              const fresh = await fetchLinks(session, artifactId, version.id, kind, job.file.path);
              const link = fresh.files[0];
              if (link) links.set(job.file.path, link);
            },
            place,
          ),
        shared.transfers,
      );
    } catch (error) {
      if (skipReason(error) === null && !(error instanceof Stopped) && !shared.resumeTold) {
        shared.resumeTold = true;
        io.stderr(`${messages.exportSpace.resume(out)}\n`);
      }
      throw error;
    }
    files.push(
      ...download.files.map((file) => ({
        kind,
        path: file.path,
        size: file.size,
        sha256: file.sha256,
      })),
    );
  }
  return {
    id: version.id,
    number: version.number,
    current: version.current,
    folder: `artifacts/${artifactId}/v${version.number}`,
    files,
  };
}

/** A file's segments under its version's folder, refused when they are unsafe here. */
export function segmentsOf(path: string, windows: boolean): string[] {
  const segments = exportPathSegments(path, windows);
  if (!segments.ok) {
    throw new CliError("server_error", messages.exportSpace.unsafePath(path, segments.message));
  }
  return segments.value;
}

/**
 * A file that is already in place and verified is kept; anything else is fetched again into a
 * temporary file of its own, put in place, and read back: it counts only when the bytes at its
 * final place have the right size and SHA-256. Only the network (the request and reading its
 * body) is retried: storage links are renewed before they expire or once after storage refuses
 * one, and transient failures are retried with backoff (`Place.retry`). A disk error (`EACCES`,
 * `ENOSPC`, a failing `rename`) stops at once as `write_failed`, and a body larger than its size is
 * cut off before it can fill the disk.
 */
async function fetchToFile(
  session: Session,
  folder: SafeFolder,
  path: string,
  segments: string[],
  link: () => Pick<DownloadLink, "url" | "size" | "sha256" | "expiresAt">,
  renew: () => Promise<void>,
  place: Place,
): Promise<void> {
  const expected = link();
  if (await onDisk(path, () => folder.holds(segments, expected.size, expected.sha256))) return;
  const { runtime } = session;
  let renewed = false;
  for (;;) {
    const current = link();
    if (!renewed && Date.parse(current.expiresAt) - runtime.now() <= URL_EXPIRY_MARGIN_MS) {
      renewed = true;
      await renew();
      continue;
    }
    let status = 0;
    let fetched: string | undefined;
    try {
      await place.request(async ({ signal, headers, progress, pause }) => {
        // Storage links carry their own signature; the API token never goes to storage.
        const response = await runtime.fetch(current.url, {
          method: "GET",
          redirect: "manual",
          headers,
          signal,
        });
        pause();
        status = response.status;
        if (response.ok && response.body) {
          const written = await streamToDisk(path, folder, response.body, current.size, {
            progress,
            pause,
          });
          if (written === "network") status = 0;
          else fetched = written;
        } else {
          await response.body?.cancel().catch(() => undefined);
        }
      });
    } catch (error) {
      if (error instanceof CliError) throw error;
      status = 0;
    }
    if (fetched !== undefined) {
      const temporary = fetched;
      const placed = await onDisk(path, () => folder.place(temporary, segments));
      if (!(await onDisk(path, () => folder.holds(segments, current.size, current.sha256)))) {
        await rm(placed, { force: true });
        throw new CliError("download_failed", messages.exportSpace.mismatch(path));
      }
      return;
    }
    if (status === 403 && !renewed) {
      place.doubt();
      renewed = true;
      await renew();
      continue;
    }
    if (await place.retry(status)) continue;
    throw new CliError("download_failed", messages.errors.downloadFailed(path));
  }
}

/**
 * Streams a response body into a new temporary file, at most `size` bytes. Answers the temporary
 * file's path, or `network` when reading the body failed (worth retrying). A disk error throws
 * `write_failed`, and a body longer than `size` throws a mismatch: neither is retried. Only the
 * time it waits for the network counts as such (`Sending.pause`).
 */
async function streamToDisk(
  path: string,
  folder: SafeFolder,
  body: ReadableStream<Uint8Array>,
  size: number,
  network: Pick<Sending, "progress" | "pause">,
): Promise<string | "network"> {
  const temporary = await onDisk(path, () => folder.temporary());
  const reader = body.getReader();
  let written = 0;
  let outcome: string | "network" = temporary.path;
  try {
    for (;;) {
      let chunk: Awaited<ReturnType<typeof reader.read>>;
      try {
        network.progress();
        chunk = await reader.read();
      } catch {
        outcome = "network";
        break;
      } finally {
        network.pause();
      }
      if (chunk.done) break;
      written += chunk.value.byteLength;
      if (written > size) {
        await reader.cancel().catch(() => undefined);
        throw new CliError("download_failed", messages.exportSpace.tooLarge(path, size));
      }
      await onDisk(path, () => temporary.handle.write(chunk.value));
    }
  } catch (error) {
    await temporary.handle.close().catch(() => undefined);
    await rm(temporary.path, { force: true });
    throw error;
  }
  await onDisk(path, () => temporary.handle.close());
  if (outcome === "network") await rm(temporary.path, { force: true });
  return outcome;
}

/** Runs a disk step; a file system error becomes `write_failed` naming the file and its code. */
async function onDisk<T>(path: string, step: () => Promise<T>): Promise<T> {
  try {
    return await step();
  } catch (error) {
    if (error instanceof CliError) throw error;
    const code = (error as NodeJS.ErrnoException).code ?? "unknown";
    throw new CliError("write_failed", messages.exportSpace.writeFailed(path, code));
  }
}

/**
 * One artifact's access log as JSON Lines, written to disk page by page, or why the caller may not
 * read it now.
 */
function exportAccessLog(
  session: Session,
  folder: SafeFolder,
  artifactId: string,
  intended: Intended,
): Promise<ExportedLog> {
  return writeLog(folder, intended, `artifacts/${artifactId}/access-log.jsonl`, async (append) => {
    let cursor: string | null = null;
    do {
      const query = new URLSearchParams({ limit: String(PAGE) });
      if (cursor !== null) query.set("cursor", cursor);
      const page: AccessLogView = await withRetries(session, () =>
        callApi(session, {
          method: "GET",
          path: `/artifacts/${artifactId}/access-log?${query}`,
          schema: AccessLogView,
        }),
      );
      await append(page.entries.map((entry) => `${JSON.stringify(entry)}\n`).join(""));
      cursor = page.nextCursor;
    } while (cursor !== null);
  });
}

/** The space's audit log as JSON Lines, following every part, or why it is not there now. */
function exportAudit(
  session: Session,
  folder: SafeFolder,
  workspace: string | undefined,
  intended: Intended,
): Promise<ExportedLog> {
  return writeLog(folder, intended, "audit.jsonl", async (append) => {
    let cursor: string | null = null;
    do {
      const query = new URLSearchParams({ format: "jsonl" });
      if (cursor !== null) query.set("cursor", cursor);
      const path = `/audit/export${workspaceQuery(workspace, query)}`;
      // Only a resumed part is safe to repeat: the first one starts the export and records it.
      const answer: { text: string; headers: Headers } =
        cursor === null
          ? await downloadApi(session, path, false)
          : await withRetries(session, () => downloadApi(session, path, true));
      await append(answer.text);
      cursor = answer.headers.get(AUDIT_EXPORT_CURSOR_HEADER);
    } while (cursor !== null);
  });
}

/**
 * A read whose refusal is recorded in the records file instead of stopping the export: the
 * export's skip reasons, and `unavailable` for a feature switched off on the deployment (capacity protection never
 * refuses reads).
 */
async function recordPart<T>(read: () => Promise<T>): Promise<RecordPart<T>> {
  try {
    return await read();
  } catch (error) {
    const skipped = skipReason(error);
    if (skipped) return { skipped };
    if (error instanceof CliError && error.code === "capacity_unavailable") {
      return { skipped: "unavailable" };
    }
    throw error;
  }
}

/**
 * The change list's part: where edit suggestions are switched off the route does not exist, so
 * its `not_found` (the artifact itself was just read) is recorded as `unavailable`.
 */
async function changeListPart<T>(read: () => Promise<T>): Promise<RecordPart<T>> {
  const part = await recordPart(read);
  return isSkipped(part) && part.skipped === "not_found" ? { skipped: "unavailable" } : part;
}

const DASHBOARD_ONLY = async (): Promise<SkippedRecord> => ({ skipped: "dashboard_only" });

/**
 * One artifact's `records.json`, or why it is not there. `retryLater` when a part of it asked to
 * wait. A resumed export keeps a file it already wrote in this export, complete, when its bytes
 * at their place still match the journal; otherwise every part is read again (7 requests and one
 * more per history page and per extra analytics range).
 */
async function exportArtifactRecords(
  session: Session,
  folder: SafeFolder,
  artifactId: string,
  journal: Journal,
  intended: Intended,
): Promise<{ file: ExportedRecordFile; retryLater: boolean; records: ArtifactRecords | null }> {
  const file = `artifacts/${artifactId}/records.json`;
  const kept = journal.get(artifactId);
  if (kept && (await folder.holds(file.split("/"), kept.size, kept.sha256))) {
    const text = await folder.readText(file.split("/"));
    const parsed = text === null ? null : ArtifactRecords.safeParse(JSON.parse(text));
    // Records another version of the command wrote may not read here: they are read again, or the
    // files on their comments would be left out.
    if (parsed?.success) {
      intended.texts.set(file, kept);
      intended.attachments.set(
        artifactId,
        attachmentsOf(parsed.data).map((a) => a.id),
      );
      return { file: { file }, retryLater: false, records: parsed.data };
    }
  }
  const get = <T>(path: string, schema: ZodType<T>) =>
    withRetries(session, () =>
      callApi(session, { method: "GET", path: `/artifacts/${artifactId}${path}`, schema }),
    );
  let artifact: ArtifactSummary;
  try {
    artifact = await get("", ArtifactSummary);
  } catch (error) {
    const skipped = skipReason(error);
    if (!skipped) throw error;
    return { file: { skipped }, retryLater: skipped === "rate_limited", records: null };
  }
  const records = await collectArtifactRecords(
    artifact,
    {
      access: () => recordPart(() => get("/access", AccessPolicyView)),
      shareLinks: () => recordPart(() => get("/share-links", ShareLinkList)),
      approvalReview: () => recordPart(() => get("/review/status", ApprovalReviewView)),
      stats: (range) =>
        recordPart(() =>
          get(`/stats${range ? `?${new URLSearchParams(range)}` : ""}`, ArtifactStatsView),
        ),
      comments: (version) =>
        recordPart(() =>
          get(
            `/annotations/export?${new URLSearchParams({ format: "json", version })}`,
            AnnotationExport,
          ),
        ),
      commentHistory: (cursor) =>
        recordPart(() =>
          get(
            `/annotations/history?${new URLSearchParams({ limit: String(ANNOTATION_HISTORY_PAGE.max), ...(cursor === undefined ? {} : { cursor }) })}`,
            AnnotationHistoryPage,
          ),
        ),
      changeItems: (cursor) =>
        changeListPart(() =>
          get(
            `/changes?${new URLSearchParams({ limit: String(CHANGE_LIST_LIMITS.pageMax), ...(cursor === undefined ? {} : { cursor }) })}`,
            ChangeItemList,
          ),
        ),
    },
    session.runtime.now(),
  );
  const { size, sha256 } = await writeJsonFile(
    folder,
    intended,
    file,
    ArtifactRecords.parse(records),
  );
  intended.attachments.set(
    artifactId,
    attachmentsOf(records).map((a) => a.id),
  );
  const retryLater = recordsRetryLater(records);
  if (retryLater) journal.forget(artifactId);
  // Counted only once read back from its place, like every other file of the export.
  else if (await folder.holds(file.split("/"), size, sha256)) {
    await journal.add(artifactId, { size, sha256 });
  }
  return { file: { file }, retryLater, records };
}

const ATTACHMENT_EXTENSIONS: Readonly<Record<string, string>> = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/gif": ".gif",
  "image/webp": ".webp",
  "application/pdf": ".pdf",
  "text/plain": ".txt",
};

/** Every file on the comments the records list. */
function attachmentsOf(records: ArtifactRecords) {
  if ("skipped" in records.comments) return [];
  return records.comments.threads.flatMap((thread) =>
    thread.messages.flatMap((message) => message.attachments ?? []),
  );
}

/**
 * The files on the comments an artifact's records list (decision 0029), each downloaded into
 * `artifacts/<id>/attachments/<attachment id><extension>` through its short link and counted only
 * once its bytes at their place have the size and SHA-256 the comment lists. Never named after
 * the reviewer's file name. A file deleted or withheld meanwhile is recorded as skipped.
 */
async function exportAttachments(
  session: Session,
  folder: SafeFolder,
  artifactId: string,
  records: ArtifactRecords | null,
  transfers: TransferBudget,
): Promise<ExportedAttachment[]> {
  const files = records === null ? [] : attachmentsOf(records);
  const exported: ExportedAttachment[] = new Array(files.length);
  const link = (id: string) =>
    withRetries(session, () =>
      callApi(session, {
        method: "GET",
        path: `/artifacts/${artifactId}/annotations/attachments/${encodeURIComponent(id)}`,
        schema: AttachmentLink,
      }),
    );
  const fetchOne = async (attachment: (typeof files)[number], place: Place) => {
    const file = `artifacts/${artifactId}/attachments/${attachment.id}${ATTACHMENT_EXTENSIONS[attachment.contentType] ?? ""}`;
    const segments = file.split("/");
    if (!(await folder.holds(segments, attachment.size, attachment.sha256))) {
      let current = await link(attachment.id);
      await fetchToFile(
        session,
        folder,
        file,
        segments,
        () => ({
          url: current.url,
          expiresAt: current.expiresAt,
          size: attachment.size,
          sha256: attachment.sha256,
        }),
        async () => {
          current = await link(attachment.id);
        },
        place,
      );
    }
    return { id: attachment.id, file, size: attachment.size, sha256: attachment.sha256 };
  };
  await runTransfers(
    [...files.entries()],
    ([, attachment]) => attachment.size,
    async ([index, attachment], place) => {
      try {
        exported[index] = await fetchOne(attachment, place);
      } catch (error) {
        const skipped = skipReason(error);
        if (skipped === null) throw error;
        exported[index] = { id: attachment.id, skipped };
      }
    },
    transfers,
  );
  return exported;
}

/** The space's `space.json`: what bearer routes read, the rest marked `dashboard_only`. */
async function exportSpaceRecords(
  session: Session,
  folder: SafeFolder,
  workspace: string | undefined,
  ownerId: string,
  intended: Intended,
): Promise<{ file: ExportedRecordFile; retryLater: boolean }> {
  const get = <T>(path: string, schema: ZodType<T>) =>
    withRetries(session, () => callApi(session, { method: "GET", path, schema }));
  const records = await collectSpaceRecords(
    { ownerId, slug: workspace ?? null },
    {
      workspace: () =>
        recordPart(async () => {
          const list = await get("/workspaces", WorkspaceList);
          const found = list.items.find((item) => item.slug === workspace);
          if (!found) throw new CliError("not_found", messages.exportSpace.workspaceGone);
          return found;
        }),
      members: DASHBOARD_ONLY,
      invitations: DASHBOARD_ONLY,
      groups: () =>
        recordPart(() => get(`/workspaces/${workspace ?? ""}/groups`, WorkspaceGroupList)),
      group: DASHBOARD_ONLY,
      emailDomains: DASHBOARD_ONLY,
      policies: DASHBOARD_ONLY,
      serviceTokens: DASHBOARD_ONLY,
      githubTrust: DASHBOARD_ONLY,
      sso: DASHBOARD_ONLY,
      scim: DASHBOARD_ONLY,
      branding: DASHBOARD_ONLY,
      webhooks: () => recordPart(() => get(`/webhooks${workspaceQuery(workspace)}`, WebhookList)),
      integrations: DASHBOARD_ONLY,
      auditStreams: DASHBOARD_ONLY,
    },
    session.runtime.now(),
  );
  const file = "space.json";
  await writeJsonFile(folder, intended, file, SpaceRecords.parse(records));
  return { file: { file }, retryLater: recordsRetryLater(records) };
}
