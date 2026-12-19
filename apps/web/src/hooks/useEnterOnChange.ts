import { type RefObject, useLayoutEffect } from "react";

/** The app's one curve, for motion that has to run from script. */
export const EASE_OUT = "cubic-bezier(0.23, 1, 0.32, 1)";

/** Fades what is in `ref` in, and lifts it into place, whenever `key` names something else. */
export function useEnterOnChange(ref: RefObject<HTMLElement | null>, key: string) {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- starts a Web Animation on the committed element before it paints
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element?.animate) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const animation = element.animate(
      reduced ? { opacity: [0, 1] } : { opacity: [0, 1], translate: ["0 6px", "0 0"] },
      { duration: 200, easing: EASE_OUT },
    );
    return () => animation.cancel();
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- the key is what it answers to
  }, [key, ref]);
}
