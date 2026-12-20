import {
  closestCenter,
  DndContext,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { restrictToParentElement, restrictToVerticalAxis } from "@dnd-kit/modifiers";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { groupIconFallbacks } from "@t3tools/client-runtime/state/project-grouping";
import type { ContextMenuSource } from "@t3tools/contracts";
import { useGT, useMessages } from "gt-react";
import { PlusIcon } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "~/lib/utils";
import { contextMenuSourceOf } from "../../contextMenuSource";
import type { SidebarProjectSnapshot } from "../../sidebarProjectGrouping";
import { useUiStateStore } from "../../uiStateStore";
import { ProjectFavicon } from "../ProjectFavicon";
import { RelayMark } from "../RelayMark";
import { resolveSidebarFolderDot, resolveThreadLastVisitedAt } from "../Sidebar.logic";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { FOLDER_DOT_CLASS_NAME, FOLDER_DOT_LABEL } from "./SidebarProjectFolderHeader";

const TILE =
  "relative grid size-11 shrink-0 cursor-pointer place-items-center rounded-xl text-sidebar-muted-foreground outline-none transition-colors duration-quick hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-[current]:text-sidebar-foreground";
/** Short of this the press is a click. */
const DRAG_START = { activationConstraint: { distance: 6 } };
const DRAG_MODIFIERS = [restrictToVerticalAxis, restrictToParentElement];

type OpenProjectMenu = (
  group: SidebarProjectSnapshot,
  position: { x: number; y: number },
  source: ContextMenuSource,
) => void;

/** The narrow column: every project, a tile for each, and the app's own pages at the foot. */
export function SidebarProjectRail({
  groups,
  selectedKey,
  threads,
  onOpen,
  onOpenAll,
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
  readonly onOpenAll: () => void;
  readonly onContextMenu: OpenProjectMenu;
  readonly onReorder: (group: SidebarProjectSnapshot, target: SidebarProjectSnapshot) => void;
  readonly onAddProject: () => void;
  readonly children: ReactNode;
}) {
  const gt = useGT();
  const sensors = useSensors(useSensor(PointerSensor, DRAG_START));
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    const group = groups.find(({ projectKey }) => projectKey === active.id);
    const target = groups.find(({ projectKey }) => projectKey === over?.id);
    // Pinned projects stay above the others.
    if (group && target && group !== target && group.pinned === target.pinned)
      onReorder(group, target);
  };
  return (
    <div className="flex w-(--sidebar-rail-width) shrink-0 flex-col items-center gap-1 pb-2">
      <SharedTooltipTrigger
        label={gt`All projects`}
        side="right"
        render={
          <button
            type="button"
            data-rail-tile=""
            aria-label={gt`All projects`}
            aria-current={selectedKey === null || undefined}
            className={TILE}
            onClick={onOpenAll}
          />
        }
      >
        <span aria-hidden className="project-mark" />
        <span className="rail-home grid size-9 place-items-center rounded-xl">
          <RelayMark className="h-4.5 w-auto" />
        </span>
      </SharedTooltipTrigger>
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        modifiers={DRAG_MODIFIERS}
        onDragEnd={onDragEnd}
      >
        <SortableContext
          items={groups.map(({ projectKey }) => projectKey)}
          strategy={verticalListSortingStrategy}
        >
          <ul
            aria-label={gt`Projects`}
            className="flex min-h-0 w-full flex-1 flex-col items-center gap-1 overflow-y-auto [scrollbar-width:none]"
          >
            {groups.map((group) => (
              <ProjectTile
                key={group.projectKey}
                group={group}
                selected={group.projectKey === selectedKey}
                threads={threads}
                onOpen={onOpen}
                onContextMenu={onContextMenu}
              />
            ))}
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
        </SortableContext>
      </DndContext>
      {children}
    </div>
  );
}

function ProjectTile({
  group,
  selected,
  threads,
  onOpen,
  onContextMenu,
}: {
  readonly group: SidebarProjectSnapshot;
  readonly selected: boolean;
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  readonly onOpen: (group: SidebarProjectSnapshot) => void;
  readonly onContextMenu: OpenProjectMenu;
}) {
  const { setNodeRef, listeners, transform, transition, isDragging } = useSortable({
    id: group.projectKey,
  });
  return (
    <li
      ref={setNodeRef}
      {...listeners}
      data-dragging={isDragging || undefined}
      className={cn("relative flex w-full shrink-0 justify-center", isDragging && "z-10")}
      style={{ transform: CSS.Translate.toString(transform), transition }}
    >
      <SharedTooltipTrigger
        label={group.displayName}
        side="right"
        render={
          <button
            type="button"
            data-rail-tile=""
            data-project-tile={group.projectKey}
            aria-label={group.displayName}
            aria-current={selected || undefined}
            className={TILE}
            onClick={() => onOpen(group)}
            onContextMenu={(event) => {
              event.preventDefault();
              onContextMenu(
                group,
                { x: event.clientX, y: event.clientY },
                contextMenuSourceOf(event),
              );
            }}
          />
        }
      >
        <span aria-hidden className="project-mark" />
        <ProjectFavicon
          project={group}
          fallbackProjects={groupIconFallbacks(group.memberProjects, group)}
          className={cn(
            "pointer-events-none size-9 rounded-xl transition-transform duration-200 ease-out motion-reduce:transition-none",
            isDragging && "scale-110",
          )}
        />
        <TileBadge group={group} threads={threads} />
      </SharedTooltipTrigger>
    </li>
  );
}

const BADGE_TONE = {
  attention: "bg-warning text-black",
  failed: "bg-error text-white",
  unread: "bg-primary text-primary-foreground",
} as const;

/** How many threads of the project wait for a look. With none, a dot while something runs. */
function TileBadge({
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
  const open = threads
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
    }));
  const dot = resolveSidebarFolderDot(open);
  if (dot === null) return null;
  const label = <span className="sr-only">{m(FOLDER_DOT_LABEL[dot])}</span>;
  if (dot === "working")
    return (
      <span
        className={cn(
          "absolute end-0.5 top-0.5 size-3 rounded-full border-2 border-sidebar",
          FOLDER_DOT_CLASS_NAME.working,
        )}
      >
        {label}
      </span>
    );
  const count = open.filter((thread) => {
    const own = resolveSidebarFolderDot([thread]);
    return own !== null && own !== "working";
  }).length;
  return (
    <span
      data-project-badge=""
      className={cn(
        "absolute end-0 top-0 flex h-5 min-w-5 items-center justify-center rounded-full border-2 border-sidebar px-1 text-3xs font-semibold tabular-nums",
        BADGE_TONE[dot],
      )}
    >
      {count > 99 ? "99+" : count}
      {label}
    </span>
  );
}
