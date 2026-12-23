/**
 * FollowToggle (kit.js K.followButton): bookmark toggle, aria-pressed. "overlay" = 36 px round button on a
 * photo (44 px target); "row" = 44 px outlined; "text" = a secondary button "Follow" / "Following".
 * Controlled: the screen owns the state (the data layer's follow mutation).
 */
import type { MouseEvent } from "react";
import { cx } from "./cx";
import { Icon } from "./Icon";

export interface FollowToggleProps {
  name: string;
  following: boolean;
  onChange: (next: boolean) => void;
  variant?: "overlay" | "row" | "text";
  disabled?: boolean;
  className?: string;
}

export function FollowToggle({ name, following, onChange, variant = "overlay", disabled, className }: FollowToggleProps) {
  const click = (e: MouseEvent) => { e.preventDefault(); e.stopPropagation(); onChange(!following); };
  if (variant === "text")
    return (
      <button type="button" className={cx("uk-btn", "uk-btn--secondary", "uk-btn--md", className)} aria-pressed={following} disabled={disabled} onClick={click}>
        <Icon name={following ? "check" : "follow"} size={20} />
        <span>{following ? "Following" : "Follow"}</span>
        <span className="sr-only"> {name}</span>
      </button>
    );
  return (
    <button type="button" className={cx("uk-follow", className)} aria-pressed={following} aria-label={`Follow ${name}`} disabled={disabled} onClick={click}>
      <Icon name="follow" size={20} filled={following} />
    </button>
  );
}
