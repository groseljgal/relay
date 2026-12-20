# Relay

Relay is a personal fork of [T3 Code](https://github.com/pingdotgg/t3code) (MIT). It lives on the `relay` branch; `upstream` is T3 Code and is never pushed to. `origin` is the public copy, [groseljgal/relay](https://github.com/groseljgal/relay), where the same branch is called `main`. It is pushed only when asked, and nothing private goes into a commit: no names of other projects, no local paths, no parked plans. GitHub Actions are switched off there, because the workflows are the ones that release T3 Code.

## Updating

```bash
node scripts/relay-update.mjs
```

This merges the newest T3 Code release in a checkout of its own, then type-checks, tests and builds it there. The app in use and the `relay` branch stay as they are. When everything passed, quit Relay and run the same command with `--install`: it keeps a copy of the current app and its data in `~/.relay/previous`, then swaps the app. `--rollback` puts both back.

The script brings its own Node, Rust and `vp` from `~/.agents/tools/relay-ide-toolchain`, so it runs from any terminal.

If the merge stops on a conflict, resolve it in that checkout, commit, and run the command there with `--check`. Ask an agent to do it: point it at this file.

## What to keep when a file changed on both sides

Take T3 Code's side for behavior and Relay's side for the points below. A point that no longer fits the new code is worth redoing in its place, not forcing in.

- **Name.** Sources keep saying "T3 Code"; `scripts/lib/relay-brand.ts` renames "T3" inside strings at build time. Never rename by hand. T3 Connect, T3 Chat and the T3 team keep their names, because they are T3's, and what needs them is hidden here. Branches start with `relay/`; `t3/` is still recognised. The project file is `relay.json`; a `t3.json` is not read, so a repository that has only that one needs it copied or linked.
- **Agents.** Only Claude and Codex are offered (`builtInDrivers.ts`).
- **Colors and shape.** `--frame`, `--background`, `--composer*` and `--popover` in `apps/web/src/index.css`: a black page, the sidebar one small step lighter, one blue (`--primary`). Page, side panel and terminal are cards with a 6px gap between them. That gap is also the divider you drag, marked by a short grip (`resize-grip.tsx`) and never by a line. No theme picker.
- **Materials.** `apps/web/src/relay-skin.css` lays rims, shadows, corners, buttons, fields, menus, dialogs, tooltips, keys and switches over T3 Code's parts by their `data-slot`. The measures come from Affect UI's free components (MIT). It is outside any layer, so it wins without touching those files; a class with `!` still beats it. Change the look there, not in the parts.
- **Notices** come from every project. T3 Code keeps those of other projects back while its sidebar is narrowed to one; here it always is.
- **Nested corners.** The radius outside is the radius of the control in the corner plus the gap between them, everywhere. A bar of controls uses `bar-*` (`bar-1` is 4px of padding and the radius to match; set `--bar-inner` when its controls are not at `--control-radius`). Popups are 14 around rows of 9 with 5 between; dialogs are 18 around cards of 14. `apps/web/test/nestedCorners.ts` measures it in tests; give a new surface with a control in its corner a line there.
- **Highlight under the pointer** is one shape that glides from row to row, never a fill on the row. Popups draw it on `.popup-scroll::before`. Everywhere else a list, tab row, switch or bar carries `data-glide` and its rows `data-glide-row` (the sidebar's own rows, toggles and command items are known already); the file tree has the same rule in `pierre-tree-theme.ts`. A new list gets the two attributes and no hover colour of its own.
- **Type.** Allo, upright variable file only, in `apps/web/src/allo.css`.
- **Icons.** Files in `apps/web/src/icons` replace lucide's icon of the same name everywhere (`apps/web/vite/relayIcons.ts`). To change one, replace its file. T3 Code draws most of them at 12 and 14px; one rule in `index.css` (`svg.lucide`) makes them 16px with a 1.5px line, so nothing has to be edited where they are used.
- **Insets.** In a bar, what stands at either end is as far from the side as from the top: 12px in a 40px bar. A narrow page keeps 32px on both sides. With the details card open, the chat is centered in what the card leaves.
- **Scrolling popups** use `popup-scroll`: the bar lives in the 4px edge that is there anyway, so rows never move when it appears.
- **Notices** are cards bottom right, above a docked composer, also those T3 Code lays over the conversation (`useNotice.ts`).
- **Tooltips and keys.** One tooltip, light on a light page and dark on a dark one, with the shortcut as a cap. Every key in the app is drawn by `kbd.tsx`.
- **Search fields** inside a panel or Settings have a fill of their own (`ghost` in `input-group.tsx`) and stand still while the list under them scrolls.
- **Popups.** Menus, pickers, selects, popovers and tooltips share `dropdown-glass` and `popup-motion`. They slide 4px and fade, 250 ms in and 150 ms out, and never scale.
- **Motion from script** uses `useEnterOnChange`; marks that replace each other use `animate-mark-in`.
- **Panel motion is on by default here** and off in T3 Code, so its tests do not cover what moves. The composer must leave the middle once per send (`isWorking` for `resolveDraftHeroState` in `ChatView.tsx`): down, up and down again crashes Chromium's renderer.
- **Starry night** (`NightSky`) is T3 Code's own drawing in Relay's blue, on the top left. Its stars twinkle in steps and rest while another app is in front. Anything smooth redraws at the display's rate: a third of a core at rest.
- **Sidebar.** Two columns: every project, then one icon each (`SidebarProjectRail.tsx`, dragged into any order) with the app's pages at the foot, and the open project's services and threads beside it. The list follows the project of the open thread (`useFollowedProjectStore`). The mark at the window's edge is as tall as the icon for the open project and 75% on hover. The bubble counts threads that are done, failed or waiting and not yet looked at. Rows share one set of measures (the "Sidebar" part of `relay-skin.css`): 34px or 60px tall, 10px corners, 10px in, one tone for hover and one for open. It is 19.5rem wide, never folds and cannot be dragged; only a narrow window puts it away. Search opens the command palette, so T3 Code's inline search in `Sidebar.tsx` is unreachable and stays there to keep merges clean. Threads of a project are T3 Code's two-line rows (`PROJECT_ROW_LAYOUT`), without the project.
- **Project folders** are made by dragging one project onto another. The order and the folders are kept on the device (`relay:project-rail`).
- **A project's chat.** The project's name in the sidebar opens it (`SidebarProjectName.tsx`): one lasting thread per project that hands each piece of work to a thread of its own. It has no row among the threads. Before its first message the page asks what is next, with the project's live threads under the composer; later they stand at the end of the conversation (`ThreadLiveRow.tsx`), so no notice appears about them while the chat is open. It is kept in `projectMasters` and found by the project it belongs to (`projectChat.ts`), because the key it was saved under changes when the folder gets a remote. Any thread can be given the role, and the project's menu starts the chat over. That it builds nothing itself is an instruction, not a lock.
- **Thread rows in a project** say the same things in the same places: title and time, then the agent with its model and T3 Code's own state, whose mark turns and whose time runs while the thread works. They are always grouped: what needs the user, what is working, the rest (`threadNeed` in `threadsNow.ts`). No card opens beside a row; the branch is in the details.
- **Overlaps.** The details card says when open threads changed the same file in separate copies, after Git tried the merge (`conflictRadar.ts`). It reads when a run starts or ends, never on a clock.
- **Dates** put the day before the month, in English too (`dateLocale`).
- **Composer.** One-line pill that grows (`ComposerSurface.tsx`), with the stats shelf above it (`ComposerShelf.tsx`) and project, model and permissions below. When the row gets narrow, the model keeps only its mark first, then the other labels go.
- **Model menu.** `ComposerModelMenu.tsx`, short on purpose. T3 Code's full picker still serves Settings.
- **Usage** counts up: every number is what is used, never what is left.
- **Connected services.** GitHub, Vercel, Supabase, Figma and what the user adds belong to a project (`projectLinks` in the settings, `ProjectLinks.logic.ts`) and open as a page over the thread (`SitesPage.tsx`), with the thread beside it if wanted. Never from the top right, never as a tab beside previews, no switcher inside and no close button: the same row or any thread goes back. Changing project keeps the service open on that project's page. The first visit to a project on Vercel, Supabase or Figma is saved as its page. GitHub pages load through its sign-in, or a private repository is a 404.
- **Conversation.** It runs on behind the counts over the composer and is cut behind the composer itself (`--scroll-clip-bottom`). T3 Code's rows, heights and behaviour, in Relay's surfaces: the steps of a run on one card, commands in mono, a panel per result, a permission as a card on a tray. The looks live in the "Conversation" part of `relay-skin.css`; rows must keep their height, because the list measures them.
- **Changing project or thread moves nothing.** Rows slide only within one list (`shelfLayoutKey` in `Sidebar.tsx`), a thread fades in where it stands (`useEnterOnChange`), and the thread's column is clipped instead of scrolled: lifting its content by 6px once gave it a scrollbar for 90ms, which narrowed everything.
- **Menus.** Rows keep one rhythm and the only gap stands before what cannot be taken back (`contextMenuFallback.ts`). One icon per action, the same in every menu; an icon a menu names must be in the list at the top of that file.
- **Phones** are drawn around the simulator and around a page at phone width only. A page at any other width stands free.
- **Files** in the right panel is an editor that saves as you type and never writes over a version it has not read. The tree starts hidden beside a chat, and a project taken off the sidebar is gone from "All projects" too.
- **End of an answer.** The message stands at the top while its answer grows. When it ends, the view stays where the reader is (`releaseSettledAnchor` in `useTimelineFollow.ts`); T3 Code jumps to the bottom.
- **Right-click in the browser** adds a page, element or selection to the chat (`AttachContext.ts`). The place in the page comes from `before-mouse-event`; `context-menu` gives the place in the window.
- **Limits.** A thread whose agent runs out of its limit continues on the other one.
- **Agents look at their own edits.** T3 Code forbids it unless asked, in the browser tools and in `orchestrationInstructions.ts`; Relay asks for it after a visible change to a running page.
- **Lead thread.** `projectMasters` in the settings names one thread per project, by the key of `projectLinks`. Its instructions (`PROJECT_LEAD_SECTION`) say to hand work to other threads, and the settlement sweep leaves it open.
- **Mac apps.** Claude uses `native/mac-control`, Codex its own Computer Use. Both ask before each app.
- **Data** lives in `~/.relay`; analytics is off.
