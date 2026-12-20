import { Children, type ReactNode } from "react";

import { Kbd } from "./kbd";

const SHORTCUT =
  "(?:[⌘⇧⌥⌃]+(?:[^\\s()]|F\\d{1,2}|Esc|Enter|Tab|Space)|(?:(?:Ctrl|Alt|Shift|Meta|Win)\\+)+[^\\s()]+|Esc|F\\d{1,2})";
const ENDS_IN_KEYS = new RegExp(`^(.*\\S) \\((${SHORTCUT})\\)$`, "su");
const ONLY_KEYS = new RegExp(`^${SHORTCUT}$`, "u");

/** Whether a text is a shortcut and nothing else, such as "⇧⌘O" or "Ctrl+K". */
export const isShortcutText = (text: string) => ONLY_KEYS.test(text);

/**
 * A label that ends in its shortcut, "New thread (⇧⌘O)", with the shortcut as a cap after the words.
 * Anything else stays as it is.
 */
export function withKeyCap(children: ReactNode): ReactNode {
  const parts = Children.toArray(children);
  if (!parts.every((part) => typeof part === "string")) return children;
  const match = ENDS_IN_KEYS.exec(parts.join(""));
  if (!match) return children;
  return (
    <span className="keyed-label">
      {match[1]}
      <Kbd>{match[2]!}</Kbd>
    </span>
  );
}
