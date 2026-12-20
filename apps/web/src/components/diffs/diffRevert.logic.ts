import type { AnnotationSide, FileDiffMetadata } from "@pierre/diffs";
import type { ReviewRevertHunk } from "@t3tools/contracts";

type DiffHunk = FileDiffMetadata["hunks"][number];

/** The line above a hunk's first change, or 0 for the top of the file. */
export function hunkActionPosition(
  fileDiff: FileDiffMetadata,
  hunk: DiffHunk,
): { readonly side: AnnotationSide; readonly lineNumber: number } {
  const side = fileDiff.type === "deleted" ? "deletions" : "additions";
  const start = side === "deletions" ? hunk.deletionStart : hunk.additionStart;
  const leading = hunk.hunkContent[0];
  const contextLines = leading?.type === "context" ? leading.lines : 0;
  return { side, lineNumber: Math.max(0, start + contextLines - 1) };
}

/** What the server compares with its own diff. An added or deleted file is one change as a whole. */
export function toRevertHunk(
  fileDiff: FileDiffMetadata,
  hunk: DiffHunk,
  ignoreWhitespace: boolean,
): ReviewRevertHunk | undefined {
  if (fileDiff.type === "new" || fileDiff.type === "deleted") return undefined;
  const removed: string[] = [];
  const added: string[] = [];
  const text = (line: string) => line.replace(/\r?\n$/, "");
  // Pierre pairs similar lines, which can split a change into several; their order is Git's.
  for (const content of hunk.hunkContent) {
    if (content.type === "context") continue;
    const { deletionLineIndex, deletions, additionLineIndex, additions } = content;
    removed.push(
      ...fileDiff.deletionLines.slice(deletionLineIndex, deletionLineIndex + deletions).map(text),
    );
    added.push(
      ...fileDiff.additionLines.slice(additionLineIndex, additionLineIndex + additions).map(text),
    );
  }
  return {
    oldStart: hunk.deletionStart,
    oldCount: hunk.deletionCount,
    newStart: hunk.additionStart,
    newCount: hunk.additionCount,
    removed,
    added,
    ignoreWhitespace,
  };
}
