// oxlint-disable effecttsgo/node-builtin-import -- hashes the versions a client sends
import * as NodeCrypto from "node:crypto";

import * as PlatformCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";

import * as ServerConfig from "../config.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as GitVcsDriver from "../vcs/GitVcsDriver.ts";
import * as AgentInstructions from "./AgentInstructions.ts";
import * as KnownWorkspaces from "./KnownWorkspaces.ts";
import * as WorkspaceEntries from "./WorkspaceEntries.ts";
import * as WorkspaceFileSystem from "./WorkspaceFileSystem.ts";
import * as WorkspacePaths from "./WorkspacePaths.ts";

const sha256 = (contents: string) => NodeCrypto.createHash("sha256").update(contents).digest("hex");

const layerTest = AgentInstructions.layer.pipe(
  Layer.provide(WorkspaceFileSystem.layer),
  Layer.provide(
    Layer.succeed(
      KnownWorkspaces.KnownWorkspaces,
      KnownWorkspaces.KnownWorkspaces.of({
        contains: () => Effect.succeed(true),
        assertContains: () => Effect.void,
      }),
    ),
  ),
  Layer.provide(WorkspaceEntries.layer),
  Layer.provide(WorkspacePaths.layer),
  Layer.provide(ServerSettings.ServerSettingsService.layerTest()),
  Layer.provideMerge(GitVcsDriver.layer),
  Layer.provide(ServerConfig.layerTest(process.cwd(), { prefix: "t3-agent-instructions-" })),
  Layer.provide(PlatformCrypto.layer),
  Layer.provideMerge(NodeServices.layer),
);

/** A home folder and a repository with a second worktree; `write` takes a path below either. */
const withProject = <A, E, R>(
  run: (project: {
    readonly home: string;
    readonly root: string;
    readonly worktree: string;
    readonly memory: string;
    readonly write: (file: string, contents: string) => Effect.Effect<void>;
    readonly git: (...args: ReadonlyArray<string>) => Effect.Effect<unknown>;
  }) => Effect.Effect<A, E, R>,
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const driver = yield* GitVcsDriver.GitVcsDriver;
    const base = yield* fs
      .makeTempDirectoryScoped({ prefix: "t3-agent-instructions-" })
      .pipe(Effect.flatMap((directory) => fs.realPath(directory)));
    const home = `${base}/home`;
    const root = `${base}/My App.v2`;
    const write = (file: string, contents: string) =>
      fs
        .makeDirectory(file.slice(0, file.lastIndexOf("/")), { recursive: true })
        .pipe(Effect.andThen(fs.writeFileString(file, contents)), Effect.orDie);
    const git = (...args: ReadonlyArray<string>) =>
      driver.execute({ operation: "agent-instructions-test", cwd: root, args }).pipe(Effect.orDie);
    yield* write(`${root}/AGENTS.md`, "project\n");
    yield* git("init", "-b", "main");
    yield* git("config", "user.name", "Agent instructions");
    yield* git("config", "user.email", "agent-instructions@example.test");
    yield* git("add", "-A");
    yield* git("commit", "-m", "init");
    yield* git("worktree", "add", `${base}/worktree`);
    return yield* run({
      home,
      root,
      worktree: `${base}/worktree`,
      memory: `${home}/.claude/projects/${root.replace(/[^a-zA-Z0-9]/g, "-")}/memory`,
      write,
      git,
    }).pipe(
      Effect.provideService(HostProcess.HomeDirectory, home),
      Effect.provideService(HostProcess.Environment, {}),
    );
  }).pipe(Effect.scoped, Effect.provide(layerTest));

