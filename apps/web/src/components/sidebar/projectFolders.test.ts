import { describe, expect, it } from "vite-plus/test";

import {
  EMPTY_RAIL_LAYOUT,
  moveRailItem,
  type ProjectRailLayout,
  type RailDrop,
  railItems,
  railLayout,
} from "./projectFolders";

const KEYS = ["a", "b", "c", "d"];

/** The column in short: `a b [c d]`. */
const draw = (layout: ProjectRailLayout, keys = KEYS) =>
  railItems(keys, layout)
    .map((item) => (item.folder ? `[${item.keys.join(" ")}]` : item.id))
    .join(" ");

const drop = (
  layout: ProjectRailLayout,
  dragged: string,
  zone: RailDrop["zone"],
  id: string,
  keys = KEYS,
) => railLayout(moveRailItem(railItems(keys, layout), dragged, { id, zone }, "f"), layout);

describe("the project column's folders", () => {
  const pair = drop(EMPTY_RAIL_LAYOUT, "c", "onto", "b");

  it("makes a folder of two projects and takes in a third", () => {
    expect(draw(pair)).toBe("a [b c] d");
    expect(draw(drop(pair, "d", "onto", "f"))).toBe("a [b c d]");
    expect(draw(drop(pair, "d", "before", "c"))).toBe("a [b d c]");
  });

  it("moves projects and whole folders to a line between two tiles", () => {
    expect(draw(drop(EMPTY_RAIL_LAYOUT, "d", "before", "a"))).toBe("d a b c");
    expect(draw(drop(pair, "f", "after", "d"))).toBe("a d [b c]");
    expect(draw(drop(pair, "f", "onto", "a"))).toBe("a [b c] d");
  });

  it("takes a project out, and a folder with one left is that project again", () => {
    const three = drop(pair, "d", "onto", "f");
    expect(draw(drop(three, "c", "before", "a"))).toBe("c a [b d]");
    expect(draw(drop(pair, "b", "before", "a"))).toBe("b a c d");
    expect(draw(drop(pair, "b", "after", "f"))).toBe("a c b d");
  });

  it("holds the place of a project that is away", () => {
    const away = drop(pair, "d", "before", "a", ["a", "b", "d"]);
    expect(draw(away, ["a", "b", "d"])).toBe("d a [b]");
    expect(draw(away)).toBe("d a [b c]");
  });
});
