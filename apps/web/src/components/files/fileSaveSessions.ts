import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  AuthFilesystemWriteScope,
  type EnvironmentId,
  ProjectWriteFileError,
} from "@t3tools/contracts";
import {
  type AtomCommandResult,
  isAtomCommandInterrupted,
  isAtomCommandOutcomeUnknown,
  runAtomCommand,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import * as Schema from "effect/Schema";
import { Atom } from "effect/reactivity";
import { getMessages, msg } from "gt-react";
import { useEffect } from "react";

import { toastManager } from "~/components/ui/toast";

import { appAtomRegistry } from "~/rpc/atomRegistry";
import { projectEnvironment } from "~/state/projects";
import { environmentSession, readEnvironmentScope, sessionHasScope } from "~/state/session";

import { fileContentSha256 } from "./fileContentRevision";
import { FileSaveCoordinator } from "./fileSaveCoordinator";
import {
  addUnsavedProjectFileBase,
  clearProjectFileQueryData,
  confirmProjectFileQueryData,
  getProjectFileQueryAtom,
  getUnsavedProjectFileBases,
  getUnsavedProjectFileQueryData,
} from "./projectFilesQueryState";

export interface FileSaveTarget {
  readonly environmentId: EnvironmentId;
  readonly cwd: string;
  readonly relativePath: string;
}

export type FilePendingListener = (relativePath: string, pending: boolean) => void;

export interface FileSaveSessionDeps {
  readonly debounceMs: number;
  readonly canPersist: (target: FileSaveTarget) => boolean;
  /** Calls `onWritable` each time the target environment regains write access. */
  readonly subscribeWritable: (target: FileSaveTarget, onWritable: () => void) => () => void;
  /** `overwrite` replaces whatever is on disk; otherwise a file changed there refuses the write. */
  readonly persist: (
    target: FileSaveTarget,
    contents: string,
    overwrite: boolean,
  ) => Promise<AtomCommandResult<unknown, unknown>>;
  /** Whether the write was refused because the file changed on disk. */
  readonly isConflict: (result: AtomCommandResult<unknown, unknown>) => boolean;
  /** Reports that the file waits for `resolveConflict`, or no longer does. */
  readonly onConflictChange: (target: FileSaveTarget, conflicted: boolean) => void;
  /** Drops the unsaved draft in favor of the version on disk. */
  readonly discardUnsaved: (target: FileSaveTarget) => void;
  readonly confirm: (target: FileSaveTarget, contents: string) => boolean;
  /**
   * Shows a failed write until the user or a timeout dismisses it, then calls `onDismissed`.
   * Returns a function that dismisses it early.
   */
  readonly reportFailure: (
    target: FileSaveTarget,
    result: AtomCommandResult<unknown, unknown>,
    onDismissed: () => void,
  ) => () => void;
  readonly readUnsaved: (target: FileSaveTarget) => string | null;
}

interface FileSaveSession {
  readonly coordinator: FileSaveCoordinator;
  /** Lease count per listener; surfaces may share one listener. */
  readonly listeners: Map<FilePendingListener, number>;
  readonly unsubscribeWritable: () => void;
  leases: number;
  /** The last release flushed, and the session stays open until that settles. */
  flushingOnRelease: boolean;
  /** The file changed on disk under the draft; nothing is written until the user chooses a version. */
  conflicted: boolean;
  /** Set only while the write the user chose to force starts. */
  overwrite: boolean;
}

/**
 * One save session, so one ordered write queue, per file. A released session
 * stays open until its flush settles, so a surface rejoining meanwhile reuses
 * it instead of racing the flush. A session that cannot write closes at once,
 * and the next one, or regained write access, resumes the unsaved draft.
 */
export function createFileSaveSessions(deps: FileSaveSessionDeps) {
  const sessions = new Map<string, FileSaveSession>();
  /** Dismisses each file's visible failure; it outlives the session that reported it. */
  const visibleFailures = new Map<string, () => void>();

  const recover = (target: FileSaveTarget, coordinator: FileSaveCoordinator) => {
    if (!deps.canPersist(target)) return;
    const unsaved = deps.readUnsaved(target);
    if (unsaved !== null) coordinator.change(unsaved);
  };

  const setConflicted = (target: FileSaveTarget, session: FileSaveSession, conflicted: boolean) => {
    session.conflicted = conflicted;
    deps.onConflictChange(target, conflicted);
  };

  const create = (key: string, target: FileSaveTarget): FileSaveSession => {
    const listeners = new Map<FilePendingListener, number>();
    const coordinator: FileSaveCoordinator = new FileSaveCoordinator({
      debounceMs: deps.debounceMs,
      canPersist: () => !session.conflicted && deps.canPersist(target),
      // The last surface's listeners outlive it: a flush that settles after
      // the session is released still has to clear the pending marker.
      onPendingChange: (pending) => {
        for (const listener of listeners.keys()) listener(target.relativePath, pending);
      },
      persist: (contents) => deps.persist(target, contents, session.overwrite),
      // A successful write means the file saves again, so an earlier failure is outdated.
      onConfirmed: (contents) => {
        const dismissFailure = visibleFailures.get(key);
        visibleFailures.delete(key);
        dismissFailure?.();
        setConflicted(target, session, false);
        return deps.confirm(target, contents);
      },
      // One visible error per file: a draft that keeps failing while the user types does not stack errors.
      onFailed: (result) => {
        if (deps.isConflict(result)) {
          setConflicted(target, session, true);
          // With the file closed nobody sees the choice, so the failed save is reported as usual.
          if (session.leases > 0) return;
        }
        if (visibleFailures.has(key)) return;
        const dismiss = deps.reportFailure(target, result, () => {
          if (visibleFailures.get(key) === dismiss) visibleFailures.delete(key);
        });
        visibleFailures.set(key, dismiss);
      },
      onSettled: () => {
        if (!session.flushingOnRelease) return;
        session.flushingOnRelease = false;
        if (session.leases === 0) {
          if (sessions.get(key) === session) sessions.delete(key);
          session.unsubscribeWritable();
        } else if (coordinator.unconfirmedContents !== null) {
          // A surface rejoined while the release flush failed; retry it once.
          recover(target, coordinator);
        }
      },
    });
    const unsubscribeWritable = deps.subscribeWritable(target, () => recover(target, coordinator));
    const session: FileSaveSession = {
      coordinator,
      listeners,
      unsubscribeWritable,
      leases: 0,
      flushingOnRelease: false,
      conflicted: false,
      overwrite: false,
    };
    return session;
  };

  const acquire = (target: FileSaveTarget, onPendingChange: FilePendingListener): (() => void) => {
    const key = fileSaveKey(target);
    const existing = sessions.get(key);
    const session = existing ?? create(key, target);
    sessions.set(key, session);
    session.leases += 1;
    session.listeners.set(onPendingChange, (session.listeners.get(onPendingChange) ?? 0) + 1);
    if (!existing) recover(target, session.coordinator);
    else if (session.coordinator.unconfirmedContents !== null) {
      onPendingChange(target.relativePath, true);
    }

    let released = false;
    return () => {
      if (released) return;
      released = true;
      session.leases -= 1;
      if (session.leases > 0) {
        const count = (session.listeners.get(onPendingChange) ?? 1) - 1;
        if (count > 0) session.listeners.set(onPendingChange, count);
        else session.listeners.delete(onPendingChange);
        return;
      }
      session.flushingOnRelease = true;
      session.coordinator.flush();
    };
  };

  return {
    /** Holds the file's session open until the returned release runs. */
    acquire,
    /** Edits for a file nobody holds open are dropped, so retired editors stay inert. */
    change(target: FileSaveTarget, contents: string): void {
      const session = sessions.get(fileSaveKey(target));
      if (session && session.leases > 0) session.coordinator.change(contents);
    },
    resolveConflict(target: FileSaveTarget, keep: "disk" | "draft"): void {
      const session = sessions.get(fileSaveKey(target));
      if (!session) return;
      setConflicted(target, session, false);
      if (keep === "disk") {
        deps.discardUnsaved(target);
        session.coordinator.discard();
        return;
      }
      // Only this write is forced: the user has not seen a version that lands after it.
      session.overwrite = true;
      session.coordinator.flush();
      session.overwrite = false;
    },
  };
}

function fileSaveKey({ environmentId, cwd, relativePath }: FileSaveTarget): string {
  return `${environmentId}\u0000${cwd}\u0000${relativePath}`;
}

const conflictAtoms = Atom.family((_key: string) => Atom.make(false));

/** Whether the file changed on disk under unsaved edits, so the user has to choose a version. */
export const fileSaveConflictAtom = (target: FileSaveTarget) => conflictAtoms(fileSaveKey(target));

const isProjectWriteFileError = Schema.is(ProjectWriteFileError);

function isFileChangedOnDisk(result: AtomCommandResult<unknown, unknown>): boolean {
  if (result._tag === "Success") return false;
  const error = squashAtomCommandFailure(result);
  return isProjectWriteFileError(error) && error.failure === "changed_on_disk";
}

const refreshFromDisk = ({ environmentId, cwd, relativePath }: FileSaveTarget) =>
  appAtomRegistry.refresh(getProjectFileQueryAtom(environmentId, cwd, relativePath));

const fileSaveSessions = createFileSaveSessions({
  debounceMs: 500,
  canPersist: ({ environmentId }) => readEnvironmentScope(environmentId, AuthFilesystemWriteScope),
  subscribeWritable: ({ environmentId }, onWritable) => {
    const sessionStateAtom = environmentSession.sessionStateAtom(environmentId);
    // A dropped connection keeps the stale grant while waiting, and reconnecting
    // resolves the same grant, so only a settled grant counts as regained access.
    const settledWritable = (state: Parameters<typeof sessionHasScope>[0]) =>
      !state.waiting && sessionHasScope(state, AuthFilesystemWriteScope);
    let writable = settledWritable(appAtomRegistry.get(sessionStateAtom));
    return appAtomRegistry.subscribe(sessionStateAtom, (state) => {
      const next = settledWritable(state);
      if (next && !writable) onWritable();
      writable = next;
    });
  },
  persist: async ({ environmentId, cwd, relativePath }, contents, overwrite) => {
    const write = (base: string | undefined) =>
      runAtomCommand(appAtomRegistry, projectEnvironment.writeFile, {
        environmentId,
        input: {
          cwd,
          relativePath,
          contents,
          ...(base === undefined ? {} : { baseSha256: fileContentSha256(base) }),
        },
      });
    const [base, ...lostWrites] = overwrite
      ? []
      : getUnsavedProjectFileBases(environmentId, cwd, relativePath);
    let result = await write(base);
    for (const lostWrite of lostWrites) {
      if (!isFileChangedOnDisk(result)) break;
      result = await write(lostWrite);
    }
    if (isAtomCommandOutcomeUnknown(result)) {
      addUnsavedProjectFileBase(environmentId, cwd, relativePath, contents);
    }
    return result;
  },
  isConflict: isFileChangedOnDisk,
  onConflictChange: (target, conflicted) => {
    appAtomRegistry.set(fileSaveConflictAtom(target), conflicted);
    // Reads the other version now, so choosing it shows it at once.
    if (conflicted) refreshFromDisk(target);
  },
  discardUnsaved: (target) => {
    clearProjectFileQueryData(target.environmentId, target.cwd, target.relativePath);
    refreshFromDisk(target);
  },
  confirm: ({ environmentId, cwd, relativePath }, contents) =>
    confirmProjectFileQueryData(environmentId, cwd, relativePath, contents),
  reportFailure: (_target, result, onDismissed) => {
    let closed = false;
    let dismiss: (() => void) | undefined;
    void getMessages().then((m) => {
      if (closed) return;
      const reason =
        result._tag === "Failure" && !isAtomCommandInterrupted(result)
          ? thrownErrorMessage(squashAtomCommandFailure(result), m)
          : null;
      const toastId = toastManager.add({
        type: "error",
        title: m(msg("Could not save file")),
        description: reason ?? m(msg("Please try again.")),
        onRemove: onDismissed,
      });
      dismiss = () => toastManager.close(toastId);
    });
    return () => {
      closed = true;
      dismiss?.();
    };
  },
  readUnsaved: ({ environmentId, cwd, relativePath }) =>
    getUnsavedProjectFileQueryData(environmentId, cwd, relativePath)?.contents ?? null,
});

/** Holds the file's save session while the surface is mounted; the last surface to leave flushes. */
export function useFileSaveSession(
  { environmentId, cwd, relativePath }: FileSaveTarget,
  onPendingChange: FilePendingListener,
): void {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the lease is a mount-scoped external resource; React runs every unmount cleanup before mount setups, so a surface switch flushes before the next surface recovers.
  useEffect(
    () => fileSaveSessions.acquire({ environmentId, cwd, relativePath }, onPendingChange),
    [environmentId, cwd, relativePath, onPendingChange],
  );
}

export function changeFileSaveSession(target: FileSaveTarget, contents: string): void {
  fileSaveSessions.change(target, contents);
}

export function resolveFileSaveConflict(target: FileSaveTarget, keep: "disk" | "draft"): void {
  fileSaveSessions.resolveConflict(target, keep);
}
