import { useEffect, useState, type RefObject } from "react";

// What Safari tints its status bar with: the first painted background at the page's top edge.
const READ_TOP_COLOR = `(() => {
  for (const element of document.elementsFromPoint(innerWidth / 2, 1)) {
    const color = getComputedStyle(element).backgroundColor;
    if (color !== "rgba(0, 0, 0, 0)") return color;
  }
  return "rgb(255, 255, 255)";
})()`;

/** The colour at the top of a webview's page, read again whenever it loads or changes route. */
export function usePageTopColor(
  webviewRef: RefObject<
    (HTMLElement & { executeJavaScript: (code: string) => Promise<unknown> }) | null
  >,
  enabled: boolean,
  generation: number,
) {
  const [color, setColor] = useState<string>();
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reads the guest page's colour through the webview and follows its navigation events
  useEffect(() => {
    const webview = webviewRef.current;
    if (!enabled || !webview) return;
    let disposed = false;
    const read = async () => {
      try {
        const value = await webview.executeJavaScript(READ_TOP_COLOR);
        // The page chose this text, so only a plain colour goes into a style.
        if (
          !disposed &&
          typeof value === "string" &&
          /^(rgba?|oklch|oklab|lab|lch|color)\([\w\s.,/%-]+\)$/.test(value)
        )
          setColor(value);
      } catch {
        // The guest is not attached yet; its next load reads again.
      }
    };
    void read();
    const events = ["dom-ready", "did-stop-loading", "did-navigate-in-page"];
    for (const event of events) webview.addEventListener(event, read);
    return () => {
      disposed = true;
      for (const event of events) webview.removeEventListener(event, read);
    };
  }, [
    enabled,
    webviewRef,
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- A crash recovery remounts the webview, so the listeners move to the new element.
    generation,
  ]);
  return color;
}
