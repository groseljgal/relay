import * as Schema from "effect/Schema";
import {
  GitRefName,
  NonBlankString,
  NonNegativeInt,
  ThreadId,
  TrimmedNonEmptyString,
} from "./baseSchemas.ts";
import { GitCommandError } from "./git.ts";
import { VcsError } from "./vcs.ts";

// An object id or HEAD, never an option-looking ref, since it is passed to git as a revision.
const ReviewMergeBase = Schema.String.check(
  Schema.isPattern(/^(?:[0-9a-f]{40}|[0-9a-f]{64}|HEAD)$/),
);

export const ReviewDiffChangeType = Schema.Literals([
  "change",
  "rename-pure",
  "rename-changed",
  "new",
  "deleted",
]);
export type ReviewDiffChangeType = typeof ReviewDiffChangeType.Type;

export const ReviewDiffPreviewInput = Schema.Struct({
  cwd: NonBlankString,
  baseRef: Schema.optional(GitRefName),
  // A branch-range file read reuses its preview's merge base instead of resolving it again.
  mergeBase: Schema.optionalKey(ReviewMergeBase),
  commitSha: Schema.optional(TrimmedNonEmptyString),
  ignoreWhitespace: Schema.optionalKey(Schema.Boolean),
  sourceKind: Schema.optionalKey(Schema.Literals(["working-tree", "branch-range"])),
  trackedOnly: Schema.optionalKey(Schema.Boolean),
  /** From a trackedOnly result, so the complete read adds only the untracked files. */
  completionToken: Schema.optionalKey(Schema.String),
  /** Opt into delta completion responses instead of resending tracked files. */
  completionDelta: Schema.optionalKey(Schema.Boolean),
  /** Attach per-file content fingerprints so patch caches survive unchanged refreshes. */
  includeFileFingerprints: Schema.optionalKey(Schema.Boolean),
  metadataOnly: Schema.optionalKey(Schema.Boolean),
  file: Schema.optionalKey(
    Schema.Struct({
      path: Schema.NonEmptyString,
      previousPath: Schema.NullOr(Schema.NonEmptyString),
      sourceKind: Schema.Literals(["working-tree", "branch-range", "commit"]),
      // The preview's change type; the server still confirms a tracked path before relying on it.
      changeType: Schema.optionalKey(ReviewDiffChangeType),
    }),
  ),
});
export type ReviewDiffPreviewInput = typeof ReviewDiffPreviewInput.Type;

export const ReviewBranchCommitsInput = Schema.Struct({
  cwd: NonBlankString,
  baseRef: Schema.optional(GitRefName),
});
export type ReviewBranchCommitsInput = typeof ReviewBranchCommitsInput.Type;

export const ReviewBranchCommitsResult = Schema.Struct({
  commits: Schema.Array(
    Schema.Struct({
      sha: Schema.String,
      subject: Schema.String,
      committedAt: Schema.String,
    }),
  ),
  truncated: Schema.Boolean,
});
export type ReviewBranchCommitsResult = typeof ReviewBranchCommitsResult.Type;

export const ReviewDiffPreviewSourceKind = Schema.Literals([
  "working-tree",
  "branch-range",
  "commit",
]);
export type ReviewDiffPreviewSourceKind = typeof ReviewDiffPreviewSourceKind.Type;

export const ReviewDiffFileStat = Schema.Struct({
  path: Schema.String,
  previousPath: Schema.NullOr(Schema.String),
  // Older servers omit it.
  changeType: Schema.optionalKey(ReviewDiffChangeType),
  additions: Schema.Number,
  deletions: Schema.Number,
  // Content identity for patch cache invalidation; present only when requested.
  fingerprint: Schema.optionalKey(TrimmedNonEmptyString),
});
export type ReviewDiffFileStat = typeof ReviewDiffFileStat.Type;

export const ReviewDiffPreviewSource = Schema.Struct({
  id: TrimmedNonEmptyString,
  kind: ReviewDiffPreviewSourceKind,
  title: TrimmedNonEmptyString,
  commitSubject: Schema.optionalKey(TrimmedNonEmptyString),
  baseRef: Schema.NullOr(GitRefName),
  headRef: Schema.NullOr(GitRefName),
  // Branch-range only; older servers omit it.
  mergeBase: Schema.optionalKey(ReviewMergeBase),
  // Branch-range only: no commit lies between the base and HEAD, so this is the uncommitted diff.
  baseIsHead: Schema.optionalKey(Schema.Boolean),
  diff: Schema.String,
  diffHash: TrimmedNonEmptyString,
  truncated: Schema.Boolean,
  patchesDeferred: Schema.optionalKey(Schema.Boolean),
  files: Schema.optionalKey(Schema.Array(ReviewDiffFileStat)),
});
export type ReviewDiffPreviewSource = typeof ReviewDiffPreviewSource.Type;

export const ReviewDiffFileContentsInput = Schema.Struct({
  cwd: NonBlankString,
  sourceKind: ReviewDiffPreviewSourceKind,
  changeType: ReviewDiffChangeType,
  baseRef: Schema.NullOr(GitRefName),
  headRef: Schema.NullOr(GitRefName),
  oldPath: Schema.NonEmptyString,
  newPath: Schema.NonEmptyString,
});
export type ReviewDiffFileContentsInput = typeof ReviewDiffFileContentsInput.Type;

