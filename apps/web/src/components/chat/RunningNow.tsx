import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { useNavigate } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import { Fragment, use } from "react";

import { cn } from "../../lib/utils";
import { useProjects, useQuietThreadShells } from "../../state/entities";
import { buildThreadRouteParams } from "../../threadRoutes";
import { useUiStateStore } from "../../uiStateStore";
import { ProjectFavicon } from "../ProjectFavicon";
import { RelativeTimeLabel } from "../sidebar/SidebarThreadRow";
import { THREAD_NOW_DOT, THREAD_NOW_LABEL, type ThreadNowState, threadsNow } from "../threadsNow";
import { Menu, MenuGroup, MenuGroupLabel, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { HiddenThreadContext } from "./backgroundThread";
import { ShelfStat, shelfStatClassName } from "./ShelfStat";
import { useComposerMenuState } from "./useComposerMenuState";

const STATES: ReadonlyArray<ThreadNowState> = ["attention", "failed", "working", "unread"];

const Dot = ({ state }: { readonly state: ThreadNowState }) => (
  <span aria-hidden className={cn("size-2 shrink-0 rounded-full", THREAD_NOW_DOT[state])} />
);

/** How much runs and waits across every project, and a list that opens it. Nothing at rest. */
export function RunningNow() {
  const gt = useGT();
  const m = useMessages();
  const navigate = useNavigate();
  const [open, setOpen] = useComposerMenuState(use(HiddenThreadContext));
  const projects = useProjects();
  const visitedAt = useUiStateStore((state) => state.threadLastVisitedAtById);
  const now = threadsNow(useQuietThreadShells(), visitedAt);
  const running = now.filter(({ state }) => state === "working").length;
  const waiting = now.filter(({ state }) => state === "attention" || state === "failed").length;
  if (running + waiting === 0 && !open) return null;
  return (
    <Menu open={open} onOpenChange={setOpen}>
      <SharedTooltipTrigger
        label={gt`Every project's threads that run or wait for you`}
        render={
          <MenuTrigger
            render={
              <button
                type="button"
                className={cn(
                  shelfStatClassName,
                  "relative cursor-pointer gap-3 transition-opacity duration-150 hover:opacity-80 data-popup-open:opacity-80 after:absolute after:-inset-1",
                )}
                aria-label={gt`${{ running }} running, ${{ waiting }} waiting for you`}
              />
            }
          />
        }
      >
        {waiting > 0 ? (
          <span className="flex items-center gap-1.5">
            <ShelfStat
              mark={<Dot state="attention" />}
              label={m(THREAD_NOW_LABEL.attention)}
              value={String(waiting)}
              rolls
              tone="warning"
            />
          </span>
        ) : null}
        {running > 0 ? (
          <span className="flex items-center gap-1.5">
            <ShelfStat
              mark={<Dot state="working" />}
              label={m(THREAD_NOW_LABEL.working)}
              value={String(running)}
              rolls
            />
          </span>
        ) : null}
      </SharedTooltipTrigger>
      <MenuPopup side="top" align="end" className="w-80">
        {STATES.map((state) => {
          const rows = now.filter((entry) => entry.state === state);
          if (rows.length === 0) return <Fragment key={state} />;
          return (
            <MenuGroup key={state}>
              <MenuGroupLabel>{m(THREAD_NOW_LABEL[state])}</MenuGroupLabel>
              {rows.map(({ key, thread, since }) => {
                const project = projects.find(
                  ({ environmentId, id }) =>
                    environmentId === thread.environmentId && id === thread.projectId,
                );
                return (
                  <MenuItem
                    key={key}
                    onClick={() =>
                      void navigate({
                        to: "/$environmentId/$threadId",
                        params: buildThreadRouteParams(
                          scopeThreadRef(thread.environmentId, thread.id),
                        ),
                      })
                    }
                  >
                    {project ? (
                      <ProjectFavicon project={project} className="size-4 shrink-0" />
                    ) : (
                      <Dot state={state} />
                    )}
                    <span className="min-w-0 flex-1 truncate">{thread.title}</span>
                    <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                      <RelativeTimeLabel timestamp={since} />
                    </span>
                  </MenuItem>
                );
              })}
            </MenuGroup>
          );
        })}
      </MenuPopup>
    </Menu>
  );
}
