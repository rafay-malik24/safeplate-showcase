/**
 * Carousel (kit.js K.carousel): a section header + "See all" + (desktop) previous / next buttons over a
 * scroll-snap row of 280 px cards (256 px on the phone, where the row bleeds to the screen edge and you swipe).
 * The buttons scroll by a page and disable at the ends; the row is a real list. A plain <section> with a
 * heading (no accessible name, so it doesn't become a landmark).
 */
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import type { To } from "react-router";
import { useReduceMotion } from "../app/preferences";
import { IconButton } from "./Button";
import { cx } from "./cx";
import { EmptyState } from "./EmptyState";
import { SectionHeader } from "./SectionHeader";

export interface CarouselProps {
  title: string;
  sub?: ReactNode;
  level?: 2 | 3;
  seeAll?: { label?: string; to: To; state?: unknown };
  /** one node per card; each is wrapped in an <li> */
  items: ReactNode[];
  /** shown when there are no items */
  empty?: ReactNode;
  className?: string;
}

export function Carousel({ title, sub, level = 2, seeAll, items, empty, className }: CarouselProps) {
  const id = useId();
  const track = useRef<HTMLUListElement>(null);
  const reduce = useReduceMotion();
  const [edge, setEdge] = useState({ start: true, end: false, fits: false });
  const sync = useCallback(() => {
    const t = track.current;
    if (!t) return;
    const max = t.scrollWidth - t.clientWidth - 2;
    setEdge({ start: t.scrollLeft <= 2, end: t.scrollLeft >= max, fits: max <= 0 });
  }, []);
  useEffect(() => {
    const t = track.current;
    if (!t) return;
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(t);
    t.addEventListener("scroll", sync, { passive: true });
    return () => { ro.disconnect(); t.removeEventListener("scroll", sync); };
  }, [sync, items.length]);
  const by = (dir: number) => {
    const t = track.current;
    if (t) t.scrollBy({ left: dir * Math.max(280, t.clientWidth - 120), behavior: reduce ? "auto" : "smooth" });
  };
  const arrows = items.length ? (
    <span className="uk-arrows">
      <IconButton icon="chevron-left" label={`Scroll back, ${title}`} variant="outline" disabled={edge.start} onClick={() => by(-1)} />
      <IconButton icon="chevron-right" label={`Scroll on, ${title}`} variant="outline" disabled={edge.end} onClick={() => by(1)} />
    </span>
  ) : null;
  return (
    <section className={cx("uk-row", edge.fits && "is-static", className)}>
      <SectionHeader title={title} sub={sub} level={level} id={`${id}-h`} end={arrows} action={seeAll} />
      {items.length ? (
        <ul ref={track} className="uk-hscroll uk-track" aria-labelledby={`${id}-h`}>
          {items.map((n, i) => <li key={i} className="uk-track__item">{n}</li>)}
        </ul>
      ) : (empty ?? <EmptyState title="Nothing here yet" compact level={level === 2 ? 3 : 4} />)}
    </section>
  );
}
