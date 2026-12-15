import { useLayoutEffect, useState, type CSSProperties, type RefObject } from "react";

type Side = "top" | "bottom" | "left" | "right";
const GAP = 7;
const EDGE = 8;
const clamp = (value: number, maximum: number) => Math.max(EDGE, Math.min(value, maximum));

/** Position a portalled surface after measuring its real height. Keep the
 * transform free for motion, and keep scrolling inside the surface local. */
export function useFloating(
  open: boolean,
  anchor: RefObject<HTMLElement | null>,
  floating: RefObject<HTMLElement | null>,
  side: Side,
  align: "start" | "center" | "end",
) {
  const [position, setPosition] = useState<CSSProperties>({});

  useLayoutEffect(() => {
    const target = anchor.current;
    const panel = floating.current;
    if (!open || !target || !panel) return;

    function place() {
      if (!target || !panel) return;
      const rect = target.getBoundingClientRect();
      const w = panel.offsetWidth;
      const h = panel.offsetHeight;
      const right = window.innerWidth - EDGE;
      const bottom = window.innerHeight - EDGE;
      const above = rect.top - GAP - EDGE;
      const below = bottom - rect.bottom - GAP;
      const vertical = side === "top" || side === "bottom";
      let x = rect.left + (rect.width - w) / 2;
      let y = rect.top + (rect.height - h) / 2;
      let maxHeight = bottom - EDGE;
      if (vertical) {
        const up = side === "top"
          ? above >= h || above > below
          : below < h && above > below;
        if (align === "end") x = rect.right - w;
        if (align === "start") x = rect.left;
        maxHeight = Math.max(0, up ? above : below);
        y = up ? rect.top - GAP - Math.min(h, maxHeight) : rect.bottom + GAP;
      } else {
        const left = rect.left - GAP - w;
        const fitsRight = rect.right + GAP + w <= right;
        x = (side === "left" && left >= EDGE) || !fitsRight ? left : rect.right + GAP;
      }
      setPosition({
        left: Math.round(clamp(x, right - w)),
        top: Math.round(clamp(y, bottom - Math.min(h, maxHeight))),
        maxHeight: Math.floor(maxHeight),
      });
    }

    const reposition = (event: Event) => {
      if (!(event.target instanceof Node && panel.contains(event.target))) place();
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(target);
    observer.observe(panel);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", reposition, true);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", reposition, true);
    };
  }, [open, anchor, floating, side, align]);

  return position;
}
