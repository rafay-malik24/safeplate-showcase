/**
 * Boston-wide insights (design-lab/ui/insights.js): the City's numbers in the app's card language.
 * - A neighborhood filter (chips for the largest neighborhoods + an "All N" menu, N from /meta: popover on desktop, sheet on the
 *   phone) that scopes every number; it lives in the URL (?neighborhood=back-bay, replace) so Back leaves the page.
 * - KPI cards (inspections · share passed · licensed establishments · neighborhoods / change vs the year before).
 * - Results over time: share passed (line + 12-month reference) or inspections (area), crosshair tooltip, arrow-key
 *   reading, direct labels, and "Show the numbers" (a table). How inspections ended (status bar + stickers),
 *   most common violations (plain words + the City's wording + severity), most improved neighborhoods, the
 *   sortable neighborhood table (its Passed column is the bar chart), recovery after a fail (median days to pass
 *   again, share recovered, places that failed again, and short lists of each from /insights/recovery), reviews
 *   next to inspections, and About these numbers. Boston has no conditional result: inspections ended in a pass,
 *   a fail, or (a few) a closure or a record filed without a result.
 * Every number comes from the data release (useNeighborhoodInsights / useMeta); every chart has a text or table
 * equivalent; status is always icon + label; bars grow with transform only (static under reduced motion).
 */
import "./insights.css";
import { motion } from "motion/react";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import type { CityInsight, MonthlyResults, NeighborhoodInsight, RecoveryInsight, ResultCategory, ReviewsVsInspections, ViolationCount } from "@safeplate/shared";
import { EASE_OUT, PushedBack, Screen, useAnnounce, useIsDesktop, useReduceMotion } from "../../app";
import { useMeta, useNeighborhoodInsights, useRecovery, useReviewsVsInspections } from "../../data";
import {
  Chip, ChipGroup, ErrorState, Icon, PageSkeleton, ResultMark, RiskMeter, Sheet, Skeleton, SkeletonLines,
  formatDate, placeName, plural, RESULT_LABEL, type IconName,
} from "../../ui";

/* ------------------------------------------------------------------ numbers */

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const FULL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const ym = (s: string) => { const [y, m] = s.split("-").map(Number) as [number, number]; return { y, m }; };
const monLabel = (s: string, yearShift = 0) => { const { y, m } = ym(s); return `${MON[m - 1]} ${y + yearShift}`; };
const fmt = (n: number) => Math.round(n).toLocaleString("en-US");
const pct = (v: number) => `${Math.round(v)}%`;
const pts = (v: number) => `${v > 0.04 ? "+" : v < -0.04 ? "−" : ""}${Math.abs(v).toFixed(1)}`;
const ptsWords = (v: number) => (Math.abs(v) < 0.05 ? "no change" : `${v > 0 ? "up" : "down"} ${Math.abs(v).toFixed(1)} points`);
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-");
const share = (a: number, b: number) => (b ? (a / b) * 100 : 0);
/** neighborhoods with fewer inspections than this aren't ranked as "most improved" (a few visits swing the share) */
const MIN_RANKED = 100;
const SEV: Record<number, string> = { 3: "Critical", 2: "Major", 1: "Minor" };
type Ended = "pass" | "fail" | "other";
/** how an inspection ended: Boston's codes are pass, fail, closed and other (no conditional result) */
const RESULT: { kind: Ended; mark: ResultCategory; label?: string; line: string }[] = [
  { kind: "pass", mark: "pass", line: "The kitchen met the food code on the day of the inspection." },
  { kind: "fail", mark: "fail", line: "The inspector found violations to fix. The City re-inspects, and the result can change." },
  { kind: "other", mark: "closed", label: "Closed or other", line: "The City closed the kitchen or suspended its permit, or filed the visit without a pass or fail." },
];

interface Model {
  hood: string | null;
  where: string;
  inWhere: string;
  ins: number; pass: number; fail: number; places: number;
  /** closed, or filed without a pass or fail */
  other: number;
  /** share passed the year before, % */
  prev: number | null;
  share: number;
  change: number | null;
  months: MonthlyResults[];
  viol: ViolationCount[];
}
function cityModel(c: CityInsight): Model {
  const s = share(c.passed, c.inspections);
  const prev = c.passRatePrevYear != null ? c.passRatePrevYear * 100 : null;
  return { hood: null, where: "Boston", inWhere: "in Boston", ins: c.inspections, pass: c.passed, fail: c.failed, other: Math.max(0, c.inspections - c.passed - c.failed), places: c.establishments, prev, share: s, change: prev == null ? null : s - prev, months: c.months, viol: c.topViolations };
}
function hoodModel(n: NeighborhoodInsight, city: CityInsight): Model {
  const ins = n.inspections ?? 0;
  const pass = n.passed ?? 0;
  const fail = n.failed ?? Math.round(n.failRate * ins);
  const other = Math.max(0, ins - pass - fail);
  const s = share(pass, ins);
  const prev = n.passRatePrevYear != null ? n.passRatePrevYear * 100 : null;
  const name = n.neighborhood.name;
  return { hood: name, where: name, inWhere: `in ${name}`, ins, pass, fail, other, places: n.establishments, prev, share: s, change: prev == null ? null : s - prev, months: n.months ?? city.months, viol: n.topViolations ?? [] };
}
interface HoodRow { name: string; places: number; ins: number; share: number; prev: number | null; change: number; failPct: number; risk: number | null }
const toRow = (n: NeighborhoodInsight): HoodRow => {
  const ins = n.inspections ?? 0;
  const s = share(n.passed ?? 0, ins);
  const prev = n.passRatePrevYear != null ? n.passRatePrevYear * 100 : null;
  return { name: n.neighborhood.name, places: n.establishments, ins, share: s, prev, change: prev == null ? 0 : s - prev, failPct: n.failRate * 100, risk: n.averageRiskScore == null ? null : Math.round(n.averageRiskScore) };
};

interface Ctx {
  m: Model;
  city: Model;
  rows: HoodRow[];
  period: string;
  prevPeriod: string;
  endLabel: string;
  asOf: string | null;
  neighborhoods: number;
}

/* ------------------------------------------------------------------ screen */

export default function InsightsScreen() {
  const meta = useMeta();
  const ni = useNeighborhoodInsights();
  const loading = meta.isPending || ni.isPending;
  const city = ni.data?.city;
  return (
    <Screen title="Insights" skeleton={<InsightsSkeleton />} loading={loading}>
      {ni.isError || !ni.data || !city ? (
        <>
          <div className="in-head"><div className="in-head__t"><h1 className="in-title">Boston-wide insights</h1></div></div>
          <ErrorState className="in-error" onRetry={() => { void ni.refetch(); void meta.refetch(); }} retrying={ni.isFetching} />
        </>
      ) : (
        <Insights city={city} hoods={ni.data.items} asOf={meta.data?.asOf ?? null} neighborhoods={meta.data?.stats?.neighborhoods ?? ni.data.items.length} />
      )}
    </Screen>
  );
}

