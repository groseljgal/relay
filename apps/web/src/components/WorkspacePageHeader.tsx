import type { ComponentPropsWithoutRef } from "react";

import { cn } from "../lib/utils";
import { COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS } from "../workspaceTitlebar";

/** What a floating title bar is drawn with. The bar needs `relative z-10`, its scroller `under-topbar`. */
export function TopbarScrim() {
  return (
    <div aria-hidden className="topbar-scrim">
      <span />
      <span />
      <span />
      <span />
      <span />
    </div>
  );
}

export function WorkspacePageHeader({
  electron = false,
  floating = false,
  reserveNativeControls = electron,
  className,
  children,
  ...props
}: ComponentPropsWithoutRef<"header"> & {
  readonly electron?: boolean;
  /** The page scrolls on beneath the bar instead of ending at its lower edge. */
  readonly floating?: boolean;
  readonly reserveNativeControls?: boolean;
}) {
  return (
    <header
      className={cn(
        "flex h-[var(--workspace-topbar-height)]! min-h-[var(--workspace-topbar-height)]! max-h-[var(--workspace-topbar-height)]! shrink-0 items-center gap-3 pl-(--workspace-gutter-start) pr-(--workspace-gutter-end) [[data-panel-animations=true]_&]:motion-safe:transition-[padding-left,padding-right] [[data-panel-animations=true]_&]:motion-safe:duration-(--panel-animation-duration) [[data-panel-animations=true]_&]:motion-safe:ease-out",
        electron && "drag-region",
        floating && "relative z-10",
        reserveNativeControls && "wco:pr-(--workspace-native-controls-inset)",
        COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS,
        className,
      )}
      {...props}
    >
      {floating ? <TopbarScrim /> : null}
      {children}
    </header>
  );
}
