/**
 * Place pictures. The City publishes no photos, so the API's `photoUrl` is null. Instead (Rafay, 2026-12-03:
 * "placeholder Unsplash images related to the type of cuisine"; no logos: trademarks, and a brand next to a fail):
 * - a place with a cuisine (from name keywords, about 60% of active places) shows that cuisine's licensed
 *   illustrative dish photo (Unsplash files in public/media, docs/IMAGE_CREDITS.md): decorative (alt=""), shared by
 *   every place with that cuisine, never presented as the place itself;
 * - a place whose name says nothing about its food gets a general restaurant-meal picture, rotated per place;
 * - when its latest result is a fail or a closure, a neutral room or kitchen-detail shot instead (never appetising
 *   food next to a failed inspection);
 * - the designed tile (initials) only if a picture fails to load. If the API ever sends a photoUrl, it wins.
 */
import type { EstablishmentSummary, ResultCategory } from "@safeplate/shared";
import { mediaById, type MediaId } from "../media/manifest";

/** cuisine group → its illustrative dish (the same picture as the Cuisine filter's tile) */
export const CUISINE_MEDIA: Readonly<Record<string, MediaId>> = {
  bakery: "croissants-baking-sheet", noodles: "pho-overhead", seafood: "sushi-salmon-pink", grill: "burger-fries-board",
  pizza: "pizza-slice-paper", mexican: "tacos-beef-cilantro", indian: "curry-steel-bowls", market: "bell-peppers-market",
  asian: "stir-fry-wok-noodles", italian: "pasta-tomato-basil", mediterranean: "falafel-hummus-plate",
  latin: "rice-beans-plantain", sandwiches: "deli-sandwich-board", salads: "salad-blue-bowl", dessert: "ice-cream-cones",
  bar: "beer-pints-bar",
};

/** A closer picture for some cuisine labels inside a group (a café is coffee, not a croissant). */
const CUISINE_LABEL_MEDIA: Readonly<Record<string, MediaId>> = {
  "Café": "latte-art-cup", "Bubble tea": "latte-art-cup", Diner: "brunch-plate-coffee", Seafood: "oysters-on-ice",
  Chinese: "dumplings-pan-fried", Dessert: "cannoli-orange", "Food store": "bell-peppers-market",
  // campus dining halls and cafés (Northeastern, BU, BC, Emerson, …): a generic dining hall, never a school's logo
  "Campus dining": "campus-dining-hall",
};

/**
 * Places whose name doesn't say what they serve ("Golden House", "Sullivan's"): a general restaurant-meal picture,
 * rotated per place so neighbouring cards differ. Illustrative only, like every picture here.
 */
const GENERIC: readonly MediaId[] = [
  "plated-entree-dish", "shared-plates-table", "soup-bowl-bread", "brunch-plate-coffee", "table-setting-glassware",
];

/** Neutral room / kitchen-detail shots for a place whose latest result is a fail or a closure. */
const NEUTRAL: readonly MediaId[] = ["table-detail-wood", "teal-banquette", "ladles-steel-rack", "canisters-labeled"];
const SOMBER: ReadonlySet<ResultCategory> = new Set<ResultCategory>(["fail", "closed"]);

type PhotoInput = Pick<EstablishmentSummary, "licenseNo" | "latestResult"> &
  Partial<Pick<EstablishmentSummary, "photoUrl" | "cuisineGroup" | "cuisine">>;

const pick = (licenseNo: string, list: readonly MediaId[]) => list[(parseInt(licenseNo.replace(/\D/g, ""), 10) || 0) % list.length]!;

/**
 * The illustrative picture for a place (a manifest id): its own photo if the API ever sends one; a neutral room
 * after a fail or closure (never appetising food next to a failed inspection); else its cuisine's dish (label,
 * then group); else a general restaurant-meal picture. Null only if a manifest id were missing (→ designed tile).
 */
export function placeMediaId(p: PhotoInput): MediaId | null {
  const own = mediaIdFromPhotoUrl(p.photoUrl);
  if (own) return own;
  if (p.latestResult && SOMBER.has(p.latestResult.category)) return pick(p.licenseNo, NEUTRAL);
  const dish = (p.cuisine ? CUISINE_LABEL_MEDIA[p.cuisine] : undefined) ?? (p.cuisineGroup ? CUISINE_MEDIA[p.cuisineGroup] : undefined);
  return dish ?? pick(p.licenseNo, GENERIC);
}

export interface PhotoSources { src: string; srcSet?: string }

/** Responsive WebP renditions of a manifest photo (up to 1440 px). */
export function mediaSources(id: MediaId | string, maxW = 1440): PhotoSources | null {
  const m = mediaById(id);
  if (!m || m.kind !== "photo") return null;
  const widths = m.sizes.filter((w) => w <= maxW);
  if (!widths.length) return null;
  const mid = widths.includes(960) ? 960 : widths[widths.length - 1]!;
  return { src: `${m.src}-${mid}.webp`, srcSet: widths.map((w) => `${m.src}-${w}.webp ${w}w`).join(", ") };
}

/** A place's picture as img src/srcset, or null → PlacePhoto's designed tile. */
export function placePhoto(p: PhotoInput | null | undefined): PhotoSources | null {
  if (!p) return null;
  const id = placeMediaId(p);
  if (id) return mediaSources(id);
  return p.photoUrl ? { src: p.photoUrl } : null;
}

/** The Restaurant hero uses the same rule as the cards (the dish after a pass, a neutral room after a fail). */
export const heroMediaId = placeMediaId;

/** The manifest id behind a /media URL ("/media/pho-overhead-960.webp" → "pho-overhead"), or null. */
export function mediaIdFromPhotoUrl(url: string | null | undefined): MediaId | null {
  if (!url) return null;
  const m = /^\/media\/([a-z0-9-]+?)-\d+\.(?:webp|avif)$/.exec(url);
  const item = m ? mediaById(m[1]!) : undefined;
  return item && item.kind === "photo" ? item.id : null;
}
