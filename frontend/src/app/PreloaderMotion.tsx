/**
 * The preloader's GSAP timeline (design-lab/fx/14-scribble.js, intro + scribble only), loaded lazily by Preloader.tsx
 * so GSAP stays off the first-load path unless the preloader shows. Renders nothing: it animates the overlay's mask
 * path (DrawSVG + stroke width) and its 20 % wash through refs, inside a useGSAP context (reverted on unmount).
 * Lab timings scaled to a 1.5 s scribble: drawSVG "0% 100%" → "100% 100%" power2.inOut, stroke 31 % → 8 % of the
 * diagonal on the lab's thinning CustomEase, wash 0.2 → 0 linear. GSAP Standard "No Charge" License (ADR-012).
 */
import { useGSAP } from "@gsap/react";
import { gsap } from "gsap";
import { CustomEase } from "gsap/CustomEase";
import { DrawSVGPlugin } from "gsap/DrawSVGPlugin";
import { useEffect, useRef, type RefObject } from "react";

gsap.registerPlugin(useGSAP, CustomEase, DrawSVGPlugin);

const THIN = CustomEase.get("sp-pre-thin") ?? CustomEase.create("sp-pre-thin", "M0,0 C0.3,0 0.3,0.62 0.44,0.84 0.58,1 0.74,1 1,1");
/** pointers pass through to the app once this share of the scribble has run (the screen is mostly revealed) */
const THROUGH = 0.6;

export interface PreloaderMotionProps {
  scope: RefObject<HTMLDivElement | null>;
  path: RefObject<SVGPathElement | null>;
  tint: RefObject<SVGRectElement | null>;
  /** stroke width at the start and the end of the scribble (px in the overlay's viewBox) */
  sw0: number;
  sw1: number;
  /** the intro on the ground, then the scribble (s) */
  hold: number;
  erase: number;
  /** seconds already spent on the ground before this module arrived (the intro is shortened by that much) */
  elapsed: number;
  /** skipped: stop where it is (the overlay fades) */
  paused: boolean;
  onThrough: () => void;
  onComplete: () => void;
}

export default function PreloaderMotion(props: PreloaderMotionProps) {
  const tl = useRef<gsap.core.Timeline | null>(null);
  const cb = useRef(props);
  cb.current = props;

  useGSAP(() => {
    const { path: pathRef, tint: tintRef, sw0, sw1, hold, erase, elapsed } = cb.current;
    const path = pathRef.current, tint = tintRef.current;
    if (!path || !tint) return;
    tl.current = gsap.timeline({ onComplete: () => cb.current.onComplete() })
      .set(tint, { opacity: 1 }, 0)
      .set(path, { drawSVG: "0% 100%", attr: { "stroke-width": sw0 } }, 0)
      // the scribble: erase from its start, thin, and let the ground go
      .set(tint, { opacity: 0.2 }, hold)
      .to(tint, { opacity: 0, duration: erase, ease: "none" }, hold)
      .fromTo(path, { drawSVG: "0% 100%" }, { drawSVG: "100% 100%", duration: erase, ease: "power2.inOut" }, hold)
      .fromTo(path, { attr: { "stroke-width": sw0 } }, { attr: { "stroke-width": sw1 }, duration: erase, ease: THIN }, hold)
      .call(() => cb.current.onThrough(), [], hold + erase * THROUGH);
    tl.current.seek(Math.max(0, Math.min(hold, elapsed)));
    if (cb.current.paused) tl.current.pause();
  }, { scope: props.scope });

  useEffect(() => { if (props.paused) tl.current?.pause(); }, [props.paused]);
  return null;
}
