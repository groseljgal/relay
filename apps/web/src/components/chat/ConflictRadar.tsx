import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { revisionedQuery } from "@t3tools/client-runtime/state/revisionedQuery";
import type {
  EnvironmentId,
  ReviewConflictFile,
  ReviewConflictRadarResult,
  ScopedThreadRef,
} from "@t3tools/contracts";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { leadsProject } from "@t3tools/shared/projectSettings";
import { useNavigate } from "@tanstack/react-router";
import { part, plural, T, useGT, Var } from "gt-react";
import { GitForkIcon } from "lucide-react";
import { useState } from "react";

import { useComposerDraftStore } from "../../composerDraftStore";
import { cn } from "../../lib/utils";
import { useQuietThreadShells } from "../../state/entities";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { reviewEnvironment } from "../../state/review";
import { buildThreadRouteParams } from "../../threadRoutes";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { ThreadDetailsControl } from "./ThreadDetailsControl";
import {
  THREAD_DETAILS_PANEL_ICON_CLASS,
  THREAD_DETAILS_PANEL_LABEL_CLASS,
} from "./threadDetailsPanelStyles";

const isOpen = (thread: EnvironmentThreadShell) =>
  thread.archivedAt === null && thread.settledAt === null;

/**
 * Files that this project's open threads changed in more than one checkout. Read when the row
 * appears and whenever one of them starts or ends a run, never on a clock.
 */
