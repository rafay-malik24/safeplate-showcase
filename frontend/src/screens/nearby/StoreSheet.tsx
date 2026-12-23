/**
 * F1a phone store sheet (copied from src/fx/features/F1a/Sheet.tsx, re-skinned to A1): tap a store card or pin →
 * the page dims and a photo-topped card sheet rises from the bottom on F1a's measured timing (starts 216 ms after
 * the tap, 318 ms on the fitted curve; the dim leads). Modal dialog in a portal above the tab bar: the app goes
 * inert, focus moves in, Tab stays inside, Escape / the scrim / Close dismiss it, focus returns to the opener.
 * Expand / Collapse buttons are the single-pointer alternative to dragging the handle (WCAG 2.5.7).
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { Button, Icon, PlacePhoto, ResultMark } from "../../ui";
import { gsap, mirrored, SHEET, useGSAP } from "./ease";
import { catOf, fmt, nameOf, photoOf, type Place } from "./places";

const PHOTO_H = 200;

function sizes() {
  const vh = window.innerHeight;
  const safe = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--ui-safe-top")) || 0;
  const top = safe + 16;
  const H = vh - top - 16;
  const P = Math.min(H, Math.max(420, Math.round(vh * 0.63)));
  return { vh, top, H, P };
}

export function StoreSheet({
  place: p,
  fromLabel,
  reducedMotion,
  onClosed,
  onShowOnMap,
  onOpenRecord,
}: {
  place: Place;
  /** "Fenway" / "you" for the distance line */
  fromLabel: string;
  reducedMotion: boolean;
  onClosed: () => void;
  onShowOnMap?: () => void;
  /** opens the Restaurant page (zooms out of the sheet's photo) */
  onOpenRecord: (photo: HTMLElement | null) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const scrim = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const photo = useRef<HTMLDivElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const [dims, setDims] = useState(sizes);
  const [full, setFull] = useState(false);
  const closing = useRef(false);
  const drag = useRef<number | null>(null);
  const name = nameOf(p);
  const ph = photoOf(p);
  const violations = fmt.violations(p);

  useLayoutEffect(() => {
    const on = () => setDims(sizes());
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);

  // the app behind the sheet is inert while it is open (a layout effect, so it lifts in the same commit that closes it)
  useLayoutEffect(() => {
    const app = document.getElementById("sp-app");
    if (app) app.inert = true;
    return () => { if (app) app.inert = false; };
  }, []);
  /** closed: lift the inert at once so the parent can put focus back on the card */
  const done = () => {
    const app = document.getElementById("sp-app");
    if (app) app.inert = false;
    onClosed();
  };

  const { contextSafe } = useGSAP(
    () => {
      const d = sizes();
      const peekY = d.H - d.P;
      if (reducedMotion) {
        gsap.set(sheet.current, { y: peekY });
        gsap.fromTo([scrim.current, sheet.current], { opacity: 0 }, { opacity: 1, duration: 0.12, ease: "none" });
        return;
      }
      gsap
        .timeline()
        // as measured: the dim layer mounts at 0.5 with the sheet (+16 ms) and deepens to 1 over 383 ms
        .set(scrim.current, { opacity: 0.5 }, SHEET.delay + SHEET.dimLag)
        .to(scrim.current, { opacity: 1, duration: SHEET.dimRest, ease: "nb-dim" }, SHEET.delay + SHEET.dimLag)
        .fromTo(sheet.current, { y: d.vh - d.top }, { y: peekY, duration: SHEET.duration, ease: "nb-sheet" }, SHEET.delay)
        // the locator's hover zoom, played once as the photo lands (1.1 → 1, 1000 ms circ-out)
        .fromTo(photo.current, { scale: 1.1 }, { scale: 1, duration: 1, ease: "nb-circ" }, SHEET.delay);
    },
    { scope: root },
  );

  useEffect(() => {
    title.current?.focus({ preventScroll: true });
  }, []);

  const close = contextSafe(() => {
    if (closing.current) return;
    closing.current = true;
    if (reducedMotion) {
      gsap.to([scrim.current, sheet.current], { opacity: 0, duration: 0.12, ease: "none", onComplete: done });
      return;
    }
    const d = sizes();
    gsap
      .timeline({ onComplete: done })
      .to(sheet.current, { y: d.vh - d.top, duration: SHEET.duration, ease: mirrored("nb-sheet") }, 0)
      .to(scrim.current, { opacity: 0, duration: SHEET.duration, ease: mirrored("nb-dim") }, 0.08);
  });

  const setExpanded = contextSafe((next: boolean) => {
    const d = sizes();
    if (next) setFull(true);
    gsap.to(sheet.current, {
      y: next ? 0 : d.H - d.P,
      duration: reducedMotion ? 0 : SHEET.duration,
      ease: "nb-sheet",
      onComplete: () => {
        if (!next) setFull(false);
      },
    });
  });

  const onKeyDown = useCallback(
    (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        close();
        return;
      }
      if (e.key !== "Tab" || !sheet.current) return;
      const f = [...sheet.current.querySelectorAll<HTMLElement>("button, [href], [tabindex]:not([tabindex='-1'])")].filter((n) => !n.hasAttribute("disabled"));
      if (!f.length) return;
      const first = f[0]!, last = f[f.length - 1]!;
      if (e.shiftKey && (document.activeElement === first || document.activeElement === title.current)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    },
    [close],
  );

  const onDown = (e: PointerEvent) => { drag.current = e.clientY; };
  const onUp = (e: PointerEvent) => {
    if (drag.current == null) return;
    const dy = e.clientY - drag.current;
    drag.current = null;
    if (dy < -32 && !full) setExpanded(true);
    else if (dy > 32) {
      if (full) setExpanded(false);
      else close();
    }
  };

  const bodyMax = (full ? dims.H : dims.P) - PHOTO_H;
  const titleId = `nb-sheet-${p.licenseNo}`;

  return createPortal(
    <div ref={root} className="uk-portal nb-sheetroot" onKeyDown={onKeyDown}>
      <div ref={scrim} className="nb-sheet__scrim" style={{ opacity: 0 }} onClick={close} aria-hidden="true" />
      <div
        ref={sheet}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="nb-sheet__card"
        style={{ top: dims.top, height: dims.H, transform: `translateY(${dims.vh}px)` }}
      >
        <div className="nb-sheet__media" style={{ height: PHOTO_H }} data-zoom-origin={p.licenseNo}>
          <div ref={photo} className="nb-sheet__photo" data-zoom-photo="">
            <PlacePhoto name={name} src={ph?.src} srcSet={ph?.srcSet} sizes="92vw" neighborhood={p.neighborhood} eager />
          </div>
          <span aria-hidden="true" className="nb-sheet__fade" />
          <div aria-hidden="true" className="nb-sheet__grab" onPointerDown={onDown} onPointerUp={onUp} onPointerCancel={() => (drag.current = null)}>
            <span />
          </div>
          <div className="nb-sheet__head">
            <p className="nb-label"><span className="nb-ink">{fmt.dist(p)}</span> · {p.neighborhood}</p>
            <h2 ref={title} id={titleId} tabIndex={-1} className="uk-display nb-sheet__title">{name}</h2>
          </div>
          <button type="button" onClick={close} className="nb-sheet__close" aria-label={`Close ${name} details`}>
            <Icon name="close" size={20} />
          </button>
        </div>
        <div className="nb-sheet__body" style={{ maxHeight: bodyMax }}>
          <div className="nb-sheet__row">
            <ResultMark latest={p.latestResult} />
            <button type="button" aria-expanded={full} onClick={() => setExpanded(!full)} className="nb-pillbtn">
              <Icon name={full ? "chevron-down" : "chevron-up"} size={16} />
              {full ? "Collapse" : "Expand"}
            </button>
          </div>
          <dl className="nb-sheet__dl">
            <div>
              <dt className="nb-label">Risk estimate</dt>
              <dd className="nb-sheet__risk">{fmt.risk(p)}</dd>
            </div>
            <div>
              <dt className="nb-label">Last visit</dt>
              <dd>{violations ?? (fmt.date(p) ? `Inspected ${fmt.date(p)}` : "No inspection on record")}</dd>
            </div>
            <div>
              <dt className="nb-label">Distance</dt>
              <dd>{fmt.dist(p)} from {fromLabel}</dd>
            </div>
            <div>
              <dt className="nb-label">License</dt>
              <dd className="uk-mono">{p.licenseNo}</dd>
            </div>
          </dl>
          <div className="nb-sheet__acts">
            <Button variant="primary" size="lg" full iconEnd="arrow-right" onClick={() => onOpenRecord(photo.current)}>Open full record</Button>
            {onShowOnMap ? <Button variant="secondary" size="lg" full icon="pin" onClick={onShowOnMap}>Show on the map</Button> : null}
          </div>
          <p className="nb-sheet__note">
            Latest result from the City's most recent inspection. The risk estimate is SafePlate's 0–100 reading of the last 24 months, recent visits counting most; lower is better.
          </p>
        </div>
      </div>
    </div>,
    document.body,
  );
}
