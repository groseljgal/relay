import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/sql/SqlClient";
import { EventId, ProjectId, type ReviewRevertHunk, ThreadId } from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";

import * as ServerConfig from "../config.ts";
import * as ProjectStore from "../orchestration-v2/ProjectStore.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as GitVcsDriver from "../vcs/GitVcsDriver.ts";
import * as VcsDriverRegistry from "../vcs/VcsDriverRegistry.ts";
import * as VcsProcess from "../vcs/VcsProcess.ts";
import * as KnownWorkspaces from "../workspace/KnownWorkspaces.ts";
import * as ReviewService from "./ReviewService.ts";

function layer(input: {
  readonly workspaceRoot: string;
  readonly baseDir: string;
  readonly detectCalls?: Array<{ readonly cwd: string }>;
  readonly worktreesDirectory?: string;
  readonly previousWorktreesDirectories?: ReadonlyArray<string>;
  readonly projectRoots?: ReadonlyArray<string> | "unavailable";
  /** Tracked by the first project. */
  readonly trackedFolders?: ReadonlyArray<string>;
  readonly threadWorktrees?: ReadonlyArray<{
    worktreePath: string;
    deleted?: boolean;
    settled?: boolean;
  }>;
}) {
  const projectRoots = input.projectRoots ?? [];
  const sqlite = SqlitePersistence.layerMemory;
  const projectStore =
    projectRoots === "unavailable"
      ? Layer.effect(
          ProjectStore.ProjectStoreV2,
          Effect.map(ProjectStore.ProjectStoreV2, (store) =>
            ProjectStore.ProjectStoreV2.of({
              ...store,
              listShells: () =>
                Effect.fail(
                  new ProjectStore.ProjectStoreV2Error({ operation: "list", cause: "offline" }),
                ),
            }),
          ),
        ).pipe(Layer.provide(ProjectStore.layer), Layer.provide(sqlite))
      : Layer.effectDiscard(
          Effect.gen(function* () {
            const projects = yield* ProjectStore.ProjectStoreV2;
            for (const [index, root] of projectRoots.entries()) {
              const id = ProjectId.make(`project-${index}`);
              yield* projects.apply({
                aggregateKind: "project",
                aggregateId: id,
                sequence: 1,
                eventId: EventId.make(`event-review-project-${index}`),
                type: "project.created",
                occurredAt: "2026-01-01T00:00:00.000Z",
                commandId: null,
                causationEventId: null,
                correlationId: null,
                metadata: {},
                payload: {
                  projectId: id,
                  title: `Project ${index}`,
                  workspaceRoot: root,
                  ...(index === 0 && input.trackedFolders !== undefined
                    ? {
                        trackedFolders: input.trackedFolders.map((path) => ({
                          path,
                          name: path,
                        })),
                      }
                    : {}),
                  defaultModelSelection: null,
                  scripts: [],
                  createdAt: "2026-01-01T00:00:00.000Z",
                  updatedAt: "2026-01-01T00:00:00.000Z",
                },
              });
            }
          }),
        ).pipe(Layer.provideMerge(ProjectStore.layer), Layer.provide(sqlite));
  const serverConfig = ServerConfig.layerTest(input.workspaceRoot, input.baseDir);
  const gitDriver = GitVcsDriver.layer.pipe(
    Layer.provide(serverConfig),
    Layer.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
  );
  return ReviewService.layer.pipe(
    Layer.provide(KnownWorkspaces.layer),
    Layer.provide(
      Layer.effectDiscard(
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          for (const [index, thread] of (input.threadWorktrees ?? []).entries()) {
            yield* sql`
              INSERT INTO orchestration_v2_projection_threads (
                thread_id, project_id, title, default_provider, runtime_mode, interaction_mode,
                created_at, updated_at, deleted_at, payload_json
              ) VALUES (
                ${`thread-${index}`}, 'project-0', 'Thread', 'codex', 'full-access', 'default',
                '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z',
                ${thread.deleted ? "2026-01-02T00:00:00.000Z" : null},
                ${JSON.stringify({
                  worktreePath: thread.worktreePath,
                  settledOverride: thread.settled ? "settled" : null,
                })}
              )
            `;
          }
        }),
      ).pipe(Layer.provideMerge(sqlite)),
    ),
    Layer.provide(projectStore),
    Layer.provide(
      Layer.effect(
        VcsDriverRegistry.VcsDriverRegistry,
        Effect.map(VcsDriverRegistry.VcsDriverRegistry, (registry) =>
          VcsDriverRegistry.VcsDriverRegistry.of({
            ...registry,
            detect: (request) =>
              Effect.suspend(() => {
                input.detectCalls?.push({ cwd: request.cwd });
                return registry.detect(request);
              }),
          }),
        ),
      ).pipe(
        Layer.provide(VcsDriverRegistry.layer),
        Layer.provide(VcsProcess.layer),
        Layer.provide(serverConfig),
        Layer.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
      ),
    ),
    Layer.provide(gitDriver),
    Layer.provide(
      ServerSettings.ServerSettingsService.layerTest({
        worktreesDirectory: input.worktreesDirectory ?? "",
        previousWorktreesDirectories: [...(input.previousWorktreesDirectories ?? [])],
      }),
    ),
    Layer.provide(serverConfig),
    Layer.provide(NodeCrypto.layer),
    Layer.provideMerge(NodeServices.layer),
  );
}

