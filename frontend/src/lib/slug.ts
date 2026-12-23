/** URL slug for a name ("South End" → "south-end", "Fig & Fennel" → "fig-and-fennel"). */
export const slug = (s: string) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
