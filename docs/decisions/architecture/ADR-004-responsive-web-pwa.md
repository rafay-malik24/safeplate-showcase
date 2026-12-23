# ADR-004: Responsive web app + PWA instead of native apps

- ID: ADR-004 · Status: Accepted · Date: 2026-11-26

## Context
SafePlate must work on desktop and phones ("check where I am" is a phone-first flow). Two
students, one semester, and the graded work is the database. App-store accounts cost money, and
native builds would add a second UI codebase.

## Options considered
1. **Native iOS + Android**: + best device integration. − two codebases, store review, fees.
2. **React Native / Expo**: + one codebase, native feel. − separate web app still needed for
   desktop; build tooling and device testing overhead; Leaflet/web map would need replacing.
3. **Responsive web app + PWA (vite-plugin-pwa)**: + one React codebase for desktop and mobile;
   installable to the home screen; geolocation via the browser; offline app shell. − iOS PWA limits
   (no background sync; web push only for installed apps); geolocation requires HTTPS off localhost.

## Decision
Responsive web app, mobile-first, installable as a PWA. Phone layouts are designed for phones
(bottom navigation, bottom sheets, 44 px targets), not squeezed desktop pages.

## Consequences
- Service worker caches only the app shell; never API responses with user data and never OSM
  tiles (tile policy, privacy).
- Alerts are in-app (inbox + badge); no push notifications in scope.
- HTTPS dev option (Phase 5) so geolocation can be tested on a phone over LAN.
- Accessibility (WCAG 2.2 AA) is tested at desktop and mobile widths.

## Links
- docs/ARCHITECTURE.md §4.7 · docs/ACCESSIBILITY.md · DDR-003, DDR-006