const ORIGINAL = Array.from({ length: 30 }, (_, index) => `line ${index + 1}\n`);
const original = ORIGINAL.join("");
/** `original` with other text on some lines, by line number. */
const withLines = (changes: Readonly<Record<number, string>>) =>
  ORIGINAL.map((line, index) => changes[index + 1] ?? line).join("");

const replacedLine = (line: number, added: string): ReviewRevertHunk => ({
  oldStart: line - 3,
  oldCount: 7,
  newStart: line - 3,
  newCount: 7,
  removed: [`line ${line}`],
  added: [added],
});

const refusal = (error: object) => ("reason" in error ? error.reason : error);

/**
 * Runs a test in a throwaway repository whose first commit holds `a.txt` and `b.txt`. Each name in
 * `threads` is an open thread whose worktree belongs at `<worktrees>/<name>`; the test creates it.
 */
const withRepository = <A, E, R>(
  run: (repository: {
    readonly cwd: string;
    readonly worktrees: string;
    readonly review: ReviewService.ReviewService["Service"];
    readonly fs: FileSystem.FileSystem;
    readonly git: (...args: ReadonlyArray<string>) => Effect.Effect<string>;
    readonly write: (file: string, contents: string) => Effect.Effect<void>;
    readonly read: (file: string) => Effect.Effect<string>;
    /** Contents as staged; null when the index does not hold the file. */
    readonly staged: (file: string) => Effect.Effect<string | null>;
  }) => Effect.Effect<A, E, R>,
  threads: ReadonlyArray<{ readonly name: string; readonly settled?: boolean }> = [],
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const cwd = yield* fs.makeTempDirectoryScoped({ prefix: "t3-review-revert-" });
    // Git lists worktrees by their physical path, which the system's temp folder may not be.
    const worktrees = yield* fs
      .makeTempDirectoryScoped({ prefix: "t3-review-worktrees-" })
      .pipe(Effect.flatMap((directory) => fs.realPath(directory)));
    const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "t3-review-base-" });
    const services = Layer.mergeAll(
      layer({
        workspaceRoot: cwd,
        baseDir,
        projectRoots: [cwd],
        threadWorktrees: threads.map(({ name, settled }) => ({
          worktreePath: `${worktrees}/${name}`,
          ...(settled === undefined ? {} : { settled }),
        })),
      }),
      GitVcsDriver.layer.pipe(
        Layer.provide(ServerConfig.layerTest(cwd, baseDir)),
        Layer.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
      ),
    );
    return yield* Effect.gen(function* () {
      const driver = yield* GitVcsDriver.GitVcsDriver;
      const review = yield* ReviewService.ReviewService;
      const execute = (args: ReadonlyArray<string>, allowNonZeroExit = false) =>
        driver
          .execute({ operation: "ReviewService.test.git", cwd, args, allowNonZeroExit })
          .pipe(Effect.orDie);
      const git = (...args: ReadonlyArray<string>) =>
        execute(args).pipe(Effect.map((result) => result.stdout));
      const write = (file: string, contents: string) =>
        fs.writeFileString(`${cwd}/${file}`, contents).pipe(Effect.orDie);
      yield* git("init", "-b", "main");
      yield* git("config", "user.name", "ReviewService");
      yield* git("config", "user.email", "review@example.test");
      yield* write("a.txt", original);
      yield* write("b.txt", "other\n");
      yield* git("add", "-A");
      yield* git("commit", "-m", "init");
      return yield* run({
        cwd,
        worktrees,
        review,
        fs,
        git,
        write,
        read: (file) => fs.readFileString(`${cwd}/${file}`).pipe(Effect.orDie),
        staged: (file) =>
          execute(["show", `:${file}`], true).pipe(
            Effect.map((result) => (result.exitCode === 0 ? result.stdout : null)),
          ),
      });
    }).pipe(Effect.provide(services));
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer));

