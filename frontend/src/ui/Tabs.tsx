/**
 * Tabs: the ARIA tabs pattern (arrow keys / Home / End move and select, one tab stop), styled like the lab's
 * restaurant page tabs (restaurant-a.js .ra-tab: 3 px accent indicator, muted → ink). Controlled (`value` +
 * `onChange`) or uncontrolled (`defaultValue`). Each tab's panel renders only while selected.
 */
import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { cx } from "./cx";

export interface TabItem<T extends string = string> {
  id: T;
  label: string;
  count?: number;
  disabled?: boolean;
  panel: ReactNode;
}

export interface TabsProps<T extends string> {
  /** accessible name of the tab list */
  label: string;
  tabs: TabItem<T>[];
  value?: T;
  defaultValue?: T;
  onChange?: (id: T) => void;
  className?: string;
}

export function Tabs<T extends string>({ label, tabs, value, defaultValue, onChange, className }: TabsProps<T>) {
  const uid = useId();
  const [own, setOwn] = useState<T | undefined>(defaultValue ?? tabs.find((t) => !t.disabled)?.id);
  const current = value ?? own;
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const pick = (id: T) => { if (value === undefined) setOwn(id); onChange?.(id); };
  const enabled = tabs.map((t, i) => (t.disabled ? -1 : i)).filter((i) => i >= 0);
  const onKey = (e: KeyboardEvent, i: number) => {
    const at = enabled.indexOf(i);
    let j = -1;
    if (e.key === "ArrowRight") j = enabled[(at + 1) % enabled.length]!;
    else if (e.key === "ArrowLeft") j = enabled[(at - 1 + enabled.length) % enabled.length]!;
    else if (e.key === "Home") j = enabled[0]!;
    else if (e.key === "End") j = enabled[enabled.length - 1]!;
    if (j < 0) return;
    e.preventDefault();
    refs.current[j]?.focus();
    pick(tabs[j]!.id);
  };
  return (
    <div className={cx("uk-ptabs-wrap", className)}>
      <div className="uk-ptabs">
        <div role="tablist" aria-label={label} className="uk-ptabs__list">
          {tabs.map((t, i) => {
            const on = t.id === current;
            return (
              <button
                key={t.id}
                ref={(el) => { refs.current[i] = el; }}
                type="button"
                role="tab"
                id={`${uid}-tab-${t.id}`}
                aria-selected={on}
                aria-controls={`${uid}-panel-${t.id}`}
                tabIndex={on ? 0 : -1}
                disabled={t.disabled}
                className="uk-ptab"
                onClick={() => pick(t.id)}
                onKeyDown={(e) => onKey(e, i)}
              >
                {t.label}
                {t.count != null ? <span className="uk-ptab__n">{t.count}</span> : null}
              </button>
            );
          })}
        </div>
      </div>
      {tabs.map((t) =>
        t.id === current ? (
          <div key={t.id} role="tabpanel" id={`${uid}-panel-${t.id}`} aria-labelledby={`${uid}-tab-${t.id}`} tabIndex={0} className="uk-ptabs__panel">
            {t.panel}
          </div>
        ) : null,
      )}
    </div>
  );
}
