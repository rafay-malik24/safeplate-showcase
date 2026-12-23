/** Runtime configuration. Tile provider is configurable so we can switch if usage grows (4.10). */
export const MAP_TILE_URL: string =
  import.meta.env.VITE_MAP_TILE_URL ?? "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
export const MAP_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

export const DATASETS = {
  inspections: "https://data.boston.gov/dataset/food-establishment-inspections",
  licenses: "https://data.boston.gov/dataset/active-food-establishment-licenses",
} as const;