describe("ReviewService.getConflictRadar", () => {
  it.effect("tells colliding files from shared ones, uncommitted work included", () =>
    withRepository(
      ({ cwd, worktrees, review, fs, git, write }) =>
        Effect.gen(function* () {
          yield* write("moved.txt", original);
          yield* git("add", "-A");
          yield* git("commit", "-m", "another file");
          for (const name of ["one", "two", "done"]) {
            yield* git("worktree", "add", "-b", name, `${worktrees}/${name}`);
          }
          const save = (file: string, contents: string) =>
            fs.writeFileString(`${worktrees}/${file}`, contents);
          const commit = (name: string) =>
            git("-C", `${worktrees}/${name}`, "add", "-A").pipe(
              Effect.andThen(git("-C", `${worktrees}/${name}`, "commit", "-m", name)),
            );
          // a.txt: far apart. b.txt: the same line. new.txt: added twice. moved.txt: moved and edited.
          yield* save("one/a.txt", withLines({ 5: "one\n" }));
          yield* save("one/b.txt", "from one\n");
          yield* save("one/new.txt", "one\n");
          yield* fs.rename(`${worktrees}/one/moved.txt`, `${worktrees}/one/place.txt`);
          yield* save("one/place.txt", withLines({ 5: "one\n" }));
          yield* save("two/a.txt", withLines({ 20: "two\n" }));
          yield* save("two/b.txt", "from two\n");
          yield* commit("two");
          yield* save("two/moved.txt", withLines({ 5: "two\n" }));
          yield* save("two/new.txt", "two\n");
          yield* save("done/a.txt", withLines({ 5: "done\n" }));
          const state = Effect.all([
            git("-C", `${worktrees}/one`, "status", "--porcelain"),
            git("-C", `${worktrees}/two`, "status", "--porcelain"),
            git("count-objects", "-v"),
          ]);
          const before = yield* state;

          const radar = yield* review.getConflictRadar({ cwd });
          assert.strictEqual(radar.defaultBranch, "main");
          assert.deepStrictEqual(
            radar.checkouts.map(({ branch, threadIds, readable }) => [branch, threadIds, readable]),
            [
              ["one", [ThreadId.make("thread-0")], true],
              ["two", [ThreadId.make("thread-1")], true],
            ],
          );
          assert.deepStrictEqual(
            radar.files.map((file) => [file.path, file.outcome]),
            [
              ["b.txt", "collides"],
              ["moved.txt", "collides"],
              ["new.txt", "collides"],
              ["a.txt", "merges"],
            ],
          );
          assert.deepStrictEqual(radar.files[0]?.collisions, [
            { left: `${worktrees}/one`, right: `${worktrees}/two` },
          ]);
          assert.deepStrictEqual(yield* state, before);

          yield* save("one/b.txt", "from two\n");
          const after = yield* review.getConflictRadar({ cwd });
          assert.strictEqual(after.files.find((file) => file.path === "b.txt")?.outcome, "merges");
        }),
      [{ name: "one" }, { name: "two" }, { name: "done", settled: true }],
    ),
  );

  it.effect("does not blame a thread for changes it only inherited from another's branch", () =>
    withRepository(
      ({ cwd, worktrees, review, fs, git }) =>
        Effect.gen(function* () {
          yield* git("worktree", "add", "-b", "first", `${worktrees}/first`);
          yield* fs.writeFileString(`${worktrees}/first/a.txt`, withLines({ 5: "first\n" }));
          yield* git("-C", `${worktrees}/first`, "commit", "-am", "first");
          yield* git("worktree", "add", "-b", "next", `${worktrees}/next`, "first");
          yield* fs.writeFileString(`${worktrees}/next/a.txt`, withLines({ 5: "next\n" }));

          const inherited = yield* review.getConflictRadar({ cwd });
          assert.deepStrictEqual(
            inherited.checkouts.map((checkout) => checkout.changedFiles),
            [1, 1],
          );
          assert.deepStrictEqual(inherited.files, []);

          yield* fs.writeFileString(`${worktrees}/first/a.txt`, withLines({ 5: "again\n" }));
          const both = yield* review.getConflictRadar({ cwd });
          assert.deepStrictEqual(
            both.files.map((file) => [file.path, file.outcome]),
            [["a.txt", "collides"]],
          );
        }),
      [{ name: "first" }, { name: "next" }],
    ),
  );
});

