import type { CSSProperties, PointerEvent } from "react";

export const PIERRE_TREE_UNSAFE_CSS = `
  :host {
    --trees-bg-override: transparent;
    --trees-selected-bg-override: color-mix(in srgb, currentColor 12%, transparent);
    --trees-hover-bg-override: color-mix(in srgb, currentColor 7%, transparent);
    --trees-bg-muted-override: color-mix(in srgb, currentColor 7%, transparent);
    --trees-padding-inline-override: 0.5rem;
    --trees-border-color-override: color-mix(in srgb, currentColor 14%, transparent);
    --trees-font-family-override: var(--font-sans);
    --trees-font-size-override: 0.75rem;
  }
  [data-truncate-content='visible'] { overflow: hidden; text-overflow: ellipsis; }
  [data-truncate-marker] { display: none; }
  button[data-type='item'], button[data-type='item']::before { border-radius: var(--control-radius); }
  svg[data-icon-name='t3-tree-icon-loading'] { opacity: 0.6; }
  /* The highlight glides between rows, as in every other list: see data-glide in relay-skin.css. */
  [data-file-tree-virtualized-list='true'] { isolation: isolate; anchor-scope: --tree-row; }
  @media (hover: hover) {
    button[data-type='item']:hover { anchor-name: --tree-row; }
    button[data-type='item']:hover:not([data-item-selected='true']) { background-color: transparent; }
    [data-file-tree-virtualized-list='true']:has(button[data-type='item']:hover)::before {
      content: '';
      position: absolute;
      z-index: -1;
      top: anchor(--tree-row top);
      left: anchor(--tree-row left);
      width: anchor-size(--tree-row width);
      height: anchor-size(--tree-row height);
      border-radius: var(--control-radius);
      background: var(--skin-fill);
      pointer-events: none;
      transition: top 180ms var(--skin-ease), opacity 120ms ease;
      @starting-style { opacity: 0; }
    }
  }
  @media (prefers-reduced-motion: reduce) {
    [data-file-tree-virtualized-list='true']::before { transition: none !important; }
  }
  @media (forced-colors: active) {
    :host {
      --trees-selected-bg-override: Highlight;
      --trees-selected-fg-override: HighlightText;
      --trees-selected-focused-border-color-override: HighlightText;
    }
    button[data-item-selected='true'] { forced-color-adjust: none; }
    button[data-item-selected='true'] * { color: HighlightText; }
  }
  @media (prefers-reduced-motion: no-preference) {
    svg[data-icon-name='t3-tree-icon-loading'] { animation: t3-tree-spin 1s linear infinite; }
  }
  @keyframes t3-tree-spin { to { transform: rotate(360deg); } }
`;

export function pierreTreeStyle(colorScheme: "light" | "dark"): CSSProperties {
  return {
    colorScheme,
    ["--trees-fg-override" as string]: "var(--contrast-foreground)",
    ["--trees-fg-muted-override" as string]: "var(--contrast-muted-foreground)",
    ["--trees-status-ignored-override" as string]: "var(--contrast-muted-foreground)",
  };
}

// Clipped labels are unreadable and the tree cannot scroll sideways, so a clipped row gets its full name as a native tooltip.
export function titleClippedPierreTreeRow(event: PointerEvent<HTMLElement>) {
  const row = event.nativeEvent
    .composedPath()
    .find(
      (node): node is HTMLElement =>
        node instanceof HTMLElement && node.matches("button[data-type='item']"),
    );
  if (!row) return;
  const label = row.getAttribute("aria-label");
  const clipped = Array.from(
    row.querySelectorAll<HTMLElement>("[data-truncate-content='visible']"),
  ).some((element) => element.scrollWidth > element.clientWidth);
  if (label && clipped) row.title = label;
  else row.removeAttribute("title");
}
