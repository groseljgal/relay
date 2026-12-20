import type { PreviewViewportSetting } from "@t3tools/contracts";
import { resolvePreviewViewport } from "@t3tools/shared/previewViewport";
import { msg, useGT, useMessages } from "gt-react";
import { LaptopIcon, SmartphoneIcon, TabletIcon } from "lucide-react";

import { Button } from "~/components/ui/button";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";

const SIZES = [
  {
    label: msg({ context: "page width in the browser preview" })`Phone`,
    Icon: SmartphoneIcon,
    below: 640,
    viewport: resolvePreviewViewport({ mode: "preset", preset: "iphone-17-pro" }),
  },
  {
    label: msg({ context: "page width in the browser preview" })`Tablet`,
    Icon: TabletIcon,
    below: 1024,
    viewport: resolvePreviewViewport({ mode: "preset", preset: "ipad-mini" }),
  },
  {
    label: msg({ context: "page width in the browser preview" })`Laptop`,
    Icon: LaptopIcon,
    below: Infinity,
    viewport: resolvePreviewViewport({ mode: "freeform", width: 1280, height: 800 }),
  },
];

/** One click to a width a layout changes at, and a second click back to the whole page. */
export function PreviewSizeSwitch({
  viewport,
  disabled,
  onChange,
}: {
  readonly viewport: PreviewViewportSetting;
  readonly disabled: boolean;
  readonly onChange: (viewport: PreviewViewportSetting) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  // A device stays itself when it is turned.
  const width =
    viewport._tag === "fill"
      ? null
      : viewport._tag === "preset"
        ? Math.min(viewport.width, viewport.height)
        : viewport.width;
  const active = width === null ? undefined : SIZES.find(({ below }) => width < below);
  return (
    <div className="flex items-center gap-0.5" role="group" aria-label={gt`Page width`}>
      {SIZES.map((size) => {
        const pressed = size === active;
        return (
          <SharedTooltipTrigger
            key={size.below}
            render={
              <Button
                variant={pressed ? "secondary" : "ghost"}
                size="icon-xs"
                type="button"
                disabled={disabled}
                aria-label={m(size.label)}
                aria-pressed={pressed}
                onClick={() => onChange(pressed ? { _tag: "fill" } : size.viewport)}
              />
            }
            label={pressed ? gt`Back to the whole page` : m(size.label)}
          >
            <size.Icon />
          </SharedTooltipTrigger>
        );
      })}
    </div>
  );
}
