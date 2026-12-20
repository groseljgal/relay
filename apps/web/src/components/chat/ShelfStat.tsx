import { createContext, type ReactNode } from "react";

import { cn } from "../../lib/utils";
import { RollingNumber } from "../ui/rolling-number";
import type { UsageTone } from "./ThreadDetailsUsage";

/** True inside the shelf above the composer, where usage rows become short stats. */
export const UsageShelfContext = createContext(false);

const RING_TONE: Record<NonNullable<UsageTone> | "normal" | "muted", string> = {
  normal: "stroke-primary",
  muted: "stroke-muted-foreground",
  warning: "stroke-warning",
  error: "stroke-error",
};

export function StatRing({
  percent,
  tone,
  muted = false,
}: {
  readonly percent: number | null;
  readonly tone: UsageTone;
  readonly muted?: boolean;
}) {
  return (
    <svg aria-hidden viewBox="0 0 16 16" fill="none" className="size-3.5 shrink-0 -rotate-90">
      <circle cx="8" cy="8" r="6.5" strokeWidth="2.5" className="stroke-foreground/15" />
      {percent ? (
        <circle
          cx="8"
          cy="8"
          r="6.5"
          strokeWidth="2.5"
          pathLength="100"
          strokeDasharray={`${percent} 100`}
          className={cn(
            "transition-[stroke-dasharray] duration-300 ease-out motion-reduce:transition-none",
            RING_TONE[tone ?? (muted ? "muted" : "normal")],
          )}
        />
      ) : null}
    </svg>
  );
}

/** A mark, what it measures, and the number. The words drop out when the composer is narrow. */
export function ShelfStat({
  mark,
  label,
  value,
  tone = null,
  rolls = false,
}: {
  readonly mark: ReactNode;
  readonly label: string;
  readonly value: string | null;
  readonly tone?: UsageTone;
  /** For counts that change now and then. A load that moves all the time stays still. */
  readonly rolls?: boolean;
}) {
  return (
    <>
      {mark}
      <span className="text-muted-foreground @max-2xl/composer-surface:hidden">{label}</span>
      {value === null ? null : (
        <span
          className={cn(
            "font-medium tabular-nums",
            tone === "error"
              ? "text-error-foreground"
              : tone === "warning"
                ? "text-warning-foreground"
                : "text-foreground",
          )}
        >
          {rolls ? <RollingNumber value={value} /> : value}
        </span>
      )}
    </>
  );
}

export const shelfStatClassName =
  "flex h-6 items-center gap-1.5 rounded-md text-xs whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";
