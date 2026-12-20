// oxlint-disable effecttsgo/node-builtin-import -- reads the app's own sources, outside any Effect runtime
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import { describe, expect, it } from "vite-plus/test";

import { menuIcon } from "./menuIcons";

const root = import.meta.dirname;
const drawings = new Set(NodeFS.readdirSync(NodePath.join(root, "icons")));
const sources = NodeFS.readdirSync(root, { recursive: true, encoding: "utf8" })
  .filter(
    (file) =>
      /\.tsx?$/.test(file) && !file.includes(".test.") && !file.startsWith("components/ui/"),
  )
  .map((file) => [file, NodeFS.readFileSync(NodePath.join(root, file), "utf8")] as const);

/** The text of every `<MenuItem>` and `<MenuSubTrigger>`, with its opening tag apart. */
function* menuRows(source: string) {
  for (const { index, 1: tag } of source.matchAll(/<(MenuItem|MenuSubTrigger)\b/g)) {
    let end = index;
    for (let depth = 0; end < source.length; end += 1) {
      const character = source[end];
      if (character === "{") depth += 1;
      else if (character === "}") depth -= 1;
      else if (character === ">" && depth === 0) break;
    }
    if (source[end - 1] === "/") continue;
    const close = source.indexOf(`</${tag}>`, end);
    yield { opening: source.slice(index, end), content: source.slice(end + 1, close), index };
  }
}

describe("menu icons", () => {
  it("draws every action of a context menu", () => {
    const missing = sources.flatMap(([file, source]) =>
      !/contextMenu|ContextMenuItem/.test(source)
        ? []
        : [...source.matchAll(/\{\s*id: "([a-z][a-z:-]+)"(?: as const)?,\s*label:/g)]
            .map(([, id]) => id!)
            .filter((id) => {
              const own = source.match(new RegExp(`id: "${id}"[^}]*?icon: "([a-z0-9-]+)"`))?.[1];
              const icon = menuIcon(id, own);
              return icon === undefined || !drawings.has(`${icon}.svg`);
            })
            .map((id) => `${file}: ${id}`),
    );
    expect(missing.filter((entry) => !/auto-settle:/.test(entry))).toEqual([]);
  });

  it("has an icon in every row of the other menus that does something", () => {
    const missing = sources.flatMap(([file, source]) =>
      [...menuRows(source)]
        .filter(
          ({ opening, content }) =>
            opening.includes("onClick") &&
            !/<[A-Z][\w.]*\b[^<>]*\/>|<[\w.]*Icon\b|<svg|<img|props\.children/.test(content),
        )
        .map(({ index }) => `${file}:${source.slice(0, index).split("\n").length}`),
    );
    expect(missing).toEqual([]);
  });
});
