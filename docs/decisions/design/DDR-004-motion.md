# DDR-004: Motion system

- ID: DDR-004 · Status: Superseded by DDR-009 and ADR-012 (2026-11-27) · Date: 2026-11-26

## Context
Motion must feel crafted but calm, use only approved licenses (no GSAP, no Motion+), animate
transform/opacity only, honor prefers-reduced-motion, never break keyboard scrolling, and keep
anything that moves > 5 s pausable (WCAG 2.2.2). Research measured 20 winners' timings (T02).

## Options considered
1. **CSS transitions only**: + zero JS. − no springs, layout/shared-element transitions, or
   scroll-linked values.
2. **GSAP + ScrollTrigger** (17/20 winners): + industry standard. − license not on our list.
3. **Motion (`motion/react`) + Lenis + CSS** for hovers: + MIT; springs, layout animations,
   `useScroll`, `useReducedMotion`; Lenis MIT, on 16/20 winners. − two libraries to learn.

## Proposed tokens (frontend/src/design/motion.ts)
- Durations: fast 200 ms, base 300 ms, slow 500 ms, reveal 800 ms (600 ms phones).
- Easing: ui (0.22,1,0.36,1); expo (0.16,1,0.3,1); reveal (0.19,1,0.22,1); std (0.4,0,0.2,1);
  inOut (0.65,0,0.35,1).
- Stagger: lists 50 ms (first 8 items), words 100 ms capped at ~0.6 s total (60 ms phones).
- Springs: pop 530/23 (~+16% overshoot, one per screen), press, layout 300/34, sheet 380/40.
- Lenis: lerp 0.1, syncTouch false (native touch), anchors on; root only on long pages (Home,
  Detail B); `data-lenis-prevent` on the map, sheets, inner scrollers, tickers.

## Reduced motion
Lenis unmounted; reveals render in place (`initial={false}`); springs and the ticker stop
(ticker becomes a static list); CSS animations/transitions clamp to 0.01 ms; map uses setView.

## Decision
Option 3. Tokens are Proposed until Phase 2 confirms them with the chosen variants.

## Consequences
- Every animated component checks `useReducedMotion()`; axe runs in both motion modes.
- Lenis must be re-verified in the manual checklist (Page Up/Down, anchors, focus scrolling).

## Links
- design/motion.ts, components/motion.tsx, SmoothScroll.tsx · DESIGN_RESEARCH.md T01–T03, T08–T10, T15
