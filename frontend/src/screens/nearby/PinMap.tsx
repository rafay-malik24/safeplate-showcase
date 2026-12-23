/**
 * F1a pin map (copied from src/fx/features/F1a/PinMap.tsx, re-skinned to the A1 --ui-* tokens): Leaflet + OSM
 * (attribution always visible; no tile prefetch or caching), our own teardrop pins with the status shape + glyph
 * inside (never colour alone). Pins are pointer shortcuts (aria-hidden, keyboard off: close pins overlap, WCAG
 * 2.5.8, DECISIONS 2026-11-27); the photo list is the map's keyboard / screen-reader equivalent with the same
 * onPick. Hover / focus on a pin or its list card lifts the pin on the 1000 ms circ-out curve Grab&Go authored for
 * its card hover; selecting glides the map to the pin on the same curve (0.6 s) and pins an info card above it
 * (rendered by the parent as children). The search radius is drawn as a dashed ring around the origin with its
 * distance on the top edge (decorative: the header says "Within ½ mile of …"), and the view fits the ring.
 */
import L from "leaflet";
import { useEffect, useRef, type ReactNode } from "react";
import { MAP_ATTRIBUTION, MAP_TILE_URL } from "../../config";
import { gsap } from "./ease";
import { pinSvg, YOU_SVG } from "./pins";
import { catOf, type Place } from "./places";

const YOU_ICON = () =>
  L.divIcon({
    className: "sp-marker nb-you",
    html: YOU_SVG,
    iconSize: [30, 30],
    iconAnchor: [15, 15],
  });

export interface PinMapProps {
  places: Place[];
  origin: { lat: number; lng: number };
  /** draw the "you are here" dot at the origin (off when measuring from a neighborhood's centre) */
  showOrigin?: boolean;
  /** search radius in metres: drawn as a ring around the origin; the view fits it (else the pins) */
  radiusM?: number;
  /** short distance shown on the ring's top edge ("½ mi") */
  radiusLabel?: string;
  selected: string | null;
  hot: string | null;
  onPick: (id: string) => void;
  onHot: (id: string | null) => void;
  reducedMotion: boolean;
  theme: "light" | "dark";
  label: string;
  /** where the selected pin should land, as a fraction of the map height (info card above, sheet below) */
  anchorY: number;
  className?: string;
  /** overlay pinned to the selected pin (info card) */
  children?: ReactNode;
}

