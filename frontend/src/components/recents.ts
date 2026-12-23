/**
 * Recent searches: kept in this browser's localStorage only (up to 5), never sent anywhere, cleared by the
 * "Clear recent searches" button. One store for every search field (the Search screen and the desktop top bar see
 * the same list at once). Every access is guarded (private windows and blocked storage just mean no recents).
 */
import { useCallback, useSyncExternalStore } from "react";

export interface Recent {
  kind: "q" | "hood" | "cuisine" | "place";
  /** the query text, neighborhood slug, cuisine group id or license no. */
  value: string;
  label: string;
}
const KEY = "safeplate-recent-searches";
const MAX = 5;

function read(): Recent[] {
  try {
    const raw = window.localStorage.getItem(KEY);
    const v: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(v)) return [];
    return v.filter((x): x is Recent =>
      !!x && typeof x === "object" && ["q", "hood", "cuisine", "place"].includes((x as Recent).kind)
      && typeof (x as Recent).value === "string" && typeof (x as Recent).label === "string"
      && (x as Recent).value.length <= 120 && (x as Recent).label.length <= 120).slice(0, MAX);
  } catch {
    return [];
  }
}
function write(list: Recent[]) {
  try {
    if (list.length) window.localStorage.setItem(KEY, JSON.stringify(list));
    else window.localStorage.removeItem(KEY);
  } catch { /* storage blocked: recents live for this page view only */ }
}

let current: Recent[] | null = null;
const listeners = new Set<() => void>();
const snapshot = () => (current ??= read());
const emit = () => listeners.forEach((l) => l());
function subscribe(l: () => void) {
  listeners.add(l);
  // another tab changed the list
  const onStorage = (e: StorageEvent) => { if (e.key === KEY || e.key === null) { current = read(); l(); } };
  window.addEventListener("storage", onStorage);
  return () => { listeners.delete(l); window.removeEventListener("storage", onStorage); };
}
const EMPTY: Recent[] = [];

export function useRecents() {
  const list = useSyncExternalStore(subscribe, snapshot, () => EMPTY);
  const add = useCallback((r: Recent) => {
    current = [r, ...snapshot().filter((x) => !(x.kind === r.kind && x.value === r.value))].slice(0, MAX);
    write(current);
    emit();
  }, []);
  const clear = useCallback(() => { current = []; write([]); emit(); }, []);
  return { list, add, clear };
}
