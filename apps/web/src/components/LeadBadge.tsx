import { useGT } from "gt-react";

import { CrownFilledIcon } from "./Icons";

/** Marks the thread that leads its project, drawn like a thread's state: icon, word, no ground. */
export function LeadBadge() {
  const gt = useGT();
  return (
    <span
      data-lead-badge
      className="inline-flex shrink-0 items-center gap-1 text-xs font-medium whitespace-nowrap"
    >
      <CrownFilledIcon aria-hidden className="size-3.5 shrink-0 -translate-y-[0.5px]" />
      {gt({ context: "badge on the thread that leads its project's work" })`Lead`}
    </span>
  );
}
