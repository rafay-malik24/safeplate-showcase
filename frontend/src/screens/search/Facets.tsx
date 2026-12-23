/**
 * Search facet controls (design-lab/ui/search.js UIS): Latest result (checkboxes + stickers), Risk estimate (two range
 * thumbs + quick ranges), Neighborhood (checkboxes, nearest first, "Show all"), Cuisine (photo chips), Inspected within
 * (radio chips), Violations (two radio-chip groups over GET /violation-categories: cited / not cited in the last 12
 * months; the API takes one of each) and Sort (radio rows). Counts on every option come from the API's facets (each with the other filters
 * applied). Changes apply at once (the URL updates in place); the popover / sheet footer's "Show N kitchens" just closes.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { Neighborhood, SearchFacets, ViolationCategory } from "@safeplate/shared";
import { AREA_CHOICES } from "../../app";
import { CUISINE_GROUPS, CUISINE_MEDIA } from "../../data";
import { Chip, Icon, ResultMark, cx, mediaSrc, plural, riskBand, vars } from "../../ui";
import { slug } from "../restaurant/facts";
import { FACETS, PRESETS, RESULTS, SORTS, WITHIN, isOn, type FacetId, type Filters, type SortId } from "./params";

export const groupLabel = (id: string) => CUISINE_GROUPS.find((g) => g.id === id)?.label ?? id;
/** cuisine group → its illustrative dish (data/photos.ts CUISINE_MEDIA, the same picture as the place cards) */
export const groupPhoto = (id: string) => (CUISINE_MEDIA[id] ? mediaSrc(CUISINE_MEDIA[id]!, [480]).src : null);
/** a violation category's label ("pests" → "Pests"), from GET /violation-categories */
export const violLabel = (slug: string, cats: readonly ViolationCategory[]) => cats.find((c) => c.slug === slug)?.label ?? slug.replace(/-/g, " ");

