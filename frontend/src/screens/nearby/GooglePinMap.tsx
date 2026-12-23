/**
 * The Nearby map on Google Maps: same props, pins, ring and behaviour as the Leaflet PinMap (see that file's notes).
 * Pins are AdvancedMarkerElements holding the same static SVG (status shape + glyph, never colour alone); they stay
 * pointer shortcuts (aria-hidden, not focusable), and the photo list remains the keyboard / screen-reader
 * equivalent with the same onPick. The search radius is a dashed ring (a Polyline with dash symbols over a faint
 * filled Circle) with its distance on the top edge. Google's logo and terms stay visible, as its terms require.
 */
import { useEffect, useRef, useState } from "react";
import { releaseMap, takeMap } from "./googleMaps";
import type { PinMapProps } from "./PinMap";
import { pinSvg, YOU_SVG } from "./pins";
import { catOf } from "./places";

type LatLng = google.maps.LatLngLiteral;

/** points on a circle of `r` metres around `c` (spherical earth; plenty for a few kilometres) */
function ring(c: LatLng, r: number, n = 96): LatLng[] {
  const d = r / 6_371_008.8;
  const lat1 = (c.lat * Math.PI) / 180;
  const lng1 = (c.lng * Math.PI) / 180;
  const out: LatLng[] = [];
  for (let i = 0; i <= n; i++) {
    const brg = (2 * Math.PI * i) / n;
    const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(brg));
    const lng2 = lng1 + Math.atan2(Math.sin(brg) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * Math.sin(lat2));
    out.push({ lat: (lat2 * 180) / Math.PI, lng: (lng2 * 180) / Math.PI });
  }
  return out;
}

/** A marker's own element, hidden from assistive tech (the list is the accessible way to pick a place). */
function hide(m: google.maps.marker.AdvancedMarkerElement) {
  const el = m as unknown as HTMLElement;
  if (typeof el.setAttribute === "function") el.setAttribute("aria-hidden", "true");
}

/** zero-size box whose child is centred on the point (AdvancedMarker anchors content at its bottom centre) */
function centred(className: string, html: string | Node): HTMLDivElement {
  const box = document.createElement("div");
  box.className = `nb-gm-centre ${className}`;
  box.setAttribute("aria-hidden", "true");
  if (typeof html === "string") box.innerHTML = html;
  else box.append(html);
  return box;
}

