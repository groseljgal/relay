import type * as React from "react";

import { cn } from "~/lib/utils";

/** A sign carries more air on its sides than a letter; without it the keys of a cap stand evenly. */
const TRIM: Readonly<Record<string, string>> = {
  "⇧": "-1.5px",
  "⌘": "-0.65px",
  "⌃": "-0.65px",
  "⌥": "-0.4px",
};

/** The keys of a shortcut such as "⇧⌘P", each with its trim; null for text that is not one. */
export function keycapKeys(text: string) {
  if (!/[⌘⇧⌥⌃]/.test(text) || text.includes("+")) return null;
  return Array.from(text, (key) => ({ key, margin: TRIM[key] }));
}

/**
 * A key, or a whole shortcut, as one round cap. Every shortcut in the app is drawn with it: in a
 * tooltip, in a menu, in the search window and in Settings.
 */
function Kbd({
  className,
  variant: _variant = "default",
  children,
  ...props
}: React.ComponentProps<"kbd"> & {
  /** Kept for T3 Code's call sites. Both draw the same cap. */
  variant?: "default" | "outline";
}) {
  const keys = typeof children === "string" ? keycapKeys(children) : null;
  return (
    <kbd
      className={cn(
        "pointer-events-none inline-flex shrink-0 items-center justify-center font-sans whitespace-nowrap select-none [&_svg:not([class*='size-'])]:size-3",
        className,
      )}
      data-slot="kbd"
      {...props}
    >
      {keys
        ? Array.from(keys, ({ key, margin }, index) => (
            <span key={index} style={{ marginInline: margin }}>
              {key}
            </span>
          ))
        : children}
    </kbd>
  );
}

/** A cap with the words that say what it does. */
function KbdGroup({ className, ...props }: React.ComponentProps<"kbd">) {
  return (
    <kbd
      className={cn("inline-flex items-center gap-1", className)}
      data-slot="kbd-group"
      {...props}
    />
  );
}

export { Kbd, KbdGroup };