it.effect("lists what agents are told at every level, and one memory for all worktrees", () =>
  withProject(({ home, worktree, memory, write }) =>
    Effect.gen(function* () {
      const instructions = yield* AgentInstructions.AgentInstructions;
      yield* write(`${home}/.claude/CLAUDE.md`, "everywhere\n");
      yield* write(`${home}/.codex/AGENTS.md`, "everywhere\n");
      yield* write(`${memory}/MEMORY.md`, "index\n");
      yield* write(`${memory}/notes.json`, "{}");
      yield* write(`${worktree}/apps/web/CLAUDE.md`, "web\n");
      yield* write(`${worktree}/.gitignore`, "vendor\n");
      yield* write(`${worktree}/vendor/AGENTS.md`, "not ours\n");

      const { files, truncated } = yield* instructions.list({ cwd: worktree });
      assert.deepStrictEqual(
        files.map(({ scope, name, byteLength, writable }) => [scope, name, byteLength, writable]),
        [
          ["user", "CLAUDE.md", 11, true],
          ["user", "AGENTS.md", 11, true],
          ["project", "AGENTS.md", 8, true],
          ["folder", "apps/web/CLAUDE.md", 4, true],
          ["memory", "MEMORY.md", 6, true],
        ],
      );
      assert.isFalse(truncated);
      assert.isTrue(files.every((file) => file.modifiedAt !== null));
    }),
  ),
);

it.effect("saves over the version that was read, and refuses any other", () =>
  withProject(({ root, memory, write }) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const instructions = yield* AgentInstructions.AgentInstructions;
      const path = `${memory}/MEMORY.md`;
      yield* write(path, "read\n");
      const save = (contents: string) =>
        instructions.write({ cwd: root, path, contents, baseSha256: sha256("read\n") });

      yield* write(path, "changed by Claude\n");
      assert.strictEqual((yield* Effect.flip(save("mine\n")))._tag, "WorkspaceFileChangedError");
      assert.strictEqual(yield* fs.readFileString(path), "changed by Claude\n");

      yield* write(path, "read\n");
      yield* save("mine\n");
      assert.strictEqual(yield* fs.readFileString(path), "mine\n");
    }),
  ),
);

it.effect("never writes anywhere else, through a link or by name", () =>
  withProject(({ home, root, memory, write }) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const instructions = yield* AgentInstructions.AgentInstructions;
      const outside = `${home}/outside/AGENTS.md`;
      yield* write(outside, "outside\n");
      yield* write(`${root}/README.md`, "outside\n");
      yield* write(`${root}/lib/.keep`, "");
      yield* fs.symlink(outside, `${root}/lib/AGENTS.md`);
      yield* fs.symlink(`${root}/README.md`, `${root}/lib/CLAUDE.md`);
      yield* fs.symlink(`${root}/AGENTS.md`, `${root}/CLAUDE.md`);
      // A memory folder that is itself a link leads out of Claude's folder too.
      yield* write(`${home}/outside/memory/MEMORY.md`, "outside\n");
      yield* fs.makeDirectory(memory.slice(0, memory.lastIndexOf("/")), { recursive: true });
      yield* fs.symlink(`${home}/outside/memory`, memory);

      const save = (path: string, base: string) =>
        instructions
          .write({ cwd: root, path, contents: "taken over\n", baseSha256: sha256(base) })
          .pipe(Effect.flip);
      for (const path of [`${root}/lib/AGENTS.md`, `${root}/lib/CLAUDE.md`]) {
        assert.strictEqual((yield* save(path, "outside\n"))._tag, "WorkspaceFilePathEscapeError");
      }
      for (const path of [
        outside,
        `${root}/README.md`,
        `${root}/lib/../lib/AGENTS.md`,
        `${memory}/MEMORY.md`,
      ]) {
        assert.strictEqual((yield* save(path, "outside\n"))._tag, "WorkspacePathOutsideRootError");
      }
      assert.strictEqual(yield* fs.readFileString(outside), "outside\n");
      assert.strictEqual(yield* fs.readFileString(`${root}/README.md`), "outside\n");

      // One of these files linked to another is still one of them.
      yield* instructions.write({
        cwd: root,
        path: `${root}/CLAUDE.md`,
        contents: "shared\n",
        baseSha256: sha256("project\n"),
      });
      assert.strictEqual(yield* fs.readFileString(`${root}/AGENTS.md`), "shared\n");
    }),
  ),
);
