import { describe, expect, it } from "vite-plus/test";

import { reloadEdits } from "./reloadEdits";

function apply(current: string, edits: ReturnType<typeof reloadEdits>): string {
  return edits.reduceRight(
    (text, edit) => text.slice(0, edit.start) + edit.text + text.slice(edit.end),
    current,
  );
}

describe("reloadEdits", () => {
  it.each([
    ["a\nb\nc\n", "a\nb\nc\n"],
    ["a\nb\nc\n", "new\na\nb\nc2\n"],
    ["a\nb\nc", "a\nc\nd\n"],
    ["const a = 1;\nkeep\nconst b = 2;\n", "const a = 10;\nkeep\nconst b = 3;\nend"],
    ["aaa\naaa\n", "aaa\n"],
    ["", "text\n"],
    ["text\n", ""],
  ])("turns %j into %j", (current, next) => {
    expect(apply(current, reloadEdits(current, next))).toBe(next);
  });

  it("leaves the text between two changes alone", () => {
    expect(reloadEdits("one\nkeep\nthree\n", "one!\nkeep\n3\n")).toEqual([
      { start: 3, end: 3, text: "!" },
      { start: 9, end: 14, text: "3" },
    ]);
  });
});
