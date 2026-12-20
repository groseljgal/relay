import type { CodeReview, CodeReviewFinding } from "@t3tools/contracts";
import type { V2ReviewStartParams__ReviewTarget } from "effect-codex-app-server/schema";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

const MAX_FINDINGS = 200;

/** What a `/review` message asks Codex to review, with the flags of `codex review`; else null. */
export function parseCodexReviewCommand(message: {
  readonly text: string;
  readonly attachments: ReadonlyArray<unknown>;
}): V2ReviewStartParams__ReviewTarget | null {
  if (message.attachments.length > 0) return null;
  const match = /^\/review(?:\s+([\s\S]*))?$/u.exec(message.text.trim());
  if (match === null) return null;
  const instructions = (match[1] ?? "").trim();
  if (instructions === "" || instructions === "--uncommitted") {
    return { type: "uncommittedChanges" };
  }
  const [, flag, value] = /^--(base|commit)(?:\s+|=)(\S+)$/u.exec(instructions) ?? [];
  if (flag === "base" && value !== undefined) return { type: "baseBranch", branch: value };
  if (flag === "commit" && value !== undefined) return { type: "commit", sha: value };
  return { type: "custom", instructions };
}

const CODEX_SEVERITIES = ["critical", "high", "medium", "low"] as const;
const CODEX_FINDINGS_HEADER = /(?:^|\n\n)(?:Full review comments|Review comment):\n\n(?=- )/u;
const CODEX_FINDING = /^- (?:\[P([0-3])\] )?(.+) — (.+):(\d+)-(\d+)$/u;
const SUGGESTION_BLOCK = /^```suggestion[^\n]*\n([\s\S]*?)^```[ \t]*$/gmu;

const lineNumber = (value: number | undefined) =>
  value !== undefined && Number.isInteger(value) && value > 0 ? value : null;

function relativeToRoot(file: string, roots: ReadonlyArray<string>): string {
  const slashed = file.replaceAll("\\", "/");
  for (const root of roots) {
    const prefix = `${root.replaceAll("\\", "/").replace(/\/+$/, "")}/`;
    if (slashed.startsWith(prefix)) return slashed.slice(prefix.length);
  }
  return file;
}

/**
 * Reads the text Codex's app server renders a review's findings into (`render_review_output_text`
 * in codex-rs). Its protocol has no structured field for them. Anything that is not exactly that
 * layout stays text, and so does a review without findings: prose from a reviewer that broke its
 * output format looks the same.
 */
export function codexCodeReview(review: string, roots: ReadonlyArray<string>): CodeReview {
  const asText: CodeReview = { format: "text", findings: [], text: review.trim() };
  const header = CODEX_FINDINGS_HEADER.exec(review);
  if (header === null) return asText;
  const found: Array<{ readonly match: RegExpExecArray; readonly body: string[] }> = [];
  for (const line of review.slice(header.index + header[0].length).split("\n")) {
    const match = CODEX_FINDING.exec(line);
    if (match !== null) found.push({ match, body: [] });
    else if (line.startsWith("  ")) found.at(-1)?.body.push(line.slice(2));
    else if (line !== "") return asText;
  }
  const findings = found.slice(0, MAX_FINDINGS).map(({ match, body }): CodeReviewFinding => {
    const [, priority, summary = "", file = "", start, end] = match;
    const explanation = body.join("\n");
    const suggestions = [...explanation.matchAll(SUGGESTION_BLOCK)];
    // Two blocks are alternatives or steps, which only the explanation tells apart.
    const suggestion = suggestions.length === 1 ? suggestions[0] : undefined;
    return {
      file: relativeToRoot(file, roots),
      line: lineNumber(Number(start)),
      endLine: lineNumber(Number(end)),
      severity: priority === undefined ? null : (CODEX_SEVERITIES[Number(priority)] ?? null),
      summary,
      explanation: (suggestion === undefined
        ? explanation
        : explanation.replace(suggestion[0], "")
      ).trim(),
      suggestion: suggestion === undefined ? null : (suggestion[1] ?? "").replace(/\n$/, ""),
    };
  });
  return { format: "findings", findings, text: review.slice(0, header.index).trim() };
}

/** The tool Claude Code's `/code-review` reports through when the host asks for a findings list. */
export const CLAUDE_REPORT_FINDINGS_TOOL = "ReportFindings";

const decodeReportFindings = Schema.decodeUnknownOption(
  Schema.Struct({
    findings: Schema.Array(
      Schema.Struct({
        file: Schema.String,
        line: Schema.optional(Schema.Number),
        summary: Schema.String,
        failure_scenario: Schema.String,
        category: Schema.optional(Schema.String),
        outcome: Schema.optional(Schema.String),
      }),
    ),
  }),
);

const isOutcome = (value: string | undefined): value is NonNullable<CodeReviewFinding["outcome"]> =>
  value === "fixed" || value === "skipped" || value === "no_change_needed";

/** Undefined while the call is still streaming in, or when it does not have the known shape. */
export function claudeCodeReview(toolInput: unknown): CodeReview | undefined {
  const report = Option.getOrUndefined(decodeReportFindings(toolInput));
  if (report === undefined) return undefined;
  return {
    format: "findings",
    findings: report.findings.slice(0, MAX_FINDINGS).map((finding) => ({
      file: finding.file.replace(/^\.\//, ""),
      line: lineNumber(finding.line),
      endLine: null,
      severity: null,
      summary: finding.summary,
      explanation: finding.failure_scenario,
      suggestion: null,
      ...(finding.category === undefined ? {} : { category: finding.category }),
      ...(isOutcome(finding.outcome) ? { outcome: finding.outcome } : {}),
    })),
    text: "",
  };
}