export function ConflictRadarRow({
  environmentId,
  threadRef,
  cwd,
}: {
  readonly environmentId: EnvironmentId;
  readonly threadRef: ScopedThreadRef | null;
  readonly cwd: string;
}) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const shells = useQuietThreadShells();
  const projectId = shells.find(
    (thread) => thread.environmentId === environmentId && thread.id === threadRef?.threadId,
  )?.projectId;
  const threads = shells.filter(
    (thread) =>
      thread.environmentId === environmentId && thread.projectId === projectId && isOpen(thread),
  );
  const checkouts = new Set(threads.map((thread) => thread.worktreePath));
  const radar = useEnvironmentQuery(
    checkouts.size < 2
      ? null
      : revisionedQuery(
          reviewEnvironment.conflictRadar({ environmentId, input: { cwd } }),
          threads.map(({ id, latestRun }) => `${id}:${latestRun?.status ?? ""}`).join(" "),
        ),
  ).data;
  if (!radar || radar.files.length === 0) return null;
  const collisions = radar.files.filter(({ outcome }) => outcome === "collides").length;
  return (
    <>
      <ThreadDetailsControl
        size="xs"
        variant="ghost"
        part="row"
        panel
        onClick={() => setOpen(true)}
      >
        <GitForkIcon
          aria-hidden
          className={cn(THREAD_DETAILS_PANEL_ICON_CLASS, collisions > 0 && "text-warning")}
        />
        <span className={THREAD_DETAILS_PANEL_LABEL_CLASS}>
          <T context="files that several threads changed at once">Overlaps</T>
        </span>
        <span
          className={cn(
            "ms-auto shrink-0 text-xs tabular-nums",
            collisions > 0 ? "text-warning-foreground" : "text-muted-foreground",
          )}
        >
          {collisions > 0
            ? gt`${plural(
                { count: collisions },
                {
                  one: part`${{ count: collisions }} conflict`,
                  other: part`${{ count: collisions }} conflicts`,
                },
              )}`
            : gt`${plural(
                { count: radar.files.length },
                {
                  one: part`${{ count: radar.files.length }} file`,
                  other: part`${{ count: radar.files.length }} files`,
                },
              )}`}
        </span>
      </ThreadDetailsControl>
      {open ? (
        <ConflictRadarDialog
          environmentId={environmentId}
          radar={radar}
          threads={threads}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

/** A row per file, a column per checkout. A line joins the checkouts Git cannot merge. */
function ConflictRadarDialog({
  environmentId,
  radar,
  threads,
  onClose,
}: {
  readonly environmentId: EnvironmentId;
  readonly radar: ReviewConflictRadarResult;
  readonly threads: ReadonlyArray<EnvironmentThreadShell>;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const [selected, setSelected] = useState(() =>
    radar.files[0]?.outcome === "collides" ? radar.files[0].path : null,
  );
  // The orchestrator changes no files itself, so nothing is handed to it here.
  const settings = useAtomValue(serverEnvironment.settingsValueAtom(environmentId));
  const workers = threads.filter(({ id }) => !settings || !leadsProject(settings, id));
  const threadOf = (checkout: string) => {
    const ids = radar.checkouts.find(({ path }) => path === checkout)?.threadIds ?? [];
    return workers.find(({ id }) => ids.includes(id));
  };
  // Only checkouts that share a file with another one.
  const shared = new Set(radar.files.flatMap(({ checkouts }) => checkouts));
  const columns = radar.checkouts.filter(({ path }) => shared.has(path));
  const nameOf = (checkout: string) =>
    threadOf(checkout)?.title ?? columns.find(({ path }) => path === checkout)?.branch ?? checkout;
  const file = radar.files.find(({ path }) => path === selected);

  const askToResolve = (checkout: string, { path, checkouts, outcome }: ReviewConflictFile) => {
    const thread = threadOf(checkout);
    if (!thread) return;
    const others = checkouts
      .filter((other) => other !== checkout)
      .map((other) => `"${nameOf(other)}" in ${other}`)
      .join(" and ");
    const target = scopeThreadRef(thread.environmentId, thread.id);
    const store = useComposerDraftStore.getState();
    const draft = store.getComposerDraft(target)?.prompt.trim();
    const request = `This thread and ${others} both changed ${path}, and ${outcome === "collides" ? "Git cannot merge the two versions" : "Git could not try to merge the two versions"}. Read the other version, bring both changes together here, and tell me what you kept.`;
    store.setPrompt(target, draft ? `${draft}\n\n${request}` : request);
    onClose();
    void navigate({ to: "/$environmentId/$threadId", params: buildThreadRouteParams(target) });
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogPopup className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>
            <T>Overlaps</T>
          </DialogTitle>
          <DialogDescription>
            <T>Files that more than one open thread changed, before anything is merged.</T>
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <div className="-mx-2 overflow-x-auto">
            <table className="conflict-radar w-full text-sm">
              <thead>
                <tr>
                  <th scope="col" className="w-full" aria-label={gt`File`} />
                  {columns.map(({ path, branch }) => (
                    <th
                      key={path}
                      scope="col"
                      className="min-w-32 max-w-40 px-2 pb-2 text-xs font-medium text-muted-foreground"
                    >
                      <SharedTooltipTrigger
                        label={branch ?? path}
                        render={<span className="line-clamp-2" />}
                      >
                        {nameOf(path)}
                      </SharedTooltipTrigger>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {radar.files.map((entry) => {
                  const collides = entry.outcome === "collides";
                  const ends = columns.flatMap(({ path }, index) =>
                    entry.collisions.some(({ left, right }) => left === path || right === path)
                      ? [index]
                      : [],
                  );
                  const folder = entry.path.slice(0, entry.path.lastIndexOf("/") + 1);
                  return (
                    <tr
                      key={entry.path}
                      data-selected={entry.path === selected || undefined}
                      data-collides={collides || undefined}
                    >
                      <th scope="row" className="max-w-0 text-left font-normal">
                        <button
                          type="button"
                          className="flex h-9 w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-lg px-2 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                          aria-pressed={entry.path === selected}
                          onClick={() => setSelected(entry.path)}
                        >
                          <span aria-hidden className="conflict-radar-dot" />
                          {/* A long folder gives way, the file's own name stays. */}
                          <span className="flex min-w-0">
                            <span className="truncate text-muted-foreground">{folder}</span>
                            <span className="shrink-0">{entry.path.slice(folder.length)}</span>
                          </span>
                        </button>
                      </th>
                      {columns.map(({ path }, index) => {
                        const changed = entry.checkouts.includes(path);
                        const [first = -1, last = -1] = [ends[0], ends.at(-1)];
                        return (
                          <td
                            key={path}
                            data-changed={changed || undefined}
                            data-collides={ends.includes(index) || undefined}
                            data-line={
                              ends.length < 2 || index < first || index > last
                                ? undefined
                                : index === first
                                  ? "start"
                                  : index === last
                                    ? "end"
                                    : "through"
                            }
                          >
                            <span aria-hidden />
                            <span className="sr-only">
                              {ends.includes(index)
                                ? gt`Conflict`
                                : changed
                                  ? gt`Changed`
                                  : gt`Not changed`}
                            </span>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {file ? (
            <div className="rounded-xl bg-foreground/5 p-4">
              <p className="text-sm">
                {file.outcome === "collides" ? (
                  <T>Git cannot join these changes. One of the threads can bring them together.</T>
                ) : file.outcome === "merges" ? (
                  <T>Git joins these changes by itself. Nothing to do.</T>
                ) : (
                  <T>This merge could not be tried, so look at both versions.</T>
                )}
              </p>
              {file.outcome === "merges" ? null : (
                <div className="mt-3 flex flex-wrap gap-2">
                  {file.checkouts.filter(threadOf).map((checkout) => (
                    <Button
                      key={checkout}
                      size="sm"
                      variant="outline"
                      onClick={() => askToResolve(checkout, file)}
                    >
                      <span className="max-w-56 truncate">{gt`Resolve in ${{ thread: nameOf(checkout) }}`}</span>
                    </Button>
                  ))}
                </div>
              )}
            </div>
          ) : null}
          {radar.omittedFiles > 0 || radar.omittedCheckouts > 0 ? (
            <p className="text-xs text-muted-foreground">
              <T>
                <Var>{radar.omittedFiles}</Var> more files and <Var>{radar.omittedCheckouts}</Var>{" "}
                more checkouts are not shown.
              </T>
            </p>
          ) : null}
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  );
}