export function GooglePinMap({ places, origin, showOrigin = true, radiusM, radiusLabel, selected, hot, onPick, onHot, reducedMotion, theme, label, anchorY, className = "", children }: PinMapProps) {
  const host = useRef<HTMLDivElement>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<google.maps.Map | null>(null);
  const markers = useRef(new Map<string, { marker: google.maps.marker.AdvancedMarkerElement; box: HTMLElement }>());
  const tracker = useRef<google.maps.OverlayView | null>(null);
  const cb = useRef({ onPick, onHot });
  cb.current = { onPick, onHot };
  const selRef = useRef(selected);
  selRef.current = selected;
  const labelRef = useRef(label);
  labelRef.current = label;

  // the visit's map, moved in (made again only when the colour scheme changes)
  useEffect(() => {
    let live = true;
    const el = host.current!;
    void takeMap(el, theme, labelRef.current).then((m) => {
      if (live) setMap(m);
    }, () => {}); // a failure switches the parent to the Leaflet map
    return () => {
      live = false;
      setMap(null);
      releaseMap(el);
    };
  }, [theme]);

  useEffect(() => {
    map?.getDiv().setAttribute("aria-label", label);
  }, [map, label]);

  // keeps the info card on its pin while the map moves (transform only, no React render)
  useEffect(() => {
    if (!map) return;
    const place = () => {
      const id = selRef.current;
      const mk = id ? markers.current.get(id) : null;
      const proj = tracker.current?.getProjection();
      const pos = mk?.marker.position;
      if (!mk || !proj || !pos || !overlay.current) return;
      const pt = proj.fromLatLngToContainerPixel(pos);
      if (pt) overlay.current.style.transform = `translate(${pt.x}px, ${pt.y}px)`;
    };
    class Tracker extends google.maps.OverlayView {
      override onAdd() {}
      override draw() { place(); }
      override onRemove() {}
    }
    const t = new Tracker();
    t.setMap(map);
    tracker.current = t;
    const l = map.addListener("bounds_changed", place);
    return () => {
      l.remove();
      t.setMap(null);
      tracker.current = null;
    };
  }, [map]);

  // markers (rebuilt when the place set changes)
  useEffect(() => {
    if (!map) return;
    const { AdvancedMarkerElement } = google.maps.marker;
    const made: google.maps.marker.AdvancedMarkerElement[] = [];
    if (showOrigin) {
      const you = new AdvancedMarkerElement({ map, position: origin, content: centred("nb-you", YOU_SVG), zIndex: 1 });
      hide(you);
      made.push(you);
    }
    markers.current.clear();
    for (const p of places) {
      const box = document.createElement("div");
      box.className = "sp-marker nb-marker nb-gm-pin";
      box.dataset.id = p.licenseNo;
      box.setAttribute("aria-hidden", "true");
      const pin = document.createElement("div");
      pin.className = "nb-pin";
      pin.innerHTML = pinSvg(catOf(p)); // static SVG; no business data in markup
      box.append(pin);
      box.addEventListener("click", () => cb.current.onPick(p.licenseNo));
      box.addEventListener("mouseenter", () => cb.current.onHot(p.licenseNo));
      box.addEventListener("mouseleave", () => cb.current.onHot(null));
      const marker = new AdvancedMarkerElement({ map, position: { lat: p.latitude, lng: p.longitude }, content: box, zIndex: 10 });
      hide(marker);
      made.push(marker);
      markers.current.set(p.licenseNo, { marker, box });
    }
    return () => {
      for (const m of made) m.map = null;
    };
  }, [map, places, origin.lat, origin.lng, showOrigin]);

  // the search radius: faint fill + dashed edge in the theme's primary colour, distance tag on the top edge
  useEffect(() => {
    if (!map || !radiusM) return;
    const css = getComputedStyle(host.current!);
    const primary = css.getPropertyValue("--ui-primary").trim() || "#FF5F1F";
    const c = { lat: origin.lat, lng: origin.lng };
    const fill = new google.maps.Circle({ map, center: c, radius: radiusM, strokeOpacity: 0, fillColor: primary, fillOpacity: 0.07, clickable: false, zIndex: 0 });
    const edge = new google.maps.Polyline({
      map,
      path: ring(c, radiusM),
      clickable: false,
      strokeOpacity: 0,
      zIndex: 1,
      icons: [{ icon: { path: "M 0,-1 0,1", strokeColor: primary, strokeOpacity: 1, strokeWeight: 2.5, scale: 3 }, offset: "0", repeat: "16px" }],
    });
    let tag: google.maps.marker.AdvancedMarkerElement | null = null;
    if (radiusLabel) {
      const t = document.createElement("span");
      t.className = "nb-ring-tag__t";
      t.textContent = radiusLabel;
      tag = new google.maps.marker.AdvancedMarkerElement({ map, position: { lat: origin.lat + radiusM / 111_320, lng: origin.lng }, content: centred("nb-ring-tag", t), zIndex: 5 });
      hide(tag);
    }
    return () => {
      fill.setMap(null);
      edge.setMap(null);
      if (tag) tag.map = null;
    };
  }, [map, origin.lat, origin.lng, radiusM, radiusLabel]);

  // the view: the whole ring (every result lies inside it), or the pins + origin when there is no radius
  useEffect(() => {
    if (!map) return;
    const b = new google.maps.LatLngBounds();
    if (radiusM) {
      const pts = ring({ lat: origin.lat, lng: origin.lng }, radiusM, 16);
      for (const p of pts) b.extend(p);
    } else {
      b.extend(origin);
      for (const p of places) b.extend({ lat: p.latitude, lng: p.longitude });
    }
    map.fitBounds(b, 56);
    const once = google.maps.event.addListenerOnce(map, "idle", () => {
      if ((map.getZoom() ?? 0) > 17) map.setZoom(17);
    });
    return () => once.remove();
  }, [map, places, origin.lat, origin.lng, radiusM]);

  // hover / selection classes (pins and list stay in sync through the parent's state)
  useEffect(() => {
    for (const [id, { marker, box }] of markers.current) {
      box.classList.toggle("is-hot", id === hot && id !== selected);
      box.classList.toggle("is-sel", id === selected);
      marker.zIndex = id === selected ? 1000 : id === hot ? 500 : 10;
    }
  }, [hot, selected, places, map]);

  // recentre on the selected pin so it lands at anchorY of the height (Google's own glide; instant when reduced)
  useEffect(() => {
    const mk = selected ? markers.current.get(selected) : null;
    if (!map || !mk?.marker.position) return;
    const pos = mk.marker.position;
    const go = () => {
      const proj = tracker.current?.getProjection();
      const h = map.getDiv().clientHeight;
      const pt = proj?.fromLatLngToContainerPixel(pos);
      const target = pt && proj ? proj.fromContainerPixelToLatLng(new google.maps.Point(pt.x, pt.y - h * (anchorY - 0.5))) : null;
      if (!target) return;
      if (reducedMotion) map.setCenter(target);
      else map.panTo(target);
    };
    if ((map.getZoom() ?? 0) < 15) {
      map.setZoom(15);
      map.setCenter(pos);
      const once = google.maps.event.addListenerOnce(map, "idle", go);
      return () => once.remove();
    }
    go();
  }, [selected, anchorY, reducedMotion, map]);

  return (
    <div className={`nb-map nb-map--google ${reducedMotion ? "nb-rm" : ""} ${className}`}>
      <div ref={host} className="nb-map__canvas" />
      <div ref={overlay} className="nb-map__overlay">
        {map ? children : null}
      </div>
    </div>
  );
}
