import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef, ThreadId } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { EllipsisIcon } from "lucide-react";
import { useRef } from "react";

import { contextMenuSourceOf } from "../../contextMenuSource";
import type { SidebarProjectSnapshot } from "../../sidebarProjectGrouping";
import { useSitesPageStore } from "../../sitesPageStore";
import { useThreadShell } from "../../state/entities";
import { environmentServerConfigsAtom } from "../../state/server";
import { buildThreadRouteParams } from "../../threadRoutes";
import { useUiStateStore } from "../../uiStateStore";
import { resolveThreadLastVisitedAt } from "../Sidebar.logic";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { useSidebarMobile } from "../ui/sidebar";
import { readProjectChat, useProjectChat } from "./projectChat";
import { resolveSidebarThreadStatus, ThreadTopStatusLabel } from "./SidebarThreadRow";

/** The project's name. Pressing it opens the project's chat, the first time by starting it. */
export function SidebarProjectName({
  project,
  openThread,
  onOpenMenu,
}: {
  readonly project: SidebarProjectSnapshot;
  /** The thread on the page, or null. */
  readonly openThread: ScopedThreadRef | null;
  readonly onOpenMenu: (
    project: SidebarProjectSnapshot,
    position: { x: number; y: number },
    source: ReturnType<typeof contextMenuSourceOf>,
  ) => void;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const { environmentId, displayName } = project;
  // Read again whenever the settings name another chat.
  useAtomValue(environmentServerConfigsAtom);
  const chatId = project.isScratch ? undefined : readProjectChat(project);
  const chat = useThreadShell(chatId ? scopeThreadRef(environmentId, chatId) : null);
  const visitedAt = useUiStateStore((state) => state.threadLastVisitedAtById);
  const { start } = useProjectChat();
  const name = useRef<HTMLButtonElement>(null);
  const isOpen =
    chatId !== undefined &&
    openThread?.environmentId === environmentId &&
    openThread.threadId === chatId;
  const state =
    chat && !isOpen
      ? resolveSidebarThreadStatus(
          chat,
          resolveThreadLastVisitedAt(
            chat.lastVisitedAt,
            visitedAt[scopedThreadKey(scopeThreadRef(environmentId, chat.id))],
          ),
          null,
          gt,
        )
      : null;

  const show = (threadId: ThreadId) => {
    if (isMobile) setOpenMobile(false);
    useSitesPageStore.getState().show(null);
    void navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(scopeThreadRef(environmentId, threadId)),
    });
  };
  const open = async () => {
    if (chatId) return show(chatId);
    const started = await start(project);
    // Another project may be open by now, and this name is gone with it.
    if (started && name.current?.isConnected) show(started);
  };

  if (project.isScratch)
    return (
      <span className="block truncate px-(--sidebar-row-content-inset) text-base font-semibold text-sidebar-foreground">
        {displayName}
      </span>
    );
  return (
    <div data-glide="" className="group/project-name relative min-w-0 flex-1">
      <button
        ref={name}
        type="button"
        data-glide-row=""
        data-sidebar-project-name=""
        aria-current={isOpen ? "page" : undefined}
        className="flex w-full min-w-0 cursor-pointer items-center gap-2 text-base font-semibold text-sidebar-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset aria-[current]:bg-sidebar-row-active"
        onClick={() => void open()}
        onContextMenu={(event) => {
          event.preventDefault();
          onOpenMenu(project, { x: event.clientX, y: event.clientY }, contextMenuSourceOf(event));
        }}
      >
        <span className="min-w-0 flex-1 truncate text-start">{displayName}</span>
        {chat && state?.topStatus ? (
          <span className="shrink-0 text-xs group-hover/project-name:opacity-0">
            <ThreadTopStatusLabel topStatus={state.topStatus} status={state.status} thread={chat} />
          </span>
        ) : null}
      </button>
      <span className="absolute inset-y-0 end-1 flex items-center opacity-0 focus-within:opacity-100 group-hover/project-name:opacity-100 pointer-coarse:opacity-100">
        <SharedTooltipTrigger
          label={gt`Options for ${{ project: displayName }}`}
          render={
            <Button
              size="icon-xs"
              variant="ghost-muted"
              aria-haspopup="menu"
              aria-label={gt`Options for ${{ project: displayName }}`}
              onClick={(event) => {
                const { left, bottom } = event.currentTarget.getBoundingClientRect();
                onOpenMenu(project, { x: left, y: bottom + 4 }, contextMenuSourceOf(event));
              }}
            />
          }
        >
          <EllipsisIcon aria-hidden />
        </SharedTooltipTrigger>
      </span>
    </div>
  );
}
