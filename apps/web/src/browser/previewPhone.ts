import type { PreviewViewportSetting } from "@t3tools/contracts";
import { PREVIEW_VIEWPORT_PRESETS } from "@t3tools/shared/previewViewport";

import { type DeviceBodySize, IPHONES } from "~/components/device/DeviceBody";

import type { BrowserViewportInsets } from "./browserViewportLayout";

/** Below the status bar, whose height the presets of these phones leave out of the page. */
const STATUS_BAR = 62;
/** Air around the phone, which its side buttons reach into. */
const AIR = 10;

const PHONE_BODIES: Readonly<Record<string, DeviceBodySize>> = {
  "iphone-17-pro": { ...IPHONES[1206], statusBar: STATUS_BAR },
  "iphone-17-pro-max": { ...IPHONES[1320], statusBar: STATUS_BAR },
  "iphone-air": { ...IPHONES[1260], statusBar: STATUS_BAR },
  "iphone-14-pro-max": { width: 430, corner: 55, bezel: 9, rim: 5, buttons: true },
  "iphone-12-pro": IPHONES[1170],
  "iphone-xr": { width: 414, corner: 41, bezel: 18, rim: 5, buttons: true },
  "iphone-se": { width: 375, corner: 0, bezel: 14, rim: 5, buttons: true },
};

export interface PreviewPhone {
  readonly body: DeviceBodySize;
  readonly rotation: 0 | -90;
  /** What the body takes around the page, in page pixels. */
  readonly insets: BrowserViewportInsets;
}

/** The phone a page is shown in. Only a phone preset has one: every other size is the bare page. */
export function previewPhone(viewport: PreviewViewportSetting): PreviewPhone | null {
  if (viewport._tag !== "preset") return null;
  const { presetId, width, height } = viewport;
  if (PREVIEW_VIEWPORT_PRESETS.find(({ id }) => id === presetId)?.category !== "Phone") return null;
  const body = PHONE_BODIES[presetId] ?? {
    width: Math.min(width, height),
    corner: 30,
    bezel: 9,
    rim: 5,
  };
  const side = body.bezel + body.rim + AIR;
  const top = side + (body.statusBar ?? 0);
  return width > height
    ? { body, rotation: -90, insets: { top: side, right: side, bottom: side, left: top } }
    : { body, rotation: 0, insets: { top, right: side, bottom: side, left: side } };
}
