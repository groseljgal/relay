import { assert, describe, it } from "@effect/vitest";

import {
  claudeCodeReview,
  codexCodeReview,
  parseCodexReviewCommand,
} from "./codeReviewFindings.ts";

describe("codexCodeReview", () => {
  it("reads every finding of Codex's rendered review", () => {
    const review = [
      "The patch breaks saving.",
      "",
      "Full review comments:",
      "",
      "- [P0] Write the file — not its copy — /repo/src/save file.ts:10-12",
      "  The copy is deleted a line later.",
      "  ",
      "  - so nothing is left",
      "  ```suggestion",
      "    await write(file);",
      "  ```",
      "",
      "- Name the limit — /private/repo/src/limits.ts:3-3",
      "  A magic number.",
    ].join("\n");
    assert.deepEqual(codexCodeReview(review, ["/repo", "/private/repo/"]), {
      format: "findings",
      text: "The patch breaks saving.",
      findings: [
        {
          file: "src/save file.ts",
          line: 10,
          endLine: 12,
          severity: "critical",
          summary: "Write the file — not its copy",
          explanation: "The copy is deleted a line later.\n\n- so nothing is left",
          suggestion: "  await write(file);",
        },
        {
          file: "src/limits.ts",
          line: 3,
          endLine: 3,
          severity: null,
          summary: "Name the limit",
          explanation: "A magic number.",
          suggestion: null,
        },
      ],
    });
  });

  it.each([
    "I found no problems.",
    "Verdict.\n\nReview comment:\n\n- Title without a place\n  Body.",
    "Verdict.\n\nReview comment:\n\n- Fine — /repo/a.ts:1-2\n  Body.\nprose the layout never has",
  ])("keeps text it cannot read for certain: %j", (review) => {
    assert.deepEqual(codexCodeReview(review, ["/repo"]), {
      format: "text",
      findings: [],
      text: review,
    });
  });
});

it("reads Claude's reported findings, and nothing from a call still streaming in", () => {
  const finding = { file: "src/a.ts", line: 7, summary: "Off by one", failure_scenario: "n = 0" };
  assert.deepEqual(
    claudeCodeReview({ level: "high", findings: [{ ...finding, outcome: "fixed" }] })?.findings,
    [
      {
        file: "src/a.ts",
        line: 7,
        endLine: null,
        severity: null,
        summary: "Off by one",
        explanation: "n = 0",
        suggestion: null,
        outcome: "fixed",
      },
    ],
  );
  assert.deepEqual(claudeCodeReview({ findings: [] })?.findings, []);
  assert.isUndefined(claudeCodeReview({ findings: [{ file: "src/a.ts" }] }));
});

it.each([
  ["/review", { type: "uncommittedChanges" }],
  ["/review --base release/1.2", { type: "baseBranch", branch: "release/1.2" }],
  ["/review --commit=abc123", { type: "commit", sha: "abc123" }],
  [
    "/review --base main and the docs",
    { type: "custom", instructions: "--base main and the docs" },
  ],
  ["/reviewer", null],
] as const)("reads %j", (text, target) => {
  assert.deepEqual(parseCodexReviewCommand({ text, attachments: [] }), target);
});
