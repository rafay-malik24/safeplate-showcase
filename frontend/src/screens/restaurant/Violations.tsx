/**
 * The Violations section's list: every violation the City recorded here, one entry per City code, grouped Critical /
 * Major / Minor (most serious first), the most recently seen first in each group. Long histories (back to 2007) start
 * with the violations seen at the timeline's first window of visits (the last 8, or the last 2 years, whichever is
 * more); "Show older violations" adds the next window's, "Show fewer" goes back. Each change is announced politely;
 * focus stays on the control used, or moves to the one that takes its place. A repeat lists its 5 latest dates.
 */
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useAnnounce } from "../../app";
import { Button, Icon, formatDate, plural, useAsOf } from "../../ui";
import { allViolations, firstShown, nextShown, SEV_LINE, SEVERITY, type ViolationEntry, type Visit } from "./facts";
import { SevGlyph, ViolationItem } from "./parts";

const DATES = 5;

export function ViolationList({ visits }: { visits: Visit[] }) {
  const { ref } = useAsOf();
  const announce = useAnnounce();
  const n = visits.length;
  const groups = useMemo(() => allViolations(visits).filter((g) => g.list.length), [visits]);
  const total = groups.reduce((k, g) => k + g.list.length, 0);
  const [first] = useState(() => firstShown(visits, ref));
  const [winState, setWin] = useState(first);
  const win = Math.min(n, Math.max(winState, first));
  const more = useRef<HTMLButtonElement | HTMLAnchorElement>(null);
  const fewer = useRef<HTMLButtonElement | HTMLAnchorElement>(null);
  const pending = useRef<"more" | "fewer" | null>(null);

  // an entry is in the window when its latest sighting is no older than the window's oldest visit
  const inWindow = (w: number) => (e: ViolationEntry) => w >= n || e.seen[0]!.date >= visits[w - 1]!.date;
  const count = (w: number) => groups.reduce((k, g) => k + g.list.filter(inWindow(w)).length, 0);
  /** the next window that adds at least one violation (or every visit) */
  const nextWin = (w: number) => {
    const had = count(w);
    let k = w;
    do k = nextShown(visits, k); while (k < n && count(k) === had);
    return k;
  };

  useLayoutEffect(() => {
    const p = pending.current;
    pending.current = null;
    if (p === "more") more.current?.focus();
    else if (p === "fewer") fewer.current?.focus();
  }, [win]);

  if (!total) return <p className="rd-none"><Icon name="check" size={18} />No violations recorded at any of these visits.</p>;

  const shown = count(win);
  // limited while some violation was only seen at older visits
  const limited = shown < total;
  const add = limited ? count(nextWin(win)) - shown : 0;
  const since = formatDate(visits[win - 1]!.date);

  const showOlder = () => {
    const to = nextWin(win);
    const now = count(to);
    setWin(to);
    // the button stays while there's more; at the end focus moves to Show fewer
    if (now >= total) pending.current = "fewer";
    announce(`${plural(now - shown, "older violation")} shown${now >= total ? `: all ${plural(total, "violation")} from ${n} visits` : `, from visits back to ${formatDate(visits[to - 1]!.date)}`}.`);
  };
  const showFewer = () => {
    setWin(first);
    pending.current = "more";
    announce(`Showing violations from the ${first} most recent visits.`);
  };

  const seenLine = (e: ViolationEntry) => {
    const last = e.seen[0]!;
    if (e.seen.length === 1) return `Seen ${formatDate(last.date)}`;
    const dates = e.seen.slice(0, DATES).map((s) => formatDate(s.date)).join(", ");
    return `Seen at ${e.seen.length} visits: ${dates}${e.seen.length > DATES ? ` and ${e.seen.length - DATES} earlier` : ""}`;
  };

  return (
    <>
      {limited && !shown ? <p className="rd-none"><Icon name="check" size={18} />No violations recorded at the {win} most recent visits.</p> : null}
      {groups.map((g) => {
        const list = g.list.filter(inWindow(win));
        if (!list.length) return null;
        return (
          <div key={g.s} className="ra-vgroup">
            <h3 className="rd-group__h"><SevGlyph s={g.s} />{SEVERITY[g.s]}<span className="sr-only">, </span><span className="rd-group__n">{list.length}</span></h3>
            <p className="rd-group__line">{SEV_LINE[g.s]}</p>
            <ul className="rd-vlist">
              {list.map((e) => {
                const last = e.seen[0]!;
                const tags = e.seen.length > 1 ? <span className="rd-v__repeat"><Icon name="history" size={16} />Repeat</span> : null;
                return (
                  <ViolationItem key={e.code} seen={<p className="rd-v__seen">{seenLine(e)}</p>} tags={tags}
                    x={{ code: e.code, description: e.description, plain: e.plain, comments: e.seen.map((s) => s.comments).find(Boolean) ?? null, status: last.status }} />
                );
              })}
            </ul>
          </div>
        );
      })}
      {limited || win > first ? (
        <div className="rx-more rx-vmore">
          <p className="rx-more__count">
            {limited ? `Showing ${plural(shown, "violation")} seen at the ${win} most recent visits, back to ${since}` : `Showing all ${total} violations from ${n} visits`}
          </p>
          <span className="rx-more__acts">
            {limited ? <Button ref={more} variant="secondary" size="sm" icon="history" onClick={showOlder}>Show older violations ({add} more)</Button> : null}
            {win > first ? <Button ref={fewer} variant="tertiary" size="sm" onClick={showFewer}>Show fewer</Button> : null}
          </span>
        </div>
      ) : null}
    </>
  );
}
