/**
 * Toast (design-lab/ui/overlays.js O.snackbar): one inverse pill at the bottom (above the phone tab bar) with an
 * optional action ("Undo") and a dismiss button. Times out (default 6 s), paused while hovered or focused
 * (WCAG 2.2.1). The host is a polite live region (aria-live), so the text is announced; it lives outside the
 * app root, so it still works while a Sheet makes the app inert.
 *
 *   const toast = useToast();
 *   toast({ text: "Following Fig & Fennel", icon: "check", action: { label: "Undo", onClick: unfollow } });
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useIsDesktop } from "../lib/useMedia";
import { IconButton } from "./Button";
import { cx } from "./cx";
import { Icon, type IconName } from "./Icon";

export interface ToastOptions {
  text: string;
  icon?: IconName;
  action?: { label: string; onClick: () => void; sr?: string };
  /** ms; default 6000 */
  duration?: number;
}
interface Item extends ToastOptions { id: number }

const Ctx = createContext<(t: ToastOptions) => void>(() => {});
export const useToast = () => useContext(Ctx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [item, setItem] = useState<Item | null>(null);
  const seq = useRef(0);
  const show = useCallback((t: ToastOptions) => setItem({ ...t, id: ++seq.current }), []);
  const value = useMemo(() => show, [show]);
  return (
    <Ctx.Provider value={value}>
      {children}
      <ToastHost item={item} onDone={(id) => setItem((cur) => (cur && cur.id === id ? null : cur))} />
    </Ctx.Provider>
  );
}

function ToastHost({ item, onDone }: { item: Item | null; onDone: (id: number) => void }) {
  const desktop = useIsDesktop();
  return (
    <div className={cx("uk-portal", "ov-snackhost", !desktop && "is-mobile")} role="status" aria-live="polite" aria-atomic="false">
      {item ? <ToastView key={item.id} item={item} onDone={onDone} /> : null}
    </div>
  );
}

function ToastView({ item, onDone }: { item: Item; onDone: (id: number) => void }) {
  const left = useRef(item.duration ?? 6000);
  const started = useRef(0);
  const timer = useRef(0);
  const run = useCallback(() => {
    started.current = Date.now();
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => onDone(item.id), left.current);
  }, [item.id, onDone]);
  const hold = () => {
    if (!timer.current) return;
    window.clearTimeout(timer.current);
    timer.current = 0;
    left.current = Math.max(1500, left.current - (Date.now() - started.current));
  };
  const [shown, setShown] = useState(false);
  useEffect(() => { run(); return () => window.clearTimeout(timer.current); }, [run]);
  // CSS transition in (lab .ov-snack.is-in): opacity + 12 px rise, 200 / 280 ms
  useEffect(() => { const r = requestAnimationFrame(() => requestAnimationFrame(() => setShown(true))); return () => cancelAnimationFrame(r); }, []);
  return (
    <div
      className={cx("ov-snack", shown && "is-in")}
      onPointerEnter={hold}
      onPointerLeave={(e) => { if (!e.currentTarget.contains(document.activeElement)) run(); }}
      onFocus={hold}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) run(); }}
    >
      {item.icon ? <Icon name={item.icon} size={20} /> : null}
      <p className="ov-snack__text">{item.text}</p>
      {item.action ? (
        <button type="button" className="ov-snack__act" onClick={() => { onDone(item.id); item.action!.onClick(); }}>
          {item.action.label}{item.action.sr ? <span className="sr-only"> {item.action.sr}</span> : null}
        </button>
      ) : null}
      <IconButton icon="close" label="Dismiss" onClick={() => onDone(item.id)} />
    </div>
  );
}