describe("ReviewService.revertChange", () => {
  it.effect("puts a modified file back, staged or not, and undoes to the exact same state", () =>
    withRepository(({ cwd, review, fs, git, write, read, staged }) =>
      Effect.gen(function* () {
        const index = withLines({ 5: "staged\n" });
        const disk = withLines({ 5: "staged\n", 20: "not staged\n" });
        yield* write("a.txt", index);
        yield* git("add", "a.txt");
        yield* write("a.txt", disk);
        yield* fs.chmod(`${cwd}/a.txt`, 0o755);
        yield* write("b.txt", "still mine\n");
        const before = yield* git("status", "--porcelain");

        const target = { cwd, path: "a.txt", previousPath: null };
        const { undoToken } = yield* review.revertChange(target);
        assert.strictEqual(yield* read("a.txt"), original);
        assert.strictEqual(yield* staged("a.txt"), original);
        assert.strictEqual(yield* git("status", "--porcelain"), " M b.txt\n");

        yield* review.undoRevert({ cwd, undoToken });
        assert.strictEqual(yield* read("a.txt"), disk);
        assert.strictEqual(yield* staged("a.txt"), index);
        assert.strictEqual((yield* fs.stat(`${cwd}/a.txt`)).mode & 0o777, 0o755);
        assert.strictEqual(yield* git("status", "--porcelain"), before);
        assert.strictEqual(yield* read("b.txt"), "still mine\n");

        const again = yield* review.undoRevert({ cwd, undoToken }).pipe(Effect.flip);
        assert.strictEqual(refusal(again), "expired");
      }),
    ),
  );

  it.effect("brings a deleted file back and deletes it again on undo", () =>
    withRepository(({ cwd, review, fs, git, read }) =>
      Effect.gen(function* () {
        yield* git("rm", "a.txt");
        const target = { cwd, path: "a.txt", previousPath: null };
        const { undoToken } = yield* review.revertChange(target);
        assert.strictEqual(yield* read("a.txt"), original);
        assert.strictEqual(yield* git("status", "--porcelain"), "");

        yield* review.undoRevert({ cwd, undoToken });
        assert.isFalse(yield* fs.exists(`${cwd}/a.txt`));
        assert.strictEqual(yield* git("status", "--porcelain"), "D  a.txt\n");
      }),
    ),
  );

  it.effect("removes an untracked binary file and restores its exact bytes", () =>
    withRepository(({ cwd, review, fs }) =>
      Effect.gen(function* () {
        const bytes = [0, 255, 13, 10, 128, 0, 10];
        const file = "new folder/pic (1).bin";
        yield* fs.makeDirectory(`${cwd}/new folder`);
        yield* fs.writeFile(`${cwd}/${file}`, Uint8Array.from(bytes));
        yield* fs.writeFileString(`${cwd}/new folder/keep.txt`, "keep\n");
        const { undoToken } = yield* review.revertChange({ cwd, path: file, previousPath: null });
        assert.deepStrictEqual(yield* fs.readDirectory(`${cwd}/new folder`), ["keep.txt"]);

        yield* review.undoRevert({ cwd, undoToken });
        assert.deepStrictEqual(Array.from(yield* fs.readFile(`${cwd}/${file}`)), bytes);
      }),
    ),
  );

  it.effect.each([true, false])("undoes a rename, staged: %s", (stagedRename) =>
    withRepository(({ cwd, review, fs, git, write, read }) =>
      Effect.gen(function* () {
        const disk = withLines({ 5: "changed\n", 20: "also\n" });
        yield* fs.rename(`${cwd}/a.txt`, `${cwd}/c "d".txt`);
        yield* write('c "d".txt', disk);
        if (stagedRename) yield* git("add", "-A");
        const before = yield* git("status", "--porcelain", "-uall");
        const target = { cwd, path: 'c "d".txt', previousPath: "a.txt" };

        const hunk = yield* review.revertChange({ ...target, hunk: replacedLine(5, "changed") });
        assert.strictEqual(yield* read('c "d".txt'), withLines({ 20: "also\n" }));
        assert.isFalse(yield* fs.exists(`${cwd}/a.txt`));
        yield* review.undoRevert({ cwd, undoToken: hunk.undoToken });

        const { undoToken } = yield* review.revertChange(target);
        assert.strictEqual(yield* read("a.txt"), original);
        assert.strictEqual(yield* git("status", "--porcelain", "-uall"), "");

        yield* review.undoRevert({ cwd, undoToken });
        assert.strictEqual(yield* read('c "d".txt'), disk);
        assert.strictEqual(yield* git("status", "--porcelain", "-uall"), before);
      }),
    ),
  );

  it.effect("reverts one hunk and takes only that hunk out of the index", () =>
    withRepository(({ cwd, review, git, write, read, staged }) =>
      Effect.gen(function* () {
        // Line 12 is staged half-way, and the lines added above it shift the index off HEAD's
        // line numbers.
        const kept = { 2: "line 2\nmore\nmore\n", 25: "kept\n" };
        const index = withLines({ ...kept, 12: "half\n" });
        const disk = withLines({ ...kept, 12: "done\n" });
        yield* write("a.txt", index);
        yield* git("add", "a.txt");
        yield* write("a.txt", disk);

        const { undoToken } = yield* review.revertChange({
          cwd,
          path: "a.txt",
          previousPath: null,
          hunk: { ...replacedLine(12, "done"), newStart: 11 },
        });
        assert.strictEqual(yield* read("a.txt"), withLines(kept));
        assert.strictEqual(yield* staged("a.txt"), withLines(kept));

        yield* review.undoRevert({ cwd, undoToken });
        assert.strictEqual(yield* read("a.txt"), disk);
        assert.strictEqual(yield* staged("a.txt"), index);
      }),
    ),
  );

  it.effect("keeps a hidden whitespace change when it reverts the hunk around it", () =>
    withRepository(({ cwd, review, git, write, read, staged }) =>
      Effect.gen(function* () {
        yield* write("a.txt", withLines({ 10: "  line 10\n", 12: "done\n", 20: "\tline 20\n" }));
        yield* git("add", "a.txt");
        yield* review.revertChange({
          cwd,
          path: "a.txt",
          previousPath: null,
          hunk: { ...replacedLine(12, "done"), ignoreWhitespace: true },
        });
        const kept = withLines({ 10: "  line 10\n", 20: "\tline 20\n" });
        assert.strictEqual(yield* read("a.txt"), kept);
        assert.strictEqual(yield* staged("a.txt"), kept);
      }),
    ),
  );

  it.effect.each([
    { name: "its line changed again", contents: withLines({ 8: "newer\n" }) },
    { name: "it moved", contents: withLines({ 1: "x\ny\nline 1\n", 8: "seen\n" }) },
    { name: "it is gone", contents: original },
  ])("refuses a hunk when $name, and changes nothing", ({ contents }) =>
    withRepository(({ cwd, review, write, read }) =>
      Effect.gen(function* () {
        yield* write("a.txt", contents);
        const error = yield* review
          .revertChange({
            cwd,
            path: "a.txt",
            previousPath: null,
            hunk: replacedLine(8, "seen"),
          })
          .pipe(Effect.flip);
        assert.strictEqual(refusal(error), "changed");
        assert.strictEqual(yield* read("a.txt"), contents);
      }),
    ),
  );

  it.effect("refuses part of a file that is not UTF-8 instead of writing other bytes", () =>
    withRepository(({ cwd, review, fs, git, read }) =>
      Effect.gen(function* () {
        const latin1 = Uint8Array.from(withLines({ 5: "caf\u00e9\n" }), (char) =>
          char.charCodeAt(0),
        );
        yield* fs.writeFile(`${cwd}/a.txt`, latin1);
        yield* git("commit", "-am", "latin1");
        yield* fs.writeFileString(`${cwd}/a.txt`, original);
        const preview = yield* review.getDiffPreview({ cwd, sourceKind: "working-tree" });
        const removed = /^-(caf.*)$/m.exec(preview.sources[0]?.diff ?? "")?.[1] ?? "";
        const error = yield* review
          .revertChange({
            cwd,
            path: "a.txt",
            previousPath: null,
            hunk: { ...replacedLine(5, "line 5"), removed: [removed] },
          })
          .pipe(Effect.flip);
        assert.strictEqual(refusal(error), "unsupported");
        assert.strictEqual(yield* read("a.txt"), original);
      }),
    ),
  );

  it.effect("refuses every path git does not list as changed", () =>
    withRepository(({ cwd, review, fs, write, read }) =>
      Effect.gen(function* () {
        const outside = yield* fs.makeTempDirectoryScoped({ prefix: "t3-review-outside-" });
        yield* fs.writeFileString(`${outside}/file.txt`, "outside\n");
        yield* write(".gitignore", ".env\n");
        yield* write(".env", "SECRET=1\n");
        for (const path of [".env", "b.txt", `${outside}/file.txt`, ".git/config", "*"]) {
          const result = yield* review
            .revertChange({ cwd, path, previousPath: null })
            .pipe(Effect.exit);
          assert.strictEqual(result._tag, "Failure", path);
        }
        assert.strictEqual(yield* read(".env"), "SECRET=1\n");
        assert.strictEqual(yield* read(".gitignore"), ".env\n");
        assert.strictEqual(yield* fs.readFileString(`${outside}/file.txt`), "outside\n");
      }),
    ),
  );

  it.effect("refuses a file reached through a linked folder", () =>
    withRepository(({ cwd, review, fs, git, write }) =>
      Effect.gen(function* () {
        yield* fs.makeDirectory(`${cwd}/dir`);
        yield* write("dir/file.txt", "inside\n");
        yield* git("add", "-A");
        yield* git("commit", "-m", "dir");
        const outside = yield* fs.makeTempDirectoryScoped({ prefix: "t3-review-outside-" });
        yield* fs.remove(`${cwd}/dir`, { recursive: true });
        yield* fs.symlink(outside, `${cwd}/dir`);
        const error = yield* review
          .revertChange({ cwd, path: "dir/file.txt", previousPath: null })
          .pipe(Effect.flip);
        assert.strictEqual(refusal(error), "unsupported");
        assert.strictEqual(yield* fs.readLink(`${cwd}/dir`), outside);
        assert.deepStrictEqual(yield* fs.readDirectory(outside), []);
      }),
    ),
  );

  it.effect("refuses an undo once the file has moved on", () =>
    withRepository(({ cwd, review, write, read }) =>
      Effect.gen(function* () {
        yield* write("a.txt", withLines({ 5: "changed\n" }));
        const target = { cwd, path: "a.txt", previousPath: null };
        const { undoToken } = yield* review.revertChange(target);
        yield* write("a.txt", withLines({ 9: "newer work\n" }));
        const error = yield* review.undoRevert({ cwd, undoToken }).pipe(Effect.flip);
        assert.strictEqual(refusal(error), "changed");
        assert.strictEqual(yield* read("a.txt"), withLines({ 9: "newer work\n" }));
      }),
    ),
  );
});

