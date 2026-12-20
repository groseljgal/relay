const HIT =
  "button, a[href], [role=button], [role=tab], [role^=menuitem], [role=option], label[data-glide-row], [data-slot=toggle]";
const CORNERS = ["TopLeft", "TopRight", "BottomLeft", "BottomRight"] as const;

const px = (value: string) => Number.parseFloat(value) || 0;

function isPainted(style: CSSStyleDeclaration) {
  return (
    !/^(transparent|rgba\(0, 0, 0, 0\))$/.test(style.backgroundColor) ||
    style.backgroundImage !== "none" ||
    style.boxShadow !== "none" ||
    (px(style.borderTopWidth) > 0 && style.borderTopColor !== "rgba(0, 0, 0, 0)")
  );
}

/**
 * Where a rounded surface and the control in its corner do not share a center: the surface's radius
 * has to be the control's plus the gap between them. Gaps over 12px stand on their own.
 */
export function nestedCornerFaults(root: ParentNode = document.body): string[] {
  const box = (element: Element) => ({
    rect: element.getBoundingClientRect(),
    style: getComputedStyle(element),
  });
  const radiusAt = ({ rect, style }: ReturnType<typeof box>, corner: (typeof CORNERS)[number]) =>
    Math.min(px(style[`border${corner}Radius`]), Math.min(rect.width, rect.height) / 2);
  return [...root.querySelectorAll("*")].flatMap((surface) => {
    const outer = box(surface);
    if (outer.rect.width < 8 || !isPainted(outer.style) || surface.matches("svg, img")) return [];
    const controls = [...surface.querySelectorAll(HIT)].map((element) => ({
      element,
      ...box(element),
    }));
    return CORNERS.flatMap((corner) => {
      const radius = radiusAt(outer, corner);
      if (radius < 3) return [];
      const [x, y] = [
        corner.endsWith("Left") ? ("left" as const) : ("right" as const),
        corner.startsWith("Top") ? ("top" as const) : ("bottom" as const),
      ];
      const nearest = controls
        .map((control) => ({
          ...control,
          gaps: [
            Math.abs(control.rect[x] - outer.rect[x]),
            Math.abs(control.rect[y] - outer.rect[y]),
          ] as const,
        }))
        .filter(({ gaps }) => Math.max(...gaps) <= 12.5 && Math.max(...gaps) >= 0.75)
        .toSorted((a, b) => Math.max(...a.gaps) - Math.max(...b.gaps))[0];
      if (!nearest) return [];
      const gap = (nearest.gaps[0] + nearest.gaps[1]) / 2;
      const wanted = radiusAt(nearest, corner) + gap;
      if (Math.abs(radius - wanted) <= 1.01 && Math.abs(nearest.gaps[0] - nearest.gaps[1]) <= 1.5)
        return [];
      const name = nearest.element.getAttribute("aria-label") ?? nearest.element.textContent;
      return [
        `${corner} of ${surface.getAttribute("data-slot") ?? surface.tagName}: ${radius}px, wanted ${wanted}px around "${name?.trim()}" (${nearest.gaps.join(" / ")}px away)`,
      ];
    });
  });
}
