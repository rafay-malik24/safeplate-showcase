/**
 * Desktop filter popover (design-lab/ui/overlays.js O.popover): a non-modal panel under its pill, placed inside the
 * sticky filter bar. The pill carries aria-expanded + aria-controls; focus moves into the panel on open; Escape
 * closes it and returns focus to the pill; focus or a click moving outside closes it.
 */
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";

export interface PopoverProps {
  open: boolean;
  anchor: () => HTMLElement | null;
  /** the positioned element the panel is placed in (the filter bar) */
  host: RefObject<HTMLElement | null>;
  title: string;
  width?: number;
  onClose: (focusBack: boolean) => void;
  footer?: ReactNode;
  children: ReactNode;
  id?: string;
}

const FOCUSABLE = "a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex='-1'])";

export function Popover({ open, anchor, host, title, width = 360, onClose, footer, children, id }: PopoverProps) {
  const own = useId();
  const pid = id ?? own;
  const el = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useLayoutEffect(() => {
    const an = anchor();
    if (!open || !an || !host.current) return;
    const a = an.getBoundingClientRect(), b = host.current.getBoundingClientRect();
    const w = Math.min(width, host.current.clientWidth);
    setPos({ left: Math.max(0, Math.min(a.left - b.left, host.current.clientWidth - w)), top: a.bottom - b.top + 8 });
  }, [open, host, width]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open) return;
    const panel = el.current;
    const first = panel?.querySelector<HTMLElement>(`.sr-pop__body ${FOCUSABLE.split(", ").join(", .sr-pop__body ")}`);
    (first ?? panel)?.focus({ preventScroll: true });
    const down = (e: PointerEvent) => {
      const t = e.target as Node;
      if (panel?.contains(t) || anchor()?.contains(t)) return;
      close.current(false);
    };
    document.addEventListener("pointerdown", down);
    return () => document.removeEventListener("pointerdown", down);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div
      ref={el}
      id={pid}
      className={"sr-pop" + (open ? " is-open" : "")}
      role="dialog"
      aria-labelledby={`${pid}-t`}
      tabIndex={-1}
      hidden={!open}
      style={{ width, left: pos?.left ?? 0, top: pos?.top ?? 0 }}
      onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close.current(true); } }}
      onBlur={(e) => {
        const t = e.relatedTarget as Node | null;
        if (open && t && !el.current?.contains(t) && t !== anchor()) close.current(false);
      }}
    >
      <h2 className="sr-pop__title" id={`${pid}-t`}>{title}</h2>
      <div className="sr-pop__body">{children}</div>
      {footer ? <div className="sr-pop__foot">{footer}</div> : null}
    </div>
  );
}
