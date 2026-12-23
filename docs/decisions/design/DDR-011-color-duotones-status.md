# DDR-011: Color system: duotones and status colors

- ID: DDR-011 · Status: Proposed · Date: 2026-11-27 · Supersedes DDR-001

## Context
Phase 1's five palettes were tasteful but timid. Phase 1B asks for simple, bold palettes informed by
the colors on the measured references (Effects catalog), with status colors as a separate system that
can never be mistaken for the brand accent.

## Options (lab: /fx → Color, each shown on a full hero + nav)
Duotones (two colors only; "Original" = color A ground + B ink, "Inverted" = B ground + A ink;
neutrals are tints of the two):
- **D1 Night Market** #0D0E0B / #CCF25C. Kind 50 (deep forest + soft lime), Opal (black + one yellow).
- **D2 Cobalt Press** #1228C9 / #F4F0E6. Apartments Comparison (deep cobalt on white), La boîte (one saturated blue-violet).
- **D3 Oxblood** #3A0C15 / #F7C9A2. BEINGS (near-black brown + peach), Agrumea (burgundy on cream).
Two + accent:
- **A1 Stainless** #E8EAE6 / #141618 + #FF5F1F (dark theme #FF7A45). Grab&Go orange, Workcation marker red, Butter ink.
- **A2 Back Bay** #F3ECDF / #23170F + #2A43FF (#8C9BFF). Delta espresso/sand, Odyssee cream, cobalt.
- **A3 Harbor Night** #D5E6DF / #0A1F22 + #5A3FD8 (#B4A6FF), dark-first. Polpharma teal, La boîte violet, Emotion lavender.
- **A4 Pistachio** #E3ECCB / #2B1030 + #D6336C (#FF7AA2). Kind 50's creams and greens, Emotion's deep ink.

## Decision (proposed; Rafay picks in the composer)
- Every token is derived from the base colors (src/design/palettes.ts) and gated by
  tests/contrast.spec.ts: text, muted text, accent text, on-color text ≥ 4.5:1; control borders, focus,
  status icons ≥ 3:1, in both themes (28/28 pass). Accent used as text gets its own `accentText` step
  when the raw accent fails 4.5:1 (A1 orange, A4 rose on light grounds).
- **Status system:** result badges are self-contained light "stickers" in both themes: status tint,
  icon in the solid status color, text label; shapes circle-check / triangle / octagon-x. Status colors
  appear nowhere else. One set per palette (scripts/status-colors.ts): statuses ≥ 12 OKLab ΔE apart
  under normal vision and protan/deutan/tritan simulation, and ≥ 15 ΔE from both theme accents. Pass is
  blue-teal (~225°), never lime or leaf green, so on D1 it can't read as "another accent".
- A yellow accent for A3 was tried and rejected: no status set could separate it from "conditional".

## Consequences
- + Bold, simple, reference-informed grounds; status meaning is constant and unmistakable.
- − Duotones put body text in the second brand color (e.g. lime on near-black); contrast passes but long
  reading in D1 is loud. Light stickers on dark grounds are deliberate (badge = printed label).

## Links
- frontend/src/design/{palettes.ts,status.generated.ts,color.ts} · frontend/scripts/status-colors.ts
- frontend/src/components/StatusBadge.tsx · /fx/palette/:id
