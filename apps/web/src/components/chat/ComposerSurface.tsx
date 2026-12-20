import type { ComponentProps } from "react";

import { cn } from "~/lib/utils";

function Shell({
  contextRow = false,
  className,
  ...props
}: ComponentProps<"div"> & { contextRow?: boolean }) {
  return (
    <div
      data-slot="composer-shell"
      data-context-row={contextRow || undefined}
      className={cn(
        "@container/composer-surface group/composer-surface relative isolate mx-auto w-full max-w-(--chat-content-max-width)",
        // Half of one line's height, so a single line is a full pill and longer text keeps its corners.
        "[--composer-radius:1.625rem] [--chat-composer-drawer-inset:1.375rem] [--glass-opacity:100%]",
        "[--chat-composer-glass-surface:var(--composer)] [--chat-composer-outline:transparent]",
        className,
      )}
      {...props}
    />
  );
}

function Host({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="composer-host"
      className={cn(
        // With a row below, the message box inside paints itself, so notices above it stay bare.
        "relative z-10 w-full rounded-(--composer-radius) bg-(--composer) group-data-context-row/composer-surface:bg-transparent",
        className,
      )}
      {...props}
    />
  );
}

export function composerMainSurfaceClassName(className?: string) {
  return cn(
    "group relative z-10 rounded-(--composer-radius) bg-(--composer)",
    // Only visible when the person asks for more contrast.
    "border border-(--composer-outline) bg-clip-padding",
    className,
  );
}

const roundButton =
  "group/round relative inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full border border-transparent text-foreground outline-none transition-[background-color,scale] duration-150 ease-out active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40 [&_svg]:pointer-events-none [&_svg]:size-5";

/** The round buttons at both ends of the composer. */
export function composerRoundButtonClassName(variant: "filled" | "outline") {
  return cn(
    roundButton,
    variant === "filled"
      ? "bg-(--composer-control) hover:bg-(--composer-control-hover) data-popup-open:bg-(--composer-control-hover)"
      : "border-(--composer-control) hover:bg-(--composer-control)",
  );
}

/** A row under the composer: project, model, permissions. */
function ContextStrip({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-glide=""
      data-slot="composer-context-strip"
      className={cn(
        "group/composer-context relative flex w-full items-center gap-2 overflow-x-clip px-2 pt-2.5 text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}

export const ComposerSurface = { Shell, Host, ContextStrip };
