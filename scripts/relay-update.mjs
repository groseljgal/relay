// Brings a new T3 Code version into Relay without touching the Relay in use until it has proved itself.
// No option tries it in a checkout of its own, --install moves to what passed, --rollback goes back.
// RELAY.md says what to keep when the merge stops on a conflict.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";

const root = NodePath.resolve(NodePath.dirname(NodeURL.fileURLToPath(import.meta.url)), "..");
const trial = `${root} Update`;
const home = NodePath.join(NodeOS.homedir(), ".relay");
const previous = NodePath.join(home, "previous");
const app = "/Applications/Relay.app";
const bundleId = "dev.relay.ide";

// The Node, Rust and `vp` that T3 Code needs are kept apart from the ones this Mac uses elsewhere.
const toolchain = NodePath.join(NodeOS.homedir(), ".agents", "tools", "relay-ide-toolchain");
process.env.RUSTUP_HOME = NodePath.join(toolchain, "rustup");
process.env.CARGO_HOME = NodePath.join(toolchain, "cargo");
process.env.PATH = [
  NodePath.join(root, "node_modules", ".bin"),
  NodePath.join(toolchain, "node", "bin"),
  NodePath.join(toolchain, "cargo", "bin"),
  process.env.PATH,
].join(NodePath.delimiter);

const stop = (message) => {
  console.error(`\n${message}`);
  process.exit(1);
};
const run = (command, args, options = {}) =>
  NodeChildProcess.spawnSync(command, args, { cwd: root, stdio: "inherit", ...options }).status ===
  0;
const read = (command, args, options = {}) =>
  NodeChildProcess.spawnSync(command, args, {
    cwd: root,
    encoding: "utf8",
    ...options,
  }).stdout.trim();
const git = (...args) => read("git", args);
const step = (title) => console.log(`\n== ${title}`);

/** Stable releases only, newest last: `v0.1.17`, never a nightly. */
const releases = () =>
  git("tag", "--list", "v*", "--sort=version:refname")
    .split("\n")
    .filter((tag) => /^v\d+\.\d+\.\d+$/.test(tag));

function requireCleanRelay() {
  if (git("branch", "--show-current") !== "relay") stop("Run this on the relay branch.");
  if (git("status", "--porcelain") !== "") stop("Commit or stash your changes first.");
}

function requireClosedApp() {
  const open = read("osascript", ["-e", `application id "${bundleId}" is running`]);
  if (open === "true") stop("Quit Relay first, so its data is not copied halfway through a write.");
}

function tryUpdate() {
  requireCleanRelay();
  step("Looking for a new version");
  if (!run("git", ["fetch", "upstream", "--tags", "--quiet"])) stop("Could not reach T3 Code.");
  const newest = releases().at(-1);
  if (newest === undefined) stop("No released version found.");
  if (run("git", ["merge-base", "--is-ancestor", newest, "relay"], { stdio: "ignore" })) {
    console.log(`Relay already has ${newest}, the newest version.`);
    return;
  }
  const branch = `relay-update/${newest}`;
  if (NodeFS.existsSync(trial)) stop(`An update is already open in "${trial}". Finish it there.`);
  step(`Merging ${newest} in "${trial}"`);
  if (!run("git", ["worktree", "add", "-B", branch, trial, "relay"])) stop("Could not open it.");
  const inTrial = { cwd: trial };
  if (!run("git", ["merge", "--no-edit", newest], inTrial)) {
    const conflicts = read("git", ["diff", "--name-only", "--diff-filter=U"], inTrial);
    stop(
      `These files changed on both sides. Resolve them in "${trial}" (RELAY.md says what to keep), commit, then run this there with --check.\n\n${conflicts}`,
    );
  }
  check(trial);
}

function check(checkout) {
  const here = { cwd: checkout };
  step("Installing its packages");
  if (!run("vp", ["i"], here)) stop("Its packages did not install.");
  step("Types and lint");
  if (!run("vp", ["run", "check"], here)) stop("Types or lint fail. Relay itself is untouched.");
  step("Tests of what Relay changed");
  const tests = read("git", ["diff", "--name-only", "--diff-filter=AM", releases().at(-1)], here)
    .split("\n")
    .filter((file) => /\.test\.tsx?$/.test(file) && !file.includes(".browser."));
  if (tests.length > 0 && !run("vp", ["test", "run", ...tests], here))
    stop("Tests fail. Relay itself is untouched.");
  step("Building the app");
  const build = ["scripts/build-desktop-artifact.ts", "--platform", "mac", "--target", "dmg"];
  if (!run("node", [...build, "--arch", read("uname", ["-m"]) === "arm64" ? "arm64" : "x64"], here))
    stop("The app did not build. Relay itself is untouched.");
  console.log(
    "\nEverything passed. Relay you use is still the old one. To move to the new one, quit Relay and run:\n  node scripts/relay-update.mjs --install",
  );
}

