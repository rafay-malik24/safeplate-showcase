/**
 * ResultMark: the dated result sticker (lab LAB.status / K.status). Always icon + label + date, never colour
 * alone; each status has its own light tint in both themes and a distinct silhouette (circle / triangle /
 * octagon). Status colours appear nowhere else. Screen readers hear "Pass, inspected Oct 27, 2026".
 */
import type { LatestResult, ResultCategory } from "@safeplate/shared";
import { cx } from "./cx";
import { formatDate, RESULT_LABEL } from "./format";
import { Icon, type IconName } from "./Icon";

const ICON: Record<ResultCategory, IconName> = { pass: "pass", conditional: "conditional", fail: "fail", closed: "store", other: "help" };
const TONE: Record<ResultCategory, string> = { pass: "pass", conditional: "conditional", fail: "fail", closed: "neutral", other: "neutral" };
export const resultIcon = (c: ResultCategory) => ICON[c];
export const resultTone = (c: ResultCategory) => TONE[c];

export interface ResultMarkProps {
  /** the category (or pass `latest` instead) */
  category?: ResultCategory;
  /** YYYY-MM-DD inspection date */
  date?: string | null;
  /** an API LatestResult (category + date); null = no inspection on record */
  latest?: LatestResult | null;
  /** override the word ("Conditional pass") */
  label?: string;
  size?: "sm" | "md" | "lg";
  className?: string;
}

const PX = { sm: 15, md: 17, lg: 26 } as const;

export function ResultMark({ category, date, latest, label, size = "md", className }: ResultMarkProps) {
  const cat = latest ? latest.category : category;
  const when = latest ? latest.date : date;
  if (!cat) {
    return (
      <span className={cx("uk-status", "uk-status--neutral", size !== "md" && `uk-status--${size}`, className)}>
        <Icon name="info" size={PX[size]} />
        <span className="uk-status__label">{label ?? "No inspection yet"}</span>
      </span>
    );
  }
  return (
    <span className={cx("uk-status", `uk-status--${TONE[cat]}`, size !== "md" && `uk-status--${size}`, className)}>
      <Icon name={ICON[cat]} size={PX[size]} />
      <span className="uk-status__label">{label ?? RESULT_LABEL[cat]}</span>
      {when ? (
        <>
          <span className="sr-only">, inspected </span>
          <time dateTime={when.slice(0, 10)}>{formatDate(when)}</time>
        </>
      ) : null}
    </span>
  );
}
