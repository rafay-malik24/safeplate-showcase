# DDR-006: Nearby map + list and the bottom-sheet interaction

- ID: DDR-006 · Status: Proposed · Date: 2026-11-26

## Context
"Check where I am" shows nearby restaurants on an OpenStreetMap map with a list. Leaflet is weak
with screen readers, so the list must be a full equivalent (same items, same info). Phones use a
bottom sheet that drags AND has Expand/Collapse buttons (WCAG 2.5.7). Tiles: attribution
visible, no caching or prefetch. react-leaflet was rejected (Hippocratic-2.1 license); we wrap
Leaflet (BSD-2) ourselves.

## Options considered (Style Lab → 3. Nearby)
1. **A Split Ledger** (T08, T06, T09): list beside a sticky map; filter chips pop. + clearest,
   best for keyboard users. − map is smaller on laptops.
2. **B Map First** (T05, T07, T14): full-bleed map, floating search pill, glass results panel;
   a picked row morphs into a detail card (shared layout). + most immersive. − panel covers part
   of the map; glass needs solid fallback for contrast.
3. **C Walking Rings** (T11, T09, T08): results grouped by distance on a stepper rule, radius
   buttons (no slider), count pops. + answers "what's close" fastest. − grouping adds scanning.

## Shared behavior (all variants)
Markers are focusable buttons named "Name, Status, distance" with distinct shapes; selecting a
row or marker highlights both and flies the map (setView under reduced motion). Sheet: peek /
half / full snaps, spring 380/40, native inner scroll, sets `--sp-sticky-bottom`. Overlapping
markers fall under WCAG 2.5.8's "equivalent" exception (list rows are 44 px targets).

## Decision
Pending Rafay's pick (Phase 2). Phase 5 may add marker clustering (MIT) for dense areas.

## Consequences
- Tile URL lives in config (ADR-011, Phase 5); Referrer-Policy keeps a Referer for OSM.
- Location is used per request only, never stored or logged (SECURITY.md L1).

## Links
- components/MapView.tsx, LazyMap.tsx, BottomSheet.tsx · variants/nearby/* · DESIGN_RESEARCH.md T05–T11, T14
