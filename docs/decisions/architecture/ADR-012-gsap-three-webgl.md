# ADR-012: GSAP + Three.js and the WebGL performance strategy

- ID: ADR-012 · Status: Accepted · Date: 2026-11-27

## Context
Phase 1 came out generic partly because of tool limits: no GSAP, transform/opacity only, WebGL
discouraged. Phase 1B rebuilds the effects library from measured award-winning references, most of
which use GSAP + ScrollTrigger (17 of 20 Phase 1 sites), Lenis (16/20) and Three.js/WebGL (13/20).
GSAP became free for commercial use, all plugins included, under its Standard "No Charge" License.

## Decision
- **GSAP 3.15 + all plugins** (ScrollTrigger, SplitText, Flip, Draggable, InertiaPlugin, CustomEase,
  MorphSVG, Observer…) under the Standard "No Charge" License: an approved exception to the
  MIT/ISC/BSD/Apache list, recorded in THIRD_PARTY_LICENSES.md. `@gsap/react` useGSAP for setup and
  cleanup (scope + contextSafe). CustomEase reproduces measured curves exactly.
- **Division of labor:** GSAP + ScrollTrigger for scroll choreography and timelines; Motion for
  component-level UI micro-interactions; never both on the same element.
- **Lenis wired to GSAP:** Lenis driven from gsap.ticker (autoRaf off), ScrollTrigger.update on every
  Lenis scroll, gsap.ticker.lagSmoothing(0), Lenis CSS included; not mounted under reduced motion.
- **Three.js (MIT)**, OGL or raw WebGL for shader/3D effects, imported only inside the component that
  uses it (lazy chunk). "Transform/opacity only" applies to DOM/CSS animation; canvas/WebGL may animate
  anything.
- **WebGL performance strategy:** start only when in view and pause off-screen or in a hidden tab
  (IntersectionObserver + visibilitychange); devicePixelRatio capped at 1 on phones and 1.5 on desktop;
  static poster when WebGL is unavailable, Save-Data is on, the device is low-power (≤ 4 cores or
  ≤ 2 GB), or motion is reduced; dispose geometries, materials, textures, render targets, the renderer
  and listeners on unmount. Canvases are aria-hidden with a text equivalent.
- **Performance target:** Lighthouse mobile performance ≥ 80 on the assembled landing page (was 90);
  accessibility stays 100.
- **License guardrail:** the license forbids using GSAP "in tools that allow users to build visual
  animations without code" that compete with Webflow. /fx/composer only picks pre-coded components,
  and its builder UI is still kept dev-only (excluded from production builds); no timeline, keyframe or
  easing editor will be added. If that ever changes, ask Webflow first.

## Consequences
- + Effects can match their references' behavior (scrub, pinning, inertia, split text, shaders).
- − Larger JS on effect-heavy pages (GSAP core ≈ 70 KB min, Three ≈ 600 KB min, both lazy), hence
  the 80 target and the poster/in-view/DPR rules. A non-OSI license in the dependency tree.
- `scripts/licenses.mjs` lists gsap and @gsap/react as approved exceptions.

## Links
- frontend/src/fx/kit/{gsap.ts,SmoothScroll.tsx,gate.ts} · frontend/src/fx/README.md
- https://gsap.com/standard-license (verified text quoted in research/fonts/LICENSES.md)
