/**
 * EmptyState (kit.js K.empty) and ErrorState: a calm, factual message with an icon, a title, a line of body and
 * optional actions. `compact` = a left-aligned row (inside a carousel or a list). ErrorState adds a Try again
 * button (retry) and never blames the user or sounds alarming.
 */
import type { ReactNode } from "react";
import { Button } from "./Button";
import { cx } from "./cx";
import { Icon, type IconName } from "./Icon";

export interface EmptyStateProps {
  title: string;
  body?: ReactNode;
  icon?: IconName;
  /** the title's heading level (default 2) */
  level?: 2 | 3 | 4;
  compact?: boolean;
  /** action buttons (Button / links) */
  actions?: ReactNode;
  className?: string;
}

export function EmptyState({ title, body, icon = "info", level = 2, compact, actions, className }: EmptyStateProps) {
  const H = `h${level}` as "h2";
  return (
    <div className={cx("uk-empty", compact && "uk-empty--compact", className)}>
      <span className="uk-empty__icon" aria-hidden="true"><Icon name={icon} size={24} /></span>
      <H className="uk-empty__title">{title}</H>
      {body ? <p className="uk-empty__body">{body}</p> : null}
      {actions ? <div className="uk-empty__actions">{actions}</div> : null}
    </div>
  );
}

export interface ErrorStateProps {
  title?: string;
  body?: ReactNode;
  /** retry handler: shows "Try again" */
  onRetry?: () => void;
  retrying?: boolean;
  /** a short technical detail (status code), shown small */
  detail?: string;
  level?: 2 | 3 | 4;
  compact?: boolean;
  actions?: ReactNode;
  className?: string;
}

export function ErrorState({ title = "This didn't load", body = "Check your connection and try again. Nothing you did caused this.", onRetry, retrying, detail, level = 2, compact, actions, className }: ErrorStateProps) {
  const H = `h${level}` as "h2";
  return (
    <div className={cx("uk-empty", "uk-empty--error", compact && "uk-empty--compact", className)} role="alert">
      <span className="uk-empty__icon" aria-hidden="true"><Icon name="offline" size={24} /></span>
      <H className="uk-empty__title">{title}</H>
      {body ? <p className="uk-empty__body">{body}</p> : null}
      {detail ? <p className="uk-empty__detail">{detail}</p> : null}
      {onRetry || actions ? (
        <div className="uk-empty__actions">
          {onRetry ? <Button variant="secondary" icon="replay" loading={retrying} onClick={onRetry}>Try again</Button> : null}
          {actions}
        </div>
      ) : null}
    </div>
  );
}
