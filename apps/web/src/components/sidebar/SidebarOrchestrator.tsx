import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { type ScopedThreadRef, type ThreadId } from "@t3tools/contracts";
import { DEFAULT_SERVER_SETTINGS } from "@t3tools/contracts/settings";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT, useMessages } from "gt-react";
import { WaypointsIcon } from "lucide-react";
import type { MouseEvent } from "react";

import { contextMenuSourceOf } from "../../contextMenuSource";
import { cn, newThreadId } from "../../lib/utils";
import { readLocalApi } from "../../localApi";
import { resolveProjectDefaultProviderModelSelection } from "../../providerInstances";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import type { SidebarProjectSnapshot } from "../../sidebarProjectGrouping";
import { useSitesPageStore } from "../../sitesPageStore";
import { useThreadShell } from "../../state/entities";
import { environmentServerConfigsAtom, serverEnvironment } from "../../state/server";
import { threadEnvironment } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import { buildThreadRouteParams } from "../../threadRoutes";
import { useUiStateStore } from "../../uiStateStore";
import { projectLinksKey } from "../chat/ProjectLinks.logic";
import { THREAD_NOW_DOT, THREAD_NOW_LABEL, threadsNow } from "../threadsNow";
import { SidebarMenuButton, useSidebarMobile } from "../ui/sidebar";

/**
 * The thread that leads the project and hands its work to the others, between the services and them.
 * Always in the same place, it never goes to Settled. The first press starts it.
 */
export function SidebarOrchestrator({
  project,
  openThread,
}: {
  readonly project: SidebarProjectSnapshot;
  /** The thread on the page, or null. */
  readonly openThread: ScopedThreadRef | null;
}) {
  const gt = useGT();
  const m = useMessages();
  const navigate = useNavigate();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const { environmentId } = project;
  const key = projectLinksKey(project);
  const masterId = useAtomValue(serverEnvironment.settingsValueAtom(environmentId))?.projectMasters[
    key
  ];
  const master = useThreadShell(masterId ? scopeThreadRef(environmentId, masterId) : null);
  const visitedAt = useUiStateStore((state) => state.threadLastVisitedAtById);
  const updateSettings = useAtomCommand(serverEnvironment.updateSettings, {
    label: "save project orchestrator",
  });
  const createThread = useAtomCommand(threadEnvironment.create, {
    label: "start project orchestrator",
  });
  // What it says about itself counts even when it was settled by hand.
  const now = master
    ? threadsNow([{ ...master, archivedAt: null, settledAt: null }], visitedAt)[0]
    : undefined;

  const save = (threadId: ThreadId | null) =>
    updateSettings({ environmentId, input: { patch: { projectMasters: { [key]: threadId } } } });
  const show = (threadId: ThreadId) => {
    if (isMobile) setOpenMobile(false);
    useSitesPageStore.getState().show(null);
    void navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(scopeThreadRef(environmentId, threadId)),
    });
  };
  const start = async () => {
    const config = appAtomRegistry.get(environmentServerConfigsAtom).get(environmentId);
    const settings = config?.settings ?? DEFAULT_SERVER_SETTINGS;
    const { settings: own } = resolveProjectSettings(settings, project.id, project);
    const modelSelection =
      own.defaultModelSelection ??
      resolveProjectDefaultProviderModelSelection(config?.providers ?? [], settings, project.id);
    if (!modelSelection) return;
    const threadId = newThreadId();
    // Saved first, so its very first run already knows that it leads.
    const saved = await save(threadId);
    if (saved._tag !== "Success") return;
    const created = await createThread({
      environmentId,
      input: {
        threadId,
        projectId: project.id,
        title: gt`Orchestrator`,
        modelSelection,
        runtimeMode: own.defaultRuntimeMode,
        interactionMode: "default",
        branch: null,
        worktreePath: null,
      },
    });
    if (created._tag === "Success") show(threadId);
    else void save(null);
  };
  const openMenu = async (event: MouseEvent) => {
    const picked = await readLocalApi()
      ?.contextMenu.show(
        [
          { id: "new", label: gt`Start a new orchestrator`, icon: "plus" },
          { id: "release", label: gt`Make it an ordinary thread`, icon: "pin-off" },
        ] as const,
        { x: event.clientX, y: event.clientY },
        contextMenuSourceOf(event),
      )
      .catch(() => null);
    if (picked === "new") void start();
    else if (picked === "release") void save(null);
  };

  return (
    <SidebarMenuButton
      isActive={
        master !== null &&
        openThread?.environmentId === environmentId &&
        openThread.threadId === master.id
      }
      onClick={() => (master ? show(master.id) : void start())}
      onContextMenu={(event) => {
        if (!master) return;
        event.preventDefault();
        void openMenu(event);
      }}
    >
      <WaypointsIcon aria-hidden />
      <span className="flex-1 truncate">
        <T context="the thread that leads a project">Orchestrator</T>
      </span>
      {now ? (
        <span className="flex shrink-0 items-center gap-1.5 text-xs text-sidebar-muted-foreground">
          <span aria-hidden className={cn("size-2 rounded-full", THREAD_NOW_DOT[now.state])} />
          {m(THREAD_NOW_LABEL[now.state])}
        </span>
      ) : null}
    </SidebarMenuButton>
  );
}
