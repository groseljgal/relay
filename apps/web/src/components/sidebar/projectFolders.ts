import * as Schema from "effect/Schema";

/** How the user laid out the project column. Projects it does not name follow in their own order. */
export const ProjectRailLayout = Schema.Struct({
  order: Schema.Array(Schema.String),
  folders: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      name: Schema.NullOr(Schema.String),
      keys: Schema.Array(Schema.String),
    }),
  ),
  /** The folders that stand open. */
  open: Schema.Array(Schema.String),
});
export type ProjectRailLayout = typeof ProjectRailLayout.Type;

export const EMPTY_RAIL_LAYOUT: ProjectRailLayout = { order: [], folders: [], open: [] };

/** A project on its own, or a folder of several. A project's id is its key. */
export interface RailItem {
  readonly id: string;
  readonly folder: { readonly name: string | null } | null;
  readonly keys: ReadonlyArray<string>;
}

/** Where a dragged tile would land: on either side of another, or into it. */
export interface RailDrop {
  readonly id: string;
  readonly zone: "before" | "after" | "onto";
}

/** The column's tiles, for the projects that exist right now. */
export function railItems(
  projectKeys: ReadonlyArray<string>,
  { order, folders }: ProjectRailLayout,
): ReadonlyArray<RailItem> {
  const place = new Map(order.map((key, index) => [key, index]));
  const keys = projectKeys.toSorted(
    (a, b) => (place.get(a) ?? order.length) - (place.get(b) ?? order.length),
  );
  const shown = new Set(keys);
  const folderOf = new Map(folders.flatMap((folder) => folder.keys.map((key) => [key, folder])));
  const placed = new Set<string>();
  return keys.flatMap((key): ReadonlyArray<RailItem> => {
    const folder = folderOf.get(key);
    if (!folder) return [{ id: key, folder: null, keys: [key] }];
    if (placed.has(folder.id)) return [];
    placed.add(folder.id);
    return [
      {
        id: folder.id,
        folder: { name: folder.name },
        keys: folder.keys.filter((member) => shown.has(member)),
      },
    ];
  });
}

const single = (key: string): RailItem => ({ id: key, folder: null, keys: [key] });

/** The tile without `key`. A folder with one project left is that project again. */
const without = (item: RailItem, key: string): ReadonlyArray<RailItem> => {
  if (!item.keys.includes(key)) return [item];
  const keys = item.keys.filter((member) => member !== key);
  return keys.length > 1 ? [{ ...item, keys }] : keys.map(single);
};

/**
 * The tiles after `dragged`, a project's key or a folder's id, was let go at `drop`. A project on
 * another makes a folder of the two, named `newFolderId`. A folder never goes into a folder.
 */
export function moveRailItem(
  items: ReadonlyArray<RailItem>,
  dragged: string,
  drop: RailDrop,
  newFolderId: string,
): ReadonlyArray<RailItem> {
  if (dragged === drop.id) return items;
  const whole = items.find((item) => item.id === dragged);
  const moved = whole ?? single(dragged);
  const isFolder = moved.folder !== null;
  const home = items.find((item) => item.keys.includes(drop.id) || item.id === drop.id);
  if (!home || (isFolder && home.id === dragged)) return items;

  // Into a folder: onto it, or beside one of the projects it shows while it is open.
  const inside = home.folder !== null && home.id !== drop.id;
  if (!isFolder && home.folder !== null && (inside || drop.zone === "onto")) {
    const rest = home.keys.filter((key) => key !== dragged);
    const at = inside ? rest.indexOf(drop.id) + (drop.zone === "before" ? 0 : 1) : rest.length;
    const filled = { ...home, keys: rest.toSpliced(at, 0, dragged) };
    return items.flatMap((item) => (item === home ? [filled] : without(item, dragged)));
  }

  const rest = items.flatMap((item) => (item === whole ? [] : without(item, dragged)));
  // Taking a project out may have turned its folder of two back into the other project.
  const at = rest.findIndex((item) => item.keys.some((key) => home.keys.includes(key)));
  if (at < 0) return items;
  if (!isFolder && drop.zone === "onto" && rest[at]!.folder === null) {
    const pair: RailItem = {
      id: newFolderId,
      folder: { name: null },
      keys: [...rest[at]!.keys, dragged],
    };
    return rest.toSpliced(at, 1, pair);
  }
  return rest.toSpliced(drop.zone === "before" ? at : at + 1, 0, moved);
}

/** The layout to keep for these tiles. Projects that are away right now hold their places. */
export function railLayout(
  items: ReadonlyArray<RailItem>,
  previous: ProjectRailLayout,
): ProjectRailLayout {
  const shown = items.flatMap((item) => item.keys);
  const away = (key: string) => !shown.includes(key);
  const folders = items.flatMap((item) =>
    item.folder === null
      ? []
      : [
          {
            id: item.id,
            name: item.folder.name,
            keys: [
              ...item.keys,
              ...(previous.folders.find(({ id }) => id === item.id)?.keys.filter(away) ?? []),
            ],
          },
        ],
  );
  return {
    order: [...shown, ...previous.order.filter(away)],
    folders,
    open: previous.open.filter((id) => folders.some((folder) => folder.id === id)),
  };
}
