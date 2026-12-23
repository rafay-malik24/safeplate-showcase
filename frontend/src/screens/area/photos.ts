/**
 * The two decorative photos that pop beside each neighborhood's name (design-lab/fx/28-name-pop.js HOODS): a place
 * shot only where it is that place, otherwise a neutral room or plate (no cuisine stereotypes). The lab's twelve pairs
 * as-is (its "Seaport" is the City's South Boston Waterfront); the other ten neighborhoods get neutral rooms and plates
 * that no other name uses. Photos: frontend/public/media via the manifest (docs/IMAGE_CREDITS.md).
 */
import type { MediaId } from "../../media/manifest";

export const HOOD_PHOTOS: Readonly<Record<string, readonly [MediaId, MediaId]>> = {
  // the lab's pairs
  "Allston": ["bistro-tables-plants", "bagels-stacked"],
  "Back Bay": ["boston-mansard-rowhouse", "table-setting-glassware"],
  "Beacon Hill": ["beacon-hill-acorn-street", "croissants-baking-sheet"],
  "Charlestown": ["boston-gas-lamp", "sourdough-crumb"],
  "Dorchester": ["teal-banquette", "salad-blue-bowl"],
  "Downtown": ["ladles-steel-rack", "sushi-salmon-pink"],
  "East Boston": ["boston-harbor-dusk", "eggs-carton-grid"],
  "Fenway": ["table-detail-wood", "pizza-slice-paper"],
  "Jamaica Plain": ["basil-leaves", "curry-steel-bowls"],
  "North End": ["canisters-labeled", "clam-chowder"],
  "South Boston Waterfront": ["oysters-on-ice", "lemons-on-linen"],
  "South Boston": ["bell-peppers-market", "spice-tin"],
  // the rest of the City's 22: neutral kitchens, rooms and plates
  "Brighton": ["gloved-hands-prep", "brunch-plate-coffee"],
  "Chinatown": ["handwash-steel-sink", "latte-art-cup"],
  "Hyde Park": ["burger-fries-board", "plated-entree-dish"],
  "Mattapan": ["shared-plates-table", "pasta-tomato-basil"],
  "Mission Hill": ["deli-sandwich-board", "ice-cream-cones"],
  "Roslindale": ["soup-bowl-bread", "falafel-hummus-plate"],
  "Roxbury": ["stir-fry-wok-noodles", "cannoli-orange"],
  "South End": ["beer-pints-bar", "dumplings-pan-fried"],
  "West End": ["thermometer-in-pot", "pho-overhead"],
  "West Roxbury": ["tacos-beef-cilantro", "rice-beans-plantain"],
};

/** a neighborhood the list doesn't know yet: a neutral room and plate */
const FALLBACK: readonly [MediaId, MediaId] = ["table-detail-wood", "plated-entree-dish"];

export const photosFor = (name: string): readonly [MediaId, MediaId] => HOOD_PHOTOS[name] ?? FALLBACK;
