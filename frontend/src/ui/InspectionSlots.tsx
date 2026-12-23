/**
 * InspectionSlots (option D, design-lab/ui/home-d.js D.slot / D.card): the last three City inspections as dated
 * slots, like a reservation app's time slots: "Oct 27" over the result's icon + word. A slot can open that visit
 * (`href` per item → Link), select it (`onSelect` → button, aria-pressed), or be static. "+N more" links to
 * the rest (hidden on the phone, where three slots fill the row). Status colours stay the sticker's own.
 * A date outside the data's year shows its year ("Aug 31, 2025"); in a narrow slot the year wraps onto its own line
 * after the comma instead of running into the next slot.
 */
import type { ResultCategory } from "@safeplate/shared";
import { Link, type To } from "react-router";
import { cx, vars } from "./cx";
import { useAsOf } from "./asOf";
import { formatShort, plural, RESULT_LABEL, yearOf } from "./format";
import { Icon } from "./Icon";
import { resultIcon, resultTone } from "./ResultMark";

export interface SlotItem {
  /** YYYY-MM-DD */
  date: string;
  category: ResultCategory;
  /** opens this visit (e.g. `/r/123?visit=2026-10-27`) */
  href?: To;
}

export interface InspectionSlotsProps {
  /** newest first; the first `max` are shown */
  items: SlotItem[];
  /** the place name, for screen-reader context ("Oct 27, 2026: Pass · Fig & Fennel, latest inspection") */
  name: string;
  max?: number;
  /** link for "+N more" (shown when there are more items than `max`) */
  moreHref?: To;
  /** total inspections on record when `items` is only the newest few */
  total?: number;
  /** selectable slots (restaurant timeline): the selected date + handler */
  selected?: string | null;
  onSelect?: (date: string) => void;
  /** year shown when it isn't this year (default: the data's as-of year) */
  currentYear?: number;
  className?: string;
}

function SlotFace({ item, sr, currentYear }: { item: SlotItem; sr: string; currentYear: number }) {
  const y = yearOf(item.date);
  const showYear = y !== currentYear;
  return (
    <span className={cx("uk-status", `uk-status--${resultTone(item.category)}`, "uk-status--sm", "uk-st")}>
      <time className="uk-st__d" dateTime={item.date}>
        <span>{formatShort(item.date)}{showYear ? "," : null}</span>
        {showYear ? <span>{y}</span> : <span className="sr-only">, {y}</span>}
      </time>
      <span className="sr-only">: </span>
      <Icon name={resultIcon(item.category)} size={14} />
      <span className="uk-st__l">{RESULT_LABEL[item.category]}</span>
      <span className="sr-only">{sr}</span>
    </span>
  );
}

export function InspectionSlots({ items, name, max = 3, moreHref, total, selected, onSelect, currentYear: year, className }: InspectionSlotsProps) {
  const asOf = useAsOf();
  const currentYear = year ?? asOf.year;
  if (!items.length) return <p className={cx("uk-slots--empty", className)}>No inspections on record yet.</p>;
  const shown = items.slice(0, max);
  const count = total ?? items.length;
  const rest = count - shown.length;
  const more = rest > 0 && moreHref !== undefined;
  return (
    <ul className={cx("uk-slots", more && "has-more", className)} style={vars({ "--uk-slots": shown.length })} aria-label={`Latest inspections, ${name}`}>
      {shown.map((it, i) => {
        const sr = ` · ${name}${i === 0 ? ", latest inspection" : ""}`;
        const face = <SlotFace item={it} sr={sr} currentYear={currentYear} />;
        return (
          <li key={it.date + i}>
            {onSelect ? (
              <button type="button" className="uk-slot" aria-pressed={selected === it.date} onClick={() => onSelect(it.date)}>{face}</button>
            ) : it.href !== undefined ? (
              <Link className="uk-slot" to={it.href}>{face}</Link>
            ) : (
              <span className="uk-slot">{face}</span>
            )}
          </li>
        );
      })}
      {more ? (
        <li className="uk-slots__more">
          <Link className="uk-more" to={moreHref}>
            <b aria-hidden="true">+{rest}</b>
            <span aria-hidden="true">more</span>
            <span className="sr-only">{plural(rest, "older inspection")}, {name}</span>
          </Link>
        </li>
      ) : null}
    </ul>
  );
}
