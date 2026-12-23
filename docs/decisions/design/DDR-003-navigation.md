# DDR-003: Navigation (desktop and mobile)

- ID: DDR-003 · Status: Superseded by DDR-009 (2026-11-27), except option A (T05 Harbor Pill), kept as fx N00 · Date: 2026-11-26

## Context
Needs: primary sections (Nearby, Search, Insights, Following), an alerts badge, a search entry
point, and on phones one-thumb reach for "Check where I am". WCAG: focus never hidden behind
sticky bars (2.4.11), 44 px targets, landmarks with unique labels, badge counts in text.
Research: floating pill navs on 7 sites (T05), "Menu" pills on phones, plain-text navs (twks).

## Options considered (Style Lab → 1. Navigation)
1. **A Harbor Pill** (T05, T09, T08): floating pill that hides on scroll down and returns on
   scroll up (never while focused); docking "Check where I am" CTA; phone = logo + Menu pill
   opening a native modal dialog with staggered links. + most "award" feel, frees the screen.
   − hidden nav costs a scroll-up; menu adds a tap on phones.
2. **B Ledger Bar** (T14, T06, T09): plain-text links edge to edge with a sliding underline,
   mono data stamp, "/" search shortcut; phone = 5-item bottom tab bar with springing indicator.
   + most discoverable; tab bar is the iOS/Android norm. − least distinctive on desktop.
3. **C Inset Frame** (T12, T14, T09): app in an inset rounded frame with an icon rail; phone =
   floating dock with a raised Locate button. + strong identity, Locate always one tap. − rail
   uses horizontal space; frame gutter shrinks content on small laptops.

## Decision
Pending Rafay's pick (Phase 2).

## Consequences
- Sticky/fixed bars set `--sp-sticky-top/bottom` so `scroll-padding` keeps focus visible.
- Chosen nav becomes `src/components/AppNav*`; route changes move focus to the h1 and announce.

## Links
- frontend/src/style-lab/variants/nav/NavA–C.tsx · components/motion.tsx (useHideOnScroll)
- DESIGN_RESEARCH.md T05, T06, T09, T12, T14
