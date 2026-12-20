import {
  GitCommandError,
  ReviewRevertRefusedError,
  type ReviewRevertChangeInput,
  type ReviewRevertHunk,
} from "@t3tools/contracts";
import { quoteGitPatchPath } from "@t3tools/shared/gitPatchPath";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import * as Semaphore from "effect/Semaphore";
import * as SecureRandom from "effect/crypto/SecureRandom";

import * as GitVcsDriver from "../vcs/GitVcsDriver.ts";
import { WORKSPACE_GIT_HARDENED_CONFIG_ARGS } from "../vcs/VcsProcess.ts";

const OPERATION = "ReviewService.revertChange";
const MAX_UNDOS = 100;
const HUNK_HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

/** A file on disk: its bytes as a Git object, a link's target, or null when there is none. */
type FileOnDisk =
  | { readonly oid: string; readonly mode: number }
  | { readonly linkTarget: string }
  | null;

/** Everything a revert can touch: the named files, on disk and in the index. */
interface PathsState {
  readonly files: ReadonlyArray<FileOnDisk>;
  /** `git ls-files --stage -z` records, which `git update-index --index-info` reads back. */
  readonly index: string;
}

interface Undo {
  readonly root: string;
  readonly paths: ReadonlyArray<string>;
  readonly before: PathsState;
  readonly after: PathsState;
}

interface PatchHunk {
  readonly oldStart: number;
  readonly oldCount: number;
  readonly newStart: number;
  readonly newCount: number;
  readonly header: string;
  /** With their prefix and line ending. */
  readonly lines: ReadonlyArray<string>;
}

const splitLines = (text: string) => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];

function parseHunks(diff: string): ReadonlyArray<PatchHunk> {
  const hunks: Array<PatchHunk & { readonly lines: Array<string> }> = [];
  let oldLeft = 0;
  let newLeft = 0;
  for (const line of splitLines(diff)) {
    const current = hunks.at(-1);
    if (current && (oldLeft > 0 || newLeft > 0 || line.startsWith("\\"))) {
      current.lines.push(line);
      if (line.startsWith("-") || line.startsWith(" ")) oldLeft -= 1;
      if (line.startsWith("+") || line.startsWith(" ")) newLeft -= 1;
      continue;
    }
    const match = HUNK_HEADER.exec(line);
    if (!match) continue;
    oldLeft = Number(match[2] ?? 1);
    newLeft = Number(match[4] ?? 1);
    hunks.push({
      oldStart: Number(match[1]),
      oldCount: oldLeft,
      newStart: Number(match[3]),
      newCount: newLeft,
      header: line,
      lines: [],
    });
  }
  return hunks;
}

const withoutLineEnding = (line: string) => line.replace(/\r?\n$/, "");

const changedLines = (hunk: PatchHunk, prefix: "-" | "+") =>
  hunk.lines
    .filter((line) => line.startsWith(prefix))
    .map((line) => withoutLineEnding(line.slice(1)));

const sameLines = (left: ReadonlyArray<string>, right: ReadonlyArray<string>) =>
  left.length === right.length && left.every((line, index) => line === right[index]);

const isSeenHunk = (hunk: PatchHunk, seen: ReviewRevertHunk) =>
  hunk.oldStart === seen.oldStart &&
  hunk.oldCount === seen.oldCount &&
  hunk.newStart === seen.newStart &&
  hunk.newCount === seen.newCount &&
  sameLines(changedLines(hunk, "-"), seen.removed) &&
  sameLines(changedLines(hunk, "+"), seen.added);

/** Lines before a hunk side: Git numbers an empty side by the line above it. */
const linesBefore = (start: number, count: number) => (count === 0 ? start : start - 1);

/** The gaps between old lines from a hunk's first change to its last; an insertion is one gap. */
function changedGaps(hunk: PatchHunk): readonly [first: number, last: number] {
  let gap = linesBefore(hunk.oldStart, hunk.oldCount);
  let first = Number.POSITIVE_INFINITY;
  let last = Number.NEGATIVE_INFINITY;
  for (const line of hunk.lines) {
    const changed = line.startsWith("-") || line.startsWith("+");
    if (changed) first = Math.min(first, gap);
    if (line.startsWith("-") || line.startsWith(" ")) gap += 1;
    if (changed) last = Math.max(last, gap);
  }
  return [first, last];
}

/**
 * Reverts a file or one hunk of the uncommitted changes, in the working tree and the index, and
 * puts either back. Contents are kept for the undo as objects in the repository, so they take no
 * memory here and stay recoverable with Git after the server forgets the undo.
 */
