import type { ComponentProps } from "react";
import type { ResizableWidthHandlers } from "~/hooks/useResizableWidth";
import { cn } from "~/lib/utils";
import { ResizeGrip } from "../ui/resize-grip";

interface Props extends Pick<
  ComponentProps<"div">,
  "tabIndex" | "onKeyDown" | "aria-valuenow" | "aria-valuemin" | "aria-valuemax"
> {
  handlers: ResizableWidthHandlers;
  className?: string;
  label?: string;
}

export function RightPanelResizeHandle({ handlers, className, label, ...separatorProps }: Props) {
  return (
    <div
      role="separator"
      aria-label={label}
      aria-orientation="vertical"
      {...separatorProps}
      className={cn(
        "group/resize absolute inset-y-0 left-0 z-40 w-1 cursor-col-resize touch-none outline-none select-none any-pointer-coarse:w-2",
        className,
      )}
      {...handlers}
    >
      <ResizeGrip />
    </div>
  );
}
