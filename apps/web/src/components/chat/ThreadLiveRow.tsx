import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { formatModelSlugName } from "@t3tools/shared/model";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT } from "gt-react";

import { cn } from "../../lib/utils";
import { useQuietThreadShells } from "../../state/entities";
import { textDirection } from "../../textDirection";
import { buildThreadRouteParams } from "../../threadRoutes";
import { useUiStateStore } from "../../uiStateStore";
import { sidebarProviderEntriesAtom } from "../Sidebar";
import { resolveThreadLastVisitedAt } from "../Sidebar.logic";
import {
  resolveSidebarThreadStatus,
  ThreadWorkingDuration,
  TopStatusIcon,
} from "../sidebar/SidebarThreadRow";
import { type ThreadNow, type ThreadNowState, threadsNow } from "../threadsNow";
import { getTriggerDisplayModelName } from "./providerIconUtils";
import { firstLine } from "./ThreadLiveRow.logic";

/** A thread as it stands right now: its mark, its name, and what to do about it. */
export function ThreadLiveRow({
  thread,
  onOpen,
}: {
  readonly thread: EnvironmentThreadShell;
  readonly onOpen: () => void;
}) {
  const gt = useGT();
  const visitedAt = useUiStateStore(
    (state) =>
      state.threadLastVisitedAtById[
        scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id))
      ],
  );
  const { status, topStatus } = resolveSidebarThreadStatus(
    thread,
    resolveThreadLastVisitedAt(thread.lastVisitedAt, visitedAt),
    null,
    gt,
  );
  const provider = useAtomValue(sidebarProviderEntriesAtom)
    .get(thread.environmentId)
    ?.get(thread.runtime?.providerInstanceId ?? thread.modelSelection.instanceId);
  const model = provider?.models.find(({ slug }) => slug === thread.modelSelection.model);
  const isWorking = topStatus?.icon === "working" || topStatus?.icon === "waiting";
  // Why it stopped, where it did; else who works on it, as in the sidebar.
  const line =
    status === "approval"
      ? gt`Waits for your approval`
      : status === "input"
        ? gt`Asks you something`
        : status === "failed"
          ? firstLine(thread.source.lastError ?? "") || gt`Stopped with an error`
          : model
            ? getTriggerDisplayModelName(model, provider?.driverKind)
            : formatModelSlugName(thread.modelSelection.model);
  return (
    <button
      type="button"
      data-glide-row=""
      className="flex h-14 w-full min-w-0 cursor-pointer items-center gap-3 rounded-lg px-3 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      onClick={onOpen}
    >
      <span
        className={cn(
          "grid size-5 shrink-0 place-items-center",
          topStatus?.className ?? "text-success-foreground",
        )}
      >
        <TopStatusIcon icon={topStatus?.icon ?? "done"} className="size-4.5" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span
          className="truncate text-sm font-medium text-foreground"
          dir={textDirection(thread.title)}
        >
          {thread.title}
        </span>
        <span className="truncate text-sm text-muted-foreground" dir={textDirection(line)}>
          {line}
        </span>
      </span>
      {isWorking ? (
        <span className="shrink-0 text-sm text-muted-foreground">
          <ThreadWorkingDuration thread={thread} status={status} />
        </span>
      ) : (
        // The whole row is the button; this only names what pressing it is for.
        <span className="shrink-0 rounded-lg bg-foreground/10 px-3 py-1 text-sm font-medium text-foreground">
          {topStatus?.icon === "done" || topStatus === null ? (
            <T context="verb, open a finished thread">Review</T>
          ) : topStatus.icon === "failed" ? (
            <T context="verb, open a thread that stopped">Look</T>
          ) : (
            <T context="verb, answer a waiting thread">Answer</T>
          )}
        </span>
      )}
    </button>
  );
}

const GROUPS: ReadonlyArray<ReadonlyArray<ThreadNowState>> = [
  ["attention", "failed"],
  ["working"],
  ["unread"],
];
/** More than this are in the sidebar, in the same groups. */
const MOST_ROWS = 8;

/**
 * The project's threads that wait, work or have ended unseen. They stand under the empty chat, and
 * at the end of a conversation, where they stay true while the agent's own words grow old.
 */
export function ProjectChatThreads({
  chat,
  inConversation = false,
}: {
  readonly chat: EnvironmentThreadShell;
  readonly inConversation?: boolean;
}) {
  const navigate = useNavigate();
  const visitedAt = useUiStateStore((state) => state.threadLastVisitedAtById);
  const now = threadsNow(
    useQuietThreadShells().filter(
      (thread) =>
        thread.environmentId === chat.environmentId &&
        thread.projectId === chat.projectId &&
        thread.id !== chat.id,
    ),
    visitedAt,
  ).slice(0, MOST_ROWS);
  if (now.length === 0) return null;
  const open = ({ thread }: ThreadNow) =>
    void navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(scopeThreadRef(thread.environmentId, thread.id)),
    });
  return (
    <div
      data-project-threads=""
      data-glide=""
      className={
        inConversation
          ? "-mx-3 pt-6"
          : "max-h-[calc(50dvh-1rem)] overflow-y-auto overscroll-contain"
      }
    >
      {GROUPS.map((states) => {
        const entries = now.filter(({ state }) => states.includes(state));
        if (entries.length === 0) return null;
        return (
          <section key={states[0]} className="pb-3">
            <h2 className="px-3 pb-1 text-xs font-medium text-muted-foreground">
              {states[0] === "attention" ? (
                <T context="heading: threads that wait for the user">Needs you</T>
              ) : states[0] === "working" ? (
                <T context="sidebar section">Working</T>
              ) : (
                <T context="heading: threads that have ended">Done</T>
              )}
            </h2>
            {entries.map((entry) => (
              <ThreadLiveRow key={entry.key} thread={entry.thread} onOpen={() => open(entry)} />
            ))}
          </section>
        );
      })}
    </div>
  );
}
