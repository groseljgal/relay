import { expect, it } from "vite-plus/test";

import { getRenderablePatch } from "~/lib/diffRendering";

import { hunkActionPosition, toRevertHunk } from "./diffRevert.logic";

// The server refuses a hunk whose lines differ from its own diff, so a parser that reorders or
// trims them would turn every revert into a refusal.
it("sends a hunk's lines as Git wrote them and places its action above the first change", () => {
  const patch = [
    "diff --git a/a.ts b/a.ts",
    "--- a/a.ts",
    "+++ b/a.ts",
    "@@ -1,3 +1,4 @@",
    "-const first = read(alpha);",
    "-const second = read(beta);",
    "+// note",
    "+const second = write(beta);",
    "+const first = write(alpha);",
    " ",
    "@@ -20,4 +21,4 @@ function tail() {",
    " one",
    " two\r",
    "-three\r",
    "+THREE\r",
    "-last",
    "\\ No newline at end of file",
    "+last",
    "",
  ].join("\n");
  const rendered = getRenderablePatch(patch, "test", { compactPartialHunkOffsets: true });
  if (rendered?.kind !== "files") throw new Error("The patch did not parse");
  const file = rendered.files[0]!;

  expect(file.hunks.map((hunk) => toRevertHunk(file, hunk, false))).toEqual([
    {
      oldStart: 1,
      oldCount: 3,
      newStart: 1,
      newCount: 4,
      removed: ["const first = read(alpha);", "const second = read(beta);"],
      added: ["// note", "const second = write(beta);", "const first = write(alpha);"],
      ignoreWhitespace: false,
    },
    {
      oldStart: 20,
      oldCount: 4,
      newStart: 21,
      newCount: 4,
      removed: ["three", "last"],
      added: ["THREE", "last"],
      ignoreWhitespace: false,
    },
  ]);
  expect(file.hunks.map((hunk) => hunkActionPosition(file, hunk))).toEqual([
    { side: "additions", lineNumber: 0 },
    { side: "additions", lineNumber: 22 },
  ]);
});
