import { cva } from "class-variance-authority";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";

const tooltipClasses = cva("pointer-events-auto absolute z-50 flex", {
  variants: {
    side: {
      // Padding, not margin, bridges the gap, so the pointer can move onto the tooltip.
      bottom: "top-full pt-1.5",
      top: "bottom-full pb-1.5",
      right: "top-1/2 left-full -translate-y-1/2 pl-2",
    },
    align: {
      center: "",
      start: "",
      end: "",
    },
  },
  // Above and below, `align` lines the tooltip up with the control; beside it, it is centered.
  compoundVariants: [
    { side: ["top", "bottom"], align: "center", class: "left-1/2 -translate-x-1/2" },
    { side: ["top", "bottom"], align: "start", class: "left-0" },
    { side: ["top", "bottom"], align: "end", class: "right-0" },
  ],
  defaultVariants: { side: "bottom", align: "center" },
});

/**
 * Where a `fixed` tooltip goes, in viewport coordinates, from its control's box: the same spot the
 * absolute one takes (beside or above or below, lined up by `align`), with the classes that move
 * the bubble from that point to its edge.
 */
export function fixedTooltipPlacement(
  box: { top: number; right: number; bottom: number; left: number },
  side: "top" | "bottom" | "right",
  align: "center" | "start" | "end",
): { top: number; left: number; className: string } {
  if (side === "right") {
    return {
      top: (box.top + box.bottom) / 2,
      left: box.right,
      className: "-translate-y-1/2 pl-2",
    };
  }
  const left =
    align === "start" ? box.left : align === "end" ? box.right : (box.left + box.right) / 2;
  const x = { start: [], end: ["-translate-x-full"], center: ["-translate-x-1/2"] }[align];
  return side === "bottom"
    ? { top: box.bottom, left, className: [...x, "pt-1.5"].join(" ") }
    : { top: box.top, left, className: [...x, "-translate-y-full", "pb-1.5"].join(" ") };
}

/** Hides the tooltip shown now, so a focused control and a hovered one never show two at once. */
let hideShown: (() => void) | null = null;

export interface TooltipProps {
  /** The text shown. For icon buttons it repeats their accessible name. */
  label: string;
  /** The control it describes: one focusable element. */
  children: ReactNode;
  side?: "top" | "bottom" | "right" | undefined;
  /** Which edge of the control the tooltip lines up with, above or below it; `end` near the right of the screen. */
  align?: "center" | "start" | "end" | undefined;
  /** Keeps it hidden, such as while the control's menu is open. */
  hidden?: boolean | undefined;
  /** Renders only the control, for example while the label it repeats is already visible. */
  disabled?: boolean | undefined;
  /** Fill the width of the parent, for controls that span a row such as navigation items. */
  block?: boolean | undefined;
  /**
   * Place the tooltip against the viewport instead of the control, for controls inside a
   * scrolling container (such as the sidebar's navigation), which would clip it. It hides when
   * anything scrolls, since it would no longer sit next to its control.
   */
  fixed?: boolean | undefined;
}

/**
 * A short label shown while the pointer is over the control or keyboard focus is on it. It can be
 * hovered itself and Escape hides it (WCAG 1.4.13); only one shows at a time. The control carries
 * its own accessible name, so the tooltip is hidden from assistive technology rather than read
 * twice.
 */
export function Tooltip({
  label,
  children,
  side,
  align,
  hidden = false,
  disabled = false,
  block = false,
  fixed = false,
}: TooltipProps) {
  const [open, setOpen] = useState(false);
  const wrapper = useRef<HTMLSpanElement>(null);
  const bubble = useRef<HTMLSpanElement>(null);
  const shown = open && !hidden;
  const placement =
    fixed && shown && wrapper.current
      ? fixedTooltipPlacement(
          wrapper.current.getBoundingClientRect(),
          side ?? "bottom",
          align ?? "center",
        )
      : null;
  // Focus that follows a press came from the pointer, which already showed the tooltip.
  const pressed = useRef(false);

  useEffect(() => {
    if (!open) return;
    const hide = () => setOpen(false);
    if (hideShown && hideShown !== hide) hideShown();
    hideShown = hide;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") hide();
    };
    document.addEventListener("keydown", onKey);
    // A fixed tooltip stays where it was put, so scrolling would leave it beside another control.
    if (fixed) window.addEventListener("scroll", hide, { capture: true, passive: true });
    return () => {
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", hide, { capture: true });
      if (hideShown === hide) hideShown = null;
    };
  }, [open, fixed]);

  // The position is geometry measured from the control: set through the CSSOM, never a style
  // attribute, which the pages' policy does not allow.
  useLayoutEffect(() => {
    if (!placement || !bubble.current) return;
    bubble.current.style.setProperty("top", `${placement.top}px`);
    bubble.current.style.setProperty("left", `${placement.left}px`);
  });

  if (disabled) return <>{children}</>;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the wrapper only watches its control's hover and focus.
    <span
      ref={wrapper}
      className={block ? "relative flex" : "relative inline-flex"}
      onPointerEnter={() => setOpen(true)}
      onPointerLeave={() => setOpen(false)}
      onPointerDown={() => {
        pressed.current = true;
        setOpen(false);
      }}
      onFocus={() => {
        setOpen(!pressed.current);
        pressed.current = false;
      }}
      onBlur={() => setOpen(false)}
    >
      {children}
      {shown ? (
        <span
          ref={bubble}
          aria-hidden="true"
          data-tooltip=""
          className={
            placement
              ? `pointer-events-auto fixed z-50 flex ${placement.className}`
              : tooltipClasses({ side, align })
          }
        >
          <span className="w-max max-w-60 rounded-xs bg-surface-inverse px-2 py-1 text-xs font-medium whitespace-normal text-text-inverse break-words shadow-raised">
            {label}
          </span>
        </span>
      ) : null}
    </span>
  );
}
