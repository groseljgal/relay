# Relay

Relay is a personal fork of [T3 Code](https://github.com/pingdotgg/t3code) (MIT). It lives on the `relay` branch; `upstream` is T3 Code and is never pushed to.

## Updating

```bash
node scripts/relay-update.mjs
```

This merges the newest T3 Code release in a checkout of its own, then type-checks, tests and builds it there. The app in use and the `relay` branch stay as they are. When everything passed, quit Relay and run the same command with `--install`: it keeps a copy of the current app and its data in `~/.relay/previous`, then swaps the app. `--rollback` puts both back.

The script brings its own Node, Rust and `vp` from `~/.agents/tools/relay-ide-toolchain`, so it runs from any terminal.

If the merge stops on a conflict, resolve it in that checkout, commit, and run the command there with `--check`. Ask an agent to do it: point it at this file.

## What to keep when a file changed on both sides

Take T3 Code's side for behavior and Relay's side for the points below. A point that no longer fits the new code is worth redoing in its place, not forcing in.

- **Name.** Sources keep saying "T3 Code"; `scripts/lib/relay-brand.ts` renames it at build time. Never rename by hand.
- **Agents.** Only Claude and Codex are offered (`builtInDrivers.ts`).
- **Colors and shape.** `--frame`, `--background`, `--composer*` and `--popover` in `apps/web/src/index.css`, page content as cards, one blue (`--primary`). No theme picker.
- **Type.** Allo, upright variable file only, in `apps/web/src/allo.css`.
- **Icons.** Files in `apps/web/src/icons` replace lucide's icon of the same name everywhere (`apps/web/vite/relayIcons.ts`). To change one, replace its file.
- **Popups.** Menus, pickers, selects, popovers and tooltips share `dropdown-glass` and `popup-motion`. They slide 4px and fade, 250 ms in and 150 ms out, and never scale.
- **Motion from script** uses `useEnterOnChange`; marks that replace each other use `animate-mark-in`.
- **Panel motion is on by default here** and off in T3 Code, so its tests do not cover what moves. The composer must leave the middle once per send (`isWorking` for `resolveDraftHeroState` in `ChatView.tsx`): down, up and down again crashes Chromium's renderer.
- **Sky in the sidebar's corner** moves in steps, for a while after opening and under the pointer. A smooth endless fade cost a third of a core at rest.
- **Composer.** One-line pill that grows (`ComposerSurface.tsx`), with the stats shelf above it (`ComposerShelf.tsx`) and project, sites, model and permissions below.
- **Model menu.** `ComposerModelMenu.tsx`, short on purpose. T3 Code's full picker still serves Settings.
- **Usage** counts up: every number is what is used, never what is left.
- **Sites.** GitHub, Vercel, Supabase and Figma open in `SitesPanel.tsx`, apart from previews.
- **Right-click in the browser** adds a page, element or selection to the chat (`AttachContext.ts`). The place in the page comes from `before-mouse-event`; `context-menu` gives the place in the window.
- **Limits.** A thread whose agent runs out of its limit continues on the other one.
- **Mac apps.** Claude uses `native/mac-control`, Codex its own Computer Use. Both ask before each app.
- **Data** lives in `~/.relay`; analytics is off.
