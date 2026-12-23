/**
 * Client-side helpers over API rows (no fetching): distances and walk time from a point the user chose, the
 * Cuisine filter's groups, the re-rank finder's food groups and risk bands. ("Passed again after a fail" is the API's
 * /insights/recovery?kind=improved.)
 * Locations passed in are used for the calculation only; nothing here stores or logs them.
 */
import type { EstablishmentSummary } from "@safeplate/shared";
import { CUISINE_GROUPS, type CuisineGroupId } from "./mock/roster";

export { CUISINE_GROUPS, type CuisineGroupId };
export interface LatLng {
  lat: number;
  lng: number;
}

/** The demo "you are here": Huntington Ave near Northeastern, Fenway (design-lab/ui/kit.js HERE). Never a real user's location. */
export const DEMO_POINT: LatLng = { lat: 42.3398, lng: -71.0892 };

/** Great-circle meters, like MySQL ST_Distance_Sphere (sphere radius 6,370,986 m). */
export function distanceM(a: LatLng, b: LatLng): number {
  const R = 6_370_986;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const s = Math.sin(toRad(b.lat - a.lat) / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(toRad(b.lng - a.lng) / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** Meters from `from` to a place: the nearby row's own distanceM when there is no point, else computed; null without coordinates. */
export function placeDistanceM(p: Pick<EstablishmentSummary, "latitude" | "longitude"> & { distanceM?: number }, from?: LatLng | null): number | null {
  if (!from) return p.distanceM ?? null;
  if (p.latitude == null || p.longitude == null) return null;
  return distanceM(from, { lat: p.latitude, lng: p.longitude });
}

/** Walking minutes (fx 21): straight line × 1.25 street factor at 80 m a minute, at least 1. */
export const walkMinutes = (meters: number) => Math.max(1, Math.round((meters * 1.25) / 80));

/** The re-rank finder's craving groups (fx 21 FOOD_OF), from the API's cuisineGroup. */
export type FoodGroup = "noodles" | "bakery" | "seafood" | "other";
export const foodGroupOf = (p: Pick<EstablishmentSummary, "cuisineGroup">): FoodGroup =>
  p.cuisineGroup === "noodles" || p.cuisineGroup === "bakery" || p.cuisineGroup === "seafood" ? p.cuisineGroup : "other";
export const FOOD_GROUPS: readonly { id: FoodGroup | "any"; label: string }[] = [
  { id: "noodles", label: "Noodles" }, { id: "bakery", label: "Bakery & café" }, { id: "seafood", label: "Seafood" }, { id: "any", label: "Anything" },
];

export const cuisineGroupLabel = (id: string | null | undefined) => CUISINE_GROUPS.find((g) => g.id === id)?.label ?? null;

/** Risk bands (design-lab/app.js BANDS): SafePlate's estimate, 0–100, lower is better. */
export const RISK_BANDS = [
  { from: 0, to: 19, word: "Very low" }, { from: 20, to: 39, word: "Low" }, { from: 40, to: 59, word: "Moderate" },
  { from: 60, to: 79, word: "Elevated" }, { from: 80, to: 100, word: "High" },
] as const;
export const riskBandOf = (score: number) => RISK_BANDS.find((b) => score <= b.to) ?? RISK_BANDS[RISK_BANDS.length - 1];
