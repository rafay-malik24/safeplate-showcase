# DDR-002: Typography

- ID: DDR-002 · Status: Superseded by DDR-012 (2026-11-27) · Date: 2026-11-26

## Context
Research: hero H1 72–110 px desktop / 36–60 px mobile, line-height 0.8–1.1, tracking −0.01 to
−0.05em, display weights 300–400 on 11 of 15 sites; body 15–16 px; serif display + neutral
grotesk on 6 sites. Winners use commercial faces; we need SIL OFL fonts, self-hosted (CSP
`'self'`), legible at 200% zoom, with tabular figures for scores and dates.

## Options considered (Style Lab → Palettes & type; Type picker A/B/C)
1. **A Editorial: Instrument Serif + Instrument Sans.** Stands in for PP Pangaia / Migra over
   Switzer / ABC Diatype. + closest to the research pattern; a designed pair; italic accent.
   − Instrument Serif has one weight, so it is display-only.
2. **B Grotesk: Bricolage Grotesque (600, −0.03em) + Geist.** Stands in for Aeonik / GT
   Standard. + product-like, personality via optical sizes; Geist is crisp at small sizes.
   − heavier display than the research norm (conservative swap: Inter Tight).
3. **C Humanist: Fraunces + Atkinson Hyperlegible Next.** Stands in for Roslindale / psTimes.
   + warmest; the body face was designed for low-vision legibility (a11y story for the report).
   − softest, least "tech".

## Type scale (proposed, all pairings)
Display clamp(2.75rem, 7vw, 6.5rem) at line-height 0.95; H2 2.25–3rem; body 1rem (16 px) at 1.5;
small 0.875rem; mono micro-labels 12 px caps, tracking 0.04em (T14 floor; research saw 10 px,
too small). Extreme tracking (−0.09em seen at Bulletproof) rejected for readability.

## Decision
Pending Rafay's pick (Phase 2).

## Consequences
- Phase 2 keeps only the chosen Fontsource packages (others uninstalled), finalizes the scale in
  DESIGN_SYSTEM.md, and decides whether to add Geist Mono for T14 (system mono for now).
- Fonts are OFL-1.1 (verified on npm/Fontsource); listed in THIRD_PARTY_LICENSES.md.

## Links
- frontend/src/design/typePairings.ts, src/styles/fonts.ts · DESIGN_RESEARCH.md "Typography"
