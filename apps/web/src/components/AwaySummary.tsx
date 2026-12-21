import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { useNavigate } from "@tanstack/react-router";
import { plural, part, useGT, useMessages } from "gt-react";
import { useEffect, useEffectEvent } from "react";

import { getDocumentActivity, subscribeDocumentActivity } from "../lib/documentActivity";
import { cn } from "../lib/utils";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { environmentThreadShells } from "../state/threads";
import { buildThreadRouteParams } from "../threadRoutes";
import { useUiStateStore } from "../uiStateStore";
import { changedSince, THREAD_NOW_DOT, THREAD_NOW_LABEL, threadsNow } from "./threadsNow";
import { toastManager } from "./ui/toast";

const LEFT_AT_KEY = "relay:left-at";
/** A shorter absence is a glance at another app, and the sidebar already says what changed. */
const AWAY_AFTER_MS = 10 * 60_000;
const MAX_ROWS = 5;

/** After a longer absence, says in the corner what finished, failed or waits, each a click away. */
export function AwaySummary() {
  const gt = useGT();
  const m = useMessages();
  const navigate = useNavigate();

  const show = useEffectEvent((leftAt: string) => {
    const changed = changedSince(
      threadsNow(
        appAtomRegistry.get(environmentThreadShells.visibleThreadShellsAtom),
        useUiStateStore.getState().threadLastVisitedAtById,
      ),
      leftAt,
    );
    if (changed.length === 0) return;
    const hidden = changed.length - MAX_ROWS;
    const id = toastManager.add({
      title: gt`While you were away`,
      timeout: 0,
      description: (
        <span className="-mx-2 mt-1 flex flex-col">
          {changed.slice(0, MAX_ROWS).map(({ key, thread, state }) => (
            <button
              key={key}
              type="button"
              className="flex h-8 cursor-pointer items-center gap-2 rounded-lg px-2 text-start outline-none transition-colors duration-quick hover:bg-foreground/[0.09] focus-visible:bg-foreground/[0.09]"
              onClick={() => {
                toastManager.close(id);
                void navigate({
                  to: "/$environmentId/$threadId",
                  params: buildThreadRouteParams(scopeThreadRef(thread.environmentId, thread.id)),
                });
              }}
            >
              <span
                aria-hidden
                className={cn("size-2 shrink-0 rounded-full", THREAD_NOW_DOT[state])}
              />
              <span className="min-w-0 flex-1 truncate text-foreground">{thread.title}</span>
              <span className="shrink-0 text-xs">{m(THREAD_NOW_LABEL[state])}</span>
            </button>
          ))}
          {hidden > 0 ? (
            <span className="px-2 pt-1 text-xs">
              {gt`${plural(
                { count: hidden },
                {
                  one: part`and ${{ count: hidden }} more`,
                  other: part`and ${{ count: hidden }} more`,
                },
              )}`}
            </span>
          ) : null}
        </span>
      ),
    });
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the window's focus says when the user left and came back
  useEffect(() => {
    const leave = () => localStorage.setItem(LEFT_AT_KEY, new Date().toISOString());
    let stopWaiting = () => {};
    const comeBack = () => {
      const leftAt = localStorage.getItem(LEFT_AT_KEY);
      localStorage.removeItem(LEFT_AT_KEY);
      if (leftAt === null || !(Date.now() - Date.parse(leftAt) >= AWAY_AFTER_MS)) return;
      // Right after a start the threads are still on their way.
      const { visibleThreadShellsAtom } = environmentThreadShells;
      stopWaiting = appAtomRegistry.subscribe(
        visibleThreadShellsAtom,
        (threads) => {
          if (threads.length === 0) return;
          queueMicrotask(() => stopWaiting());
          show(leftAt);
        },
        { immediate: true },
      );
    };
    // The window's own blur also fires when focus moves into a page in the browser panel, which is not leaving.
    let focused = getDocumentActivity().focused;
    if (focused) comeBack();
    const stopFollowing = subscribeDocumentActivity(() => {
      const next = getDocumentActivity().focused;
      if (next === focused) return;
      focused = next;
      if (next) comeBack();
      else leave();
    });
    window.addEventListener("pagehide", leave);
    return () => {
      stopWaiting();
      stopFollowing();
      window.removeEventListener("pagehide", leave);
    };
  }, []);
  return null;
}
