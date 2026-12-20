import {
  GitCommandError,
  type ReviewConflictFile,
  type ReviewConflictRadarResult,
  type ThreadId,
} from "@t3tools/contracts";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Semaphore from "effect/Semaphore";
import * as SqlClient from "effect/sql/SqlClient";

import * as GitVcsDriver from "../vcs/GitVcsDriver.ts";
import { WORKSPACE_GIT_HARDENED_CONFIG_ARGS } from "../vcs/VcsProcess.ts";
import { isWithinRoot } from "../workspace/KnownWorkspaces.ts";

const OPERATION = "ReviewService.getConflictRadar";
const MAX_CHECKOUTS = 12;
const MAX_REMEMBERED_CHECKOUTS = 4 * MAX_CHECKOUTS;
const MAX_FILES = 500;
const MAX_OUTPUT_BYTES = 16 * 1024 * 1024;
/** Git hashes the uncommitted files it tries to merge; past this a checkout's rest stay "unknown". */
const MAX_HASHED_BYTES = 32 * 1024 * 1024;

interface Worktree {
  readonly root: string;
  readonly head: string;
  readonly branch: string | null;
}

/** What one checkout changed. The same object is returned until its HEAD or files change. */
interface Changes {
  readonly root: string;
  readonly head: string;
  readonly stamp: string;
  readonly paths: ReadonlySet<string>;
  /** Uncommitted files, untracked ones included, with their size on disk. */
  readonly uncommitted: ReadonlyMap<string, number>;
}

interface Pair {
  readonly left: Changes;
  readonly right: Changes;
  /** Files both differ in from the default branch. */
  readonly shared: ReadonlyArray<string>;
}

interface Overlap {
  readonly path: string;
  readonly outcome: ReviewConflictFile["outcome"];
}

const nulRecords = (stdout: string) => stdout.split("\0").filter((record) => record !== "");

