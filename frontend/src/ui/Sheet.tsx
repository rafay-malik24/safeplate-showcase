/**
 * Sheet (design-lab/ui/overlays.js O.sheet): a modal dialog. Phone = bottom sheet (24 px top radius, grab
 * handle); desktop = right side panel (420 px). Scrim, the app behind goes inert, focus moves in and is trapped,
 * Escape / the Close button / a scrim tap close it, focus returns to the opener.
 * Dragging is never the only way (WCAG 2.5.7): drag the handle down to close or up to expand, OR press the
 * handle button (Expand / Collapse when `expandable`, else Close), the X button, or Escape.
 *
 *   const [open, setOpen] = useState(false);
 *   <Sheet open={open} onClose={() => setOpen(false)} title="Filters" footer={<Button variant="primary">Show 24 places</Button>}>…</Sheet>
 */
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent as RKeyboardEvent, type PointerEvent as RPointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useIsDesktop } from "../lib/useMedia";
import { IconButton } from "./Button";
import { cx } from "./cx";

const FOCUSABLE = "a[href], button:not([disabled]), input:not([disabled]):not([type=hidden]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])";
const focusables = (el: HTMLElement) => Array.from(el.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((x) => x.getClientRects().length > 0);

export interface SheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  /** auto = bottom on the phone, right panel on desktop */
  side?: "auto" | "bottom" | "right";
  /** bottom sheet can grow to (almost) full height: drag up or press the handle */
  expandable?: boolean;
  /** start expanded (bottom sheets) */
  defaultExpanded?: boolean;
  className?: string;
}

/** the element the sheet makes inert while open (the Shell's root) */
const appRoot = () => document.getElementById("sp-app");

export function Sheet({ open, onClose, title, children, footer, side = "auto", expandable = false, defaultExpanded = false, className }: SheetProps) {
  const desktop = useIsDesktop();
  const where = side === "auto" ? (desktop ? "right" : "bottom") : side;
  const id = useId();
  const [mounted, setMounted] = useState(open);
  const [shown, setShown] = useState(false);
  const [expanded, setExpanded] = useState(defaultExpanded);
  const el = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const drag = useRef<{ id: number; y0: number; t0: number; dy: number } | null>(null);
  const suppressClick = useRef(false);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  // mount → next frame add .is-open (CSS transition); close → remove, unmount after the transition
  useLayoutEffect(() => {
    if (open) {
      opener.current = document.activeElement as HTMLElement | null;
      setMounted(true);
      const r = requestAnimationFrame(() => setShown(true));
      return () => cancelAnimationFrame(r);
    }
    setShown(false);
    const t = window.setTimeout(() => setMounted(false), 300);
    return () => window.clearTimeout(t);
  }, [open]);

  // inert the app, focus in; on close give focus back
  useEffect(() => {
    if (!open || !mounted) return;
    const app = appRoot();
    if (app) app.inert = true;
    return () => {
      if (app) app.inert = false;
      const o = opener.current;
      if (o && o.isConnected) o.focus({ preventScroll: true });
    };
  }, [open, mounted]);

  // focus moves in once the sheet is visible (a visibility: hidden element can't take focus)
  useEffect(() => { if (open && shown) el.current?.focus({ preventScroll: true }); }, [open, shown]);

  if (!mounted) return null;

  const onKey = (e: RKeyboardEvent) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeRef.current(); return; }
    if (e.key !== "Tab" || !el.current) return;
    const f = focusables(el.current);
    if (!f.length) { e.preventDefault(); return; }
    const first = f[0]!, last = f[f.length - 1]!;
    if (e.shiftKey && (document.activeElement === first || document.activeElement === el.current)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };

  const down = (e: RPointerEvent) => {
    if (where !== "bottom" || e.button > 0) return;
    drag.current = { id: e.pointerId, y0: e.clientY, t0: performance.now(), dy: 0 };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const move = (e: RPointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId || !el.current) return;
    d.dy = e.clientY - d.y0;
    if (Math.abs(d.dy) < 4) return;
    el.current.classList.add("is-dragging");
    const dy = d.dy < 0 ? (expandable && !expanded ? Math.max(d.dy, -160) * 0.5 : d.dy * 0.15) : d.dy;
    el.current.style.transform = `translateY(${dy}px)`;
  };
  const up = (e: RPointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d || d.id !== e.pointerId || !el.current) return;
    const s = el.current;
    s.classList.remove("is-dragging");
    s.style.transform = "";
    const v = d.dy / Math.max(1, performance.now() - d.t0);
    if (Math.abs(d.dy) < 4) return; // a tap: the button's click handles it
    e.preventDefault();
    suppressClick.current = true;
    if (d.dy > s.offsetHeight * 0.3 || v > 0.6) { if (expanded && expandable && d.dy < s.offsetHeight * 0.5) setExpanded(false); else closeRef.current(); }
    else if (d.dy < -60 && expandable) setExpanded(true);
  };
  const handleClick = () => {
    if (suppressClick.current) { suppressClick.current = false; return; }
    if (expandable) setExpanded((x) => !x); else closeRef.current();
  };

  return createPortal(
    <div className="uk-portal">
      <div className={cx("ov-scrim", shown && "is-open")} aria-hidden="true" onClick={() => closeRef.current()} />
      <div
        ref={el}
        className={cx("ov-sheet", `ov-sheet--${where}`, shown && "is-open", expanded && where === "bottom" && "is-full", className)}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-t`}
        tabIndex={-1}
        onKeyDown={onKey}
      >
        {where === "bottom" ? (
          <button
            type="button"
            className="ov-sheet__grab"
            aria-label={expandable ? (expanded ? "Collapse sheet" : "Expand sheet") : "Close sheet"}
            aria-expanded={expandable ? expanded : undefined}
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={() => { drag.current = null; if (el.current) { el.current.classList.remove("is-dragging"); el.current.style.transform = ""; } }}
            onClick={handleClick}
          />
        ) : null}
        <div className="ov-sheet__head">
          <h2 className="ov-sheet__title" id={`${id}-t`}>{title}</h2>
          <IconButton icon="close" label="Close" onClick={() => closeRef.current()} />
        </div>
        <div className="ov-sheet__body">{children}</div>
        {footer ? <div className="ov-sheet__foot">{footer}</div> : null}
      </div>
    </div>,
    document.body,
  );
}