/** neighborhoods nearest the demo location first (the location chip's list), then A to Z */
export function orderHoods(items: readonly Neighborhood[]): Neighborhood[] {
  const near = AREA_CHOICES.filter((c) => c.kind === "neighborhood").map((c) => c.id);
  const rank = (n: Neighborhood) => { const i = near.indexOf(n.name); return i < 0 ? 99 : i; };
  return items.slice().sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

export interface FacetCtx {
  f: Filters;
  facets: SearchFacets | undefined;
  hoods: Neighborhood[];
  /** GET /violation-categories */
  cats: ViolationCategory[];
  /** the categories didn't load: retry */
  catsRetry?: (() => void) | null;
  set: (next: Filters) => void;
}

const Box = ({ radio }: { radio?: boolean }) => (
  <span className={cx("sr-box", radio && "sr-box--radio")} aria-hidden="true">{radio ? null : <Icon name="check" size={16} />}</span>
);
const Count = ({ n }: { n: number | undefined }) => (n == null ? null : <span className="sr-n">{n}<span className="sr-only"> {n === 1 ? "kitchen" : "kitchens"}</span></span>);

function Fieldset({ id, single, children }: { id: FacetId; single: boolean; children: ReactNode }) {
  const meta = FACETS.find((x) => x.id === id)!;
  return (
    <fieldset className="sr-fs">
      <legend className={single ? "sr-only" : "sr-legend"}>{meta.title}</legend>
      {meta.help ? <p className="sr-help">{meta.help}</p> : null}
      {children}
    </fieldset>
  );
}

export function ResultFacet({ f, facets, set, single }: FacetCtx & { single: boolean }) {
  const name = useId();
  return (
    <Fieldset id="result" single={single}>
      <div className="sr-checks">
        {RESULTS.map((r) => {
          const on = f.results.includes(r.id);
          return (
            <label key={r.id} className="sr-check">
              <input type="checkbox" name={name} className="sr-hide" checked={on}
                onChange={(e) => set({ ...f, results: e.target.checked ? [...f.results, r.id] : f.results.filter((x) => x !== r.id) })} />
              <Box />
              <ResultMark category={r.id} size="sm" />
              <Count n={facets?.result.find((x) => x.value === r.id)?.count} />
            </label>
          );
        })}
      </div>
    </Fieldset>
  );
}

export function RiskFacet({ f, set, single, total }: FacetCtx & { single: boolean; total: number | null }) {
  const [lo, setLo] = useState(f.lo);
  const [hi, setHi] = useState(f.hi);
  const [front, setFront] = useState<"lo" | "hi">("hi");
  const t = useRef(0);
  useEffect(() => { setLo(f.lo); setHi(f.hi); }, [f.lo, f.hi]);
  useEffect(() => () => window.clearTimeout(t.current), []);
  const commit = (a: number, b: number) => {
    window.clearTimeout(t.current);
    t.current = window.setTimeout(() => set({ ...f, lo: a, hi: b }), 220);
  };
  const onLo = (v: number) => { const a = Math.min(v, hi); setLo(a); setFront("lo"); commit(a, hi); };
  const onHi = (v: number) => { const b = Math.max(v, lo); setHi(b); setFront("hi"); commit(lo, b); };
  const any = lo === 0 && hi === 100;
  const a = riskBand(lo).word, b = riskBand(hi).word;
  return (
    <Fieldset id="risk" single={single}>
      <p className="sr-rv"><b>{lo}–{hi}</b><span>{any ? "Any estimate" : a === b ? a : `${a} to ${b.toLowerCase()}`}{total != null ? ` · ${plural(total, "kitchen")}` : ""}</span></p>
      <div className="sr-range">
        <span className="sr-track" aria-hidden="true" style={vars({ "--a": `${lo}%`, "--b": `${hi}%` })}><i /></span>
        <input type="range" min={0} max={100} step={1} value={lo} aria-label="Lowest risk estimate" aria-valuetext={`${lo}, ${a.toLowerCase()}`}
          style={{ zIndex: front === "lo" ? 2 : 1 }} onChange={(e) => onLo(+e.target.value)} />
        <input type="range" min={0} max={100} step={1} value={hi} aria-label="Highest risk estimate" aria-valuetext={`${hi}, ${b.toLowerCase()}`}
          style={{ zIndex: front === "hi" ? 2 : 1 }} onChange={(e) => onHi(+e.target.value)} />
      </div>
      <p className="sr-ends" aria-hidden="true"><span>0 · lower is better</span><span>100</span></p>
      <div className="sr-presets" role="group" aria-label="Quick ranges">
        {PRESETS.map((p) => (
          <Chip key={p.label} pressed={lo === p.lo && hi === p.hi} onClick={() => { window.clearTimeout(t.current); setLo(p.lo); setHi(p.hi); set({ ...f, lo: p.lo, hi: p.hi }); }}>{p.label}</Chip>
        ))}
      </div>
    </Fieldset>
  );
}

export function HoodFacet({ f, facets, hoods, set, single }: FacetCtx & { single: boolean }) {
  const name = useId();
  const [all, setAll] = useState(false);
  const rows = orderHoods(hoods);
  const shown = rows.filter((n, i) => all || i < 6 || f.hoods.includes(slug(n.name)));
  return (
    <Fieldset id="hood" single={single}>
      <div className="sr-checks">
        {shown.map((n) => {
          const s = slug(n.name);
          const on = f.hoods.includes(s);
          return (
            <label key={n.id} className="sr-check">
              <input type="checkbox" name={name} className="sr-hide" checked={on}
                onChange={(e) => set({ ...f, hoods: e.target.checked ? [...f.hoods, s] : f.hoods.filter((x) => x !== s) })} />
              <Box />
              <span className="sr-check__t">{n.name}</span>
              <Count n={facets?.neighborhood.find((x) => x.id === n.id)?.count} />
            </label>
          );
        })}
      </div>
      {rows.length > 6 ? (
        <button type="button" className="uk-btn uk-btn--tertiary uk-btn--sm sr-more-hoods" aria-expanded={all} onClick={() => setAll((x) => !x)}>
          <span>{all ? "Show fewer" : `Show all ${rows.length} neighborhoods`}</span>
        </button>
      ) : null}
    </Fieldset>
  );
}

export function CuisineFacet({ f, facets, set, single }: FacetCtx & { single: boolean }) {
  const name = useId();
  return (
    <Fieldset id="cuisine" single={single}>
      <div className="sr-chips sr-chips--grid">
        {CUISINE_GROUPS.map((g) => {
          const on = f.cuisines.includes(g.id);
          const ph = groupPhoto(g.id);
          return (
            <label key={g.id} className="sr-chip">
              <input type="checkbox" name={name} className="sr-hide" checked={on}
                onChange={(e) => set({ ...f, cuisines: e.target.checked ? [...f.cuisines, g.id] : f.cuisines.filter((x) => x !== g.id) })} />
              <span className="sr-chip__ph" aria-hidden="true">{ph ? <img src={ph} alt="" loading="lazy" decoding="async" /> : null}</span>
              <span className="sr-chip__t">{g.label}</span>
              <Count n={facets?.cuisine.find((x) => x.value === g.id)?.count} />
            </label>
          );
        })}
      </div>
    </Fieldset>
  );
}

export function WithinFacet({ f, facets, set, single }: FacetCtx & { single: boolean }) {
  const name = useId();
  const opts = WITHIN.filter((w) => w.id !== 365 || f.within === 365);
  return (
    <Fieldset id="within" single={single}>
      <div className="sr-chips">
        {opts.map((w) => (
          <label key={w.id} className="sr-chip">
            <input type="radio" name={name} className="sr-hide" checked={f.within === w.id} onChange={(e) => { if (e.target.checked) set({ ...f, within: w.id }); }} />
            <span>{w.label}</span>
            {w.id ? <Count n={facets?.withinDays.find((x) => x.days === w.id)?.count} /> : null}
          </label>
        ))}
      </div>
    </Fieldset>
  );
}

/** Violations: "Cited in the last 12 months" and "Not cited in the last 12 months", one category each (or Any) */
export function ViolFacet({ f, cats, catsRetry, set, single }: FacetCtx & { single: boolean }) {
  const a = useId(), b = useId();
  const group = (name: string, legend: string, value: string | null, pick: (slug: string | null) => Filters) => (
    <fieldset className="sr-fs sr-subfs">
      <legend className="sr-sublegend">{legend}</legend>
      <div className="sr-chips">
        {[{ slug: null as string | null, label: "Any" }, ...cats].map((c) => (
          <label key={c.slug ?? "any"} className="sr-chip">
            <input type="radio" name={name} className="sr-hide" checked={value === c.slug} onChange={(e) => { if (e.target.checked) set(pick(c.slug)); }} />
            <span>{c.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
  return (
    <Fieldset id="viol" single={single}>
      {cats.length ? (
        <>
          {group(a, "Cited in the last 12 months", f.viol, (slug) => ({ ...f, viol: slug, noviol: slug && f.noviol === slug ? null : f.noviol }))}
          {group(b, "Not cited in the last 12 months", f.noviol, (slug) => ({ ...f, noviol: slug, viol: slug && f.viol === slug ? null : f.viol }))}
        </>
      ) : catsRetry ? (
        <div className="sr-violerr" role="alert">
          <p className="sr-help">The violation types didn't load. Check your connection and try again.</p>
          <button type="button" className="uk-btn uk-btn--secondary uk-btn--sm" onClick={catsRetry}><span>Try again</span></button>
        </div>
      ) : (
        <p className="sr-help">Loading the violation types…</p>
      )}
    </Fieldset>
  );
}

export function SortFacet({ f, set, onPick, near }: { f: Filters; set: (next: Filters) => void; onPick?: () => void; near: string }) {
  const name = useId();
  return (
    <fieldset className="sr-fs">
      <legend className="sr-only">Sort by</legend>
      <div className="sr-checks">
        {SORTS.map((s) => (
          <label key={s.id} className="sr-radio"
            onClick={(e) => { if (e.detail > 0 && onPick) window.setTimeout(onPick, 120); }}>
            <input type="radio" name={name} className="sr-hide" checked={f.sort === s.id} onChange={(e) => { if (e.target.checked && f.sort !== s.id) set({ ...f, sort: s.id as SortId }); }} />
            <span className="sr-radio__t"><b>{s.label}</b><small>{s.id === "near" ? `Closest to ${near} first` : s.line}</small></span>
            <Box radio />
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function FacetUI({ id, ctx, single, total }: { id: FacetId; ctx: FacetCtx; single: boolean; total: number | null }) {
  if (id === "result") return <ResultFacet {...ctx} single={single} />;
  if (id === "risk") return <RiskFacet {...ctx} single={single} total={total} />;
  if (id === "hood") return <HoodFacet {...ctx} single={single} />;
  if (id === "cuisine") return <CuisineFacet {...ctx} single={single} />;
  if (id === "viol") return <ViolFacet {...ctx} single={single} />;
  return <WithinFacet {...ctx} single={single} />;
}

/** the pill's text: "Result" | "Pass" | "Result · 2" | "Risk under 40" | "South End +1" | "Last 30 days" | "Violations · 1" */
export function pillText(f: Filters, id: FacetId, hoods: Neighborhood[]): string {
  const many = (xs: string[], label: (x: string) => string) => (xs.length === 1 ? label(xs[0]!) : `${label(xs[0]!)} +${xs.length - 1}`);
  const hoodName = (s: string) => hoods.find((n) => slug(n.name) === s || String(n.id) === s)?.name ?? s.replace(/-/g, " ");
  if (id === "result") return !f.results.length ? "Result" : f.results.length === 1 ? RESULTS.find((r) => r.id === f.results[0])!.label : `Result · ${f.results.length}`;
  if (id === "risk") return !isOn(f, "risk") ? "Risk" : f.lo === 0 ? `Risk under ${f.hi + 1}` : `Risk ${f.lo}–${f.hi}`;
  if (id === "hood") return f.hoods.length ? many(f.hoods, hoodName) : "Neighborhood";
  if (id === "cuisine") return f.cuisines.length ? many(f.cuisines, groupLabel) : "Cuisine";
  if (id === "viol") { const n = (f.viol ? 1 : 0) + (f.noviol ? 1 : 0); return n ? `Violations · ${n}` : "Violations"; }
  return f.within ? WITHIN.find((w) => w.id === f.within)?.label ?? `Last ${f.within} days` : "Inspected";
}

/** the removable chips' text for the Violations filter: "Cited: Pests" / "Not cited: Temperature" */
export function violChips(f: Filters, cats: readonly ViolationCategory[]): { key: "viol" | "noviol"; text: string; sr: string }[] {
  const out: { key: "viol" | "noviol"; text: string; sr: string }[] = [];
  if (f.viol) { const l = violLabel(f.viol, cats); out.push({ key: "viol", text: `Cited: ${l}`, sr: ` in the last 12 months. Remove this filter` }); }
  if (f.noviol) { const l = violLabel(f.noviol, cats); out.push({ key: "noviol", text: `Not cited: ${l}`, sr: ` in the last 12 months. Remove this filter` }); }
  return out;
}
