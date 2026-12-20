import type {
  AgentInstructionFile,
  AgentInstructionsListInput,
  AgentInstructionsListResult,
  AgentInstructionsWriteInput,
  ProviderInstanceConfigMap,
} from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as DateTime from "effect/DateTime";
import * as Path from "effect/Path";

import { agentHomes } from "../provider/agentHomes.ts";
import { deriveProviderInstanceConfigMap } from "../provider/ProviderInstanceRegistryHydration.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as GitVcsDriver from "../vcs/GitVcsDriver.ts";
import * as KnownWorkspaces from "./KnownWorkspaces.ts";
import * as WorkspaceEntries from "./WorkspaceEntries.ts";
import * as WorkspaceFileSystem from "./WorkspaceFileSystem.ts";
import * as WorkspacePaths from "./WorkspacePaths.ts";

const INSTRUCTION_FILE_NAMES = ["CLAUDE.md", "AGENTS.md"];
const PROJECT_FILES = [...INSTRUCTION_FILE_NAMES, ".claude/CLAUDE.md"];
const MAX_FILES = 500;
/** Claude shortens a longer folder name and adds a hash to it. */
const CLAUDE_PROJECT_NAME_MAX_LENGTH = 200;

interface FoundFile {
  readonly file: AgentInstructionFile;
  /** The file's real path, checked to belong to its place; null when a link leads out of it. */
  readonly writePath: string | null;
}

/**
 * The files that tell agents how to work in a project: CLAUDE.md and AGENTS.md for the account, the
 * project and its folders, and Claude's memory of the project. Writing is for a person's explicit
 * action in a client: it is deliberately no MCP tool and no scheduled task, since these files steer
 * every agent that runs afterwards.
 */
export class AgentInstructions extends Context.Service<
  AgentInstructions,
  {
    /** Files that cannot be read are left out, as an agent would not be told them either. */
    readonly list: (
      input: AgentInstructionsListInput,
    ) => Effect.Effect<AgentInstructionsListResult>;
    /** Writes over exactly the version the caller read, and only to a file `list` offers. */
    readonly write: (
      input: AgentInstructionsWriteInput,
    ) => Effect.Effect<
      void,
      | WorkspaceFileSystem.WorkspaceFileSystemError
      | WorkspacePaths.WorkspacePathOutsideRootError
      | KnownWorkspaces.UnknownWorkspaceError
    >;
  }
>()("t3/workspace/AgentInstructions") {}

