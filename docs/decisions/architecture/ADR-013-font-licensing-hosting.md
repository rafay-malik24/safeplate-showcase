# ADR-013: Font licensing and hosting

- ID: ADR-013 · Status: Accepted · Date: 2026-11-27

## Context
Phase 1B replaces the three Phase 1 pairings with six (DDR-012) drawn from Fontshare (ITF),
Collletttivo and the less-common corners of Google Fonts. Each font's actual license file was read
(research/fonts/REPORT.md, LICENSES.md). Five pairings are fully SIL OFL 1.1; pairing 4 uses Zodiak
and Switzer from Fontshare under the ITF Free Font License 2.0.

## Decision
- **OFL fonts** are self-hosted from our origin: Fontsource npm packages where they exist; otherwise the
  official woff2 from the foundry's repository committed with its OFL.txt (Sprat, Collletttivo repo at
  commit bdf9c50, sha256 recorded in REPORT.md).
- **ITF FFL fonts are never committed.** The license allows self-hosting for our own sites but forbids
  making the files available through a "repository … or publicly accessible servers", and forbids
  subsetting and format conversion. They load from Fontshare's CSS API (one `<link>` per family,
  injected only when pairing 4 is shown). CSP adds `style-src https://api.fontshare.com` and
  `font-src https://cdn.fontshare.com` (SECURITY.md H1). Each request discloses the visitor's IP to
  Fontshare; the privacy page will say so if pairing 4 is chosen.
- Skipped: anything personal-use-only, trial, or unclear (e.g. Pangram Pangram's free cuts).
- Every font, its designer, license and source is listed in docs/THIRD_PARTY_LICENSES.md.

## Consequences
- + Five of six pairings keep the CSP font policy `'self'`; no third-party requests unless pairing 4 is
  chosen. − Pairing 4 adds a third-party dependency and two CSP hosts; dropping it removes both.
- Fonts load per pairing on demand (≈ 100–230 KB each), never all at once.

## Links
- frontend/src/design/typePairings.ts · frontend/public/fonts/sprat/ · research/fonts/
