# DDR-012: Typography sources and pairings

- ID: DDR-012 · Status: Proposed · Date: 2026-11-27 · Supersedes DDR-002

## Context
Phase 1 used the usual Google defaults. Phase 1B sources type from Fontshare (ITF), Collletttivo,
Velvetyne, Uncut, Use & Modify, the League of Moveable Type and the less-common corners of Google
Fonts, checked in use (Fonts In Use, Typewolf) and against the commercial faces on the references,
with every license file read (research/fonts/REPORT.md). Inter, Roboto, Poppins, Montserrat and Open
Sans, and current AI/SaaS defaults, were avoided.

## Options (lab: /fx → Type, specimen per pairing at /fx/type/:id)
1. **Public Record**: Newsreader (opsz 6–72) / Radio Canada / Commit Mono. Stands in for psTimes + Basel, Pangaia + Switzer.
2. **City Signal**: Big Shoulders (uppercase) / Public Sans / Atkinson Hyperlegible Mono. Stands in for FK Screamer, Trade Gothic.
3. **Kinetic Gothic**: Science Gothic (wdth 50–200, wght, slnt, contrast axis) / Schibsted Grotesk / Martian Mono. The variable showpiece.
4. **Swiss Grail**: Zodiak / Switzer / Fragment Mono. Switzer is the face on Grail and Lidar (Awwwards SOTD 2026). ITF FFL via Fontshare.
5. **Sharp Plate**: Sprat (wght 10–200, wdth 100–200; Collletttivo) / Host Grotesk / Commit Mono. Stands in for Migra, Pangaia, Roslindale.
6. **Long Read**: Commissioner (FLAR + VOLM axes) / Literata / Atkinson Hyperlegible Mono. Warm, explanatory.

## Decision (proposed; Rafay picks in the composer)
- All OFL except pairing 4 (ITF FFL 2.0, served from Fontshare, ADR-013).
- Fonts load per pairing on demand (≈ 100–230 KB). Tabular figures only on numeric cells; data in the
  body face or mono where the display face lacks them (Big Shoulders, Zodiak, Sprat, Commissioner).
- `.fx-display` applies the pairing's family, weight, tracking, leading, case, stretch and variation.

## Consequences
- + Distinctive, licensed, variable-axis type for kinetic effects; mono for IDs/dates on every pairing.
- − Sprat and Science Gothic have quirky axes (documented in typePairings.ts notes); pairing 4 needs
  two CSP hosts.

## Links
- frontend/src/design/typePairings.ts · research/fonts/REPORT.md · docs/THIRD_PARTY_LICENSES.md (Fonts)
