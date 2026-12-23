# DDR-001: Color palette and status colors

- ID: DDR-001 · Status: Superseded by DDR-011 (2026-11-27) · Date: 2026-11-26

## Context
SafePlate is a food-safety tool: trustworthy and calm, never alarmist, with pass / conditional /
fail readable at a glance. WCAG 2.2 AA: text 4.5:1, UI/graphics 3:1, never color alone, and
distinguishable under color-vision deficiency (CVD). Research: winners use a warm off-white ground,
one deep ink, and one sparing saturated accent; no winner shows status colors (DESIGN_RESEARCH.md).

## Options considered (Style Lab → Palettes & type; light | dark minimums)
| # | Palette (base, base, accent) | Body text | Min text pair | Min UI pair | Pros / cons |
|---|---|---|---|---|---|
| 1 | Harbor #17324D #A7C8C2 #DB5A3C | 14.7 / 16.2 | 4.90 / 6.58 | 3.30 / 4.05 | + civic, calm, Boston harbor; − coral accent sits near warm status hues |
| 2 | Brownstone #5A3826 #F2E8D8 #3F63B5 | 14.5 / 15.9 | 5.73 / 7.51 | 3.68 / 4.19 | + warm, editorial; − brown can read muddy in dark mode |
| 3 | Broadsheet #141414 #F1EFE9 #3B35E0 | 16.0 / 16.7 | 5.82 / 6.65 | 3.63 / 4.03 | + most "award-site", highest contrast; − least food-warm |
| 4 | Pantry #5B2A4E #F5DC9C #3A88BC | 15.7 / 16.4 | 5.08 / 7.56 | 3.54 / 4.37 | + friendly, distinctive; − playful may undercut authority |
| 5 | Night Shift #161A3A #B9B3F2 #2EC4DE | 15.6 / 16.4 | 5.07 / 6.69 | 3.44 / 3.90 | + strong dark mode; − dark-first, light theme is secondary |

All 28 gated pairs per palette × theme pass (tests/contrast.spec.ts, 20/20 green).

## Status colors (shared by every palette on purpose)
Light: pass #0E7A82, conditional #B26C00, fail #7A1626; dark: #5CCFC4, #F5BE4F, #E0596A, plus
per-theme tints and label colors. Separated by lightness (conditional lightest, fail darkest) and
hue; minimum OKLab ΔE between any two is 13.8 (light) / 14.2 (dark) under normal vision,
protanopia, deuteranopia, and tritanopia (Machado 2009 simulation). Shapes differ too: circle-check,
triangle, octagon-x, always with a text label. Teal was kept out of brand hues because it is "pass".

## Decision
Pending Rafay's pick (Phase 2). Status system above is recommended regardless of palette.

## Consequences
- Chosen tokens become CSS variables in Phase 2 (DESIGN_SYSTEM.md); unchosen palettes are deleted.
- Any palette change must keep tests/contrast.spec.ts green.

## Links
- frontend/src/design/palettes.ts, color.ts · tests/contrast.spec.ts · DESIGN_RESEARCH.md "Colour"
