/**
 * Segmented (home-d.js D.segmented): a radio group shown as a pill ("Inspected in the last 30 days · 90 days ·
 * 6 months · 12 months"). One tab stop; arrow keys move and choose; selected = ink fill + aria-checked.
 * Fills the row on the phone.
 */
import { useId, useRef, type KeyboardEvent } from "react";
import { cx } from "./cx";

export interface SegmentedOption<T extends string> { id: T; label: string; disabled?: boolean }

export interface SegmentedProps<T extends string> {
  /** visible label above the control (also its accessible name) */
  label: string;
  /** hide the visible label (keeps the accessible name) */
  hideLabel?: boolean;
  options: SegmentedOption<T>[];
  value: T;
  onChange: (id: T) => void;
  className?: string;
}

export function Segmented<T extends string>({ label, hideLabel, options, value, onChange, className }: SegmentedProps<T>) {
  const id = useId();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const enabled = options.map((o, i) => (o.disabled ? -1 : i)).filter((i) => i >= 0);
  const stop = options.some((o) => o.id === value && !o.disabled) ? value : options[enabled[0] ?? 0]?.id; // one tab stop
  const onKey = (e: KeyboardEvent, i: number) => {
    const at = enabled.indexOf(i);
    let j = -1;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") j = enabled[(at + 1) % enabled.length]!;
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") j = enabled[(at - 1 + enabled.length) % enabled.length]!;
    else if (e.key === "Home") j = enabled[0]!;
    else if (e.key === "End") j = enabled[enabled.length - 1]!;
    if (j < 0) return;
    e.preventDefault();
    refs.current[j]?.focus();
    onChange(options[j]!.id);
  };
  return (
    <div className={cx("uk-seg", className)}>
      <span id={`${id}-l`} className={hideLabel ? "sr-only" : "uk-seg__label"}>{label}</span>
      <div role="radiogroup" aria-labelledby={`${id}-l`} className="uk-seg__track">
        {options.map((o, i) => {
          const on = o.id === value;
          return (
            <button
              key={o.id}
              ref={(el) => { refs.current[i] = el; }}
              type="button"
              role="radio"
              aria-checked={on}
              tabIndex={o.id === stop ? 0 : -1}
              disabled={o.disabled}
              className="uk-seg__b"
              onClick={() => onChange(o.id)}
              onKeyDown={(e) => onKey(e, i)}
            >
              {o.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
