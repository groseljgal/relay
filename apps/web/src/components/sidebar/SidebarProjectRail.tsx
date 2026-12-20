import {
  type CollisionDetection,
  DndContext,
  type DragMoveEvent,
  DragOverlay,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { groupIconFallbacks } from "@t3tools/client-runtime/state/project-grouping";
import type { ContextMenuSource } from "@t3tools/contracts";
import { useGT, useMessages } from "gt-react";
import { FolderIcon, PlusIcon } from "lucide-react";
import { Fragment, type MouseEvent, type ReactNode, useState } from "react";

import { cn, randomUUID } from "~/lib/utils";
import { contextMenuSourceOf } from "../../contextMenuSource";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { readLocalApi } from "../../localApi";
import type { SidebarProjectSnapshot } from "../../sidebarProjectGrouping";
import { useUiStateStore } from "../../uiStateStore";
import { ProjectFavicon } from "../ProjectFavicon";
import { RelayMark } from "../RelayMark";
import { resolveSidebarFolderDot, resolveThreadLastVisitedAt } from "../Sidebar.logic";
import { Collapsible, CollapsiblePanel } from "../ui/collapsible";
import { RollingNumber } from "../ui/rolling-number";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { ProjectFolderNameDialog } from "./ProjectFolderNameDialog";
import {
  EMPTY_RAIL_LAYOUT,
  moveRailItem,
  ProjectRailLayout,
  type RailDrop,
  type RailItem,
  railItems,
  railLayout,
} from "./projectFolders";
import { FOLDER_DOT_CLASS_NAME, FOLDER_DOT_LABEL } from "./SidebarProjectFolderHeader";

const TILE =
  "relative grid size-11 shrink-0 cursor-pointer place-items-center rounded-xl text-sidebar-muted-foreground outline-none transition-colors duration-quick hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-[current]:text-sidebar-foreground";
const LAYOUT_KEY = "relay:project-rail";
/** Short of this the press is a click. */
const DRAG_START = { activationConstraint: { distance: 6 } };

type OpenProjectMenu = (
  group: SidebarProjectSnapshot,
  position: { x: number; y: number },
  source: ContextMenuSource,
) => void;

/** The tile nearest to the pointer, however far aside it is. */
const nearestTile: CollisionDetection = ({
  droppableContainers,
  droppableRects,
  pointerCoordinates,
}) => {
  if (!pointerCoordinates) return [];
  const { y } = pointerCoordinates;
  return droppableContainers
    .flatMap(({ id }) => {
      const rect = droppableRects.get(id);
      return rect ? [{ id, data: { value: Math.abs(rect.top + rect.height / 2 - y) } }] : [];
    })
    .sort((a, b) => a.data.value - b.data.value);
};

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
  readonly onReorder: (ordered: ReadonlyArray<SidebarProjectSnapshot>) => void;
  readonly onAddProject: () => void;
  readonly children: ReactNode;
}) {
  const gt = useGT();
  const sensors = useSensors(useSensor(PointerSensor, DRAG_START));
  const [layout, setLayout] = useLocalStorage(LAYOUT_KEY, EMPTY_RAIL_LAYOUT, ProjectRailLayout);
  const [drag, setDrag] = useState<{ readonly id: string; readonly drop: RailDrop | null } | null>(
    null,
  );
  const [naming, setNaming] = useState<RailItem | null>(null);
  const byKey = new Map(groups.map((group) => [group.projectKey, group]));
  const items = railItems([...byKey.keys()], layout);
  const groupsOf = (item: RailItem) => item.keys.map((key) => byKey.get(key)!);

  const save = (next: ReadonlyArray<RailItem>) => {
    const saved = railLayout(next, layout);
    setLayout(saved);
    return saved;
  };
  const onDragMove = ({ active, activatorEvent, delta, over }: DragMoveEvent) => {
    const id = String(active.id);
    const drop = ((): RailDrop | null => {
      if (!over || !(activatorEvent instanceof PointerEvent)) return null;
      if (over.id === id) return null;
      const share = (activatorEvent.clientY + delta.y - over.rect.top) / over.rect.height;
      const folder = items.some((item) => item.id === id && item.folder !== null);
      // Near an edge it goes beside the tile, over the middle into it. A folder only goes beside.
      const edge = folder ? 0.5 : 0.27;
      return {
        id: String(over.id),
        zone: share < edge ? "before" : share > 1 - edge ? "after" : "onto",
      };
    })();
    setDrag((current) =>
      current?.id === id && current.drop?.id === drop?.id && current.drop?.zone === drop?.zone
        ? current
        : { id, drop },
    );
  };
  const onDragEnd = () => {
    setDrag(null);
    if (!drag?.drop) return;
    const next = moveRailItem(items, drag.id, drag.drop, `folder:${randomUUID()}`);
    if (next === items) return;
    save(next);
    onReorder(next.flatMap(groupsOf));
  };
  const openFolderMenu = async (item: RailItem, event: MouseEvent) => {
    const picked = await readLocalApi()
      ?.contextMenu.show(
        [
          { id: "rename", label: gt`Rename…` },
          {
            id: "ungroup",
            label: gt`Take apart`,
            separatorBefore: true,
          },
        ] as const,
        { x: event.clientX, y: event.clientY },
        contextMenuSourceOf(event),
      )
      .catch(() => null);
    if (picked === "rename") setNaming(item);
    else if (picked === "ungroup")
      save(
        items.flatMap((other) =>
          other.id === item.id
            ? item.keys.map((key) => ({ id: key, folder: null, keys: [key] }))
            : [other],
        ),
      );
  };

  const project = (group: SidebarProjectSnapshot) => (
    <RailTile
      key={group.projectKey}
      id={group.projectKey}
      label={group.displayName}
      selected={group.projectKey === selectedKey}
      drop={drag?.drop?.id === group.projectKey ? drag.drop.zone : null}
      badge={<TileBadge groups={[group]} threads={threads} />}
      onClick={() => onOpen(group)}
      onContextMenu={(event) =>
        onContextMenu(group, { x: event.clientX, y: event.clientY }, contextMenuSourceOf(event))
      }
    >
      <ProjectMark group={group} className="rail-mark size-9 rounded-xl" />
    </RailTile>
  );
  const dragged = drag ? items.find((item) => item.id === drag.id) : undefined;
  const draggedGroup = drag ? byKey.get(drag.id) : undefined;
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
        collisionDetection={nearestTile}
        onDragMove={onDragMove}
        onDragEnd={onDragEnd}
        onDragCancel={() => setDrag(null)}
      >
        <ul
          aria-label={gt`Projects`}
          className="flex min-h-0 w-full flex-1 flex-col items-center gap-1 overflow-y-auto [scrollbar-width:none]"
        >
          {items.map((item) => {
            const members = groupsOf(item);
            if (item.folder === null)
              return <Fragment key={item.id}>{members.map(project)}</Fragment>;
            const name =
              item.folder.name ?? members.map(({ displayName }) => displayName).join(", ");
            const open = layout.open.includes(item.id);
            return (
              <li
                key={item.id}
                className={cn(
                  "rail-folder flex w-11 shrink-0 flex-col items-center rounded-xl",
                  open && "rail-folder-open",
                )}
              >
                <ul className="contents">
                  <RailTile
                    id={item.id}
                    label={name}
                    selected={!open && selectedKey !== null && item.keys.includes(selectedKey)}
                    expanded={open}
                    drop={drag?.drop?.id === item.id ? drag.drop.zone : null}
                    badge={open ? null : <TileBadge groups={members} threads={threads} />}
                    onClick={() =>
                      setLayout({
                        ...layout,
                        open: open
                          ? layout.open.filter((id) => id !== item.id)
                          : [...layout.open, item.id],
                      })
                    }
                    onContextMenu={(event) => void openFolderMenu(item, event)}
                  >
                    <FolderMark members={members} open={open} />
                  </RailTile>
                </ul>
                <Collapsible open={open} render={<div />}>
                  <CollapsiblePanel>
                    <ul aria-label={name} className="flex flex-col items-center gap-1 pt-1">
                      {members.map(project)}
                    </ul>
                  </CollapsiblePanel>
                </Collapsible>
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
                  data-rail-tile=""
                  aria-label={gt`Add project`}
                  className={TILE}
                  onClick={onAddProject}
                />
              }
            >
              <span className="rail-home grid size-9 place-items-center rounded-xl">
                <PlusIcon aria-hidden className="size-5" />
              </span>
            </SharedTooltipTrigger>
          </li>
        </ul>
        <DragOverlay dropAnimation={null}>
          {drag ? (
            <span className="rail-lifted grid size-full place-items-center">
              {dragged?.folder ? (
                <FolderMark members={groupsOf(dragged)} open={false} />
              ) : draggedGroup ? (
                <ProjectMark group={draggedGroup} className="size-9 rounded-xl" />
              ) : null}
            </span>
          ) : null}
        </DragOverlay>
      </DndContext>
      {children}
      {naming ? (
        <ProjectFolderNameDialog
          name={naming.folder?.name ?? ""}
          onClose={() => setNaming(null)}
          onSave={(name) =>
            save(
              items.map((item) =>
                item.id === naming.id ? { ...item, folder: { name: name || null } } : item,
              ),
            )
          }
        />
      ) : null}
    </div>
  );
}

const ProjectMark = ({
  group,
  className,
}: {
  readonly group: SidebarProjectSnapshot;
  readonly className: string;
}) => (
  <ProjectFavicon
    project={group}
    fallbackProjects={groupIconFallbacks(group.memberProjects, group)}
    className={cn("pointer-events-none", className)}
  />
);

/** Closed, the first four projects in it; open, a folder over them. */
const FolderMark = ({
  members,
  open,
}: {
  readonly members: ReadonlyArray<SidebarProjectSnapshot>;
  readonly open: boolean;
}) =>
  open ? (
    <span className="rail-folder-mark grid size-9 place-items-center rounded-xl">
      <FolderIcon aria-hidden className="size-5 fill-current text-primary" />
    </span>
  ) : (
    <span className="rail-folder-mark grid size-9 grid-cols-2 content-start gap-0.75 rounded-xl p-1">
      {members.slice(0, 4).map((group) => (
        <ProjectMark key={group.projectKey} group={group} className="size-3.25 rounded-sm" />
      ))}
    </span>
  );

/** One tile: press to open, drag to move. */
function RailTile({
  id,
  label,
  selected,
  expanded,
  drop,
  badge,
  onClick,
  onContextMenu,
  children,
}: {
  readonly id: string;
  readonly label: string;
  readonly selected: boolean;
  /** Set only on a folder. */
  readonly expanded?: boolean;
  /** Where the dragged tile would land on this one. */
  readonly drop: RailDrop["zone"] | null;
  readonly badge: ReactNode;
  readonly onClick: () => void;
  readonly onContextMenu: (event: MouseEvent) => void;
  readonly children: ReactNode;
}) {
  const { setNodeRef: setDragRef, listeners, isDragging } = useDraggable({ id });
  const { setNodeRef: setDropRef } = useDroppable({ id });
  return (
    <li
      ref={(node) => {
        setDragRef(node);
        setDropRef(node);
      }}
      {...listeners}
      data-dragging={isDragging || undefined}
      data-drop={drop ?? undefined}
      className="rail-slot relative flex w-full shrink-0 justify-center"
    >
      <SharedTooltipTrigger
        label={label}
        side="right"
        render={
          <button
            type="button"
            data-rail-tile=""
            data-project-tile={id}
            aria-label={label}
            aria-current={selected || undefined}
            aria-expanded={expanded}
            className={TILE}
            onClick={onClick}
            onContextMenu={(event) => {
              event.preventDefault();
              onContextMenu(event);
            }}
          />
        }
      >
        <span aria-hidden className="project-mark" />
        {children}
        {badge}
      </SharedTooltipTrigger>
    </li>
  );
}

const BADGE_TONE = {
  attention: "bg-warning text-black",
  failed: "bg-error text-white",
  unread: "bg-primary text-primary-foreground",
} as const;

/** How many threads of these projects wait for a look. With none, a dot while something runs. */
function TileBadge({
  groups,
  threads,
}: {
  readonly groups: ReadonlyArray<SidebarProjectSnapshot>;
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
}) {
  const m = useMessages();
  const visitedAt = useUiStateStore((state) => state.threadLastVisitedAtById);
  const members = new Set(
    groups.flatMap((group) =>
      group.memberProjectRefs.map(
        ({ environmentId, projectId }) => `${environmentId}:${projectId}`,
      ),
    ),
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
      <RollingNumber value={count > 99 ? "99+" : String(count)} />
      {label}
    </span>
  );
}
