/**
 * The "Showing places near …" choice behind the location chip (kit.js K.location); the chip opens the /area picker
 * (src/screens/area, the lab's name pop). Any of Boston's neighborhoods from GET /neighborhoods, or "Your location".
 * Fenway is the default and stands for the demo "you are here" point, near Northeastern (src/data DEMO_POINT).
 * Any other neighborhood measures distances and walk times from its `center` (the average position of its active
 * places, from the API), falling back to the demo point while the list loads or when a neighborhood has no centre.
 * "Your location" asks the device once through the data layer's useGeolocation (per request only: never stored or
 * logged); a neighborhood choice lives in memory for this visit. Screens read it with useArea().
 */
import { useQuery } from "@tanstack/react-query";
import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { DEMO_ORIGIN, getApi, qk, useGeolocation, type Geolocation, type Origin } from "../data";

export interface AreaChoice { id: string; label: string; sub: string; kind: "here" | "neighborhood" }

/** the demo location (design-lab/ui/kit.js HERE = src/data DEMO_POINT) */
export const HERE = { lat: DEMO_ORIGIN.lat, lng: DEMO_ORIGIN.lng, area: "Fenway", near: "near Northeastern" } as const;

/**
 * The neighborhoods nearest the demo location, nearest first (the lab's roster centres). The chip no longer lists
 * these (the /area picker shows every neighborhood); Search's neighborhood facet still orders by them.
 */
export const AREA_CHOICES: AreaChoice[] = [
  { id: "here", label: "Your location", sub: "Used for this search only, never stored", kind: "here" },
  { id: "Fenway", label: "Fenway", sub: HERE.near, kind: "neighborhood" },
  { id: "Mission Hill", label: "Mission Hill", sub: "Neighborhood", kind: "neighborhood" },
  { id: "Back Bay", label: "Back Bay", sub: "Neighborhood", kind: "neighborhood" },
  { id: "South End", label: "South End", sub: "Neighborhood", kind: "neighborhood" },
  { id: "Roxbury", label: "Roxbury", sub: "Neighborhood", kind: "neighborhood" },
];

interface AreaState {
  /** the chosen choice id ("here" or a neighborhood name) */
  value: string;
  /** the neighborhood name to query, or null for "Your location" (query by distance from `origin`) */
  neighborhood: string | null;
  /** chip text: "Fenway" + "near Northeastern" */
  label: string;
  sub: string;
  /** the point distances and walk times are measured from: the device's after "Your location", a neighborhood's centre, else the demo point */
  origin: Origin;
  /** the device request's status + calm fallback message (null unless something went wrong) */
  geo: Pick<Geolocation, "status" | "message">;
  /** "here" (ask the device once) or a neighborhood name */
  setArea: (id: string) => void;
}

const Ctx = createContext<AreaState>({
  value: "Fenway", neighborhood: "Fenway", label: HERE.area, sub: HERE.near, origin: DEMO_ORIGIN,
  geo: { status: "idle", message: null }, setArea: () => {},
});
export const useArea = () => useContext(Ctx);

export function AreaProvider({ children }: { children: ReactNode }) {
  const [value, setValue] = useState<string>(HERE.area);
  const geo = useGeolocation();
  const { locate, useDemo, origin, status, message } = geo;
  const other = value !== "here" && value !== HERE.area;
  // the same cached list the /area picker shows (useNeighborhoods); only needed once another neighborhood is chosen
  const hoods = useQuery({ queryKey: qk.neighborhoods(), queryFn: () => getApi().neighborhoods(), staleTime: Infinity, enabled: other });
  const center = other ? (hoods.data?.items.find((n) => n.name === value)?.center ?? null) : null;

  const state = useMemo<AreaState>(() => {
    const setArea = (id: string) => {
      setValue(id);
      if (id === "here") locate();
      else useDemo();
    };
    const g = { status, message };
    if (value === "here") {
      const located = status === "located";
      return { value, neighborhood: located ? null : HERE.area, label: located ? "Your location" : HERE.area,
        sub: status === "locating" ? "finding you…" : located ? "used for this search only" : HERE.near, origin, geo: g, setArea };
    }
    if (value === HERE.area) return { value, neighborhood: value, label: value, sub: HERE.near, origin: DEMO_ORIGIN, geo: g, setArea };
    const at: Origin = center ? { lat: center.lat, lng: center.lng, label: `Centre of ${value}`, isDemo: false } : DEMO_ORIGIN;
    return { value, neighborhood: value, label: value, sub: "neighborhood", origin: at, geo: g, setArea };
  }, [value, origin, status, message, locate, useDemo, center]);
  return <Ctx.Provider value={state}>{children}</Ctx.Provider>;
}
