import * as Schema from "effect/Schema";

import { PositiveInt } from "./baseSchemas.ts";

export const CodeReviewFinding = Schema.Struct({
  /** Relative to the repository root with `/`, as diffs name files; absolute when outside it. */
  file: Schema.String,
  /** 1-based lines of the reviewed version; null when the finding is about the whole file. */
  line: Schema.NullOr(PositiveInt),
  endLine: Schema.NullOr(PositiveInt),
  /** Null when the agent gave none. Claude gives none, but lists the most severe first. */
  severity: Schema.NullOr(Schema.Literals(["critical", "high", "medium", "low"])),
  summary: Schema.String,
  explanation: Schema.String,
  /** What replaces `line` to `endLine`; an empty string deletes them. */
  suggestion: Schema.NullOr(Schema.String),
  /** The agent's own label, such as "correctness" or "security". */
  category: Schema.optional(Schema.String),
  /** Set when the agent reports again after working through its findings. */
  outcome: Schema.optional(Schema.Literals(["fixed", "skipped", "no_change_needed"])),
});
export type CodeReviewFinding = typeof CodeReviewFinding.Type;

/** A code review's result, in one shape for every agent. */
export const CodeReview = Schema.Struct({
  /**
   * "findings": `findings` is complete, and empty when nothing was found. "text": the agent
   * answered in prose that is not read as data, so `findings` is empty and `text` is the answer.
   */
  format: Schema.Literals(["findings", "text"]),
  findings: Schema.Array(CodeReviewFinding),
  /** The verdict beside the findings, or the whole answer. */
  text: Schema.String,
});
export type CodeReview = typeof CodeReview.Type;
