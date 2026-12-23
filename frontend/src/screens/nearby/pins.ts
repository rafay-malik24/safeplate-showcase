/** Map pin markup shared by the Leaflet and Google maps: static SVG strings only, never business data. */
import type { ResultCategory } from "@safeplate/shared";

/** status shapes in a 24-unit box: circle + check, triangle + !, octagon + x; closed = square + bar. Static markup only. */
const GLYPH: Record<ResultCategory | "none", string> = {
  pass: '<circle cx="12" cy="12" r="10" fill="var(--ui-pass)"/><path d="M7.4 12.4l3.1 3.1 6.1-6.5" fill="none" stroke="var(--ui-pass-bg)" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>',
  conditional: '<path d="M12 2.2L22.4 20.6H1.6z" fill="var(--ui-cond)" stroke="var(--ui-cond)" stroke-width="1.5" stroke-linejoin="round"/><path d="M12 8.8v5.6" stroke="var(--ui-cond-bg)" stroke-width="2.6" stroke-linecap="round"/><circle cx="12" cy="17.5" r="1.5" fill="var(--ui-cond-bg)"/>',
  fail: '<path d="M8 1.6h8l6.4 6.4v8L16 22.4H8L1.6 16V8z" fill="var(--ui-fail)"/><path d="M8.4 8.4l7.2 7.2M15.6 8.4l-7.2 7.2" stroke="var(--ui-fail-bg)" stroke-width="2.6" stroke-linecap="round"/>',
  closed: '<rect x="2.5" y="2.5" width="19" height="19" rx="4" fill="var(--ui-muted)"/><path d="M7 12h10" stroke="var(--ui-surface)" stroke-width="2.6" stroke-linecap="round"/>',
  other: '<circle cx="12" cy="12" r="10" fill="var(--ui-muted)"/><circle cx="12" cy="12" r="2.4" fill="var(--ui-surface)"/>',
  none: '<circle cx="12" cy="12" r="10" fill="none" stroke="var(--ui-muted)" stroke-width="2.4"/>',
};

export const pinSvg = (cat: ResultCategory | null) =>
  `<svg viewBox="0 0 36 48" width="36" height="48" aria-hidden="true" focusable="false">` +
  `<path class="nb-pin-body" d="M18 46.5C14.6 39.6 2 30.4 2 18a16 16 0 0 1 32 0c0 12.4-12.6 21.6-16 28.5z" stroke="var(--ui-surface)" stroke-width="2"/>` +
  `<circle cx="18" cy="18" r="12.5" fill="var(--ui-surface)"/>` +
  `<g transform="translate(6 6)">${GLYPH[cat ?? "none"]}</g></svg>`;

/** "You are here": a dot in a soft halo (30 × 30, centred on the point). */
export const YOU_SVG =
  '<svg viewBox="0 0 32 32" width="30" height="30" aria-hidden="true" focusable="false"><circle cx="16" cy="16" r="14" fill="var(--ui-primary)" opacity=".22"/><circle cx="16" cy="16" r="7" fill="var(--ui-primary)" stroke="var(--ui-surface)" stroke-width="3"/></svg>';
