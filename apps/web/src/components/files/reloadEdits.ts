import { diffLines } from "diff";

// Past this many changed lines the text is replaced as a whole; a closer diff would stall typing.
const MAX_CHANGED_LINES = 1_000;

interface ReloadEdit {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

/** The smallest practical edits that turn `current` into `next`, so a caret outside them stays put. */
export function reloadEdits(current: string, next: string): ReloadEdit[] {
  const changes = diffLines(current, next, { maxEditLength: MAX_CHANGED_LINES });
  if (changes === undefined) return trimEdit(current, 0, current.length, next);
  const edits: ReloadEdit[] = [];
  let offset = 0;
  for (const [index, change] of changes.entries()) {
    const replaced = changes[index - 1]?.removed === true;
    if (change.added) {
      const start = replaced ? offset - changes[index - 1]!.value.length : offset;
      edits.push(...trimEdit(current, start, offset, change.value));
      continue;
    }
    offset += change.value.length;
    if (change.removed && changes[index + 1]?.added !== true) {
      edits.push({ start: offset - change.value.length, end: offset, text: "" });
    }
  }
  return edits;
}

function trimEdit(current: string, start: number, end: number, text: string): ReloadEdit[] {
  let from = 0;
  const shortest = Math.min(end - start, text.length);
  while (from < shortest && current[start + from] === text[from]) from += 1;
  let tail = 0;
  while (tail < shortest - from && current[end - 1 - tail] === text[text.length - 1 - tail]) {
    tail += 1;
  }
  const edit = { start: start + from, end: end - tail, text: text.slice(from, text.length - tail) };
  return edit.start === edit.end && edit.text === "" ? [] : [edit];
}