describe("ReviewService", () => {
  it.effect("rejects diff preview cwd outside the configured workspace roots", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const workspaceRoot = yield* fs.makeTempDirectoryScoped({ prefix: "t3-review-workspace-" });
      const outsideRoot = yield* fs.makeTempDirectoryScoped({ prefix: "t3-review-outside-" });
      const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "t3-review-base-" });
      const detectCalls: Array<{ readonly cwd: string }> = [];

      const error = yield* Effect.gen(function* () {
        const review = yield* ReviewService.ReviewService;
        return yield* review.getDiffPreview({ cwd: outsideRoot }).pipe(Effect.flip);
      }).pipe(Effect.provide(layer({ workspaceRoot, baseDir, detectCalls })));

      assert.strictEqual(error._tag, "VcsRepositoryDetectionError");
      assert.strictEqual(error.operation, "ReviewService.getDiffPreview");
      assert.match(
        "detail" in error ? error.detail : "",
        /must stay within the configured workspace root/,
      );
      assert.deepStrictEqual(detectCalls, []);
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect.skipIf(HostProcess.Platform.defaultValue() === "win32")(
    "allows previous custom worktree locations but never a filesystem root",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const workspaceRoot = yield* fs.makeTempDirectoryScoped({ prefix: "t3-review-workspace-" });
        const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "t3-review-base-" });
        const previous = yield* fs.makeTempDirectoryScoped({ prefix: "t3-review-old-worktrees-" });
        const outsideRoot = yield* fs.makeTempDirectoryScoped({ prefix: "t3-review-outside-" });

        const result = yield* Effect.gen(function* () {
          const review = yield* ReviewService.ReviewService;
          return yield* review.getDiffPreview({ cwd: previous });
        }).pipe(
          Effect.provide(
            layer({
              workspaceRoot,
              baseDir,
              worktreesDirectory: "/",
              previousWorktreesDirectories: [previous],
            }),
          ),
        );
        assert.strictEqual(result.cwd, previous);

        const rootLink = `${baseDir}/root-link`;
        yield* fs.symlink("/", rootLink);
        for (const worktreesDirectory of ["/", rootLink]) {
          const error = yield* Effect.gen(function* () {
            const review = yield* ReviewService.ReviewService;
            return yield* review.getDiffPreview({ cwd: outsideRoot }).pipe(Effect.flip);
          }).pipe(Effect.provide(layer({ workspaceRoot, baseDir, worktreesDirectory })));
          assert.strictEqual(error._tag, "VcsRepositoryDetectionError");
        }
      }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect("allows registered project roots outside the server cwd", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const workspaceRoot = yield* fs.makeTempDirectoryScoped({ prefix: "t3-review-workspace-" });
      const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "t3-review-base-" });
      const projectRoot = yield* fs.makeTempDirectoryScoped({ prefix: "t3-review-project-" });
      const projectChild = `${projectRoot}/packages/app`;
      yield* fs.makeDirectory(projectChild, { recursive: true });
      const sibling = `${projectRoot}-sibling`;
      yield* fs.makeDirectory(sibling);
      yield* Effect.addFinalizer(() => fs.remove(sibling, { recursive: true }).pipe(Effect.ignore));

      const review = (cwd: string, projectRoots: ReadonlyArray<string> | "unavailable") =>
        Effect.gen(function* () {
          const service = yield* ReviewService.ReviewService;
          return yield* service.getDiffPreview({ cwd });
        }).pipe(Effect.provide(layer({ workspaceRoot, baseDir, projectRoots })));

      assert.strictEqual((yield* review(projectRoot, [projectRoot])).cwd, projectRoot);
      assert.strictEqual((yield* review(projectChild, [projectRoot])).cwd, projectChild);
      const dottedChild = `${projectRoot}/..feature`;
      yield* fs.makeDirectory(dottedChild);
      assert.strictEqual((yield* review(dottedChild, [projectRoot])).cwd, dottedChild);
      for (const [cwd, projectRoots] of [
        [sibling, [projectRoot]],
        [projectRoot, []],
        [projectRoot, "unavailable"],
      ] as const) {
        const error = yield* review(cwd, projectRoots).pipe(Effect.flip);
        assert.strictEqual(error._tag, "VcsRepositoryDetectionError");
      }
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect("allows a project's tracked folders outside the project folder", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const workspaceRoot = yield* fs.makeTempDirectoryScoped({ prefix: "t3-review-workspace-" });
      const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "t3-review-base-" });
      const projectRoot = yield* fs.makeTempDirectoryScoped({ prefix: "t3-review-project-" });
      const outside = yield* fs.makeTempDirectoryScoped({ prefix: "t3-review-tracked-" });
      const repository = `${outside}/api`;
      const nested = `${repository}/src`;
      const untracked = `${outside}/web`;
      const linked = `${outside}/api-link`;
      const missing = `${outside}/gone`;
      yield* fs.makeDirectory(nested, { recursive: true });
      yield* fs.makeDirectory(untracked);
      yield* fs.symlink(repository, linked);

      const review = (
        cwd: string,
        trackedFolders: ReadonlyArray<string>,
        projectRoots: ReadonlyArray<string> = [projectRoot],
      ) =>
        Effect.gen(function* () {
          const service = yield* ReviewService.ReviewService;
          return yield* service.getDiffPreview({ cwd });
        }).pipe(Effect.provide(layer({ workspaceRoot, baseDir, projectRoots, trackedFolders })));

      assert.strictEqual((yield* review(repository, [repository])).cwd, repository);
      assert.strictEqual((yield* review(nested, [repository])).cwd, nested);
      // Tracked under a symlink's name, reached by the real path, and the reverse.
      assert.strictEqual((yield* review(repository, [linked])).cwd, repository);
      assert.strictEqual((yield* review(linked, [repository])).cwd, linked);
      // A tracked folder that is gone stays known, as a missing project folder does.
      assert.strictEqual((yield* review(missing, [missing])).cwd, missing);
      for (const [cwd, trackedFolders, projectRoots] of [
        [untracked, [repository], [projectRoot]],
        [outside, [repository], [projectRoot]],
        [repository, [], [projectRoot]],
        // A deleted project is no longer listed, and its tracked folders go with it.
        [repository, [repository], []],
      ] as const) {
        const error = yield* review(cwd, trackedFolders, projectRoots).pipe(Effect.flip);
        assert.strictEqual(error._tag, "VcsRepositoryDetectionError");
      }
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect("allows the worktree a thread is bound to, and nothing else outside the project", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const workspaceRoot = yield* fs.makeTempDirectoryScoped({ prefix: "t3-review-workspace-" });
      const baseDir = yield* fs.makeTempDirectoryScoped({ prefix: "t3-review-base-" });
      const project = yield* fs.makeTempDirectoryScoped({ prefix: "t3-review-project-" });
      const worktreesParent = yield* fs.makeTempDirectoryScoped({ prefix: "t3-review-worktrees-" });
      const bound = `${worktreesParent}/bound`;
      const deleted = `${worktreesParent}/deleted`;
      const unbound = yield* fs.makeTempDirectoryScoped({ prefix: "t3-review-unbound-" });
      const claimed = yield* fs.makeTempDirectoryScoped({ prefix: "t3-review-claimed-" });

      yield* Effect.gen(function* () {
        const git = yield* GitVcsDriver.GitVcsDriver;
        const run = (...args: ReadonlyArray<string>) =>
          git.execute({ operation: "ReviewService.test.git", cwd: project, args });
        yield* run("init", "-b", "main");
        yield* run(
          "-c",
          "user.name=ReviewService",
          "-c",
          "user.email=review@example.test",
          "commit",
          "--allow-empty",
          "-m",
          "init",
        );
        yield* run("worktree", "add", "--detach", bound);
        yield* run("worktree", "add", "--detach", deleted);
      }).pipe(
        Effect.provide(
          GitVcsDriver.layer.pipe(
            Layer.provide(ServerConfig.layerTest(workspaceRoot, baseDir)),
            Layer.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
          ),
        ),
      );
      yield* fs.makeDirectory(`${bound}/sub`);

      const review = (cwd: string) =>
        Effect.gen(function* () {
          const service = yield* ReviewService.ReviewService;
          return yield* service.getDiffPreview({ cwd });
        }).pipe(
          Effect.provide(
            layer({
              workspaceRoot,
              baseDir,
              projectRoots: [project],
              threadWorktrees: [
                { worktreePath: bound },
                { worktreePath: claimed },
                { worktreePath: deleted, deleted: true },
                { worktreePath: "t3-review-relative" },
                { worktreePath: "/" },
              ],
            }),
          ),
        );

      for (const cwd of [bound, `${bound}/sub`]) {
        assert.strictEqual((yield* review(cwd)).cwd, cwd);
      }
      for (const cwd of [deleted, unbound, claimed, `${process.cwd()}/t3-review-relative`]) {
        const error = yield* review(cwd).pipe(Effect.flip);
        assert.strictEqual(error._tag, "VcsRepositoryDetectionError");
      }
    }).pipe(Effect.provide(NodeServices.layer)),
  );
});