function install() {
  requireCleanRelay();
  requireClosedApp();
  const release = NodePath.join(trial, "release");
  const archive = NodeFS.existsSync(release)
    ? NodeFS.readdirSync(release).find((file) => /^Relay-.*\.zip$/.test(file))
    : undefined;
  if (archive === undefined) stop("No tried version to install. Run this without --install first.");
  const branch = read("git", ["branch", "--show-current"], { cwd: trial });
  step("Keeping the current app and its data");
  NodeFS.rmSync(`${previous}.new`, { recursive: true, force: true });
  NodeFS.mkdirSync(`${previous}.new`, { recursive: true });
  const kept =
    run("ditto", [app, NodePath.join(`${previous}.new`, "Relay.app")]) &&
    run("ditto", [NodePath.join(home, "userdata"), NodePath.join(`${previous}.new`, "userdata")]);
  if (!kept) stop("Could not keep a copy, so nothing was changed.");
  NodeFS.writeFileSync(NodePath.join(`${previous}.new`, "commit"), git("rev-parse", "relay"));
  NodeFS.rmSync(previous, { recursive: true, force: true });
  NodeFS.renameSync(`${previous}.new`, previous);
  step("Installing the new one");
  if (!run("git", ["merge", "--ff-only", branch])) stop("The relay branch moved on meanwhile.");
  place((folder) => run("ditto", ["-x", "-k", NodePath.join(release, archive), folder]));
  run("git", ["worktree", "remove", "--force", trial]);
  console.log("\nDone. Open Relay. If anything is wrong: node scripts/relay-update.mjs --rollback");
}

/** Puts an app in place by swapping folders, so a failed copy never leaves half an app behind. */
function place(fill) {
  const staging = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "relay-install-"));
  const next = NodePath.join(staging, "Relay.app");
  if (!fill(staging) || !NodeFS.existsSync(next)) stop("The new app could not be unpacked.");
  // macOS ties Accessibility, Screen Recording and the keychain to the signature, so keep one.
  const identity = /"(Apple Development[^"]*)"/.exec(
    read("security", ["find-identity", "-v", "-p", "codesigning"]),
  )?.[1];
  if (identity !== undefined && !run("codesign", ["--force", "--sign", identity, next]))
    stop("The new app could not be signed.");
  const old = `${app}.old`;
  if (NodeFS.existsSync(app)) NodeFS.renameSync(app, old);
  if (!run("ditto", [next, app])) {
    NodeFS.rmSync(app, { recursive: true, force: true });
    NodeFS.renameSync(old, app);
    stop("The new app could not be copied. The old one is back.");
  }
  NodeFS.rmSync(old, { recursive: true, force: true });
  NodeFS.rmSync(staging, { recursive: true, force: true });
}

function rollback() {
  requireClosedApp();
  if (!NodeFS.existsSync(NodePath.join(previous, "Relay.app")))
    stop("No previous version is kept.");
  step("Putting the previous app and its data back");
  const userdata = NodePath.join(home, "userdata");
  // What happened since the update stays beside it; nothing is thrown away.
  const since = `${userdata}-after-update-${Date.now()}`;
  NodeFS.renameSync(userdata, since);
  if (!run("ditto", [NodePath.join(previous, "userdata"), userdata])) {
    NodeFS.rmSync(userdata, { recursive: true, force: true });
    NodeFS.renameSync(since, userdata);
    stop("The data copy failed. Nothing was changed.");
  }
  place((folder) =>
    run("ditto", [NodePath.join(previous, "Relay.app"), NodePath.join(folder, "Relay.app")]),
  );
  const commit = NodeFS.readFileSync(NodePath.join(previous, "commit"), "utf8");
  console.log(
    `\nDone. Open Relay. The code it was built from is ${commit}; the relay branch was left where it is.`,
  );
}

const mode = process.argv[2];
if (mode === "--install") install();
else if (mode === "--rollback") rollback();
else if (mode === "--check") check(root);
else if (mode === undefined) tryUpdate();
else stop("Use no option, --check, --install or --rollback.");
