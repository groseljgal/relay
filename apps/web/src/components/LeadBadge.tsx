import { useGT } from "gt-react";

import { CrownFilledIcon } from "./Icons";

/** Marks the thread that leads its project, drawn like a thread's state: icon, word, no ground. */
export function LeadBadge() {
  const gt = useGT();
  return (
    <span
      data-lead-badge
      className="inline-flex shrink-0 items-center gap-0.75 text-xs font-medium whitespace-nowrap"
    >
      {/* The crown's foot stands on the word's baseline and its points just clear the capital. */}
      <CrownFilledIcon aria-hidden className="size-[13px] shrink-0 -translate-y-px" />
      {gt({ context: "badge on the thread that leads its project's work" })`Lead`}
    </span>
  );
}
