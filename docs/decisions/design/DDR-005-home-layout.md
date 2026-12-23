# DDR-005: Home / landing layout

- ID: DDR-005 · Status: Superseded by DDR-009 (2026-11-27) · Date: 2026-11-26

## Context
Home must state the value in one line, offer "Check where I am" (location requested only on tap),
show a peek of nearby results, and credit the data. It is the showcase for Lenis and
scroll-linked reveals, yet must stay fast (Lighthouse mobile ≥ 90) and calm.

## Options considered (Style Lab → 2. Home)
1. **A Editorial Calm** (T01, T03, T04, T11): serif promise revealed word by word; original
   plate-as-map illustration drifts/scales with scroll; "how a result is built" stepper with a
   scroll-filled rule; three-card peek. + most trustworthy, explains the data. − slower to reach
   results; illustration needs care to stay light.
2. **B Live Ticker** (T01, T10, T06, T14): counting stats, pausable ticker of latest results,
   bento grid of nearby places. + most "alive", data-forward. − ticker adds motion that must be
   paused/disabled; stats must be real in Phase 5 (marked as samples now).
3. **C Neighborhood Postcard** (T01, T12, T04, T13): inset frame, circular "Check where I am"
   badge whose ring of text turns with scroll, neighborhood chips, cursor label over cards.
   + most personality and local flavor. − cursor label is desktop-only flourish.

## Decision
Pending Rafay's pick (Phase 2).

## Consequences
- Home is the only page with page-wide scroll effects; others use on-enter reveals only.
- No stock photos; illustrations are original SVG. Stats come from the API in Phase 5.

## Links
- frontend/src/style-lab/variants/home/HomeA–C.tsx · DESIGN_RESEARCH.md T01, T03, T04, T10–T13
