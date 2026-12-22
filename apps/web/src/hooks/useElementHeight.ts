import { useState, type RefObject } from "react";

import { observeResize } from "../lib/observeResize";

/** The height of the element `attach` is the ref of, known before the frame it first paints in. */
export function useElementHeight(elementRef?: RefObject<HTMLElement | null>) {
  const [height, setHeight] = useState(0);
  const [attach] = useState(() => (element: HTMLElement | null) => {
    if (elementRef) elementRef.current = element;
    if (!element) return;
    const update = () => setHeight(element.getBoundingClientRect().height);
    update();
    const stopObserving = observeResize(element, update);
    return () => {
      stopObserving();
      if (elementRef) elementRef.current = null;
    };
  });
  return [height, attach] as const;
}
