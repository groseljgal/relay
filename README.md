<p align="center">
  <img src="./assets/relay/icon.png" width="96" height="96" alt="Relay" />
</p>

<h1 align="center">Relay</h1>

<p align="center">A Mac app for working with Claude Code and Codex, several threads at a time.</p>

> **Relay is an unofficial fork of [T3 Code](https://github.com/pingdotgg/t3code).** It is not affiliated with, endorsed by or maintained by T3 Tools, Inc. For the official app, go to [t3.codes](https://t3.codes).

<p align="center">
  <img src="./assets/relay/app.png" width="100%" alt="Relay with one project open: its services, its threads grouped by what they need, and a conversation" />
</p>

I made Relay for my own work. T3 Code does the hard part: it runs the agents, keeps every thread and shows what they do. Relay changes how that looks and adds the things I kept missing.

## What is different from T3 Code

- **Threads are grouped by what they need.** First the ones waiting for you, then the ones working, then the rest.
- **Overlaps.** When two open threads change the same file, you see it before anything is merged, and whether Git can join the changes.
- **Memory.** One page with every instruction file the agents read and every note Claude wrote for itself.
- **While you were away.** Come back after ten minutes and one notice lists what finished.
- **Services in the project.** GitHub, Vercel, Supabase and Figma open as pages inside the app, next to the chat.
- **Only Claude and Codex.** Both run on the subscriptions you already have.
- **No usage reports.** T3 Code's analytics are off unless you switch them on yourself.
- **One look.** Black or light, one blue, the Allo typeface, and no theme picker.

[RELAY.md](./RELAY.md) lists every difference and why it is there.

## Build it

There is no download. Relay is built from source on a Mac with Apple silicon.

1. Set up the tools from [the development guide](./docs/operations/00_development.md): Node, Rust, the Xcode command line tools and `vp`.
2. Sign in to at least one agent with `claude auth login` or `codex login`.
3. Build the app:

```bash
vp i
node scripts/build-desktop-artifact.ts --platform mac --target dmg --arch arm64
```

The app lands in `release/`. It is not signed by Apple, so macOS asks before it opens it for the first time.

## What to expect

This is a personal project. It follows my needs, it changes without notice, and I do not offer support. Windows, Linux and the phone apps are still in the source because they come from T3 Code, but I do not build or test them.

The documentation in `docs/` is T3 Code's own and describes T3 Code.

## License

The source is under the [MIT License](./LICENSE), copyright T3 Tools, Inc. The T3 Code name, wordmark, logos and icons belong to T3 Tools, Inc. and are not covered by it; see [TRADEMARK.md](./TRADEMARK.md).

Some surfaces use measures from [Affect UI](https://affectui.com)'s free components (MIT). The typeface is [Allo](https://github.com/joshpuckett/allo) (OFL 1.1).
