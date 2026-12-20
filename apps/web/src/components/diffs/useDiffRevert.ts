import { useAtomValue } from "@effect/atom-react";
import type { FileDiffMetadata } from "@pierre/diffs";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  ReviewRevertRefusedError,
  type EnvironmentId,
  type ScopedThreadRef,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { useGT, useMessages } from "gt-react";
import { useState } from "react";

import { resolveFileDiffPath } from "~/lib/diffRendering";
import { reviewEnvironment } from "~/state/review";
import { useAtomCommand } from "~/state/use-atom-command";

import { toastManager } from "../ui/toast";
import { stackedThreadToast } from "../ui/toastHelpers";
import { toRevertHunk } from "./diffRevert.logic";

// Long enough to notice that the wrong change went, unlike a plain confirmation.
const UNDO_TIMEOUT_MS = 15_000;
const isRevertRefused = Schema.is(ReviewRevertRefusedError);

/** Reverts a file or a hunk of the uncommitted diff of `cwd`, with an undo in the toast. */
export function useDiffRevert({
  environmentId,
  cwd,
  threadRef,
  ignoreWhitespace,
}: {
  environmentId: EnvironmentId | null;
  cwd: string | null;
  threadRef: ScopedThreadRef | null;
  ignoreWhitespace: boolean;
}) {
  const gt = useGT();
  const messages = useMessages();
  const allowed = useAtomValue(reviewEnvironment.revertChange.permissionAtom(environmentId));
  const revertChange = useAtomCommand(reviewEnvironment.revertChange, { reportFailure: false });
  const undoRevert = useAtomCommand(reviewEnvironment.undoRevert, { reportFailure: false });
  const [isReverting, setIsReverting] = useState(false);
  const data = threadRef === null ? {} : { threadRef };

  const undo = async (
    target: { environmentId: EnvironmentId; cwd: string },
    path: string,
    undoToken: string,
  ) => {
    const result = await undoRevert({
      environmentId: target.environmentId,
      input: { cwd: target.cwd, undoToken },
    });
    if (result._tag === "Success" || isAtomCommandInterrupted(result)) return;
    const error = squashAtomCommandFailure(result);
    const reason = isRevertRefused(error) ? error.reason : null;
    toastManager.add(
      stackedThreadToast({
        type: "error",
        title: gt`Could not undo the revert of ${{ path }}`,
        description:
          reason === "changed"
            ? gt`The file has changed since, so undoing would overwrite newer work.`
            : reason === "expired"
              ? gt`This revert can no longer be undone.`
              : (thrownErrorMessage(error, messages) ?? gt`An error occurred.`),
        data,
      }),
    );
  };

  const revert = async (fileDiff: FileDiffMetadata, hunkIndex?: number) => {
    if (environmentId === null || cwd === null || isReverting) return;
    const path = resolveFileDiffPath(fileDiff);
    const shownHunk = hunkIndex === undefined ? undefined : fileDiff.hunks[hunkIndex];
    const hunk = shownHunk && toRevertHunk(fileDiff, shownHunk, ignoreWhitespace);
    setIsReverting(true);
    const result = await revertChange({
      environmentId,
      input: { cwd, path, previousPath: fileDiff.prevName ?? null, ...(hunk ? { hunk } : {}) },
    });
    setIsReverting(false);
    if (result._tag === "Success") {
      const { undoToken } = result.value;
      const toastId = toastManager.add(
        stackedThreadToast({
          type: "success",
          title: hunk ? gt`Change reverted` : gt`File reverted`,
          description: path,
          timeout: UNDO_TIMEOUT_MS,
          actionProps: {
            children: gt`Undo`,
            onClick: () => {
              toastManager.close(toastId);
              void undo({ environmentId, cwd }, path, undoToken);
            },
          },
          data,
        }),
      );
      return;
    }
    if (isAtomCommandInterrupted(result)) return;
    const error = squashAtomCommandFailure(result);
    const reason = isRevertRefused(error) ? error.reason : null;
    toastManager.add(
      stackedThreadToast({
        type: "error",
        title: gt`Could not revert ${{ path }}`,
        description:
          reason === "changed"
            ? gt`The file has changed since this diff was made. Try again on the refreshed diff.`
            : reason === "unsupported"
              ? hunk
                ? gt`Only the whole file can be reverted here.`
                : gt`This kind of file cannot be reverted here.`
              : (thrownErrorMessage(error, messages) ?? gt`An error occurred.`),
        data,
      }),
    );
  };

  return { canRevert: allowed && cwd !== null, isReverting, revert };
}
