/**
 * SectionHeader (kit.js K.sectionHead): title (h2 by default), optional sub line, and an end slot with an
 * optional "See all" link (the section title is added for screen readers: "See all, Recently inspected").
 */
import type { ReactNode } from "react";
import type { To } from "react-router";
import { TextLink } from "./Button";
import { cx } from "./cx";

export interface SectionHeaderProps {
  title: string;
  sub?: ReactNode;
  level?: 2 | 3 | 4;
  id?: string;
  /** "See all" style link */
  action?: { label?: string; to: To; state?: unknown };
  /** extra controls before the action (carousel arrows, a sort menu) */
  end?: ReactNode;
  className?: string;
}

export function SectionHeader({ title, sub, level = 2, id, action, end, className }: SectionHeaderProps) {
  const H = `h${level}` as "h2";
  return (
    <div className={cx("uk-sechead", className)}>
      <div className="uk-sechead__text">
        <H className="uk-sechead__title" id={id}>{title}</H>
        {sub ? <p className="uk-sechead__sub">{sub}</p> : null}
      </div>
      {end || action ? (
        <div className="uk-sechead__end">
          {end}
          {action ? <TextLink to={action.to} state={action.state} sr={title}>{action.label ?? "See all"}</TextLink> : null}
        </div>
      ) : null}
    </div>
  );
}
