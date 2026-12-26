// The stream `git fast-import` reads (git-fast-import(1), "Input Format"). Paths and messages come
// from the server, so neither can end a line or start a command: file contents and messages carry
// their length in bytes, and every path is quoted with its line breaks, quotes and backslashes
// escaped.

/**
 * The branch an import builds its commits on. `importEnd` clears it before git writes branches, so
 * it never exists in the repository: a stream cut before `done` writes no branch either.
 */
const IMPORT_REF = "refs/portifact/import";

export interface ImportedFile {
  path: string;
  /** The mark of a blob earlier in the stream. */
  mark: number;
}

export interface ImportedCommit {
  mark: number;
  /** `name <email> seconds +0000`, as git writes it in a commit. */
  ident: string;
  /** The `encoding` header, for a repository whose commits are not marked as UTF-8. */
  encoding?: string | undefined;
  message: string;
  /** The commit it follows when that one is not the previous commit of the stream. */
  parent?: string | undefined;
  /** The whole tree; without it the commit keeps its parent's tree. */
  files?: readonly ImportedFile[] | undefined;
}

/** A blob, in pieces so its bytes are not copied; they must be written together, in order. */
export function blobCommand(mark: number, bytes: Buffer): Buffer[] {
  return [Buffer.from(`blob\nmark :${mark}\ndata ${bytes.length}\n`), bytes, Buffer.from("\n")];
}

export function commitCommand(commit: ImportedCommit): Buffer {
  const lines = [
    `commit ${IMPORT_REF}`,
    `mark :${commit.mark}`,
    `author ${commit.ident}`,
    `committer ${commit.ident}`,
  ];
  if (commit.encoding !== undefined) lines.push(`encoding ${commit.encoding}`);
  lines.push(`data ${Buffer.byteLength(commit.message)}`, commit.message);
  if (commit.parent !== undefined) lines.push(`from ${commit.parent}`);
  if (commit.files) {
    lines.push("deleteall");
    for (const file of commit.files) lines.push(`M 100644 :${file.mark} ${quotePath(file.path)}`);
  }
  return Buffer.from(`${lines.join("\n")}\n\n`);
}

/** Ends the stream. A `reset` without a commit empties the branch, so git has none to write. */
export function importEnd(): Buffer {
  return Buffer.from(`reset ${IMPORT_REF}\n\ndone\n`);
}

/** A path as a C-style quoted string, the only form in which a line break cannot end the line. */
export function quotePath(path: string): string {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: escaping control characters is the point
  const escaped = path.replace(/[\u0000-\u001f\u007f"\\]/g, (character) => {
    const code = character.charCodeAt(0).toString(8).padStart(3, "0");
    return `\\${code}`;
  });
  return `"${escaped}"`;
}

/** The object of each mark, from the file `--export-marks` writes: `:<mark> <object>` lines. */
export function parseMarks(marks: string): Map<number, string> {
  const pattern = /^:(\d+) ([0-9a-f]{40}|[0-9a-f]{64})$/gm;
  return new Map([...marks.matchAll(pattern)].map((match) => [Number(match[1]), String(match[2])]));
}
