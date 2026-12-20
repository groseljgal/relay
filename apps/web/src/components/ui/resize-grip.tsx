import { cn } from "~/lib/utils";

/**
 * The mark on a drag divider: a short grip under the pointer instead of a line along the whole
 * edge. The divider it sits in is the `group/resize`.
 */
export function ResizeGrip({
  orientation = "vertical",
}: {
  readonly orientation?: "vertical" | "horizontal";
}) {
  return (
    <span
      aria-hidden
      data-slot="resize-grip"
      className={cn(
        "pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-foreground/25 opacity-0 transition-[opacity,scale,background-color] duration-quick ease-out group-hover/resize:scale-100 group-hover/resize:opacity-100 group-focus-visible/resize:scale-100 group-focus-visible/resize:bg-foreground/60 group-focus-visible/resize:opacity-100 group-active/resize:scale-100 group-active/resize:bg-foreground/50 group-active/resize:opacity-100 motion-reduce:transition-none forced-colors:bg-[CanvasText]",
        orientation === "vertical" ? "h-10 w-[3px] scale-y-60" : "h-[3px] w-10 scale-x-60",
      )}
    />
  );
}
