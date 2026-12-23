/**
 * Chips and filter pills (kit.js K.chip / K.pill / K.chipRow / K.chips). 40 px visual, 44 px target.
 * Selected = ink fill + aria-pressed (never the orange accent, never colour alone: the pressed state is also
 * announced). FilterPill `menu` adds a chevron + aria-expanded for pills that open a menu.
 */
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cx } from "./cx";
import { Icon, type IconName } from "./Icon";

type BtnAttrs = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children" | "className" | "onChange">;

export interface ChipProps extends BtnAttrs {
  children: ReactNode;
  pressed?: boolean;
  icon?: IconName;
  count?: number;
  className?: string;
}
/** toggle chip: surface-2 fill; pressed = ink */
export function Chip({ children, pressed = false, icon, count, className, ...rest }: ChipProps) {
  return (
    <button type="button" className={cx("uk-chip", className)} aria-pressed={pressed} {...rest}>
      {icon ? <Icon name={icon} size={18} /> : null}
      <span>{children}</span>
      {count != null ? <span className="uk-chip__n">{count}</span> : null}
    </button>
  );
}

export interface FilterPillProps extends BtnAttrs {
  children: ReactNode;
  /** a toggle filter (aria-pressed); omit for a menu opener */
  pressed?: boolean;
  /** opens a menu: chevron + aria-expanded */
  menu?: boolean;
  expanded?: boolean;
  /** a menu pill with a choice applied ("Sort: Newest") shows the ink fill too */
  set?: boolean;
  icon?: IconName;
  count?: number;
  srLabel?: string;
  className?: string;
}
/** bordered filter pill (1 px line-strong) */
export function FilterPill({ children, pressed, menu, expanded, set, icon, count, srLabel, className, ...rest }: FilterPillProps) {
  return (
    <button
      type="button"
      className={cx("uk-pill", set && "is-set", className)}
      aria-pressed={pressed == null ? undefined : pressed}
      aria-expanded={menu ? !!expanded : undefined}
      aria-haspopup={menu ? "true" : undefined}
      {...rest}
    >
      {icon ? <Icon name={icon} size={18} /> : null}
      <span>{children}</span>
      {count ? <span className="uk-pill__n">{count}</span> : null}
      {srLabel ? <span className="sr-only"> {srLabel}</span> : null}
      {menu ? <Icon name="chevron-down" size={16} className="uk-pill__chev" /> : null}
    </button>
  );
}

/** a horizontally scrolling group of chips/pills (bleeds to the screen edge on the phone); wrap = multi-line */
export function ChipRow({ label, children, wrap, className }: { label: string; children: ReactNode; wrap?: boolean; className?: string }) {
  return (
    <div role="group" aria-label={label} className={cx("uk-hscroll", "uk-chiprow", wrap && "is-wrap", className)}>
      {children}
    </div>
  );
}

export interface ChipOption<T extends string> { id: T; label: string; icon?: IconName; count?: number; disabled?: boolean }

/** single-select chip group (tap the selected chip again to clear when allowNone) */
export function ChipGroup<T extends string>({ label, options, value, onChange, allowNone, wrap }: {
  label: string; options: ChipOption<T>[]; value: T | null; onChange: (v: T | null) => void; allowNone?: boolean; wrap?: boolean;
}) {
  return (
    <ChipRow label={label} wrap={wrap}>
      {options.map((o) => (
        <Chip key={o.id} pressed={value === o.id} icon={o.icon} count={o.count} disabled={o.disabled}
          onClick={() => onChange(value === o.id && allowNone ? null : o.id)}>{o.label}</Chip>
      ))}
    </ChipRow>
  );
}

/** multi-select chip group */
export function ChipMulti<T extends string>({ label, options, value, onChange, wrap }: {
  label: string; options: ChipOption<T>[]; value: T[]; onChange: (v: T[]) => void; wrap?: boolean;
}) {
  return (
    <ChipRow label={label} wrap={wrap}>
      {options.map((o) => {
        const on = value.includes(o.id);
        return (
          <Chip key={o.id} pressed={on} icon={o.icon} count={o.count} disabled={o.disabled}
            onClick={() => onChange(on ? value.filter((v) => v !== o.id) : [...value, o.id])}>{o.label}</Chip>
        );
      })}
    </ChipRow>
  );
}
