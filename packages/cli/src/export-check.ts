// The last step of `portifact export`: what was listed at the start against what the manifest says
// and what the disk holds. It knows nothing of how the export was written, so a mistake there
// cannot also hide here: whatever is neither in place nor skipped with a reason is named, and the
// export does not call itself complete.
import type { ArtifactListItem, ExportManifest, VersionSummary } from "@portifact/contracts";
import { exportVersionFolder } from "@portifact/domain";
import { atOnce } from "./gate.ts";
import type { SafeFolder } from "./safe-folder.ts";

/** One artifact as listed before anything was written. */
export interface Planned {
  artifact: ArtifactListItem;
  versions: VersionSummary[];
  skipped?: NonNullable<ExportManifest["artifacts"][number]["skipped"]>;
}

/** What the export meant to write besides the versions' files. */
export class Intended {
  /** Every JSON and log file, with the size and SHA-256 of the text it was given. */
  readonly texts = new Map<string, { size: number; sha256: string }>();
  /** The files on each artifact's comments, by artifact ID. */
  readonly attachments = new Map<string, readonly string[]>();
}

const KINDS = ["published", "source"] as const;
/** Files looked at together: each is a few file system calls. */
const LOOKS_AT_ONCE = 16;

type Place = { name: string; path: string; size: number };

/** What the plan lists and the export neither holds nor skips with a reason, by name. */
export async function missingFromExport(
  folder: Pick<SafeFolder, "holds" | "sizeOf">,
  planned: readonly Planned[],
  manifest: ExportManifest,
  intended: Intended,
): Promise<string[]> {
  const missing: string[] = [];
  const places: Place[] = [];
  const texts: string[] = [];
  const entries = new Map(manifest.artifacts.map((entry) => [entry.id, entry]));

  for (const { artifact, versions } of planned) {
    const entry = entries.get(artifact.id);
    if (!entry) {
      missing.push(`artifact ${artifact.id}`);
      continue;
    }
    const exported = new Map(entry.versions.map((version) => [version.id, version]));
    const gone = new Set(entry.skippedVersions?.map((version) => version.id));
    for (const version of versions) {
      const name = `version ${version.number} of ${artifact.id}`;
      const written = exported.get(version.id);
      if (!written) {
        if (!entry.skipped && !gone.has(version.id)) missing.push(name);
        continue;
      }
      for (const kind of KINDS) {
        const listed = kind === "published" ? version.publishedFiles : version.sourceFiles;
        const files = written.files.filter((file) => file.kind === kind);
        if (files.length < listed) {
          missing.push(`${listed - files.length} of the ${listed} ${kind} files of ${name}`);
        }
        const base = exportVersionFolder(artifact.id, version.number, kind);
        for (const file of files) {
          const path = `${base}/${file.path}`;
          places.push({ name: path, path, size: file.size });
        }
      }
    }
    for (const part of [entry.accessLog, entry.records]) if ("file" in part) texts.push(part.file);
    const attachments = new Map(entry.attachments?.map((file) => [file.id, file]));
    for (const id of intended.attachments.get(artifact.id) ?? []) {
      const file = attachments.get(id);
      if (!file) missing.push(`comment file ${id} of ${artifact.id}`);
      else if ("file" in file) places.push({ name: file.file, path: file.file, size: file.size });
    }
  }
  for (const part of [manifest.spaceRecords, manifest.audit]) {
    if ("file" in part) texts.push(part.file);
  }

  // The bytes of these were checked when they were put in place: here, that they are still there.
  const kept = await atOnce(
    places,
    LOOKS_AT_ONCE,
    async ({ path, size }) => (await folder.sizeOf(path.split("/"))) === size,
  );
  places.forEach(({ name }, index) => {
    if (!kept[index]) missing.push(name);
  });
  const whole = await atOnce(texts, LOOKS_AT_ONCE, async (file) => {
    const text = intended.texts.get(file);
    return text !== undefined && (await folder.holds(file.split("/"), text.size, text.sha256));
  });
  texts.forEach((file, index) => {
    if (!whole[index]) missing.push(file);
  });
  return missing;
}
