/**
 * Inspection timeline (design-lab/ui/restaurant-d.js, the Inspections section of the store page): City visits as
 * dated slots grouped under their year, newest first (ARIA tabs: arrow keys / Home / End move and select over the
 * slots shown, one tab stop). The selected visit opens below: its result, what the result means, the severity counts,
 * what changed since the visit before, its violations grouped Critical / Major / Minor in plain language, and Older /
 * Newer buttons. After a fail it says what happened next ("Passed again 18 days later"). Rows the City filed without a
 * pass or fail show as "Other". A slot link from a card (/r/:id?visit=YYYY-MM-DD) opens on that visit. When the row is
 * wider than its column, desktop shows Newer / Older scroll buttons beside it (a mouse can't swipe; the phone swipes).
 * Long histories (the City's data goes back to 2007) start with the last 8 visits or the last 2 years, whichever is
 * more; "Show older visits" reveals the next window (focus moves to its first visit, which opens), "Show fewer" goes
 * back. ?visit= and the Older button reveal as far as they need to. Each change is announced politely.
 */
import { animate } from "motion/react";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { useAnnounce, useIsDesktop, useReduceMotion } from "../../app";
import { Button, Icon, IconButton, ResultMark, cx, formatDate, formatLong, formatShort, plural, resultIcon, resultTone, useAsOf, RESULT_LABEL } from "../../ui";
import { afterFailLine, ago, changeLine, firstShown, RESULT_LINE, RESULT_WORD, SEV, SEVERITY, shownFor, visitSummary, type Visit } from "./facts";
import { Groups, SevGlyph } from "./parts";

export interface TimelineProps {
  name: string;
  visits: Visit[];
  /** the visit to open first (YYYY-MM-DD), e.g. from ?visit= */
  initial?: string | null;
  /** called after a user picks a visit, with the panel, so the page can keep it in view under its sticky nav */
  onPick?: (panel: HTMLElement) => void;
}

