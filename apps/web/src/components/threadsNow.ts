import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";

import { msg } from "gt-react";

import { resolveSidebarFolderDot, resolveThreadLastVisitedAt } from "./Sidebar.logic";

export type ThreadNowState = NonNullable<ReturnType<typeof resolveSidebarFolderDot>>;

export interface ThreadNow {
  readonly key: string;
  readonly thread: EnvironmentThreadShell;
  readonly state: ThreadNowState;
  /** When it came to this, as far as the server knows. */
  readonly since: string;
}

const ORDER: Record<ThreadNowState, number> = { attention: 0, failed: 1, working: 2, unread: 3 };

/** Every open thread that runs, waits for the user or has ended unseen, what needs them first. */
export function threadsNow(
  threads: ReadonlyArray<EnvironmentThreadShell>,
  visitedAt: Readonly<Record<string, string>>,
): ReadonlyArray<ThreadNow> {
  return threads
    .flatMap((thread) => {
      if (thread.archivedAt !== null || thread.settledAt !== null) return [];
      const key = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
      const state = resolveSidebarFolderDot([
        {
          ...thread,
          lastVisitedAt: resolveThreadLastVisitedAt(thread.lastVisitedAt, visitedAt[key]),
        },
      ]);
      if (state === null) return [];
      const run = thread.latestRun;
      const since =
        state === "working"
          ? (run?.startedAt ?? run?.requestedAt)
          : state === "attention"
            ? thread.pendingUserInputAt
            : run?.completedAt;
      return [{ key, thread, state, since: since ?? thread.updatedAt }];
    })
    .sort((a, b) => ORDER[a.state] - ORDER[b.state] || b.since.localeCompare(a.since));
}

/** 0 when it waits for the user, 1 while it works, 2 for the rest. Lists keep these apart. */
export const threadNeed = (thread: Parameters<typeof resolveSidebarFolderDot>[0][number]) => {
  const state = resolveSidebarFolderDot([thread]);
  return state === "attention" || state === "failed" ? 0 : state === "working" ? 1 : 2;
};

/** What changed for the user while they were away: it came to its state after they left. */
export const changedSince = (
  now: ReadonlyArray<ThreadNow>,
  leftAt: string,
): ReadonlyArray<ThreadNow> =>
  now.filter(({ state, since }) => state !== "working" && since > leftAt);

export const THREAD_NOW_LABEL = {
  attention: msg({ context: "state of a thread" })`Needs you`,
  failed: msg({ context: "state of a thread" })`Failed`,
  working: msg({ context: "state of a thread" })`Running`,
  unread: msg({ context: "state of a thread" })`Done`,
} as const satisfies Record<ThreadNowState, unknown>;

export const THREAD_NOW_DOT = {
  attention: "bg-warning",
  failed: "bg-error",
  working: "bg-info",
  unread: "bg-success",
} as const satisfies Record<ThreadNowState, string>;