export const ReviewDiffFileContentsResult = Schema.Struct({
  oldContents: Schema.String,
  newContents: Schema.String,
});
export type ReviewDiffFileContentsResult = typeof ReviewDiffFileContentsResult.Type;

export const ReviewDiffPreviewResult = Schema.Struct({
  cwd: NonBlankString,
  generatedAt: Schema.DateTimeUtc,
  sources: Schema.Array(ReviewDiffPreviewSource),
  incomplete: Schema.optionalKey(Schema.Boolean),
  completionToken: Schema.optionalKey(Schema.String),
  completionMode: Schema.optionalKey(Schema.Literals(["unchanged", "append-files"])),
});
export type ReviewDiffPreviewResult = typeof ReviewDiffPreviewResult.Type;

export const ReviewDiffPreviewError = Schema.Union([VcsError, GitCommandError]);
export type ReviewDiffPreviewError = typeof ReviewDiffPreviewError.Type;

/** `cwd` is any checkout of the repository whose open threads are compared. */
export const ReviewConflictRadarInput = Schema.Struct({ cwd: NonBlankString });
export type ReviewConflictRadarInput = typeof ReviewConflictRadarInput.Type;

export const ReviewConflictCheckout = Schema.Struct({
  path: Schema.String,
  branch: Schema.NullOr(GitRefName),
  /** Open threads working in this checkout, the most recently active first. */
  threadIds: Schema.Array(ThreadId),
  /** Files that differ from the merge base with the default branch, uncommitted ones included. */
  changedFiles: NonNegativeInt,
  /** False when Git could not read the checkout: its changes are missing from `files`. */
  readable: Schema.Boolean,
});
export type ReviewConflictCheckout = typeof ReviewConflictCheckout.Type;

export const ReviewConflictFile = Schema.Struct({
  path: Schema.String,
  /** `path` of every checkout that changed the file. */
  checkouts: Schema.Array(Schema.String),
  /**
   * "collides": merging two of these checkouts stops on this file. "merges": Git joins the
   * changes by itself. "unknown": the merge could not be tried, so nothing is claimed.
   */
  outcome: Schema.Literals(["collides", "merges", "unknown"]),
  /** The pairs of checkouts that collide. */
  collisions: Schema.Array(Schema.Struct({ left: Schema.String, right: Schema.String })),
});
export type ReviewConflictFile = typeof ReviewConflictFile.Type;

export const ReviewConflictRadarResult = Schema.Struct({
  defaultBranch: Schema.NullOr(GitRefName),
  checkouts: Schema.Array(ReviewConflictCheckout),
  /** Files more than one checkout changed, colliding ones first. */
  files: Schema.Array(ReviewConflictFile),
  /** Checkouts left out because more were open than one request compares. */
  omittedCheckouts: NonNegativeInt,
  omittedFiles: NonNegativeInt,
});
export type ReviewConflictRadarResult = typeof ReviewConflictRadarResult.Type;

/** A hunk of the working-tree diff as the caller saw it; lines carry no prefix or line ending. */
export const ReviewRevertHunk = Schema.Struct({
  oldStart: Schema.Int,
  oldCount: Schema.Int,
  newStart: Schema.Int,
  newCount: Schema.Int,
  removed: Schema.Array(Schema.String),
  added: Schema.Array(Schema.String),
  ignoreWhitespace: Schema.optionalKey(Schema.Boolean),
});
export type ReviewRevertHunk = typeof ReviewRevertHunk.Type;

export const ReviewRevertChangeInput = Schema.Struct({
  cwd: NonBlankString,
  path: Schema.NonEmptyString,
  previousPath: Schema.NullOr(Schema.NonEmptyString),
  /** Left out, the whole file goes back to HEAD. */
  hunk: Schema.optionalKey(ReviewRevertHunk),
});
export type ReviewRevertChangeInput = typeof ReviewRevertChangeInput.Type;

export const ReviewRevertChangeResult = Schema.Struct({ undoToken: TrimmedNonEmptyString });
export type ReviewRevertChangeResult = typeof ReviewRevertChangeResult.Type;

export const ReviewUndoRevertInput = Schema.Struct({
  cwd: NonBlankString,
  undoToken: TrimmedNonEmptyString,
});
export type ReviewUndoRevertInput = typeof ReviewUndoRevertInput.Type;

const REVIEW_REVERT_REFUSALS = {
  changed: "The file has changed since. Nothing was changed.",
  unsupported: "This change cannot be reverted here. Nothing was changed.",
  expired: "This revert can no longer be undone.",
} as const;

/** The working tree is as it was before the call. */
export class ReviewRevertRefusedError extends Schema.TaggedError<ReviewRevertRefusedError>()(
  "ReviewRevertRefusedError",
  {
    cwd: Schema.String,
    reason: Schema.Literals(["changed", "unsupported", "expired"]),
  },
) {
  override get message(): string {
    return REVIEW_REVERT_REFUSALS[this.reason];
  }
}

export const ReviewRevertError = Schema.Union([ReviewDiffPreviewError, ReviewRevertRefusedError]);
export type ReviewRevertError = typeof ReviewRevertError.Type;