export function Timeline({ name, visits, initial, onPick }: TimelineProps) {
  const uid = useId();
  const n = visits.length;
  const { ref } = useAsOf();
  const start = Math.max(0, visits.findIndex((v) => v.date === initial));
  // the first window is fixed when the timeline opens (the as-of date can arrive a moment later)
  const [first] = useState(() => firstShown(visits, ref));
  const [shownState, setShown] = useState(() => shownFor(visits, firstShown(visits, ref), start));
  const shown = Math.min(n, Math.max(shownState, first));
  const [selState, setSel] = useState(start);
  const sel = Math.min(selState, shown - 1);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const list = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const moreBtn = useRef<HTMLButtonElement | HTMLAnchorElement>(null);
  const user = useRef(false);
  /** focus / scroll work that has to wait for newly shown slots to render */
  const pending = useRef<{ tab?: number; more?: boolean; reveal: number } | null>(null);
  const reduce = useReduceMotion();
  const announce = useAnnounce();
  const desktop = useIsDesktop();

  // desktop scroll buttons: hidden while the row fits, each disabled at its end
  const [edge, setEdge] = useState({ start: true, end: true });
  const sync = useCallback(() => {
    const L = list.current;
    if (!L) return;
    const max = L.scrollWidth - L.clientWidth - 2;
    setEdge({ start: L.scrollLeft <= 2, end: L.scrollLeft >= max });
  }, []);
  useEffect(() => {
    const L = list.current;
    if (!L) return;
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(L);
    L.addEventListener("scroll", sync, { passive: true });
    return () => { ro.disconnect(); L.removeEventListener("scroll", sync); };
  }, [sync, n, shown]);
  const page = (dir: 1 | -1) => {
    const L = list.current;
    if (L) L.scrollBy({ left: dir * Math.max(200, L.clientWidth - 120), behavior: reduce ? "auto" : "smooth" });
  };

  // keep the selected slot in the row's view (no page scroll)
  const reveal = (i: number, smooth: boolean) => {
    const L = list.current, t = tabs.current[i];
    if (!L || !t) return;
    const x = t.offsetLeft, w = t.offsetWidth;
    let to: number | null = null;
    if (x < L.scrollLeft + 8) to = Math.max(0, x - 28);
    else if (x + w > L.scrollLeft + L.clientWidth - 8) to = x + w - L.clientWidth + 28;
    if (to != null) L.scrollTo({ left: to, behavior: smooth && !reduce ? "smooth" : "auto" });
  };
  useLayoutEffect(() => { reveal(sel, false); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // newly shown slots are in the DOM now: focus / scroll to the one that was asked for
  useLayoutEffect(() => {
    const a = pending.current;
    if (!a) return;
    pending.current = null;
    if (a.tab != null) tabs.current[a.tab]?.focus({ preventScroll: true });
    if (a.more) moreBtn.current?.focus();
    reveal(a.reveal, true);
  }, [shown, sel]); // eslint-disable-line react-hooks/exhaustive-deps

  const visitLine = (x: Visit) => {
    const tail = afterFailLine(x);
    return `${formatLong(x.date)}: ${RESULT_WORD[x.category]}, ${visitSummary(x).toLowerCase()}${tail ? `. ${tail}` : ""}`;
  };

  /** select visit i (revealing older windows when it's hidden); focus = move focus to its slot */
  const select = (i: number, focus = false) => {
    user.current = true;
    const v = visits[i]!;
    if (i >= shown) {
      const to = shownFor(visits, shown, i);
      setShown(to);
      setSel(i);
      pending.current = { tab: focus ? i : undefined, reveal: i };
      announce(`${plural(to - shown, "older visit")} shown, back to ${formatDate(visits[to - 1]!.date)}. ${visitLine(v)}`);
      return;
    }
    setSel(i);
    if (focus) tabs.current[i]?.focus({ preventScroll: true });
    reveal(i, true);
    announce(visitLine(v));
  };

  // "Show older visits": the next window shows, and its first (newest) visit opens with focus on its slot
  const showOlder = () => select(shown, true);
  // "Show fewer": back to the first window; a hidden selection moves to the oldest visit still shown
  const showFewer = () => {
    const keep = sel < first;
    const to = keep ? sel : first - 1;
    setShown(first);
    if (!keep) { user.current = true; setSel(to); }
    pending.current = { more: true, reveal: to };
    announce(`Showing the ${first} most recent of ${n} visits.${keep ? "" : ` ${visitLine(visits[to]!)}`}`);
  };

  // after a pick: keep the panel's top in view and fade the new visit in (transform + opacity, none under reduced motion)
  useEffect(() => {
    if (!user.current || !panel.current) return;
    user.current = false;
    onPick?.(panel.current);
    if (reduce) return;
    const el = panel.current;
    const a = animate(el, { opacity: [0, 1], transform: ["translateY(6px)", "translateY(0px)"] }, { duration: 0.22, ease: [0.22, 1, 0.36, 1] });
    a.finished.then(() => { el.style.transform = ""; el.style.opacity = ""; }, () => {});
    return () => a.stop();
  }, [sel]); // eslint-disable-line react-hooks/exhaustive-deps

  // arrow keys, Home and End move over the slots shown (the Show older button reveals more)
  const onKey = (e: KeyboardEvent, i: number) => {
    let j = -1;
    if (e.key === "ArrowRight") j = Math.min(shown - 1, i + 1);
    else if (e.key === "ArrowLeft") j = Math.max(0, i - 1);
    else if (e.key === "Home") j = 0;
    else if (e.key === "End") j = shown - 1;
    if (j < 0) return;
    e.preventDefault();
    select(j, true);
  };

  const groups: { y: number; items: number[] }[] = [];
  visits.slice(0, shown).forEach((v, i) => {
    const g = groups[groups.length - 1];
    if (!g || g.y !== v.year) groups.push({ y: v.year, items: [i] });
    else g.items.push(i);
  });

  const v = visits[sel]!;
  const pv = visits[sel + 1] ?? null;
  const nv = sel > 0 ? visits[sel - 1]! : null;
  const before = visits.slice(sel + 1).find((x) => x.category !== "other") ?? null;
  const kick = v.category === "other" ? `City record · ${ago(v.date, ref)}`
    : v.i === 0 ? `Latest visit · ${ago(v.date, ref)}`
    : v.reinspection ? `Follow-up visit · ${v.gap} days after a fail`
    : `Visit ${n - v.i} of ${n} · ${ago(v.date, ref)}`;
  const after = afterFailLine(v);
  // the City's own wording when it says more than the sticker ("Failed, more time given to fix")
  const wording = v.code === "HE_Pass" || v.code === "HE_Fail" || !v.label ? null : v.label;
  const sum = visitSummary(v) + (v.corrected ? ` · ${v.corrected} corrected during the visit` : "");
  const tabId = (i: number) => `${uid}-t${i}`;
  const next = shown < n ? shownFor(visits, shown, shown) - shown : 0;

  return (
    <div className="rx-tl">
      <div className={cx("rx-tl__bar", desktop && !(edge.start && edge.end) && "has-nav")}>
        <div ref={list} className="rx-tl__list" role="tablist" aria-label={`City inspections of ${name}, newest first`}>
          {groups.map((g) => (
            <div key={g.y} className="rx-tl__g" role="none">
              <span className="rx-tl__y" aria-hidden="true">{g.y}</span>
              <div className="rx-tl__chips" role="none">
                {g.items.map((i) => {
                  const x = visits[i]!;
                  const on = i === sel;
                  return (
                    <button
                      key={x.inspectionId}
                      ref={(el) => { tabs.current[i] = el; }}
                      type="button"
                      role="tab"
                      id={tabId(i)}
                      aria-selected={on}
                      aria-controls={`${uid}-panel`}
                      tabIndex={on ? 0 : -1}
                      className="uk-slot rx-tl__slot"
                      onClick={() => select(i)}
                      onKeyDown={(e) => onKey(e, i)}
                    >
                      <span className={cx("uk-status", `uk-status--${resultTone(x.category)}`, "uk-status--sm", "uk-st")}>
                        <time className="uk-st__d" dateTime={x.date}>{formatShort(x.date)}<span className="sr-only">, {x.year}</span></time>
                        <span className="sr-only">: </span>
                        <Icon name={resultIcon(x.category)} size={14} />
                        <span className="uk-st__l">{RESULT_LABEL[x.category]}</span>
                        <span className="sr-only">{i === 0 ? ", latest visit" : ""}{x.reinspection ? ", follow-up visit" : ""}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
        {desktop && !(edge.start && edge.end) ? (
          <span className="rx-tl__nav">
            <IconButton icon="chevron-left" label="Scroll to newer visits" variant="outline" disabled={edge.start} onClick={() => page(-1)} />
            <IconButton icon="chevron-right" label="Scroll to older visits" variant="outline" disabled={edge.end} onClick={() => page(1)} />
          </span>
        ) : null}
      </div>

      {n > first ? (
        <div className="rx-more rx-tl__more">
          <p className="rx-more__count">
            {shown >= n ? `Showing all ${n} visits` : `Showing the ${shown} most recent of ${n} visits, back to ${formatDate(visits[shown - 1]!.date)}`}
          </p>
          <span className="rx-more__acts">
            {shown < n ? (
              <Button ref={moreBtn} variant="secondary" size="sm" icon="history" onClick={showOlder}>
                Show older visits ({next} more)
              </Button>
            ) : null}
            {shown > first ? <Button variant="tertiary" size="sm" onClick={showFewer}>Show fewer</Button> : null}
          </span>
        </div>
      ) : null}

      <div ref={panel} className="rx-tl__panel" role="tabpanel" id={`${uid}-panel`} aria-labelledby={tabId(sel)} tabIndex={0}>
        <div className="rx-v__head">
          <p className="rx-cap">{kick}</p>
          <h3 className="rx-v__date">{formatLong(v.date)}</h3>
          <div className="rx-v__line"><ResultMark category={v.category} date={v.date} /><span className="rx-v__sum">{sum}</span></div>
          {wording ? <p className="rx-v__city">City result: {wording}</p> : null}
          <p className="rx-v__what">{RESULT_LINE[v.category]}</p>
          {after ? <p className={cx("rx-v__after", v.passedAgain && "is-pass")}><Icon name={v.passedAgain ? "check" : "history"} size={16} />{after}</p> : null}
          {v.total ? (
            <ul className="rx-v__sev" aria-label="Violations at this visit by severity">
              {SEV.map((s) => (
                <li key={s} className={v.counts[s] ? undefined : "is-zero"}><SevGlyph s={s} /><span>{SEVERITY[s]}</span><b>{v.counts[s]}</b></li>
              ))}
            </ul>
          ) : null}
          <p className="rx-v__chg"><Icon name="history" size={16} />{changeLine(v, before)}</p>
        </div>
        <div className="rx-v__body"><Groups visit={v} level={4} lines /></div>
        {n > 1 ? (
          <div className="rx-v__nav">
            {pv ? <Button variant="secondary" size="sm" icon="chevron-left" srLabel={formatLong(pv.date)} onClick={() => select(sel + 1, true)}>Older visit</Button> : <span />}
            {nv ? <Button variant="secondary" size="sm" iconEnd="chevron-right" srLabel={formatLong(nv.date)} onClick={() => select(sel - 1, true)}>Newer visit</Button> : <span />}
          </div>
        ) : null}
      </div>
    </div>
  );
}