function parseWorktrees(stdout: string): ReadonlyArray<Worktree> {
  return stdout.split("\n\n").flatMap((record) => {
    const fields = record.split("\n");
    const value = (name: string) =>
      fields.find((field) => field.startsWith(`${name} `))?.slice(name.length + 1);
    const root = value("worktree");
    const head = value("HEAD");
    const gone = fields.some((field) => field === "prunable" || field.startsWith("prunable "));
    if (root === undefined || head === undefined || gone) return [];
    return [{ root, head, branch: value("branch")?.replace(/^refs\/heads\//, "") ?? null }];
  });
}

/**
 * Compares the checkouts that open threads of one repository work in and tries the merges between
 * them, uncommitted files included. The tries write to a temporary object directory and index, so
 * the repository and its checkouts stay as they are.
 */
export const makeConflictRadar = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const sql = yield* SqlClient.SqlClient;
  const git = yield* GitVcsDriver.GitVcsDriver;
  // One read at a time, so clients that ask together share the first one's work.
  const lock = Semaphore.makeUnsafe(1);
  const remembered = new Map<string, Changes>();
  const overlaps = new WeakMap<Changes, WeakMap<Changes, ReadonlyArray<Overlap>>>();

  const failure = (cwd: string, detail: string) => (cause: unknown) =>
    new GitCommandError({ operation: OPERATION, command: "git", cwd, detail, cause });

  const execute = (
    cwd: string,
    args: ReadonlyArray<string>,
    options: Pick<GitVcsDriver.ExecuteGitInput, "env" | "stdin" | "allowNonZeroExit"> = {},
  ) =>
    git.execute({
      operation: OPERATION,
      cwd,
      args: [...WORKSPACE_GIT_HARDENED_CONFIG_ARGS, ...args],
      maxOutputBytes: MAX_OUTPUT_BYTES,
      ...options,
    });
  const run = (...input: Parameters<typeof execute>) =>
    execute(...input).pipe(Effect.map((result) => result.stdout));
  const runLine = (...input: Parameters<typeof execute>) =>
    run(...input).pipe(Effect.map((stdout) => stdout.replace(/\n$/, "")));

  const listOpenThreadFolders = Effect.fn("conflictRadar.listOpenThreadFolders")(function* (
    cwd: string,
  ) {
    return yield* sql<{ readonly threadId: ThreadId; readonly folder: string }>`
      SELECT
        t.thread_id AS "threadId",
        COALESCE(json_extract(t.payload_json, '$.worktreePath'), p.workspace_root) AS "folder"
      FROM orchestration_v2_projection_threads t
      JOIN projection_projects p ON p.project_id = t.project_id
      WHERE t.deleted_at IS NULL
        AND t.archived_at IS NULL
        AND p.deleted_at IS NULL
        AND json_valid(t.payload_json)
        AND json_extract(t.payload_json, '$.settledOverride') IS NOT 'settled'
        AND json_extract(t.payload_json, '$.lineage.relationshipToParent') IS NOT 'subagent'
      ORDER BY t.updated_at DESC, t.thread_id
    `.pipe(
      NodeSqliteClient.readOnly,
      Effect.mapError(failure(cwd, "Could not list the open threads.")),
    );
  });

  /** The repository's worktrees that open threads work in, the most recently active first. */
  const findCheckouts = Effect.fn("conflictRadar.findCheckouts")(function* (
    cwd: string,
    worktrees: ReadonlyArray<Worktree>,
  ) {
    const found = new Map<
      string,
      { readonly worktree: Worktree; readonly threadIds: ThreadId[] }
    >();
    const worktreeByFolder = new Map<string, Worktree | null>();
    for (const { threadId, folder } of yield* listOpenThreadFolders(cwd)) {
      let worktree = worktreeByFolder.get(folder);
      if (worktree === undefined) {
        const real = yield* fileSystem.realPath(folder).pipe(Effect.option);
        const around = Option.isNone(real)
          ? []
          : worktrees
              .filter(({ root }) => isWithinRoot(path, real.value, root))
              .toSorted((left, right) => right.root.length - left.root.length);
        // A thread of a project with several repositories works in a folder that holds one
        // worktree of each. A folder holding more than one is not any thread's checkout.
        const inside =
          Option.isNone(real) || around.length > 0
            ? []
            : worktrees.filter(({ root }) => isWithinRoot(path, root, real.value));
        worktree = around[0] ?? (inside.length === 1 ? inside[0]! : null);
        worktreeByFolder.set(folder, worktree);
      }
      if (worktree === null) continue;
      const entry = found.get(worktree.root);
      if (entry) entry.threadIds.push(threadId);
      else found.set(worktree.root, { worktree, threadIds: [threadId] });
    }
    return [...found.values()];
  });

  /** The default branch with its local and remote commits: either can be ahead of the other. */
  const resolveDefaultBranch = Effect.fn("conflictRadar.resolveDefaultBranch")(function* (
    cwd: string,
    mainWorktreeBranch: string | null,
  ) {
    const remote = yield* git.resolvePrimaryRemoteName(cwd).pipe(Effect.orElseSucceed(() => null));
    const remoteDefault = remote === null ? null : yield* git.resolveDefaultBranchName(cwd, remote);
    const names =
      remoteDefault === null
        ? ["main", "master", ...(mainWorktreeBranch === null ? [] : [mainWorktreeBranch])]
        : [remoteDefault];
    for (const name of names) {
      const commits = yield* run(cwd, [
        "for-each-ref",
        "--format=%(objectname)",
        `refs/heads/${name}`,
        ...(remote === null ? [] : [`refs/remotes/${remote}/${name}`]),
      ]);
      if (commits !== "") return { name, commits: commits.trim().split("\n") };
    }
    return null;
  });

  const changedBetween = (
    cwd: string,
    from: string,
    to: string,
    options?: Parameters<typeof execute>[2],
  ) =>
    from === to
      ? Effect.succeed([])
      : run(cwd, ["diff-tree", "-r", "--no-renames", "--name-only", "-z", from, to], options).pipe(
          Effect.map(nulRecords),
        );

  const readChanges = Effect.fn("conflictRadar.readChanges")(function* (
    cwd: string,
    { root, head }: Worktree,
    defaultCommits: ReadonlyArray<string>,
  ) {
    const mergeBase = yield* runLine(cwd, ["merge-base", head, ...defaultCommits]);
    const status = yield* run(root, [
      "status",
      "--porcelain=v1",
      "-z",
      "--no-renames",
      "--untracked-files=all",
      "--ignore-submodules=dirty",
    ]);
    // A trailing slash is a nested repository, which belongs to no commit of this one.
    const files = nulRecords(status)
      .map((record) => record.slice(3))
      .filter((file) => !file.endsWith("/"));
    const stats = yield* Effect.forEach(
      files,
      (file) =>
        fileSystem.stat(path.join(root, file)).pipe(
          Effect.map((info) => ({
            size: Number(info.size),
            stamp: [
              Option.match(info.mtime, { onNone: () => 0, onSome: (date) => date.getTime() }),
              info.size,
              info.mode,
              Option.getOrElse(info.ino, () => 0),
            ].join(":"),
          })),
          Effect.orElseSucceed(() => ({ size: 0, stamp: "missing" })),
        ),
      { concurrency: 16 },
    );
    const stamp = [
      head,
      mergeBase,
      ...files.flatMap((file, index) => [file, stats[index]!.stamp]),
    ].join("\0");
    const known = remembered.get(root);
    if (known?.stamp === stamp) return known;
    const committed = yield* changedBetween(cwd, mergeBase, head);
    const changes: Changes = {
      root,
      head,
      stamp,
      paths: new Set([...committed, ...files]),
      uncommitted: new Map(files.map((file, index) => [file, stats[index]!.size])),
    };
    remembered.delete(root);
    remembered.set(root, changes);
    if (remembered.size > MAX_REMEMBERED_CHECKOUTS) {
      remembered.delete(remembered.keys().next().value!);
    }
    return changes;
  });

  /**
   * A commit of the checkout as it is on disk, for Git to merge. Uncommitted files that matter come
   * first; the others only help Git recognize a file that was moved.
   */
  const snapshot = Effect.fn("conflictRadar.snapshot")(function* (
    changes: Changes,
    shared: ReadonlySet<string>,
    env: NodeJS.ProcessEnv & { readonly GIT_INDEX_FILE: string },
  ) {
    const skipped = new Set<string>();
    if (changes.uncommitted.size === 0) return { commit: changes.head, skipped };
    const staged: string[] = [];
    let bytesLeft = MAX_HASHED_BYTES;
    const byImportance = [...changes.uncommitted].toSorted(
      ([left], [right]) => Number(shared.has(right)) - Number(shared.has(left)),
    );
    for (const [file, size] of byImportance) {
      if (size > bytesLeft) {
        skipped.add(file);
        continue;
      }
      bytesLeft -= size;
      staged.push(`${file}\0`);
    }
    // Writing an index runs the repository's post-index-change hook, and a split one would leave
    // its shared half in the checkout's Git folder.
    const config = ["-c", "core.hooksPath=/dev/null", "-c", "core.splitIndex=false"];
    yield* run(changes.root, [...config, "read-tree", changes.head], { env });
    yield* run(
      changes.root,
      [...config, "update-index", "--add", "--remove", "--replace", "-z", "--stdin"],
      { env, stdin: staged.join("") },
    );
    const tree = yield* runLine(changes.root, [...config, "write-tree"], { env });
    const commit = yield* runLine(changes.root, ["commit-tree", tree, "-p", changes.head], {
      env,
      stdin: "Conflict radar",
    });
    return { commit, skipped };
  });

  /** Old path by new path for files a commit moved since `base`. */
  const readMoves = (cwd: string, base: string, commit: string, env: NodeJS.ProcessEnv) =>
    run(cwd, ["diff-tree", "-r", "-M", "--diff-filter=R", "--name-status", "-z", base, commit], {
      env,
    }).pipe(
      Effect.map((stdout) => {
        const fields = nulRecords(stdout);
        return new Map(
          fields.flatMap((_, index) =>
            index % 3 === 0 ? [[fields[index + 2]!, fields[index + 1]!] as const] : [],
          ),
        );
      }),
    );

  const tryMerge = Effect.fn("conflictRadar.tryMerge")(function* (
    cwd: string,
    sides: readonly [
      { readonly commit: string; readonly skipped: ReadonlySet<string> },
      { readonly commit: string; readonly skipped: ReadonlySet<string> },
    ],
    shared: ReadonlyArray<string>,
    env: NodeJS.ProcessEnv,
  ) {
    const [left, right] = sides;
    const base = yield* runLine(cwd, ["merge-base", left.commit, right.commit], { env });
    // A branch cut from another thread's branch holds that one's changes without having made them.
    const [leftPaths, rightPaths] = yield* Effect.all([
      changedBetween(cwd, base, left.commit, { env }),
      changedBetween(cwd, base, right.commit, { env }),
    ]).pipe(Effect.map((lists) => lists.map((list) => new Set(list))));
    const touched = shared.filter(
      (file) =>
        (leftPaths!.has(file) || left.skipped.has(file)) &&
        (rightPaths!.has(file) || right.skipped.has(file)),
    );
    if (touched.length === 0) return [];
    const merge = yield* execute(
      cwd,
      [
        "merge-tree",
        "--write-tree",
        "--name-only",
        "--no-messages",
        "-z",
        left.commit,
        right.commit,
      ],
      { env, allowNonZeroExit: true },
    );
    // Git before 2.38 cannot merge without a checkout, and exits with another code.
    const tried = merge.exitCode === 0 || merge.exitCode === 1;
    const collided = new Set(merge.exitCode === 1 ? nulRecords(merge.stdout).slice(1) : []);
    // Git names a conflict in a moved file by its new path, which only one side has.
    if ([...collided].some((file) => !touched.includes(file))) {
      for (const side of sides) {
        for (const [to, from] of yield* readMoves(cwd, base, side.commit, env)) {
          if (collided.has(to)) collided.add(from);
        }
      }
    }
    return touched.map((file): Overlap => {
      const unread = left.skipped.has(file) || right.skipped.has(file);
      return {
        path: file,
        outcome: !tried || unread ? "unknown" : collided.has(file) ? "collides" : "merges",
      };
    });
  });

  const tryPairs = Effect.fn("conflictRadar.tryPairs")(function* (
    cwd: string,
    pairs: ReadonlyArray<Pair>,
  ) {
    const directory = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3code-radar-" });
    const objects = path.join(directory, "objects");
    yield* fileSystem.makeDirectory(objects);
    const repositoryObjects = path.resolve(
      yield* fileSystem.realPath(cwd),
      yield* runLine(cwd, ["rev-parse", "--git-path", "objects"]),
    );
    const env = {
      GIT_OBJECT_DIRECTORY: objects,
      // Quoted, so a path holding the list separator stays one entry.
      GIT_ALTERNATE_OBJECT_DIRECTORIES: `"${repositoryObjects.replace(/[\\"]/g, "\\$&")}"`,
      GIT_AUTHOR_NAME: "T3 Code",
      GIT_AUTHOR_EMAIL: "t3code@localhost",
      GIT_COMMITTER_NAME: "T3 Code",
      GIT_COMMITTER_EMAIL: "t3code@localhost",
    };
    const sharedByCheckout = new Map<Changes, Set<string>>();
    for (const { left, right, shared } of pairs) {
      for (const side of [left, right]) {
        const files = sharedByCheckout.get(side) ?? new Set();
        sharedByCheckout.set(side, files);
        for (const file of shared) files.add(file);
      }
    }
    const snapshots = new Map(
      yield* Effect.forEach(
        [...sharedByCheckout],
        ([changes, shared], index) =>
          snapshot(changes, shared, {
            ...env,
            GIT_INDEX_FILE: path.join(directory, `index-${index}`),
          }).pipe(
            Effect.option,
            Effect.map((result) => [changes, result] as const),
          ),
        { concurrency: 4 },
      ),
    );
    return yield* Effect.forEach(
      pairs,
      ({ left, right, shared }) =>
        Effect.all([
          Effect.fromOption(snapshots.get(left) ?? Option.none()),
          Effect.fromOption(snapshots.get(right) ?? Option.none()),
        ]).pipe(
          Effect.flatMap((sides) => tryMerge(cwd, sides, shared, env)),
          Effect.option,
        ),
      { concurrency: 4 },
    );
  }, Effect.scoped);

  /** The files both sides changed, per pair. A pair is tried again only after one side changed. */
  const comparePairs = Effect.fn("conflictRadar.comparePairs")(function* (
    cwd: string,
    checkouts: ReadonlyArray<Changes>,
  ) {
    const pairs = checkouts.flatMap((left, index) =>
      checkouts.slice(index + 1).map((right): Pair => ({
        left,
        right,
        shared: [...left.paths].filter((file) => right.paths.has(file)),
      })),
    );
    const untried = pairs.filter(
      ({ left, right, shared }) => shared.length > 0 && !overlaps.get(left)?.has(right),
    );
    const tried = untried.length === 0 ? [] : yield* tryPairs(cwd, untried);
    const failed = new Map<Pair, ReadonlyArray<Overlap>>();
    for (const [index, pair] of untried.entries()) {
      const result = tried[index]!;
      if (Option.isNone(result)) {
        // Not remembered: Git can fail on a file saved while it was read, and work the next time.
        failed.set(
          pair,
          pair.shared.map((file) => ({ path: file, outcome: "unknown" })),
        );
        continue;
      }
      const byRight = overlaps.get(pair.left) ?? new WeakMap();
      overlaps.set(pair.left, byRight.set(pair.right, result.value));
    }
    return pairs.map((pair) => ({
      ...pair,
      overlaps: failed.get(pair) ?? overlaps.get(pair.left)?.get(pair.right) ?? [],
    }));
  });

  const read = Effect.fn("conflictRadar.read")(
    function* (cwd: string) {
      const worktrees = parseWorktrees(yield* run(cwd, ["worktree", "list", "--porcelain"]));
      const found = yield* findCheckouts(cwd, worktrees);
      const defaultBranch = yield* resolveDefaultBranch(cwd, worktrees[0]?.branch ?? null);
      const compared = yield* Effect.forEach(
        found.slice(0, MAX_CHECKOUTS),
        ({ worktree, threadIds }) =>
          Effect.map(
            defaultBranch === null
              ? Effect.succeed(Option.none<Changes>())
              : Effect.option(readChanges(cwd, worktree, defaultBranch.commits)),
            (changes) => ({ worktree, threadIds, changes: Option.getOrNull(changes) }),
          ),
        { concurrency: 4 },
      );
      // In a fixed order: which thread was active last must not make a known pair look new.
      const pairs = yield* comparePairs(
        cwd,
        compared
          .flatMap(({ changes }) => (changes === null ? [] : [changes]))
          .toSorted((left, right) => (left.root < right.root ? -1 : 1)),
      );
      const files = new Map<
        string,
        {
          checkouts: Set<string>;
          collisions: Array<ReviewConflictFile["collisions"][number]>;
          unknown: boolean;
        }
      >();
      for (const { left, right, overlaps } of pairs) {
        for (const { path: file, outcome } of overlaps) {
          const entry = files.get(file) ?? { checkouts: new Set(), collisions: [], unknown: false };
          files.set(file, entry);
          entry.checkouts.add(left.root).add(right.root);
          if (outcome === "unknown") entry.unknown = true;
          if (outcome === "collides") {
            entry.collisions.push({ left: left.root, right: right.root });
          }
        }
      }
      const order = { collides: 0, unknown: 1, merges: 2 };
      const listed = [...files]
        .map(([file, { checkouts, collisions, unknown }]): ReviewConflictFile => ({
          path: file,
          checkouts: [...checkouts],
          outcome: collisions.length > 0 ? "collides" : unknown ? "unknown" : "merges",
          collisions,
        }))
        .toSorted(
          (left, right) =>
            order[left.outcome] - order[right.outcome] || (left.path < right.path ? -1 : 1),
        );
      return {
        defaultBranch: defaultBranch?.name ?? null,
        checkouts: compared.map(({ worktree, threadIds, changes }) => ({
          path: worktree.root,
          branch: worktree.branch,
          threadIds,
          changedFiles: changes?.paths.size ?? 0,
          readable: changes !== null,
        })),
        files: listed.slice(0, MAX_FILES),
        omittedCheckouts: found.length - compared.length,
        omittedFiles: Math.max(0, listed.length - MAX_FILES),
      } satisfies ReviewConflictRadarResult;
    },
    (effect, cwd) =>
      effect.pipe(
        Effect.catchTags({
          PlatformError: (cause) =>
            Effect.fail(failure(cwd, "Could not prepare the comparison.")(cause)),
        }),
        lock.withPermit,
      ),
  );

  return { read };
});
