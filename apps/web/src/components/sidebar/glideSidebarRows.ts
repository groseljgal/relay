import { flushSync } from "react-dom";

const ROWS = '[data-slot="sidebar"] [data-sidebar-row]';
const TIMING = { duration: 250, easing: "cubic-bezier(0.23, 1, 0.32, 1)" } as const;

const rows = () =>
  [...document.querySelectorAll<HTMLElement>(ROWS)].map(
    (row) => [row.dataset.sidebarRow ?? "", row, row.getBoundingClientRect().top] as const,
  );

/**
 * Applies a change that opens or closes part of the sidebar, then moves every row from where it
 * was to where it now is. New rows fade in. Interrupting one glide starts the next from what is
 * on screen, because positions are read with the running animation applied.
 */
export function glideSidebarRows(change: () => void) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return change();
  const before = new Map(rows().map(([key, , top]) => [key, top]));
  flushSync(change);
  for (const [, row] of rows()) for (const running of row.getAnimations()) running.cancel();
  for (const [key, row, top] of rows()) {
    const from = before.get(key);
    if (from === undefined) {
      row.animate({ opacity: [0, 1], translate: ["0 -6px", "0 0"] }, TIMING);
    } else if (Math.abs(from - top) >= 1) {
      row.animate({ translate: [`0 ${from - top}px`, "0 0"] }, TIMING);
    }
  }
}
