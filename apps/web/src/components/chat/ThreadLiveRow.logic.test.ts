import { expect, it } from "vite-plus/test";

import { firstLine } from "./ThreadLiveRow.logic";

it("says the first thing a message says, without its Markdown", () => {
  expect(firstLine("\n## **Top-up** is fixed\n\nMore")).toBe("Top-up is fixed");
  expect(firstLine("```ts\nconst a = 1;\n```\n---\n- See [the page](https://a.b) and `x`")).toBe(
    "See the page and x",
  );
  expect(firstLine("```\nonly code\n```")).toBe("");
});