function InsightsSkeleton() {
  const desktop = useIsDesktop();
  const m = !desktop;
  return (
    <PageSkeleton kind="grid">
      <div className="in-sk">
        <Skeleton w={170} h={28} r={999} />
        <Skeleton w={m ? 260 : 340} h={m ? 30 : 34} />
        <Skeleton w={m ? "86%" : 440} h={14} r={6} />
        <div className="in-sk-row">
          {[m ? 96 : 190, 118, 98, 90, 100, 110].map((w, i) => <Skeleton key={i} w={w} h={40} r={999} style={{ flex: "none" }} />)}
        </div>
        <div className="in-sk-kpis">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} w={m ? 232 : "100%"} h={m ? 168 : 176} r={16} style={{ flex: "none" }} />)}</div>
        <div className="in-sk-grid"><Skeleton h={m ? 380 : 470} r={16} /><Skeleton h={470} r={16} /></div>
      </div>
    </PageSkeleton>
  );
}

function Insights({ city: cityData, hoods, asOf, neighborhoods }: { city: CityInsight; hoods: NeighborhoodInsight[]; asOf: string | null; neighborhoods: number }) {
  const announce = useAnnounce();
  const [params, setParams] = useSearchParams();
  const want = params.get("neighborhood");
  const sel = want ? hoods.find((h) => slug(h.neighborhood.name) === want) ?? null : null;
  const hood = sel?.neighborhood.name ?? null;
  const city = useMemo(() => cityModel(cityData), [cityData]);
  const m = useMemo(() => (sel ? hoodModel(sel, cityData) : city), [sel, cityData, city]);
  const rows = useMemo(() => hoods.map(toRow), [hoods]);
  const ctx: Ctx = {
    m, city, rows, asOf, neighborhoods,
    period: `${monLabel(cityData.periodStart)} – ${monLabel(cityData.periodEnd)}`,
    prevPeriod: `${monLabel(cityData.periodStart, -1)} – ${monLabel(cityData.periodEnd, -1)}`,
    endLabel: formatDate(cityData.periodEnd),
  };
  const setHood = (name: string | null) => {
    if (name === hood) return;
    const next = new URLSearchParams(params);
    if (name) next.set("neighborhood", slug(name));
    else next.delete("neighborhood");
    setParams(next, { replace: true });
    const h = name ? hoods.find((x) => x.neighborhood.name === name) : null;
    const mm = h ? hoodModel(h, cityData) : city;
    announce(`Showing ${name ?? "all of Boston"}: ${fmt(mm.ins)} inspections, ${pct(mm.share)} passed.`);
  };

  return (
    <>
      <PushedBack bar />
      <div className="in-head">
        <div className="in-head__t">
          {asOf ? <p className="in-eyebrow"><Icon name="calendar" size={16} />Data as of {formatDate(asOf)}</p> : null}
          <h1 className="in-title">Boston-wide insights</h1>
          <p className="in-sub">{hood ? `City inspection results in ${hood}` : "City inspection results across Boston"}, for the 12 months ending {ctx.endLabel}.</p>
        </div>
      </div>
      <HoodFilter hoods={hoods} hood={hood} total={neighborhoods} onPick={setHood} />
      <div className="in-body">
        <Kpis c={ctx} />
        <div className="in-grid">
          <TrendCard c={ctx} />
          <ShareCard c={ctx} />
          <ViolationsCard c={ctx} />
          <ImprovedCard c={ctx} />
          <CompareCard c={ctx} />
        </div>
        <RecoveryCard c={ctx} hoodId={sel?.neighborhood.id ?? null} />
        <ReviewsCard />
        <AboutNumbers c={ctx} />
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ neighborhood filter */

function HoodFilter({ hoods, hood, total, onPick }: { hoods: NeighborhoodInsight[]; hood: string | null; total: number; onPick: (n: string | null) => void }) {
  const desktop = useIsDesktop();
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ left: 0, top: 0 });
  const host = useRef<HTMLDivElement>(null);
  const pill = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const id = useId();
  const quick = useMemo(() => hoods.slice().sort((a, b) => b.establishments - a.establishments).slice(0, desktop ? 7 : 4).map((h) => h.neighborhood.name), [hoods, desktop]);
  const names = hood && !quick.includes(hood) ? [hood, ...quick] : quick;
  const close = (focusBack: boolean) => { setOpen(false); if (focusBack) pill.current?.focus({ preventScroll: true }); };
  const pick = (n: string | null) => { close(true); onPick(n); };

  // desktop popover: placed under the pill inside the filter row's host, kept within its width
  useLayoutEffect(() => {
    if (!open || !desktop) return;
    const a = pill.current?.getBoundingClientRect(), b = host.current?.getBoundingClientRect();
    if (!a || !b || !host.current || !pop.current) return;
    const w = pop.current.offsetWidth;
    setPos({ left: Math.max(0, Math.min(a.left - b.left, host.current.clientWidth - w)), top: a.bottom - b.top + 8 });
    const f = pop.current.querySelector<HTMLElement>("button");
    requestAnimationFrame(() => f?.focus({ preventScroll: true }));
  }, [open, desktop]);
  useEffect(() => {
    if (!open || !desktop) return;
    const down = (e: PointerEvent) => { const t = e.target as Node; if (!pop.current?.contains(t) && !pill.current?.contains(t)) setOpen(false); };
    document.addEventListener("pointerdown", down);
    return () => document.removeEventListener("pointerdown", down);
  }, [open, desktop]);

  const list = <HoodList hoods={hoods} hood={hood} onPick={pick} />;
  return (
    <div ref={host} className={desktop ? "in-filter" : "in-filter uk-sticky"}>
      <div className="uk-hscroll uk-chiprow" role="group" aria-label="Neighborhood">
        <button
          ref={pill}
          type="button"
          className="uk-pill"
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={desktop ? `${id}-pop` : undefined}
          onClick={() => setOpen((o) => !o)}
          onKeyDown={(e) => { if (e.key === "Escape" && open) { e.preventDefault(); e.stopPropagation(); close(true); } }}
        >
          <Icon name="pin" size={18} />
          <span>{desktop ? `All ${total} neighborhoods` : `All ${total}`}</span>
          {desktop ? null : <span className="sr-only"> neighborhoods</span>}
          <Icon name="chevron-down" size={16} className="uk-pill__chev" />
        </button>
        <span className="uk-chiprow__sep" aria-hidden="true" />
        <Chip pressed={!hood} onClick={() => onPick(null)}>All of Boston</Chip>
        {names.map((n) => <Chip key={n} pressed={hood === n} onClick={() => onPick(hood === n ? null : n)}>{n}</Chip>)}
      </div>
      {desktop ? (
        <div
          ref={pop}
          id={`${id}-pop`}
          className={open ? "in-pop is-open" : "in-pop"}
          role="dialog"
          aria-labelledby={`${id}-pop-t`}
          tabIndex={-1}
          style={{ left: pos.left, top: pos.top }}
          onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(true); } }}
          onBlur={(e) => { const t = e.relatedTarget as Node | null; if (open && t && !pop.current?.contains(t) && t !== pill.current) setOpen(false); }}
        >
          <h2 className="in-pop__title" id={`${id}-pop-t`}>Neighborhood</h2>
          <div className="in-pop__body">{open ? list : null}</div>
        </div>
      ) : (
        <Sheet open={open} onClose={() => setOpen(false)} title="Neighborhood">{list}</Sheet>
      )}
    </div>
  );
}

