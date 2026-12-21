import type { ScopedThreadRef } from "@t3tools/contracts";

import type { ThreadShell } from "./types";

/** The tag on the one thread that leads its project's work. The user picks it; nothing acts on it. */
export const LEAD_THREAD_TAG = "lead";

export const isLeadThread = (thread: Pick<ThreadShell, "tags">): boolean =>
  thread.tags?.includes(LEAD_THREAD_TAG) === true;

/** A project has one lead: these other threads give the mark up when `target` takes it. */
export function otherLeadThreads(
  threads: ReadonlyArray<Pick<ThreadShell, "environmentId" | "projectId" | "id" | "tags">>,
  target: Pick<ThreadShell, "environmentId" | "projectId" | "id">,
): ReadonlyArray<ScopedThreadRef> {
  return threads
    .filter(
      (thread) =>
        thread.environmentId === target.environmentId &&
        thread.projectId === target.projectId &&
        thread.id !== target.id &&
        isLeadThread(thread),
    )
    .map((thread) => ({ environmentId: thread.environmentId, threadId: thread.id }));
}
