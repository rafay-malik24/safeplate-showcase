/**
 * Google Maps for the Nearby map, loaded only when that map first appears (never on other screens), once per page.
 * VITE_GOOGLE_MAPS_API_KEY (a browser key, restricted by referrer and to the Maps JavaScript API, with a daily
 * quota: docs/DEPLOY.md) turns it on; without a key, or when Google refuses the key (gm_authFailure) or the script
 * can't load, Nearby falls back to the Leaflet + OpenStreetMap map.
 *
 * One Map object is kept for the whole visit and moved between Nearby visits: each new Map is a billed map load,
 * so returning to Nearby costs nothing. A theme change makes a new one (the dark scheme is set at creation).
 */
const KEY: string | undefined = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || undefined;
/** cloud map style; DEMO_MAP_ID works for development, a real Map ID (free) for production */
export const MAP_ID: string = import.meta.env.VITE_GOOGLE_MAPS_MAP_ID || "DEMO_MAP_ID";

let failed = false;
let loading: Promise<void> | null = null;
const failureListeners = new Set<() => void>();

declare global {
  interface Window {
    gm_authFailure?: () => void;
    [k: `__spGmaps${string}`]: (() => void) | undefined;
  }
}

function fail() {
  failed = true;
  for (const f of failureListeners) f();
}

/** true when Nearby should try Google's map (a key is set and Google hasn't refused it this visit) */
export const googleMapsEnabled = () => !!KEY && !failed;

/** called once if Google refuses the key or the script fails, so a mounted map can switch to the fallback */
export function onGoogleMapsFailure(f: () => void): () => void {
  failureListeners.add(f);
  return () => failureListeners.delete(f);
}

export function loadGoogleMaps(): Promise<void> {
  if (!KEY || failed) return Promise.reject(new Error("Google Maps is off"));
  loading ??= new Promise<void>((resolve, reject) => {
    window.gm_authFailure = fail; // Google calls this when the key or referrer is refused
    const cb = `__spGmaps${Math.random().toString(36).slice(2)}` as const;
    window[cb] = () => {
      delete window[cb];
      resolve();
    };
    const s = document.createElement("script");
    s.src = `https://maps.googleapis.com/maps/api/js?${new URLSearchParams({ key: KEY, v: "weekly", loading: "async", callback: cb })}`;
    s.async = true;
    s.onerror = () => {
      loading = null;
      fail();
      reject(new Error("Google Maps couldn't load"));
    };
    document.head.append(s);
  });
  return loading;
}

interface Kept {
  scheme: "light" | "dark";
  div: HTMLDivElement;
  map: google.maps.Map;
}
let kept: Kept | null = null;

/** The visit's Map, moved into `host` (made on first use, or again when the colour scheme changed). */
export async function takeMap(host: HTMLElement, scheme: "light" | "dark", label: string): Promise<google.maps.Map> {
  await loadGoogleMaps();
  const { Map: GMap } = (await google.maps.importLibrary("maps")) as google.maps.MapsLibrary;
  await google.maps.importLibrary("marker");
  if (!kept || kept.scheme !== scheme) {
    const div = document.createElement("div");
    div.className = "nb-gmap";
    const map = new GMap(div, {
      mapId: MAP_ID,
      colorScheme: scheme === "dark" ? google.maps.ColorScheme.DARK : google.maps.ColorScheme.LIGHT,
      center: { lat: 42.3398, lng: -71.0892 },
      zoom: 14,
      disableDefaultUI: true,
      zoomControl: true,
      zoomControlOptions: { position: google.maps.ControlPosition.RIGHT_BOTTOM },
      clickableIcons: false, // Google's own places don't open popups over our pins
      gestureHandling: "auto",
      keyboardShortcuts: true,
    });
    kept = { scheme, div, map };
  }
  kept.div.setAttribute("role", "region");
  kept.div.setAttribute("aria-label", label);
  host.replaceChildren(kept.div);
  return kept.map;
}

/** Moves the kept map out of the page (it stays alive for the next Nearby visit). */
export function releaseMap(host: HTMLElement) {
  if (kept && kept.div.parentElement === host) kept.div.remove();
}
