/**
 * Home's private parts: the photo helper, the place card wired to follows, the cuisine tiles (kit.js
 * K.categories), the "Help me choose" entry card, and the Boston numbers card. Plain props; data comes from
 * the screen's hooks.
 */
import type { CityStats, EstablishmentSummary } from "@safeplate/shared";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { CUISINE_MEDIA, placeDistanceM, placePhoto, useFollowToggle, type LatLng } from "../../data";
import { useIsDesktop, useReduceMotion } from "../../app";
import { Button, formatDate, formatDistance, Icon, IconButton, mediaSrc, PlaceCard, PlacePhoto, PlaceRow, placeName, useAsOf, useToast, type SlotItem } from "../../ui";

/** the place's picture (the cuisine group's illustrative dish, a neutral room after a fail); null → the designed tile */
export const photoOf = placePhoto;

/** "0.4 mi" from the origin the location chip chose */
export function distanceLabel(p: EstablishmentSummary, from: LatLng): string | null {
  const m = placeDistanceM(p, from);
  return m == null ? null : formatDistance(m);
}

/** option D's last three inspections; each slot opens the Restaurant page on that visit */
export function slotsOf(p: EstablishmentSummary): SlotItem[] {
  const href = `/r/${encodeURIComponent(p.licenseNo)}`;
  return (p.recentResults ?? (p.latestResult ? [p.latestResult] : [])).map((r) => ({ date: r.date, category: r.category, href: `${href}?visit=${r.date}` }));
}

/** a store card (tile or row) with the follow toggle; signed out, the toggle offers Sign in */
export function FeedCard({ p, from, layout = "tile", extra, eager }: { p: EstablishmentSummary; from: LatLng; layout?: "tile" | "row"; extra?: ReactNode; eager?: boolean }) {
  const { isFollowing, toggle } = useFollowToggle(p.licenseNo);
  const toast = useToast();
  const navigate = useNavigate();
  const name = placeName(p);
  const onFollowChange = () => {
    if (!toggle(p)) {
      toast({ text: "Sign in to follow places and get an alert when a new result comes in.", icon: "follow", action: { label: "Sign in", onClick: () => navigate("/login") } });
      return;
    }
    toast({ text: isFollowing ? `Stopped following ${name}` : `Following ${name}`, icon: isFollowing ? "close" : "check" });
  };
  const props = {
    place: p, photo: photoOf(p), cuisine: p.cuisine ?? null, distance: distanceLabel(p, from), inspections: slotsOf(p),
    inspectionTotal: p.inspectionCount, following: isFollowing, onFollowChange, extra, eager,
  };
  return layout === "row" ? <PlaceRow {...props} /> : <PlaceCard {...props} />;
}


/** K.categories: 64 px round photo tiles + label; tap again to clear. Selected = ring + check + bold label. */
/**
 * The cuisine row: one horizontal line that scrolls (Rafay, 2026-12-04). Phones swipe; on desktop, Back / Forward
 * buttons at the row's ends scroll it (a mouse can't swipe), shown only while there is more to see that way.
 */
export function Cuisines({ items, value, onChange }: { items: readonly { id: string; label: string }[]; value: string | null; onChange: (id: string | null) => void }) {
  const row = useRef<HTMLDivElement>(null);
  const desktop = useIsDesktop();
  const reduce = useReduceMotion();
  const [edge, setEdge] = useState({ start: true, end: false });
  const sync = useCallback(() => {
    const r = row.current;
    if (!r) return;
    const max = r.scrollWidth - r.clientWidth - 2;
    setEdge({ start: r.scrollLeft <= 2, end: r.scrollLeft >= max });
  }, []);
  useEffect(() => {
    const r = row.current;
    if (!r) return;
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(r);
    r.addEventListener("scroll", sync, { passive: true });
    return () => { ro.disconnect(); r.removeEventListener("scroll", sync); };
  }, [sync, items.length]);
  const by = (dir: number) => row.current?.scrollBy({ left: dir * Math.max(240, row.current.clientWidth - 160), behavior: reduce ? "auto" : "smooth" });
  return (
    <div className="ha-cats-wrap">
      {desktop && !edge.start ? <IconButton className="ha-cats__nav ha-cats__nav--back" icon="chevron-left" label="Scroll back, cuisines" variant="outline" onClick={() => by(-1)} /> : null}
      {desktop && !edge.end ? <IconButton className="ha-cats__nav ha-cats__nav--on" icon="chevron-right" label="Scroll on, cuisines" variant="outline" onClick={() => by(1)} /> : null}
    <div ref={row} className="uk-hscroll uk-cats ha-cats" role="group" aria-label="Cuisines">
      {items.map((it) => {
        const on = value === it.id;
        const ph = mediaSrc(CUISINE_MEDIA[it.id] ?? "table-detail-wood", [480]);
        return (
          <button key={it.id} type="button" className="uk-cat" aria-pressed={on} onClick={() => onChange(on ? null : it.id)}>
            <span className="uk-cat__media">
              <span className="uk-cat__img"><img src={ph.src} alt="" width={64} height={64} loading="lazy" decoding="async" /></span>
              <span className="uk-cat__check" aria-hidden="true"><Icon name="check" size={14} /></span>
            </span>
            <span className="uk-cat__label">{it.label}</span>
          </button>
        );
      })}
    </div>
    </div>
  );
}

/** the entry to the re-rank finder: a calm large-area card (primary ground), a few plates from the area */
export function ChooseCard({ places, where }: { places: EstablishmentSummary[]; where: string }) {
  const plates = places.filter((p) => photoOf(p)).slice(0, 4);
  return (
    <section className="ha-choose" aria-labelledby="ha-choose-h">
      <div className="ha-choose__plates" aria-hidden="true">
        {plates.map((p) => {
          const ph = photoOf(p);
          return (
            <span key={p.licenseNo} className="ha-choose__plate">
              <PlacePhoto name={placeName(p)} src={ph?.src} srcSet={ph?.srcSet} sizes="64px" neighborhood={p.neighborhood} result={p.latestResult?.category} small />
            </span>
          );
        })}
      </div>
      <div className="ha-choose__text">
        <h2 id="ha-choose-h" className="ha-choose__title">Help me choose</h2>
        <p className="ha-choose__body">Four quick questions: walk time, neighborhood, latest result, craving. The kitchens {where} re-rank as you answer.</p>
      </div>
      <Button to="/choose" variant="secondary" iconEnd="arrow-right" className="ha-choose__go" srLabel=", help me choose">Start</Button>
    </section>
  );
}

/** the Boston numbers from /meta: "N% of inspections passed in the 12 months to <date>, across N licensed kitchens" */
export function CityCard({ stats }: { stats: CityStats }) {
  const asOf = useAsOf();
  return (
    <div className="ha-city">
      <div>
        <p className="ha-city__k">Boston · {asOf.label ? `as of ${asOf.label}` : `12 months to ${formatDate(stats.periodEnd)}`}</p>
        <p className="ha-city__n">{Math.round(stats.passRate * 100)}% passed</p>
        <p className="ha-city__t">of {stats.inspections.toLocaleString("en-US")} inspections in the 12 months to {formatDate(stats.periodEnd)}, across {stats.establishments.toLocaleString("en-US")} licensed kitchens.</p>
      </div>
      <Button to="/insights" variant="secondary" iconEnd="chevron-right">See insights</Button>
    </div>
  );
}
