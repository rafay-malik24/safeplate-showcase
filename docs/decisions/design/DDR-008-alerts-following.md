# DDR-008: Alerts and following

- ID: DDR-008 · Status: Proposed · Date: 2026-11-26

## Context
Users follow restaurants; the trigger (ADR-007) inserts an ALERT when a followed place fails. The
screen needs an unread/read inbox, the followed list, real empty states, and announcements for
"marked read" and badge counts (aria-live). Unread must not rely on color (text "New" + weight).

## Options considered (Style Lab → 5. Alerts & following)
1. **A Inbox** (T09, T07, T08): ARIA tabs (Alerts / Following) with counts; unread rows carry a
   dot and "New" label and re-sort smoothly when marked read; badge pops. + familiar, compact.
   − following is one tap away.
2. **B Digest** (T03, T14, T08): editorial digest grouped by date with mono timestamps; followed
   places as a semantic table (result, date, risk). + calm, readable, great for the report.
   − table needs horizontal scroll on narrow phones.
3. **C Watchlist Board** (T12, T06, T09): followed places as cards with last results as
   shape-coded dots (with a text sequence), alerts stacked on the side and dismissible.
   + everything at a glance. − most visual weight; two columns collapse on phones.

## Shared behavior
"Show empty state" toggle in each preview demonstrates the empty copy and call to action.
Follow buttons use aria-pressed with a spring press and a live announcement.

## Decision
Pending Rafay's pick (Phase 2).

## Consequences
- API: GET /me/alerts (items + unread), POST /me/alerts/:id/read, GET/POST/DELETE /me/follows;
  every query scoped by session user_id (SECURITY.md A7).

## Links
- variants/alerts/* · components/FollowButton.tsx · shared/src/api.ts · ADR-007 (Phase 3)
