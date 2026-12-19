// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-date -- runs inside Electron menu callbacks, outside any Effect runtime
import * as NodeCrypto from "node:crypto";

import type { PreviewAnnotationPayload, PreviewAnnotationRect } from "@t3tools/contracts";
import type * as Electron from "electron";

/** Long enough for an icon's whole SVG, short enough not to fill the message. */
const MAX_DETAIL_CHARS = 6_000;

interface PickedTarget {
  readonly rect: PreviewAnnotationRect;
  readonly detail: string;
}

/**
 * Runs in the page. Finds what is under the pointer: the picture, icon or canvas around it if
 * there is one, else the element itself. An icon brings its SVG and a picture its address.
 */
const pickScript = (x: number, y: number) => `(() => {
  let hit = document.elementFromPoint(${x}, ${y});
  while (hit?.shadowRoot) {
    const inner = hit.shadowRoot.elementFromPoint(${x}, ${y});
    if (!inner || inner === hit) break;
    hit = inner;
  }
  if (!hit) return null;
  const el = hit.closest("svg, img, picture, video, canvas") ?? hit;
  const { x, y, width, height } = el.getBoundingClientRect();
  const detail = el.localName === "svg" ? el.outerHTML : (el.currentSrc || el.src || "");
  return { rect: { x, y, width, height }, detail: detail.startsWith("data:") ? "" : detail };
})()`;

const isPickedTarget = (value: unknown): value is PickedTarget => {
  if (typeof value !== "object" || value === null) return false;
  const { rect, detail } = value as Partial<PickedTarget>;
  return (
    typeof detail === "string" &&
    rect !== undefined &&
    [rect.x, rect.y, rect.width, rect.height].every(Number.isFinite)
  );
};

/** What the chat gets from a right-click: the page, its address, the selected text and a picture. */
export async function captureContext(
  contents: Electron.WebContents,
  click: {
    readonly x: number;
    readonly y: number;
    readonly selectionText: string;
    readonly wholePage: boolean;
    readonly frame: Electron.WebFrameMain | null | undefined;
  },
): Promise<PreviewAnnotationPayload> {
  // Inside an embedded frame the element's position is not the page's, so take the whole page.
  const canPick =
    !click.wholePage && click.selectionText === "" && click.frame === contents.mainFrame;
  const picked: unknown = canPick
    ? await contents.mainFrame.executeJavaScript(pickScript(click.x, click.y)).catch(() => null)
    : null;
  const target = isPickedTarget(picked) ? picked : null;
  const zoom = contents.getZoomFactor();
  const crop =
    target && target.rect.width >= 1 && target.rect.height >= 1
      ? {
          x: Math.max(0, Math.floor(target.rect.x * zoom)),
          y: Math.max(0, Math.floor(target.rect.y * zoom)),
          width: Math.ceil(target.rect.width * zoom),
          height: Math.ceil(target.rect.height * zoom),
        }
      : undefined;
  const image = await contents.capturePage(crop);
  const { width, height } = image.getSize();
  return {
    id: NodeCrypto.randomUUID(),
    pageUrl: contents.getURL(),
    pageTitle: contents.getTitle() || null,
    comment: (click.selectionText || target?.detail || "").slice(0, MAX_DETAIL_CHARS),
    elements: [],
    regions: [],
    strokes: [],
    styleChanges: [],
    screenshot: image.isEmpty()
      ? null
      : {
          dataUrl: image.toDataURL(),
          width,
          height,
          cropRect: crop ?? { x: 0, y: 0, width, height },
        },
    createdAt: new Date().toISOString(),
  };
}