function HoodList({ hoods, hood, onPick }: { hoods: NeighborhoodInsight[]; hood: string | null; onPick: (n: string | null) => void }) {
  const city = useMemo(() => {
    const ins = hoods.reduce((s, h) => s + (h.inspections ?? 0), 0);
    const pass = hoods.reduce((s, h) => s + (h.passed ?? 0), 0);
    return { places: hoods.reduce((s, h) => s + h.establishments, 0), share: share(pass, ins) };
  }, [hoods]);
  const opts = [{ name: null as string | null, places: city.places, share: city.share }, ...hoods
    .map((h) => ({ name: h.neighborhood.name as string | null, places: h.establishments, share: share(h.passed ?? 0, h.inspections ?? 0) }))
    .sort((a, b) => (a.name ?? "").localeCompare(b.name ?? ""))];
  return (
    <ul className="in-hoodlist" role="list">
      {opts.map((x) => {
        const on = hood === x.name;
        return (
          <li key={x.name ?? "all"}>
            <button type="button" className="in-hoodopt" aria-pressed={on} onClick={() => onPick(x.name)}>
              <Icon name={x.name ? "pin" : "map"} size={20} />
              <span><b>{x.name ?? "All of Boston"}</b><small>{fmt(x.places)} places · {pct(x.share)} passed</small></span>
              {on ? <Icon name="check" size={20} /> : null}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/* ------------------------------------------------------------------ small pieces */

function Sparkline({ values }: { values: number[] }) {
  const W = 200, H = 34, n = values.length, max = Math.max(...values, 1);
  const x = (i: number) => (n > 1 ? (i / (n - 1)) * W : 0), y = (v: number) => H - (v / max) * (H - 4) - 2;
  const d = values.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(" ");
  return (
    <svg className="in-spark" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <path className="in-spark__area" d={`${d} L${W} ${H} L0 ${H} Z`} />
      <path d={d} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** grows from the left once it scrolls into view (transform only); static under reduced motion */
function useGrow() {
  const reduce = useReduceMotion();
  return reduce
    ? { initial: false as const }
    : { initial: { scaleX: 0 }, whileInView: { scaleX: 1 }, viewport: { once: true, amount: 0.4 }, transition: { duration: 0.6, ease: EASE_OUT } };
}

/** Pass · Fail · Closed or other segmented bar (the identity is also in the text beside it) */
function SegBar({ m, lg }: { m: Model; lg?: boolean }) {
  const grow = useGrow();
  const n: Record<Ended, number> = { pass: m.pass, fail: m.fail, other: m.other };
  return (
    <motion.div className={lg ? "in-segbar in-segbar--lg" : "in-segbar"} aria-hidden="true" {...grow}>
      {RESULT.filter((r) => n[r.kind] > 0).map((r) => <span key={r.kind} className={`in-c-${r.kind}`} style={{ flexGrow: n[r.kind] }} title={`${r.label ?? RESULT_LABEL[r.mark]}: ${fmt(n[r.kind])}`} />)}
    </motion.div>
  );
}

function Bar({ v, max, tick }: { v: number; max: number; tick?: number }) {
  const grow = useGrow();
  const w = Math.max(0, Math.min(100, (v / (max || 1)) * 100));
  return (
    <span className="in-bar" aria-hidden="true">
      <motion.i style={{ width: `${w}%` }} {...grow} />
      {tick != null ? <u style={{ left: `${tick}%` }} /> : null}
    </span>
  );
}

function SevTag({ sev }: { sev: number }) {
  return (
    <span className="in-sev">
      <span className="in-pips" aria-hidden="true">{[1, 2, 3].map((i) => <i key={i} className={i <= sev ? undefined : "is-off"} />)}</span>
      {SEV[sev]}
    </span>
  );
}

function Toggle({ open, onToggle, controls, children }: { open: boolean; onToggle: () => void; controls?: string; children: ReactNode }) {
  return (
    <button type="button" className="in-toggle" aria-expanded={open} aria-controls={controls} onClick={onToggle}>
      <span>{children}</span>
      <Icon name="chevron-down" size={18} />
    </button>
  );
}

/* ------------------------------------------------------------------ KPI cards */

function Kpi({ icon, k, v, sub, viz, sr }: { icon: IconName; k: string; v: ReactNode; sub: string; viz?: ReactNode; sr?: string }) {
  return (
    <li>
      <article className="in-kpi">
        <div className="in-kpi__top">
          <span className="in-kpi__ic" aria-hidden="true"><Icon name={icon} size={20} /></span>
          <h2 className="in-kpi__k">{k}</h2>
        </div>
        {sr ? <p className="in-kpi__v"><span aria-hidden="true">{v}</span><span className="sr-only">{sr}</span></p> : <p className="in-kpi__v">{v}</p>}
        <p className="in-kpi__s">{sub}</p>
        {viz ? <div className="in-kpi__viz">{viz}</div> : null}
      </article>
    </li>
  );
}

function Kpis({ c }: { c: Ctx }) {
  const desktop = useIsDesktop();
  const { m } = c;
  return (
    <ul className={desktop ? "in-kpis" : "in-kpis uk-hscroll"} role="list" tabIndex={desktop ? undefined : 0} aria-label={`Key numbers, ${m.where}`}>
      <Kpi icon="calendar" k="Inspections" v={fmt(m.ins)} sub={`${c.period}, visits and re-checks`} viz={<Sparkline values={m.months.map((x) => x.inspections)} />} />
      <Kpi
        icon="pass" k="Passed" v={pct(m.share)} sub={`${fmt(m.pass)} of ${fmt(m.ins)} inspections`} viz={<SegBar m={m} />}
        sr={`${pct(m.share)}. Failed ${pct(share(m.fail, m.ins))}${m.other ? `, closed or other ${pct(share(m.other, m.ins))}` : ""}.`}
      />
      <Kpi icon="store" k="Food establishments" v={fmt(m.places)} sub={`Active and licensed, as of ${c.asOf ? formatDate(c.asOf) : c.endLabel}`} />
      {m.hood && m.change != null && m.prev != null ? (
        <Kpi icon="history" k="Passed, vs the year before" v={<>{pts(m.change)}<small>pts</small></>} sub={`From ${pct(m.prev)} in ${c.prevPeriod}`} sr={ptsWords(m.change)} />
      ) : (
        <Kpi icon="map" k="Neighborhoods" v={String(c.neighborhoods)} sub="From East Boston to West Roxbury" />
      )}
    </ul>
  );
}

/* ------------------------------------------------------------------ results over time */

interface ChartPoint { x: string; year: string; full: string; v: number; lines: string[] }
interface ChartSpec { points: ChartPoint[]; fmt: (v: number) => string; unit: string; tickFmt: (t: number) => string; lo: number; hi: number; ticks: number[]; area: boolean; ref: number | null; label: string }

function niceStep(span: number) {
  const raw = span / 4, mag = Math.pow(10, Math.floor(Math.log10(raw || 1)));
  return [1, 2, 2.5, 5, 10].map((x) => x * mag).find((x) => span / x <= 4.5) ?? 10 * mag;
}

function buildSpec(m: Model, mode: "share" | "count", period: string): { spec: ChartSpec; say: ReactNode; legend: ReactNode } {
  const months = m.months;
  const pt = (x: MonthlyResults, i: number) => { const { y, m: mo } = ym(x.month); return { x: MON[mo - 1]!, year: i === 0 || mo === 1 ? String(y) : "", full: `${FULL[mo - 1]} ${y}` }; };
  const fullOf = (i: number) => pt(months[i]!, i).full;
  const monthOf = (i: number) => FULL[ym(months[i]!.month).m - 1]!;
  if (mode === "share") {
    const vals = months.map((x) => share(x.passed, x.inspections));
    const loV = Math.min(...vals), hiV = Math.max(...vals);
    const lo = Math.max(0, Math.floor((loV - 4) / 5) * 5);
    let hi = Math.min(100, Math.ceil((hiV + 4) / 5) * 5);
    if (hi - lo < 15) hi = Math.min(100, lo + 15);
    const step = niceStep(hi - lo), ticks: number[] = [];
    for (let t = lo; t <= hi + 0.001; t += step) ticks.push(t);
    const iLo = vals.indexOf(loV), iHi = vals.indexOf(hiV);
    const summer = [6, 7, 8].includes(ym(months[iLo]!.month).m);
    return {
      spec: {
        points: months.map((x, i) => ({ ...pt(x, i), v: vals[i]!, lines: [`${fmt(x.passed)} of ${fmt(x.inspections)} inspections passed`] })),
        fmt: pct, unit: "passed", tickFmt: (t) => `${t}%`, lo, hi, ticks, area: false, ref: m.share,
        label: `Line chart, share of inspections that passed each month ${m.inWhere}, ${period}. Between ${pct(loV)} in ${fullOf(iLo)} and ${pct(hiV)} in ${fullOf(iHi)}; ${pct(m.share)} over the 12 months.`,
      },
      say: <>Each month, between <b>{pct(loV)}</b> and <b>{pct(hiV)}</b> of inspections passed. The share was lowest in {monthOf(iLo)}{summer ? ", in the busy summer months." : "."}</>,
      legend: <><li><i className="in-key" aria-hidden="true" />Share passed, each month</li><li><i className="in-key in-key--ref" aria-hidden="true" />12 months overall: {pct(m.share)}</li></>,
    };
  }
  const vals = months.map((x) => x.inspections);
  const maxV = Math.max(...vals, 1), step = niceStep(maxV * 1.08), ticks: number[] = [];
  for (let t = 0; t <= maxV * 1.08 + step * 0.01; t += step) ticks.push(t);
  if (ticks[ticks.length - 1]! < maxV) ticks.push(ticks[ticks.length - 1]! + step);
  const iHi = vals.indexOf(maxV), iLo = vals.indexOf(Math.min(...vals));
  return {
    spec: {
      points: months.map((x, i) => ({ ...pt(x, i), v: x.inspections, lines: [`${fmt(x.passed)} passed · ${fmt(x.failed)} failed${x.inspections - x.passed - x.failed > 0 ? ` · ${fmt(x.inspections - x.passed - x.failed)} closed or other` : ""}`] })),
      fmt, unit: "inspections", tickFmt: fmt, lo: 0, hi: ticks[ticks.length - 1]!, ticks, area: true, ref: null,
      label: `Area chart, inspections each month ${m.inWhere}, ${period}. Most in ${fullOf(iHi)} (${fmt(maxV)}), fewest in ${fullOf(iLo)} (${fmt(vals[iLo]!)}); ${fmt(m.ins)} in all.`,
    },
    say: <>Inspections peaked in {monthOf(iHi)} (<b>{fmt(maxV)}</b>) and were fewest in {monthOf(iLo)} (<b>{fmt(vals[iLo]!)}</b>). {fmt(m.ins)} in all.</>,
    legend: <li><i className="in-key in-key--area" aria-hidden="true" />Inspections, each month</li>,
  };
}

function LineChart({ spec }: { spec: ChartSpec }) {
  const desktop = useIsDesktop();
  const announce = useAnnounce();
  const el = useRef<HTMLDivElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(0);
  const [idx, setIdx] = useState(-1);
  useLayoutEffect(() => {
    const e = el.current;
    if (!e) return;
    setW(e.clientWidth);
    const ro = new ResizeObserver(() => setW(e.clientWidth));
    ro.observe(e);
    return () => ro.disconnect();
  }, []);
  useEffect(() => setIdx(-1), [spec]);
  const H = desktop ? 260 : 220;
  const M = { l: 40, r: 40, t: 22, b: 44 };
  const n = spec.points.length;
  const pw = Math.max(1, W - M.l - M.r), ph = H - M.t - M.b;
  const x = (i: number) => M.l + (n > 1 ? i / (n - 1) : 0) * pw;
  const y = (v: number) => M.t + (1 - (v - spec.lo) / (spec.hi - spec.lo || 1)) * ph;
  const vals = spec.points.map((p) => p.v);
  const d = spec.points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(p.v).toFixed(1)}`).join(" ");
  const iHi = vals.indexOf(Math.max(...vals)), iLo = vals.lastIndexOf(Math.min(...vals));
  const marks: { i: number; where: "above" | "below" | "end" }[] = [
    ...(iHi !== n - 1 ? [{ i: iHi, where: "above" as const }] : []),
    ...(iLo !== n - 1 && iLo !== iHi ? [{ i: iLo, where: "below" as const }] : []),
    { i: n - 1, where: "end" as const },
  ];
  const clamp = (i: number) => Math.max(0, Math.min(n - 1, i));
  const show = (i: number, speak: boolean) => {
    const j = clamp(i);
    setIdx(j);
    const p = spec.points[j]!;
    if (speak) announce(`${p.full}: ${spec.fmt(p.v)} ${spec.unit}. ${p.lines.join(". ")}.`);
  };
  // tooltip above the point (below when there's no room), kept inside the plot
  useLayoutEffect(() => {
    const t = tip.current;
    if (!t || idx < 0 || !W) return;
    const cx = x(idx), cy = y(vals[idx]!);
    const tw = t.offsetWidth, th = t.offsetHeight;
    const left = Math.max(0, Math.min(W - tw, cx - tw / 2));
    const top = cy - th - 16 >= -8 ? cy - th - 16 : cy + 16;
    t.style.transform = `translate(${Math.round(left)}px,${Math.round(top)}px)`;
  });
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") { setIdx(-1); return; }
    const j = e.key === "ArrowRight" ? idx + 1 : e.key === "ArrowLeft" ? idx - 1 : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : null;
    if (j == null) return;
    e.preventDefault();
    show(j < 0 ? 0 : j, true);
  };
  const p = idx >= 0 ? spec.points[idx] : null;
  return (
    <div
      ref={el}
      className={idx >= 0 ? "in-plot is-hover" : "in-plot"}
      tabIndex={0}
      role="group"
      aria-roledescription="chart"
      aria-label={`${spec.label} Use the left and right arrow keys to read each month.`}
      onPointerMove={(e) => { if (!W || !el.current) return; const r = el.current.getBoundingClientRect(); setIdx(clamp(Math.round(((e.clientX - r.left - M.l) / pw) * (n - 1)))); }}
      onPointerLeave={() => { if (document.activeElement !== el.current) setIdx(-1); }}
      onFocus={(e) => { if (e.currentTarget.matches(":focus-visible")) show(idx >= 0 ? idx : n - 1, true); }}
      onBlur={() => setIdx(-1)}
      onKeyDown={onKey}
    >
      {W ? (
        <svg aria-hidden="true" focusable="false" viewBox={`0 0 ${W} ${H}`} height={H}>
          {spec.ticks.map((t, i) => {
            const yy = Math.round(y(t)) + 0.5;
            return (
              <g key={t}>
                <line className={i === 0 && spec.area ? "in-base" : "in-gl"} x1={M.l} x2={W - M.r + 8} y1={yy} y2={yy} />
                <text className="in-tick" x={M.l - 8} y={yy + 4} textAnchor="end">{spec.tickFmt(t)}</text>
              </g>
            );
          })}
          {spec.points.map((pnt, i) => {
            if (!desktop && i % 2) return null;
            const anchor = i === 0 ? "start" : i === n - 1 ? "end" : "middle";
            const xx = i === 0 ? x(i) - 6 : x(i);
            return (
              <g key={pnt.full}>
                <text className="in-tick" x={xx} y={H - 22} textAnchor={anchor}>{pnt.x}</text>
                {pnt.year ? <text className="in-tick" x={xx} y={H - 6} textAnchor={anchor}>{pnt.year}</text> : null}
              </g>
            );
          })}
          {spec.area ? <path className="in-area" d={`${d} L${x(n - 1).toFixed(1)} ${y(spec.lo)} L${x(0)} ${y(spec.lo)} Z`} /> : null}
          {spec.ref != null ? (() => { const ry = Math.round(y(spec.ref)) + 0.5; return <line className="in-ref" x1={M.l} x2={W - M.r + 8} y1={ry} y2={ry} />; })() : null}
          <path className="in-line" d={d} />
          {marks.map(({ i, where }) => (
            <g key={where}>
              <circle className="in-dot" cx={x(i)} cy={y(vals[i]!)} r={4} />
              <text className="in-dlab" x={where === "end" ? x(i) + 9 : x(i)} y={where === "end" ? y(vals[i]!) + 4 : where === "above" ? y(vals[i]!) - 10 : y(vals[i]!) + 19} textAnchor={where === "end" ? "start" : "middle"}>
                {spec.fmt(vals[i]!)}
              </text>
            </g>
          ))}
          <g className="in-hover">
            {idx >= 0 ? (
              <>
                <line className="in-cross" x1={x(idx)} x2={x(idx)} y1={M.t - 6} y2={H - M.b} />
                <circle className="in-dot" cx={x(idx)} cy={y(vals[idx]!)} r={5} />
              </>
            ) : null}
          </g>
        </svg>
      ) : (
        <div style={{ height: H }} />
      )}
      <div ref={tip} className="in-tip" aria-hidden="true" hidden={!p}>
        {p ? (
          <>
            <strong>{spec.fmt(p.v)} {spec.unit}</strong>
            <span className="in-tip__m">{p.full}</span>
            {p.lines.map((l) => <span key={l}>{l}</span>)}
          </>
        ) : null}
      </div>
    </div>
  );
}

function TrendCard({ c }: { c: Ctx }) {
  const desktop = useIsDesktop();
  const { m } = c;
  const [mode, setMode] = useState<"share" | "count">("share");
  const [table, setTable] = useState(false);
  const tid = useId();
  const built = useMemo(() => buildSpec(m, mode, c.period), [m, mode, c.period]);
  const cols = desktop ? ["Month", "Inspections", "Passed", "Failed", "Closed or other", "Share passed"] : ["Month", "Inspections", "Passed", "Share"];
  return (
    <section className="in-card in-s8 in-stretch">
      <div className="in-card__head">
        <div className="in-card__t">
          <h2 className="in-card__title">Results over time</h2>
          <p className="in-card__sub">Each month, {c.period}</p>
        </div>
        <div className="in-seg" role="group" aria-label="Show">
          <button type="button" aria-pressed={mode === "share"} onClick={() => setMode("share")}>Share passed</button>
          <button type="button" aria-pressed={mode === "count"} onClick={() => setMode("count")}>Inspections</button>
        </div>
      </div>
      <p className="in-say">{built.say}</p>
      <LineChart spec={built.spec} />
      <ul className="in-legend" role="list">{built.legend}</ul>
      <div className="in-more">
        <Toggle open={table} onToggle={() => setTable((t) => !t)} controls={tid}>{table ? "Hide the numbers" : "Show the numbers"}</Toggle>
      </div>
      <div className="in-tablewrap" id={tid} hidden={!table}>
        <table className="in-table">
          <caption className="sr-only">Inspections and results each month {m.inWhere}, {c.period}</caption>
          <thead><tr>{cols.map((h, i) => <th key={h} scope="col" className={i ? "n" : undefined}>{h}</th>)}</tr></thead>
          <tbody>
            {m.months.map((x) => {
              const other = Math.max(0, x.inspections - x.passed - x.failed);
              const cells = desktop ? [fmt(x.inspections), fmt(x.passed), fmt(x.failed), fmt(other), pct(share(x.passed, x.inspections))] : [fmt(x.inspections), fmt(x.passed), pct(share(x.passed, x.inspections))];
              return <tr key={x.month}><th scope="row">{monLabel(x.month)}</th>{cells.map((v, i) => <td key={i} className="n">{v}</td>)}</tr>;
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ how inspections ended */

function ShareCard({ c }: { c: Ctx }) {
  const { m } = c;
  const n: Record<Ended, number> = { pass: m.pass, fail: m.fail, other: m.other };
  return (
    <section className="in-card in-s4 in-stretch">
      <div className="in-card__t">
        <h2 className="in-card__title">How inspections ended</h2>
        <p className="in-card__sub">{fmt(m.ins)} inspections {m.inWhere}, {c.period}</p>
      </div>
      <div className="in-share">
        <SegBar m={m} lg />
        <ul className="in-share__list" role="list">
          {RESULT.filter((r) => r.kind !== "other" || n.other > 0).map((r) => (
            <li key={r.kind} className="in-share__row">
              <ResultMark category={r.mark} label={r.label} size="sm" />
              <span className="in-share__v"><b>{pct(share(n[r.kind], m.ins))}</b><span>{fmt(n[r.kind])}</span></span>
              <p>{r.line}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ most common violations */

function ViolationsCard({ c }: { c: Ctx }) {
  const { m } = c;
  const announce = useAnnounce();
  const [sev, setSev] = useState<"0" | "1" | "2" | "3">("0");
  const [all, setAll] = useState(false);
  const LIMIT = 5;
  const list = m.viol.filter((v) => sev === "0" || v.severity === Number(sev)).sort((a, b) => b.citations - a.citations);
  const shown = all ? list : list.slice(0, LIMIT);
  const max = Math.max(1, ...list.map((v) => v.citations));
  return (
    <section className="in-card in-s7 in-stretch">
      <div className="in-card__t">
        <h2 className="in-card__title">Most common violations</h2>
        <p className="in-card__sub">Citations {m.inWhere}, {c.period}. One inspection can cite several.</p>
      </div>
      <div className="in-chips">
        <ChipGroup
          label="Severity"
          value={sev}
          options={[{ id: "0", label: "All" }, { id: "3", label: "Critical" }, { id: "2", label: "Major" }, { id: "1", label: "Minor" }]}
          onChange={(v) => {
            const next = v ?? "0";
            setSev(next);
            const count = m.viol.filter((x) => next === "0" || x.severity === Number(next)).length;
            announce(`${plural(all ? count : Math.min(LIMIT, count), "violation type")} shown`);
          }}
        />
      </div>
      <ol className="in-vlist" role="list">
        {shown.map((v) => (
          <li key={v.code} className="in-v">
            <div className="in-v__t"><b>{v.plain ?? v.description}</b><small>City wording: {v.description}</small></div>
            <SevTag sev={v.severity} />
            <div className="in-v__bar"><Bar v={v.citations} max={max} /><b>{fmt(v.citations)}<span className="sr-only"> citations</span></b></div>
          </li>
        ))}
      </ol>
      {list.length > LIMIT ? (
        <div className="in-more">
          <Toggle open={all} onToggle={() => { setAll((a) => !a); if (!all) announce(`${list.length - LIMIT} more violation types shown`); }}>
            {all ? "Show fewer" : `Show all ${list.length} types`}
          </Toggle>
        </div>
      ) : null}
      <p className="in-note">Severity is the City's: critical issues can make someone sick directly (like food held at the wrong temperature); major and minor ones raise the risk or are about upkeep.</p>
    </section>
  );
}

/* ------------------------------------------------------------------ most improved */

function ImprovedCard({ c }: { c: Ctx }) {
  const { m, rows, city } = c;
  const ranked = rows.filter((x) => x.ins >= MIN_RANKED && x.prev != null && x.change > 0.04).sort((a, b) => b.change - a.change).slice(0, 5);
  const sel = m.hood ? rows.find((x) => x.name === m.hood) ?? null : null;
  return (
    <section className="in-card in-s5 in-stretch">
      <div className="in-card__t">
        <h2 className="in-card__title">Most improved</h2>
        <p className="in-card__sub">Biggest rise in the share of inspections that passed, compared with {c.prevPeriod}</p>
      </div>
      <ol className="in-imp" role="list">
        {ranked.map((x, i) => (
          <li key={x.name} className={sel?.name === x.name ? "is-sel" : undefined}>
            <span className="in-imp__n" aria-hidden="true">{i + 1}</span>
            <span className="in-imp__t"><b>{x.name}</b><small>From {pct(x.prev!)} to {pct(x.share)} passed · {fmt(x.ins)} inspections</small></span>
            <span className="in-delta"><span aria-hidden="true">{pts(x.change)} pts</span><span className="sr-only">{ptsWords(x.change)}</span></span>
          </li>
        ))}
      </ol>
      {sel && !ranked.includes(sel) ? (
        <p className="in-hoodline">
          <Icon name="pin" size={18} />
          <span><b>{sel.name}</b>: {pct(sel.share)} passed{sel.prev != null ? `, ${ptsWords(sel.change)} from the year before` : ""}{sel.ins < MIN_RANKED ? " (too few inspections to rank)" : ""}.</span>
        </p>
      ) : null}
      {city.prev != null && city.change != null ? (
        <p className="in-hoodline">
          <Icon name="map" size={18} />
          <span><b>All of Boston</b>: from {pct(city.prev)} to {pct(city.share)} passed, {ptsWords(city.change)}.</span>
        </p>
      ) : null}
      <p className="in-note">Neighborhoods with fewer than {MIN_RANKED} inspections aren't ranked: a few visits can swing their share.</p>
    </section>
  );
}

/* ------------------------------------------------------------------ neighborhoods compared */

type SortKey = "name" | "places" | "ins" | "share" | "failPct" | "change" | "risk";

function CompareCard({ c }: { c: Ctx }) {
  const desktop = useIsDesktop();
  const announce = useAnnounce();
  const { m, rows, city } = c;
  const [sort, setSort] = useState<{ key: SortKey; dir: "asc" | "desc" }>({ key: "share", dir: "desc" });
  const [all, setAll] = useState(false);
  const cols = ([
    { key: "name", label: "Neighborhood", num: false },
    { key: "places", label: "Places", num: true, desk: true },
    { key: "ins", label: "Inspections", num: true, desk: true },
    { key: "share", label: "Passed", num: false },
    { key: "failPct", label: "Failed", num: true, desk: true },
    { key: "change", label: desktop ? "Change, pts" : "Change", num: true },
    { key: "risk", label: "Avg. risk", num: true, desk: true },
  ] as { key: SortKey; label: string; num: boolean; desk?: boolean }[]).filter((x) => desktop || !x.desk);
  const sorted = rows.slice().sort((a, b) => {
    const va = a[sort.key], vb = b[sort.key];
    const d = typeof va === "string" && typeof vb === "string" ? va.localeCompare(vb) : (Number(va ?? -1) - Number(vb ?? -1));
    return (sort.dir === "asc" ? d : -d) || a.name.localeCompare(b.name);
  });
  let list = all ? sorted : sorted.slice(0, desktop ? 10 : 8);
  if (m.hood && !list.some((x) => x.name === m.hood)) list = list.concat(sorted.filter((x) => x.name === m.hood));
  const tick = city.share;
  const onSort = (k: SortKey, label: string) => {
    const next = { key: k, dir: (sort.key === k ? (sort.dir === "desc" ? "asc" : "desc") : k === "name" || k === "risk" ? "asc" : "desc") as "asc" | "desc" };
    setSort(next);
    announce(`Sorted by ${label.toLowerCase()}, ${next.key === "name" ? (next.dir === "asc" ? "A to Z" : "Z to A") : next.dir === "desc" ? "highest first" : "lowest first"}`);
  };
  return (
    <section className="in-card in-s12 in-cmp">
      <div className="in-card__head">
        <div className="in-card__t">
          <h2 className="in-card__title">Neighborhoods compared</h2>
          <p className="in-card__sub">All {rows.length} neighborhoods, {c.period}{m.hood ? ` · ${m.hood} highlighted` : ""}. Tap a column to sort.</p>
        </div>
      </div>
      <div className="in-tablewrap">
        <table className="in-table">
          <caption className="sr-only">
            Neighborhoods compared, {c.period}. Passed = share of inspections that passed; Boston-wide is {pct(tick)}. Change is in percentage points, compared with {c.prevPeriod}. Avg. risk is SafePlate's estimate, 0 to 100, lower is better. Column headers sort the table.
          </caption>
          <thead>
            <tr>
              {cols.map((col) => (
                <th key={col.key} scope="col" className={col.num ? "n" : undefined} aria-sort={sort.key === col.key ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}>
                  <button type="button" className="in-sort" onClick={() => onSort(col.key, col.label)}>
                    <span>{col.label}</span>
                    <Icon name="chevron-down" size={14} />
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {list.map((x) => (
              <motion.tr key={x.name} layout="position" transition={{ duration: 0.3, ease: EASE_OUT }} className={m.hood === x.name ? "is-sel" : undefined}>
                <th scope="row">
                  {x.name}
                  {desktop ? null : <small>{fmt(x.ins)} inspections</small>}
                  {m.hood === x.name ? <span className="sr-only"> (selected)</span> : null}
                </th>
                {cols.slice(1).map((col) => {
                  if (col.key === "share") return <td key={col.key} className="in-passcell"><span className="in-pbar"><Bar v={x.share} max={100} tick={tick} /><b>{pct(x.share)}</b></span></td>;
                  if (col.key === "change") return <td key={col.key} className="n in-chg"><span aria-hidden="true">{x.prev == null ? "–" : pts(x.change)}</span><span className="sr-only">{x.prev == null ? "no data" : ptsWords(x.change)}</span></td>;
                  if (col.key === "failPct") return <td key={col.key} className="n">{pct(x.failPct)}</td>;
                  if (col.key === "risk") return <td key={col.key} className="n">{x.risk ?? "–"}</td>;
                  return <td key={col.key} className="n">{fmt(x[col.key] as number)}</td>;
                })}
              </motion.tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="in-cmp__foot">
        <span className="in-tick-key"><i aria-hidden="true" />Boston-wide: {pct(tick)} passed</span>
        {rows.length > (desktop ? 10 : 8) ? (
          <Toggle open={all} onToggle={() => { setAll((a) => !a); if (!all) announce(`${rows.length - list.length} more neighborhoods shown`); }}>
            {all ? "Show fewer" : `Show all ${rows.length} neighborhoods`}
          </Toggle>
        ) : null}
      </div>
      <p className="in-note">Differences partly reflect the mix of places in each neighborhood and when they were inspected.{desktop ? " Avg. risk is SafePlate's estimate, 0–100, lower is better." : ""}</p>
    </section>
  );
}

/* ------------------------------------------------------------------ recovery after a fail */

/**
 * Recovery (/insights/recovery): for failed inspections in the 12 months, the median days until the place passed
 * again, the share that has passed again so far, and how many places failed again at their next inspection; then
 * a few places of each kind ("improved" and "repeat"), each linking to the place. Scoped by the neighborhood filter.
 */
function RecoveryCard({ c, hoodId }: { c: Ctx; hoodId: number | null }) {
  const desktop = useIsDesktop();
  const scope = hoodId ? { neighborhood: hoodId } : {};
  const improved = useRecovery({ kind: "improved", limit: 5, ...scope });
  const repeat = useRecovery({ kind: "repeat", limit: 5, ...scope });
  const sum = improved.data?.summary ?? repeat.data?.summary ?? null;
  const where = c.m.hood ? `in ${c.m.hood}` : "across Boston";
  const head = (
    <div className="in-card__t">
      <h2 className="in-card__title">Back to a pass after a fail</h2>
      <p className="in-card__sub">Failed inspections {where}, {c.period}, and what happened next</p>
    </div>
  );
  if (improved.isError && repeat.isError) {
    return (
      <section className="in-card uk-row in-rec">
        {head}
        <ErrorState compact level={3} title="Recovery numbers didn't load" onRetry={() => { void improved.refetch(); void repeat.refetch(); }} retrying={improved.isFetching || repeat.isFetching} />
      </section>
    );
  }
  const stat = (icon: IconName, k: string, v: string, sub: string) => (
    <li className="in-rec__stat">
      <span className="in-kpi__ic" aria-hidden="true"><Icon name={icon} size={20} /></span>
      <span className="in-rec__k">{k}</span>
      <b className="in-rec__v">{v}</b>
      <span className="in-rec__s">{sub}</span>
    </li>
  );
  const list = (q: typeof improved, title: string, line: (r: RecoveryInsight) => string, empty: string) => (
    <div className="in-rec__col">
      <h3 className="in-rec__h">{title}</h3>
      {q.isPending ? <SkeletonLines n={4} /> : q.isError ? (
        <ErrorState compact level={4} title="This list didn't load" onRetry={() => void q.refetch()} retrying={q.isFetching} />
      ) : q.data?.items.length ? (
        <ul className="in-rec__list" role="list">
          {q.data.items.map((r) => (
            <li key={r.licenseNo + r.failDate} className="in-rec__item">
              <Link className="in-rec__a" to={`/r/${encodeURIComponent(r.licenseNo)}`}>{r.establishment ? placeName(r.establishment) : r.businessName}</Link>
              <span className="in-rec__line">{[r.establishment?.neighborhood, line(r)].filter(Boolean).join(" · ")}</span>
              <ResultMark latest={r.establishment?.latestResult ?? null} size="sm" />
            </li>
          ))}
        </ul>
      ) : <p className="in-rec__empty">{empty}</p>}
    </div>
  );
  return (
    <section className="in-card uk-row in-rec" aria-busy={(improved.isPending && repeat.isPending) || undefined}>
      {head}
      {sum ? (
        <ul className={desktop ? "in-rec__stats" : "in-rec__stats is-stack"} role="list" aria-label={`Recovery numbers, ${c.m.where}`}>
          {stat("history", "Median time to pass again", sum.medianDaysToRecover == null ? "–" : plural(sum.medianDaysToRecover, "day"), "From a failed inspection to the next pass")}
          {stat("pass", "Passed again so far", sum.recoveredShare == null ? "–" : pct(sum.recoveredShare * 100), `Of ${plural(sum.failedInspections, "failed inspection")}`)}
          {stat("fail", "Failed again", plural(sum.repeatPlaces, "place"), "Their next inspection after a fail was another fail")}
        </ul>
      ) : (improved.isPending || repeat.isPending) ? <div className="in-rec__stats" aria-hidden="true"><Skeleton h={96} r={12} /></div> : null}
      <div className="in-rec__cols">
        {list(improved, "Passed again", (r) => (r.daysToRecover != null ? `failed ${formatDate(r.failDate)}, passed ${plural(r.daysToRecover, "day")} later` : `failed ${formatDate(r.failDate)}`), `No place ${where} has gone from a fail to a pass yet.`)}
        {list(repeat, "Failed again at the next inspection", (r) => `failed ${formatDate(r.failDate)} and again at the next visit`, `No place ${where} failed twice in a row in these 12 months.`)}
      </div>
      <p className="in-note">
        Each failed inspection in these 12 months counts once; a re-inspection can come weeks later.{" "}
        <Link className="in-rec__all" to={`/search?preset=improved&sort=recent${c.m.hood ? `&hood=${slug(c.m.hood)}` : ""}`}>See every place that passed again</Link>
      </p>
    </section>
  );
}

/* ------------------------------------------------------------------ reviews next to inspections */

function ReviewsCard() {
  const desktop = useIsDesktop();
  const q = useReviewsVsInspections(3);
  const [table, setTable] = useState(false);
  const tid = useId();
  const items = q.data?.items ?? [];
  const groups = useMemo(() => {
    const out: { kind: ResultCategory; places: number; avg: number }[] = [];
    for (const kind of ["pass", "fail", "closed"] as const) {
      const xs = items.filter((x) => x.latestResult?.category === kind);
      if (xs.length) out.push({ kind, places: xs.length, avg: xs.reduce((s, x) => s + x.averageRating, 0) / xs.length });
    }
    return out;
  }, [items]);
  const top = useMemo(() => items.slice().sort((a: ReviewsVsInspections, b: ReviewsVsInspections) => b.reviewCount - a.reviewCount || (b.latestResult?.date ?? "").localeCompare(a.latestResult?.date ?? "") || a.businessName.localeCompare(b.businessName)).slice(0, 8), [items]);
  if (q.isPending) return <div className="uk-row"><Skeleton h={320} r={16} /></div>;
  if (q.isError) return <section className="in-card uk-row"><ErrorState level={2} compact title="Reviews didn't load" onRetry={() => void q.refetch()} retrying={q.isFetching} /></section>;
  return (
    <section className="in-card uk-row">
      <div className="in-card__t">
        <h2 className="in-card__title">Reviews next to inspections</h2>
        <p className="in-card__sub">{plural(items.length, "place")} on SafePlate with 3 or more reviews, grouped by their latest City result. All of Boston.</p>
      </div>
      <div className="in-rv">
        <div>
          <ul className="in-rv__rows" role="list">
            {groups.map((g) => (
              <li key={g.kind} className="in-rv__row">
                <ResultMark category={g.kind} size="sm" label={`Latest: ${RESULT_LABEL[g.kind]}`} />
                <span className="in-rv__v"><b>{g.avg.toFixed(1)}</b><span>of 5 on average</span></span>
                <Bar v={g.avg} max={5} />
                <p>{plural(g.places, "place")}</p>
              </li>
            ))}
          </ul>
          <p className="in-note">Reviews are diners' opinions posted on SafePlate; results are the City's inspections. A well-reviewed place can still fail an inspection, and the reverse.</p>
        </div>
        <div>
          {desktop ? null : (
            <div className="in-more" style={{ marginTop: 0 }}>
              <Toggle open={table} onToggle={() => setTable((t) => !t)} controls={tid}>{table ? "Hide the places" : "Show the most-reviewed places"}</Toggle>
            </div>
          )}
          <div className="in-tablewrap" id={tid} hidden={!desktop && !table}>
            <table className="in-table">
              <caption className="sr-only">Most-reviewed places: reviews, average review out of 5, latest City result and SafePlate's risk estimate</caption>
              <thead>
                <tr>
                  <th scope="col">Place</th>
                  <th scope="col" className="n">Reviews</th>
                  <th scope="col" className="n">Avg.</th>
                  <th scope="col">Latest result</th>
                  {desktop ? <th scope="col">Risk</th> : null}
                </tr>
              </thead>
              <tbody>
                {top.map((x) => (
                  <tr key={x.licenseNo}>
                    <th scope="row"><Link to={`/r/${encodeURIComponent(x.licenseNo)}`}>{x.businessName}</Link></th>
                    <td className="n">{x.reviewCount}</td>
                    <td className="n">{x.averageRating.toFixed(1)}<span className="sr-only"> of 5</span></td>
                    <td><ResultMark latest={x.latestResult} size="sm" /></td>
                    {desktop ? <td><RiskMeter score={x.riskScore} /></td> : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ about these numbers */

function AboutNumbers({ c }: { c: Ctx }) {
  const row = (icon: IconName, t: string, p: string) => (
    <li>
      <span className="in-about__ic" aria-hidden="true"><Icon name={icon} size={20} /></span>
      <div><b>{t}</b><p>{p}</p></div>
    </li>
  );
  return (
    <section className="in-card" style={{ marginTop: "var(--ui-section-gap)" }}>
      <div className="in-card__t"><h2 className="in-card__title">About these numbers</h2></div>
      <ul className="in-about" role="list">
        {row("database", "Where they come from", `The City of Boston's food inspection records, published on Analyze Boston.${c.asOf ? ` Data as of ${formatDate(c.asOf)}.` : ""}`)}
        {row("calendar", "What's counted", `Every inspection in the 12 months ending ${c.endLabel}, re-checks included. A place inspected three times counts three times.`)}
        {row("shield", "What a result means", "What the inspector saw on that day. It describes the visit, not every meal served.")}
        {row("chart", "Neighborhoods and estimates", `The City's ${c.neighborhoods} neighborhoods. Risk is SafePlate's estimate from recent inspections, 0–100, lower is better.`)}
      </ul>
    </section>
  );
}
