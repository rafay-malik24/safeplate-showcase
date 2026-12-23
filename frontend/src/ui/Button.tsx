/**
 * Buttons (kit.js K.button / K.iconButton / K.textLink). `to` renders a router Link, `href` an external anchor,
 * otherwise a <button type="button">. States: hover, focus-visible ring, active press (scale .98), disabled,
 * loading (spinner, aria-busy, clicks ignored, the label stays the accessible name), pressed (aria-pressed).
 */
import { forwardRef, type AnchorHTMLAttributes, type ButtonHTMLAttributes, type MouseEvent, type ReactNode, type Ref } from "react";
import { Link, type To } from "react-router";
import { cx } from "./cx";
import { Icon, type IconName } from "./Icon";

type Common = {
  /** primary = accent fill (one per view); secondary = outlined (default); tertiary = underlined text */
  variant?: "primary" | "secondary" | "tertiary";
  size?: "sm" | "md" | "lg";
  icon?: IconName;
  iconEnd?: IconName;
  full?: boolean;
  loading?: boolean;
  /** extra words for screen readers only ("Follow" + " Fig & Fennel") */
  srLabel?: string;
  className?: string;
  children: ReactNode;
};
type AsButton = Common & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children" | "className"> & { to?: undefined; href?: undefined; pressed?: boolean };
type AsLink = Common & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "children" | "className" | "href"> & { to: To; state?: unknown; replace?: boolean; href?: undefined };
type AsAnchor = Common & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "children" | "className"> & { href: string; to?: undefined };
export type ButtonProps = AsButton | AsLink | AsAnchor;

const classes = (p: Common) =>
  cx("uk-btn", `uk-btn--${p.variant ?? "secondary"}`, `uk-btn--${p.size ?? "md"}`, p.full && "uk-btn--full", p.loading && "is-loading", p.className);

function inner(p: Common) {
  const icon = p.size === "sm" ? 18 : 20;
  return (
    <>
      {p.icon ? <Icon name={p.icon} size={icon} /> : null}
      <span>{p.children}</span>
      {p.srLabel ? <span className="sr-only"> {p.srLabel}</span> : null}
      {p.iconEnd ? <Icon name={p.iconEnd} size={icon} /> : null}
      {p.loading ? <span className="uk-spin" aria-hidden="true" /> : null}
    </>
  );
}

export const Button = forwardRef<HTMLButtonElement | HTMLAnchorElement, ButtonProps>(function Button(props, ref) {
  const { variant, size, icon, iconEnd, full, loading, srLabel, className, children, ...rest } = props;
  const common: Common = { variant, size, icon, iconEnd, full, loading, srLabel, className, children };
  if ("to" in rest && rest.to !== undefined) {
    const { to, state, replace, ...a } = rest as AsLink;
    return <Link ref={ref as Ref<HTMLAnchorElement>} to={to} state={state} replace={replace} className={classes(common)} {...a}>{inner(common)}</Link>;
  }
  if ("href" in rest && rest.href !== undefined) {
    const a = rest as AsAnchor;
    return <a ref={ref as Ref<HTMLAnchorElement>} className={classes(common)} {...a}>{inner(common)}</a>;
  }
  const { pressed, onClick, type, disabled, ...b } = rest as AsButton;
  const click = (e: MouseEvent<HTMLButtonElement>) => { if (loading) { e.preventDefault(); return; } onClick?.(e); };
  return (
    <button
      ref={ref as Ref<HTMLButtonElement>}
      type={type ?? "button"}
      className={classes(common)}
      aria-pressed={pressed == null ? undefined : pressed}
      aria-busy={loading || undefined}
      aria-disabled={loading || undefined}
      disabled={disabled}
      onClick={click}
      {...b}
    >
      {inner(common)}
    </button>
  );
});

type IBCommon = {
  icon: IconName;
  /** accessible name (required: the button shows no text) */
  label: string;
  variant?: "plain" | "surface" | "outline";
  /** unread-style count badge; hidden at 0 */
  badge?: number;
  /** words after the count for screen readers ("new alerts") */
  badgeLabel?: string;
  /** show the label as a hover/focus tooltip ("below" under the button, default to the right) */
  tooltip?: boolean | "below";
  filled?: boolean;
  className?: string;
};
type IBButton = IBCommon & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children" | "className"> & { to?: undefined; href?: undefined; pressed?: boolean };
type IBLink = IBCommon & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "children" | "className" | "href"> & { to: To; state?: unknown; href?: undefined };
export type IconButtonProps = IBButton | IBLink;

export const IconButton = forwardRef<HTMLButtonElement | HTMLAnchorElement, IconButtonProps>(function IconButton(props, ref) {
  const { icon, label, variant = "plain", badge, badgeLabel = "new", tooltip, filled, className, ...rest } = props;
  const n = badge ?? 0;
  const name = n > 0 ? `${label}, ${n} ${badgeLabel}` : label;
  const cls = cx("uk-ib", `uk-ib--${variant}`, className);
  const kids = (
    <>
      <Icon name={icon} size={22} filled={filled} />
      {n > 0 ? <span className="uk-badge" aria-hidden="true">{n > 99 ? "99+" : n}</span> : null}
      {tooltip ? <span className={cx("uk-tip", tooltip === "below" && "uk-tip--below")} aria-hidden="true">{label}</span> : null}
    </>
  );
  if ("to" in rest && rest.to !== undefined) {
    const { to, state, ...a } = rest as IBLink;
    return <Link ref={ref as Ref<HTMLAnchorElement>} to={to} state={state} className={cls} aria-label={name} {...a}>{kids}</Link>;
  }
  const { pressed, type, ...b } = rest as IBButton;
  return (
    <button ref={ref as Ref<HTMLButtonElement>} type={type ?? "button"} className={cls} aria-label={name} aria-pressed={pressed == null ? undefined : pressed} {...b}>
      {kids}
    </button>
  );
});

/** "See all" style link (44 px tall) with a trailing chevron; `sr` adds context for screen readers. */
export function TextLink({ to, children, sr, icon = "chevron-right", onClick, state }: { to?: To; children: ReactNode; sr?: string; icon?: IconName | false; onClick?: () => void; state?: unknown }) {
  const kids = (
    <>
      <span>{children}</span>
      {sr ? <span className="sr-only"> {sr}</span> : null}
      {icon ? <Icon name={icon} size={18} /> : null}
    </>
  );
  if (to !== undefined) return <Link className="uk-link" to={to} state={state} onClick={onClick}>{kids}</Link>;
  return <button type="button" className="uk-link" onClick={onClick}>{kids}</button>;
}
