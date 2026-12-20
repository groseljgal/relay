import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { groupIconFallbacks } from "@t3tools/client-runtime/state/project-grouping";
import type { ContextMenuSource } from "@t3tools/contracts";
import { useGT, useMessages } from "gt-react";
import { PlusIcon } from "lucide-react";
import { type ReactNode, useState } from "react";

import { cn } from "~/lib/utils";
import { contextMenuSourceOf } from "../../contextMenuSource";
import type { SidebarProjectSnapshot } from "../../sidebarProjectGrouping";
import { useUiStateStore } from "../../uiStateStore";
import { ProjectFavicon } from "../ProjectFavicon";
import { resolveSidebarFolderDot, resolveThreadLastVisitedAt } from "../Sidebar.logic";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { FOLDER_DOT_CLASS_NAME, FOLDER_DOT_LABEL } from "./SidebarProjectFolderHeader";

const TILE =
  "relative grid size-10 shrink-0 cursor-pointer place-items-center rounded-xl text-sidebar-muted-foreground outline-none transition-[background-color,color,opacity] duration-quick hover:bg-sidebar-row-hover hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";
const PROJECT_DRAG_TYPE = "application/x-t3-project-folder";

/** The narrow column: one tile for each project, with the app's own pages at its foot. */
export function SidebarProjectRail({
  groups,
  selectedKey,
  threads,
  onOpen,
  onContextMenu,
  onReorder,
  onAddProject,
  children,
}: {
  readonly groups: ReadonlyArray<SidebarProjectSnapshot>;
  /** Null while every project shows. */
  readonly selectedKey: string | null;
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  readonly onOpen: (group: SidebarProjectSnapshot) => void;
  readonly onContextMenu: (
    group: SidebarProjectSnapshot,
    position: { x: number; y: number },
    source: ContextMenuSource,
  ) => void;
  /** Undefined unless projects are in the user's own order. */
  readonly onReorder:
    | ((group: SidebarProjectSnapshot, target: SidebarProjectSnapshot) => void)
    | undefined;
  readonly onAddProject: () => void;
  readonly children: ReactNode;
}) {
  const gt = useGT();
  const [dragged, setDragged] = useState<SidebarProjectSnapshot | null>(null);
  const [over, setOver] = useState<string | null>(null);
  return (
    <div className="flex w-(--sidebar-rail-width) shrink-0 flex-col items-center gap-2 pb-2">
      <ul
        aria-label={gt`Projects`}
        className="flex min-h-0 w-full flex-1 flex-col items-center gap-1 overflow-y-auto [scrollbar-width:none]"
      >
        {groups.map((group) => {
          const canDrop =
            onReorder !== undefined &&
            dragged !== null &&
            dragged !== group &&
            dragged.pinned === group.pinned;
          return (
            <li key={group.projectKey} className="contents">
              <SharedTooltipTrigger
                label={group.displayName}
                side="right"
                render={
                  <button
                    type="button"
                    aria-label={group.displayName}
                    aria-current={group.projectKey === selectedKey || undefined}
                    data-project-tile={group.projectKey}
                    draggable={onReorder !== undefined}
                    onDragStart={(event) => {
                      event.dataTransfer.setData(PROJECT_DRAG_TYPE, "");
                      event.dataTransfer.effectAllowed = "move";
                      setDragged(group);
                    }}
                    onDragEnd={() => {
                      setDragged(null);
                      setOver(null);
                    }}
                    onDragOver={(event) => {
                      if (!canDrop) return;
                      event.preventDefault();
                      setOver(group.projectKey);
                    }}
                    onDragLeave={() => setOver(null)}
                    onDrop={(event) => {
                      if (!canDrop) return;
                      event.preventDefault();
                      onReorder(dragged, group);
                      setOver(null);
                    }}
                    onClick={() => onOpen(group)}
                    onContextMenu={(event) => {
                      event.preventDefault();
                      onContextMenu(
                        group,
                        { x: event.clientX, y: event.clientY },
                        contextMenuSourceOf(event),
                      );
                    }}
                    className={cn(
                      TILE,
                      // The open project is the one in full colour; a box around it would read as a second icon.
                      "opacity-65 hover:bg-transparent hover:opacity-90 aria-[current]:text-sidebar-foreground aria-[current]:opacity-100",
                      over === group.projectKey && "ring-2 ring-primary/70 ring-inset",
                    )}
                  />
                }
              >
                <ProjectFavicon
                  project={group}
                  fallbackProjects={groupIconFallbacks(group.memberProjects, group)}
                  className="pointer-events-none size-7 rounded-lg"
                />
                <TileDot group={group} threads={threads} />
              </SharedTooltipTrigger>
            </li>
          );
        })}
        <li className="contents">
          <SharedTooltipTrigger
            label={gt`Add project`}
            side="right"
            render={
              <button
                type="button"
                aria-label={gt`Add project`}
                className={TILE}
                onClick={onAddProject}
              />
            }
          >
            <PlusIcon aria-hidden className="size-5" />
          </SharedTooltipTrigger>
        </li>
      </ul>
      {children}
    </div>
  );
}

/** Whether something in the project waits, failed, runs or is done and unread. */
function TileDot({
  group,
  threads,
}: {
  readonly group: SidebarProjectSnapshot;
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
}) {
  const m = useMessages();
  const visitedAt = useUiStateStore((state) => state.threadLastVisitedAtById);
  const members = new Set(
    group.memberProjectRefs.map(({ environmentId, projectId }) => `${environmentId}:${projectId}`),
  );
  const dot = resolveSidebarFolderDot(
    threads
      .filter(
        (thread) =>
          members.has(`${thread.environmentId}:${thread.projectId}`) &&
          thread.archivedAt === null &&
          thread.settledAt === null,
      )
      .map((thread) => ({
        ...thread,
        lastVisitedAt: resolveThreadLastVisitedAt(
          thread.lastVisitedAt,
          visitedAt[scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id))],
        ),
      })),
  );
  return dot === null ? null : (
    <span
      className={cn(
        "absolute end-0.5 top-0.5 size-2.5 rounded-full border-2 border-sidebar",
        FOLDER_DOT_CLASS_NAME[dot],
      )}
    >
      <span className="sr-only">{m(FOLDER_DOT_LABEL[dot])}</span>
    </span>
  );
}
