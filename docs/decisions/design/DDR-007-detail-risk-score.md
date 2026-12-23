# DDR-007: Restaurant detail and the risk-score visualization

- ID: DDR-007 · Status: Proposed · Date: 2026-11-26

## Context
Detail shows the latest result (always dated), SafePlate's 0–100 risk estimate (labeled as our
estimate, with "How we calculate this"), the inspection timeline, violations grouped by severity,
follow, reviews (clearly separate from inspections), and other chain locations. The gauge must
reach 3:1 against its neighbors and carry a text alternative with the number (WCAG 1.1.1).

## Options considered (Style Lab → 4. Restaurant detail)
1. **A Report Card** (T03, T09, T07): name rises in, status pops, semicircle gauge sweeps to the
   score; clickable timeline crossfades the violation list in place. + result-first, scannable.
   − gauge reads as a "speedometer" (higher = worse must be stated).
2. **B Ledger** (T01, T11, T14): sticky summary with mono record labels and a banded ruler
   (Low / Moderate / Elevated / High); every inspection listed with a scroll-filled rule.
   + most complete record, best for the report. − long page on phones.
3. **C Bento** (T06, T08, T09): cards for ring score, latest result, history dots, violations,
   chain comparison bars, reviews. + dashboard overview, chain comparison built in. − dense.

## Visualization notes
All three use `--sp-primary` for the meaningful arc/bar (≥ 3:1 in every palette) and a hidden
sentence: "SafePlate risk estimate: 64 out of 100, elevated. Lower is better. Based on violation
severity, recency, and repeat failures over the last 24 months." Bands: <25 low, <50 moderate,
<75 elevated, ≥75 high (to be calibrated with real data in Phase 3, ADR-006).

## Decision
Pending Rafay's pick (Phase 2). Gauge, ruler, and ring can be mixed with any layout.

## Consequences
- v_risk_score supplies the number; the UI never recomputes it (ADR-002).
- Severity shown as text + pips (Critical / Major / Minor), never color alone.

## Links
- components/risk.tsx, inspection.tsx · variants/detail/* · ARCHITECTURE.md §4.4
