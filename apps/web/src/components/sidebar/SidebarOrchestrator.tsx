import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { type ScopedThreadRef, type ThreadId } from "@t3tools/contracts";
import { DEFAULT_SERVER_SETTINGS } from "@t3tools/contracts/settings";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import { useNavigate } from "@tanstack/react-router";
import { n, part, plural, T, useGT } from "gt-react";
import { WaypointsIcon } from "lucide-react";
import { type MouseEvent, useRef } from "react";

import { contextMenuSourceOf } from "../../contextMenuSource";
import { cn, newThreadId } from "../../lib/utils";
import { readLocalApi } from "../../localApi";
import { resolveProjectDefaultProviderModelSelection } from "../../providerInstances";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import type { SidebarProjectSnapshot } from "../../sidebarProjectGrouping";
import { useSitesPageStore } from "../../sitesPageStore";
import { useQuietThreadShells, useThreadShell } from "../../state/entities";
import { environmentServerConfigsAtom, serverEnvironment } from "../../state/server";
import { threadEnvironment } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import { buildThreadRouteParams } from "../../threadRoutes";
import { useUiStateStore } from "../../uiStateStore";
import { resolveThreadLastVisitedAt } from "../Sidebar.logic";
import { findProjectLeads } from "../chat/ProjectLinks.logic";
import { type ThreadNowState, threadsNow } from "../threadsNow";
import { useSidebarMobile } from "../ui/sidebar";
import { stackedThreadToast, toastManager } from "../ui/toast";
import { useProjectLead } from "./projectLead";
import { resolveSidebarThreadStatus } from "./SidebarThreadRow";

/**
 * The thread that leads the project and hands its work to the others. It is a place in the project,
 * not one more thread, so it has a block and a shape of its own between the services and the
 * threads. It stays while they scroll and never goes to Settled. The first press starts it.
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
  const navigate = useNavigate();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const { environmentId } = project;
  const projectIds = project.memberProjectRefs
    .filter((member) => member.environmentId === environmentId)
    .map(({ projectId }) => projectId);
  const shells = useQuietThreadShells();
  const leads = useAtomValue(serverEnvironment.settingsValueAtom(environmentId))?.projectMasters;
  const masterId = findProjectLeads(leads ?? {}, projectIds, (id) =>
    shells.find((thread) => thread.environmentId === environmentId && thread.id === id),
  )[0]?.thread.id;
  const master = useThreadShell(masterId ? scopeThreadRef(environmentId, masterId) : null);
  const visitedAt = useUiStateStore((state) => state.threadLastVisitedAtById);
  const { setLead } = useProjectLead();
  const createThread = useAtomCommand(threadEnvironment.create, {
    label: "start project orchestrator",
  });
  // Read by the press itself: a second one can come before anything renders.
  const starting = useRef(false);
  const block = useRef<HTMLButtonElement>(null);
  const topStatus = master
    ? resolveSidebarThreadStatus(
        master,
        resolveThreadLastVisitedAt(
          master.lastVisitedAt,
          visitedAt[scopedThreadKey(scopeThreadRef(environmentId, master.id))],
        ),
        null,
        gt,
      ).topStatus
    : null;

  const show = (threadId: ThreadId) => {
    if (isMobile) setOpenMobile(false);
    useSitesPageStore.getState().show(null);
    void navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(scopeThreadRef(environmentId, threadId)),
    });
  };
  const start = async () => {
    if (starting.current) return;
    const config = appAtomRegistry.get(environmentServerConfigsAtom).get(environmentId);
    const settings = config?.settings ?? DEFAULT_SERVER_SETTINGS;
    const { settings: own } = resolveProjectSettings(settings, project.id, project);
    const modelSelection =
      own.defaultModelSelection ??
      resolveProjectDefaultProviderModelSelection(config?.providers ?? [], settings, project.id);
    if (!modelSelection) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title: gt`The orchestrator has no model to run on`,
          description: gt`Sign in to Claude or Codex under Settings, Providers.`,
        }),
      );
      return;
    }
    starting.current = true;
    const threadId = newThreadId();
    // Saved first, so its very first run already knows that it leads.
    const saved = await setLead(project, projectIds, threadId);
    const created =
      saved._tag === "Success"
        ? await createThread({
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
          })
        : saved;
    starting.current = false;
    // Another project may be open by now, and this block is gone with the one it belonged to.
    if (created._tag === "Success") {
      if (block.current?.isConnected) show(threadId);
    }
    // The one before keeps its place when a new one did not come to be.
    else if (saved._tag === "Success") void setLead(project, projectIds, masterId ?? null);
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
    else if (picked === "release") void setLead(project, projectIds, null);
  };

  const isActive =
    master !== null &&
    openThread?.environmentId === environmentId &&
    openThread.threadId === master.id;
  const now = threadsNow(
    shells.filter(
      (thread) =>
        thread.environmentId === environmentId &&
        thread.id !== masterId &&
        projectIds.includes(thread.projectId),
    ),
    visitedAt,
  );
  const count = (state: ThreadNowState) => now.filter((thread) => thread.state === state).length;
  const waiting = count("attention") + count("failed");
  const working = count("working");
  // What the threads it leads are up to, which is what one comes here for.
  const line = !master
    ? gt`Hands out your work`
    : waiting > 0
      ? gt`${plural(
          { count: waiting },
          { one: part`${n} thread needs you`, other: part`${n} threads need you` },
        )}`
      : working > 0
        ? gt`${plural(
            { count: working },
            { one: part`${n} thread working`, other: part`${n} threads working` },
          )}`
        : gt`No threads working`;

  return (
    <button
      ref={block}
      type="button"
      data-sidebar-orchestrator=""
      aria-current={isActive ? "page" : undefined}
      onClick={() => (master ? show(master.id) : void start())}
      onContextMenu={(event) => {
        if (!master) return;
        event.preventDefault();
        void openMenu(event);
      }}
    >
      <WaypointsIcon aria-hidden />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm font-semibold text-sidebar-foreground">
          <T context="the thread that leads a project">Orchestrator</T>
        </span>
        <span className="truncate text-xs text-secondary-label">{line}</span>
      </span>
      {topStatus ? (
        <span className={cn("shrink-0 text-xs font-medium", topStatus.className)}>
          {topStatus.label}
        </span>
      ) : null}
    </button>
  );
}