export function PinMap({ places, origin, showOrigin = true, radiusM, radiusLabel, selected, hot, onPick, onHot, reducedMotion, theme, label, anchorY, className = "", children }: PinMapProps) {
  const el = useRef<HTMLDivElement>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const markers = useRef(new Map<string, L.Marker>());
  const cb = useRef({ onPick, onHot });
  cb.current = { onPick, onHot };
  const selRef = useRef(selected);
  selRef.current = selected;

  // create the map once
  useEffect(() => {
    const m = L.map(el.current!, { zoomControl: false, scrollWheelZoom: false, zoomSnap: 0.5 });
    L.control.zoom({ position: "bottomright" }).addTo(m);
    L.tileLayer(MAP_TILE_URL, { attribution: MAP_ATTRIBUTION, maxZoom: 19 }).addTo(m);
    // the ring's distance tag: above the ring (overlay pane, 400), under the pins (marker pane, 600)
    const tagPane = m.createPane("nb-ringtag");
    tagPane.style.zIndex = "450";
    tagPane.style.pointerEvents = "none";
    const c = m.getContainer();
    c.setAttribute("role", "region");
    map.current = m;
    const ro = new ResizeObserver(() => m.invalidateSize());
    ro.observe(c);
    // keep the info card on its pin while the map moves (transform only, no React render)
    const place = () => {
      const id = selRef.current;
      const mk = id ? markers.current.get(id) : null;
      if (!mk || !overlay.current) return;
      const pt = m.latLngToContainerPoint(mk.getLatLng());
      overlay.current.style.transform = `translate(${pt.x}px, ${pt.y}px)`;
    };
    m.on("move zoom viewreset resize", place);
    return () => {
      ro.disconnect();
      m.off();
      m.remove();
      map.current = null;
      markers.current.clear();
    };
  }, []);

  useEffect(() => {
    map.current?.getContainer().setAttribute("aria-label", label);
  }, [label]);

  // markers (rebuilt when the place set changes) + the view that fits them
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const group = L.layerGroup().addTo(m);
    if (showOrigin) L.marker([origin.lat, origin.lng], { icon: YOU_ICON(), keyboard: false, interactive: false }).addTo(group);
    markers.current.clear();
    for (const p of places) {
      const pin = document.createElement("div");
      pin.className = "nb-pin";
      pin.innerHTML = pinSvg(catOf(p)); // static SVG; no business data in markup
      const mk = L.marker([p.latitude, p.longitude], {
        icon: L.divIcon({ className: "sp-marker nb-marker", html: pin, iconSize: [36, 48], iconAnchor: [18, 46] }),
        // pointer shortcut only: close pins overlap (WCAG 2.5.8), so keyboard and screen-reader users pick from
        // the photo list, the map's list equivalent (same onPick)
        keyboard: false,
        riseOnHover: true,
      });
      mk.on("click", () => cb.current.onPick(p.licenseNo));
      mk.on("mouseover", () => cb.current.onHot(p.licenseNo));
      mk.on("mouseout", () => cb.current.onHot(null));
      // Leaflet defers onAdd until the map has a view (fitBounds below): wire the icon on "add" (and now, if it exists)
      const wire = () => {
        const node = mk.getElement();
        if (!node || node.dataset.wired) return;
        node.dataset.wired = "1";
        node.dataset.id = p.licenseNo;
        node.setAttribute("aria-hidden", "true");
      };
      mk.on("add", wire);
      mk.addTo(group);
      wire();
      markers.current.set(p.licenseNo, mk);
    }
    return () => {
      group.remove();
    };
  }, [places, origin.lat, origin.lng, showOrigin]);

  // the search radius: a dashed ring around the origin, its distance on the top edge (separate from the pins so
  // a filter change doesn't redraw it)
  useEffect(() => {
    const m = map.current;
    if (!m || !radiusM) return;
    const group = L.layerGroup().addTo(m);
    L.circle([origin.lat, origin.lng], { radius: radiusM, className: "nb-ring", interactive: false }).addTo(group);
    if (radiusLabel) {
      const tag = document.createElement("span");
      tag.className = "nb-ring-tag__t";
      tag.setAttribute("aria-hidden", "true");
      tag.textContent = radiusLabel;
      L.marker([origin.lat + radiusM / 111_320, origin.lng], {
        icon: L.divIcon({ className: "sp-marker nb-ring-tag", html: tag, iconSize: [0, 0], iconAnchor: [0, 0] }),
        pane: "nb-ringtag",
        keyboard: false,
        interactive: false,
      }).addTo(group);
    }
    return () => {
      group.remove();
    };
  }, [origin.lat, origin.lng, radiusM, radiusLabel]);

  // the view: the whole ring (every result lies inside it), or the pins + origin when there is no radius
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const bounds = radiusM
      ? L.latLng(origin.lat, origin.lng).toBounds(radiusM * 2)
      : L.latLngBounds([[origin.lat, origin.lng], ...places.map((p) => [p.latitude, p.longitude] as [number, number])]);
    m.fitBounds(bounds, { padding: [56, 56], animate: false, maxZoom: 17 });
  }, [places, origin.lat, origin.lng, radiusM]);

  // hover / selection classes (pins and list stay in sync through the parent's state)
  useEffect(() => {
    for (const [id, mk] of markers.current) {
      const node = mk.getElement();
      if (!node) continue;
      node.classList.toggle("is-hot", id === hot && id !== selected);
      node.classList.toggle("is-sel", id === selected);
      mk.setZIndexOffset(id === selected ? 1000 : id === hot ? 500 : 0);
    }
  }, [hot, selected, places]);

  // recentre on the selected pin: 0.6 s on the reference's circ-out curve (instant when reduced)
  useEffect(() => {
    const m = map.current;
    const mk = selected ? markers.current.get(selected) : null;
    if (!m || !mk) return;
    const z = Math.max(m.getZoom(), 15);
    const size = m.getSize();
    const pt = m.project(mk.getLatLng(), z);
    const target = m.unproject(L.point(pt.x, pt.y - size.y * (anchorY - 0.5)), z);
    const placeOverlay = () => m.fire("move");
    if (reducedMotion || z !== m.getZoom()) {
      m.setView(target, z, { animate: !reducedMotion });
      placeOverlay();
      return;
    }
    const from = m.getCenter();
    const p = { t: 0 };
    const tw = gsap.to(p, {
      t: 1,
      duration: 0.6,
      ease: "nb-circ",
      onUpdate: () => m.setView([from.lat + (target.lat - from.lat) * p.t, from.lng + (target.lng - from.lng) * p.t], z, { animate: false }),
    });
    placeOverlay();
    return () => {
      tw.kill();
    };
  }, [selected, anchorY, reducedMotion]);

  return (
    <div className={`nb-map ${reducedMotion ? "nb-rm" : ""} ${className}`} data-tiles={theme}>
      <div ref={el} className="nb-map__canvas" />
      <div ref={overlay} className="nb-map__overlay">
        {children}
      </div>
    </div>
  );
}