const make = Effect.gen(function* () {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const git = yield* GitVcsDriver.GitVcsDriver;
  const serverSettings = yield* ServerSettings.ServerSettingsService;
  const knownWorkspaces = yield* KnownWorkspaces.KnownWorkspaces;
  const workspaceEntries = yield* WorkspaceEntries.WorkspaceEntries;
  const workspaceFileSystem = yield* WorkspaceFileSystem.WorkspaceFileSystem;

  const realPath = (value: string) =>
    fileSystem.realPath(value).pipe(Effect.orElseSucceed(() => null));

  /** Instruction files below `cwd`, relative to it. Ignored files are no part of the project. */
  const listFolderFiles = Effect.fn("AgentInstructions.listFolderFiles")(function* (cwd: string) {
    const tracked = yield* git
      .execute({
        operation: "AgentInstructions.listFolderFiles",
        cwd,
        args: [
          "ls-files",
          "-z",
          "--cached",
          "--others",
          "--exclude-standard",
          "--",
          ...INSTRUCTION_FILE_NAMES.map((name) => `:(glob)**/${name}`),
        ],
      })
      .pipe(Effect.option);
    if (Option.isSome(tracked)) {
      return [...new Set(tracked.value.stdout.split("\0").filter((file) => file !== ""))];
    }
    return yield* workspaceEntries.list({ cwd }).pipe(
      Effect.map(({ entries }) =>
        entries.flatMap((entry) =>
          entry.kind === "file" && INSTRUCTION_FILE_NAMES.includes(path.basename(entry.path))
            ? [entry.path]
            : [],
        ),
      ),
      Effect.orElseSucceed((): ReadonlyArray<string> => []),
    );
  });

  /**
   * The folder Claude names after a project. It is the main worktree's, so every worktree of a
   * repository shares one memory, and the project's own outside Git.
   */
  // ponytail: ignores Claude's `autoMemoryDirectory` setting and names over 200 characters; read
  // the setting and match the hashed name if someone uses them.
  const claudeProjectName = Effect.fn("AgentInstructions.claudeProjectName")(function* (
    cwd: string,
  ) {
    const root = (yield* realPath(cwd)) ?? path.resolve(cwd);
    const answer = yield* git
      .execute({
        operation: "AgentInstructions.claudeProjectName",
        cwd: root,
        args: ["rev-parse", "--git-common-dir", "--show-toplevel"],
      })
      .pipe(Effect.option);
    const [commonDir, topLevel] = Option.isSome(answer) ? answer.value.stdout.split("\n") : [];
    const gitDir = commonDir ? path.resolve(root, commonDir) : null;
    const repository =
      gitDir !== null && path.basename(gitDir) === ".git" ? path.dirname(gitDir) : topLevel || root;
    const name = repository.replace(/[^a-zA-Z0-9]/g, "-");
    return name.length > CLAUDE_PROJECT_NAME_MAX_LENGTH ? null : name;
  });

  const describe = Effect.fnUntraced(function* (
    place: { readonly folder: string; readonly realFolder: string },
    name: string,
    scope: AgentInstructionFile["scope"],
  ) {
    const named = path.join(place.folder, name);
    const info = yield* fileSystem.stat(named).pipe(Effect.option);
    const real = yield* realPath(named);
    if (Option.isNone(info) || info.value.type !== "File" || real === null) return [];
    // A link may join two of these files, as a CLAUDE.md that is the project's AGENTS.md does.
    const belongs =
      KnownWorkspaces.isWithinRoot(path, real, place.realFolder) &&
      (scope === "memory"
        ? path.extname(real) === ".md"
        : INSTRUCTION_FILE_NAMES.includes(path.basename(real)));
    return [
      {
        file: {
          path: named,
          name,
          scope,
          byteLength: Number(info.value.size),
          modifiedAt: Option.getOrNull(Option.map(info.value.mtime, DateTime.fromDateUnsafe)),
          writable: belongs,
        },
        writePath: belongs ? real : null,
      } satisfies FoundFile,
    ];
  });

  const find = Effect.fn("AgentInstructions.find")(function* (cwd: string) {
    const homes = yield* serverSettings.getSettings.pipe(
      Effect.map(deriveProviderInstanceConfigMap),
      Effect.orElseSucceed((): ProviderInstanceConfigMap => ({})),
      Effect.flatMap(agentHomes),
      Effect.provideService(Path.Path, path),
    );
    const claudeHomes = [...new Set(homes.claude.map(({ folder }) => folder))];
    const found: Array<FoundFile> = [];
    const add = Effect.fnUntraced(function* (
      folder: string,
      names: ReadonlyArray<string>,
      scope: AgentInstructionFile["scope"],
      // Where the folder has to be, when its own links must not decide that.
      expected?: string,
    ) {
      const realFolder = yield* realPath(folder);
      if (realFolder === null || (expected !== undefined && realFolder !== expected)) return;
      const files = yield* Effect.forEach(
        names,
        (name) => describe({ folder, realFolder }, name, scope),
        { concurrency: 8 },
      );
      const known = new Set(found.map(({ file }) => file.path));
      found.push(...files.flat().filter(({ file }) => !known.has(file.path)));
    });

    for (const home of claudeHomes) yield* add(home, ["CLAUDE.md"], "user");
    for (const home of new Set(homes.codex)) yield* add(home, ["AGENTS.md"], "user");
    const root = path.resolve(cwd);
    yield* add(root, PROJECT_FILES, "project");
    const folderFiles = (yield* listFolderFiles(root))
      .filter((file) => !PROJECT_FILES.includes(file))
      .toSorted();
    yield* add(root, folderFiles.slice(0, MAX_FILES), "folder");
    const projectName = yield* claudeProjectName(root);
    let memoryFiles = 0;
    for (const home of projectName === null ? [] : claudeHomes) {
      const realHome = yield* realPath(home);
      if (realHome === null) continue;
      const below = ["projects", projectName!, "memory"];
      const folder = path.join(home, ...below);
      const names = (yield* fileSystem
        .readDirectory(folder)
        .pipe(Effect.orElseSucceed((): ReadonlyArray<string> => [])))
        .filter((name) => path.extname(name) === ".md")
        .toSorted();
      memoryFiles = Math.max(memoryFiles, names.length);
      yield* add(folder, names.slice(0, MAX_FILES), "memory", path.join(realHome, ...below));
    }
    return { found, truncated: Math.max(folderFiles.length, memoryFiles) > MAX_FILES };
  });

  const list: AgentInstructions["Service"]["list"] = Effect.fn("AgentInstructions.list")(
    function* (input) {
      const { found, truncated } = yield* find(input.cwd);
      return { files: found.map(({ file }) => file), truncated };
    },
  );

  const write: AgentInstructions["Service"]["write"] = Effect.fn("AgentInstructions.write")(
    function* (input) {
      yield* knownWorkspaces.assertContains(input.cwd);
      const target = (yield* find(input.cwd)).found.find(({ file }) => file.path === input.path);
      if (target === undefined) {
        return yield* new WorkspacePaths.WorkspacePathOutsideRootError({
          workspaceRoot: input.cwd,
          relativePath: input.path,
        });
      }
      if (target.writePath === null) {
        return yield* new WorkspaceFileSystem.WorkspaceFilePathEscapeError({
          workspaceRoot: input.cwd,
          relativePath: input.path,
          resolvedWorkspaceRoot: path.dirname(input.path),
          resolvedPath: (yield* realPath(input.path)) ?? input.path,
        });
      }
      yield* workspaceFileSystem.replaceVettedFile({
        cwd: input.cwd,
        relativePath: input.path,
        contents: input.contents,
        baseSha256: input.baseSha256,
        realPath: target.writePath,
      });
    },
  );

  return AgentInstructions.of({ list, write });
});

export const layer = Layer.effect(AgentInstructions, make);