export const makeWorkingTreeRevert = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const random = yield* SecureRandom.SecureRandom;
  const git = yield* GitVcsDriver.GitVcsDriver;
  // ponytail: one revert at a time on the whole server; a lock per repository if that ever waits.
  const lock = Semaphore.makeUnsafe(1);
  const undos = new Map<string, Undo>();

  const run = (cwd: string, args: ReadonlyArray<string>, stdin?: string) =>
    git
      .execute({
        operation: OPERATION,
        cwd,
        args: [...WORKSPACE_GIT_HARDENED_CONFIG_ARGS, ...args],
        maxOutputBytes: Number.POSITIVE_INFINITY,
        ...(stdin === undefined ? {} : { stdin }),
      })
      .pipe(Effect.map((result) => result.stdout));

  const refuse = (cwd: string, reason: ReviewRevertRefusedError["reason"]) =>
    new ReviewRevertRefusedError({ cwd, reason });

  const fileFailure = (cwd: string) => (cause: PlatformError.PlatformError) =>
    new GitCommandError({
      operation: OPERATION,
      command: "git",
      cwd,
      detail: "Could not read or write the file.",
      cause,
    });

  const pathspecs = (paths: ReadonlyArray<string>) => paths.map((file) => `:(top,literal)${file}`);
  const nulRecords = (paths: ReadonlyArray<string>) => paths.map((file) => `${file}\0`).join("");

  const readFileOnDisk = Effect.fn("workingTreeRevert.readFileOnDisk")(function* (
    root: string,
    file: string,
  ) {
    const segments = file.split("/");
    for (let depth = 1; depth < segments.length; depth += 1) {
      const folder = path.join(root, ...segments.slice(0, depth));
      // Git lists such a file as deleted, but writing to it would land wherever the link points.
      if (Option.isSome(yield* fileSystem.readLink(folder).pipe(Effect.option))) {
        return yield* refuse(root, "unsupported");
      }
    }
    const absolute = path.join(root, file);
    const link = yield* fileSystem.readLink(absolute).pipe(Effect.option);
    if (Option.isSome(link)) return { linkTarget: link.value };
    const info = yield* fileSystem.stat(absolute).pipe(
      Effect.catchTags({
        PlatformError: (cause) =>
          cause.reason._tag === "NotFound"
            ? Effect.succeed(null)
            : Effect.fail(fileFailure(root)(cause)),
      }),
    );
    if (info === null) return null;
    // A submodule or a nested repository.
    if (info.type !== "File") return yield* refuse(root, "unsupported");
    const oid = yield* run(root, ["hash-object", "-w", "--no-filters", "--", file]);
    return { oid: oid.trim(), mode: info.mode & 0o777 };
  });

  const readState = Effect.fn("workingTreeRevert.readState")(function* (
    root: string,
    paths: ReadonlyArray<string>,
  ) {
    const index = yield* run(root, ["ls-files", "--stage", "-z", "--", ...pathspecs(paths)]);
    const files = yield* Effect.forEach(paths, (file) => readFileOnDisk(root, file));
    return { files, index } satisfies PathsState;
  });

  const writeFileOnDisk = Effect.fn("workingTreeRevert.writeFileOnDisk")(
    function* (root: string, file: string, state: FileOnDisk) {
      const absolute = path.join(root, file);
      if (state === null) return yield* fileSystem.remove(absolute, { force: true });
      yield* fileSystem.makeDirectory(path.dirname(absolute), { recursive: true });
      if ("linkTarget" in state) {
        yield* fileSystem.remove(absolute, { force: true });
        return yield* fileSystem.symlink(state.linkTarget, absolute);
      }
      // `unpack-file` writes the object's own bytes; reading them through stdout would decode them.
      const gitDir = (yield* run(root, ["rev-parse", "--absolute-git-dir"])).replace(/\n$/, "");
      const directory = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-revert-undo-" });
      const unpacked = yield* run(directory, ["--git-dir", gitDir, "unpack-file", state.oid]);
      yield* fileSystem.remove(absolute, { force: true });
      yield* fileSystem.copyFile(path.join(directory, unpacked.trim()), absolute);
      yield* fileSystem.chmod(absolute, state.mode);
    },
    Effect.scoped,
    (effect, root) =>
      effect.pipe(
        Effect.catchTags({ PlatformError: (cause) => Effect.fail(fileFailure(root)(cause)) }),
      ),
  );

  const writeState = Effect.fn("workingTreeRevert.writeState")(function* (
    root: string,
    paths: ReadonlyArray<string>,
    state: PathsState,
  ) {
    yield* run(root, ["update-index", "--force-remove", "-z", "--stdin"], nulRecords(paths));
    if (state.index !== "") yield* run(root, ["update-index", "-z", "--index-info"], state.index);
    for (const [index, file] of paths.entries()) {
      yield* writeFileOnDisk(root, file, state.files[index] ?? null);
    }
  });

  /** The files HEAD holds at these paths, by path; none before the first commit. */
  const readHeadFiles = Effect.fn("workingTreeRevert.readHeadFiles")(function* (
    root: string,
    paths: ReadonlyArray<string>,
  ) {
    const head = yield* git.execute({
      operation: OPERATION,
      cwd: root,
      args: ["rev-parse", "--verify", "--quiet", "HEAD"],
      allowNonZeroExit: true,
    });
    const files = new Map<string, string>();
    if (head.exitCode !== 0) return files;
    const listTree = ["ls-tree", "-z", "--full-tree", "HEAD", "--", ...pathspecs(paths)];
    for (const record of (yield* run(root, listTree)).split("\0")) {
      const [, type, oid = ""] = record.slice(0, record.indexOf("\t")).split(" ");
      if (type === "blob") files.set(record.slice(record.indexOf("\t") + 1), oid);
      if (type === "commit") return yield* refuse(root, "unsupported");
    }
    return files;
  });

  const revertFile = Effect.fn("workingTreeRevert.revertFile")(function* (
    root: string,
    paths: ReadonlyArray<string>,
    headFiles: ReadonlyMap<string, string>,
  ) {
    const added = paths.filter((file) => !headFiles.has(file));
    if (added.length > 0) {
      yield* run(root, ["update-index", "--force-remove", "-z", "--stdin"], nulRecords(added));
      for (const file of added) yield* writeFileOnDisk(root, file, null);
    }
    const kept = paths.filter((file) => headFiles.has(file));
    if (kept.length > 0) {
      const restore = ["restore", "--source=HEAD", "--staged", "--worktree", "--"];
      yield* run(root, [...restore, ...pathspecs(kept)]);
    }
  });

  /** A blob's text, or a refusal when decoding it lost bytes that a revert would have to write. */
  const readText = Effect.fn("workingTreeRevert.readText")(function* (root: string, oid: string) {
    const text = yield* run(root, ["cat-file", "blob", oid]);
    const size = Number(yield* run(root, ["cat-file", "-s", oid]));
    if (Buffer.byteLength(text) !== size) return yield* refuse(root, "unsupported");
    return text;
  });

  /** The index entry without any change staged where the hunk is, or null when none is. */
  const unstageHunk = Effect.fn("workingTreeRevert.unstageHunk")(function* (
    root: string,
    input: { readonly file: string; readonly index: string; readonly hunk: PatchHunk },
    head: { readonly oid: string; readonly text: string },
    whitespace: ReadonlyArray<string>,
  ) {
    const entries = input.index
      .split("\0")
      .filter((record) => record.slice(record.indexOf("\t") + 1) === input.file);
    const [mode = "", oid = "", stage] = (entries[0] ?? "").split("\t")[0]!.split(" ");
    // A file with conflicts has a stage per side; resolving it in the index is up to the user.
    if (entries.length !== 1 || stage !== "0" || oid === head.oid) return null;
    const staged = splitLines(yield* readText(root, oid));
    const headLines = splitLines(head.text);
    const diff = ["diff", "--no-color", "--no-ext-diff", "--no-textconv", "-U0", ...whitespace];
    const stagedHunks = parseHunks(yield* run(root, [...diff, head.oid, oid]));
    const [first, last] = changedGaps(input.hunk);
    let unstaged = false;
    for (const hunk of stagedHunks.toReversed()) {
      const [stagedFirst, stagedLast] = changedGaps(hunk);
      if (stagedFirst > last || stagedLast < first) continue;
      const from = linesBefore(hunk.oldStart, hunk.oldCount);
      staged.splice(
        linesBefore(hunk.newStart, hunk.newCount),
        hunk.newCount,
        ...headLines.slice(from, from + hunk.oldCount),
      );
      unstaged = true;
    }
    if (!unstaged) return null;
    const next = yield* run(root, ["hash-object", "-w", "--stdin"], staged.join(""));
    return `${mode} ${next.trim()} 0\t${input.file}\0`;
  });

  /** Checks that the hunk is still there before anything is written; the result reverts it. */
  const prepareHunk = Effect.fn("workingTreeRevert.prepareHunk")(function* (
    root: string,
    input: ReviewRevertChangeInput & { readonly hunk: ReviewRevertHunk },
    index: string,
    headOid: string | undefined,
  ) {
    const { path: file, previousPath, hunk: seen } = input;
    const ignoreWhitespace = seen.ignoreWhitespace === true;
    const preview = yield* git.getReviewDiffPreview({
      cwd: root,
      ignoreWhitespace,
      file: { path: file, previousPath, sourceKind: "working-tree" },
    });
    const hunk = parseHunks(preview.sources[0]?.diff ?? "").find((candidate) =>
      isSeenHunk(candidate, seen),
    );
    if (hunk === undefined || headOid === undefined) return yield* refuse(root, "changed");
    const head = { oid: headOid, text: yield* readText(root, headOid) };
    const whitespace = ignoreWhitespace ? ["--ignore-all-space"] : [];
    const unstaged = yield* unstageHunk(root, { file, index, hunk }, head, whitespace);

    const oldName = quoteGitPatchPath(`a/${file}`);
    const newName = quoteGitPatchPath(`b/${file}`);
    const patch = [
      `diff --git ${oldName} ${newName}\n--- ${oldName}\n+++ ${newName}\n`,
      hunk.header,
      ...hunk.lines,
    ].join("");
    // The user's apply.* settings may forgive or rewrite whitespace.
    const apply = ["-c", "apply.ignoreWhitespace=no", "apply", "--whitespace=nowarn", "--reverse"];
    yield* run(root, [...apply, "--check"], patch).pipe(
      Effect.mapError(() => refuse(root, "changed")),
    );
    return Effect.gen(function* () {
      // The index first: when something else holds its lock, nothing has changed yet.
      if (unstaged !== null) yield* run(root, ["update-index", "-z", "--index-info"], unstaged);
      yield* run(root, apply, patch);
    });
  });

  const revert = Effect.fn("workingTreeRevert.revert")(function* (input: ReviewRevertChangeInput) {
    const root = (yield* run(input.cwd, ["rev-parse", "--show-toplevel"])).replace(/\n$/, "");
    const paths = [input.path, ...(input.previousPath === null ? [] : [input.previousPath])];
    // Only what Git itself lists as changed is ever touched: no ignored file, nothing outside.
    const status = ["status", "--porcelain", "-z", "--no-renames", "--untracked-files=all", "--"];
    const changed = new Set(
      (yield* run(root, [...status, ...pathspecs(paths)]))
        .split("\0")
        .map((record) => record.slice("XY ".length)),
    );
    if (!paths.every((file) => changed.has(file))) return yield* refuse(root, "changed");
    const before = yield* readState(root, paths);
    if (input.previousPath !== null && before.files[1] !== null) {
      // Another file stands where the renamed one was, or only the name's case changed on a disk
      // that ignores it.
      const sameFile = input.previousPath.toLowerCase() === input.path.toLowerCase();
      return yield* refuse(root, sameFile ? "unsupported" : "changed");
    }
    const headFiles = yield* readHeadFiles(root, paths);
    const apply =
      input.hunk === undefined
        ? revertFile(root, paths, headFiles)
        : yield* prepareHunk(
            root,
            { ...input, hunk: input.hunk },
            before.index,
            headFiles.get(input.previousPath ?? input.path),
          );
    const after = yield* apply.pipe(
      Effect.andThen(readState(root, paths)),
      Effect.onError(() => writeState(root, paths, before).pipe(Effect.ignore({ log: true }))),
    );
    const undoToken = yield* random.uuidV4();
    undos.set(undoToken, { root, paths, before, after });
    for (const oldest of undos.keys()) {
      if (undos.size <= MAX_UNDOS) break;
      undos.delete(oldest);
    }
    return { undoToken };
  });

  const undo = Effect.fn("workingTreeRevert.undo")(function* (cwd: string, undoToken: string) {
    const entry = undos.get(undoToken);
    if (entry === undefined) return yield* refuse(cwd, "expired");
    const current = yield* readState(entry.root, entry.paths);
    if (!Equal.equals(current, entry.after)) return yield* refuse(cwd, "changed");
    yield* writeState(entry.root, entry.paths, entry.before);
    undos.delete(undoToken);
  });

  return {
    revert: (input: ReviewRevertChangeInput) => lock.withPermit(revert(input)),
    undo: (cwd: string, undoToken: string) => lock.withPermit(undo(cwd, undoToken)),
  };
});
