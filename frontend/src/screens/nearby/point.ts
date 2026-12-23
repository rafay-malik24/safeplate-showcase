/**
 * The point Home, Nearby and Help me choose measure from, following the location chip (useArea): the device
 * point after "Current location" (used for this request only, never stored), the demo point for Fenway, or the
 * centre of the chosen neighborhood's kitchens for any other neighborhood (design-lab/ui/nearby.js centroid), so
 * the screen always talks about the place the chip names. `point` is null while a neighborhood's centre loads.
 */
import { useMemo } from "react";
import { HERE, useArea } from "../../app";
import { useNeighborhoods, useSearch, type LatLng } from "../../data";

export interface AreaPoint {
  point: LatLng | null;
  /** "Fenway" / "Back Bay" / "your location" */
  label: string;
  /** the chip's sub line for copy ("near Northeastern", "neighborhood centre") */
  sub: string;
  /** measured from the device's own location */
  located: boolean;
  /** measured from a neighborhood's centre (no "you are here" dot) */
  centre: boolean;
}

export function useAreaPoint(): AreaPoint {
  const area = useArea();
  const hoods = useNeighborhoods();
  const located = area.value === "here" && area.geo.status === "located";
  const here = useMemo(() => ({ lat: area.origin.lat, lng: area.origin.lng }), [area.origin.lat, area.origin.lng]);
  const other = !located && area.neighborhood != null && area.neighborhood !== HERE.area;
  const id = other ? (hoods.data?.items.find((n) => n.name === area.neighborhood)?.id ?? null) : null;
  const q = useSearch(id ? { neighborhoods: [id], limit: 50 } : {}, { enabled: !!id });
  const centre = useMemo<LatLng | null>(() => {
    const pts = (q.data?.items ?? []).filter((p) => p.latitude != null && p.longitude != null);
    if (!id || !pts.length || q.isPlaceholderData) return null;
    return { lat: pts.reduce((a, p) => a + p.latitude!, 0) / pts.length, lng: pts.reduce((a, p) => a + p.longitude!, 0) / pts.length };
  }, [q.data, q.isPlaceholderData, id]);
  if (other) return { point: centre, label: area.neighborhood!, sub: "neighborhood centre", located: false, centre: true };
  return {
    point: here,
    label: located ? "your location" : HERE.area,
    sub: located ? "used for this search only, never stored" : HERE.near,
    located,
    centre: false,
  };
}
