/**
 * F1a's curves (copied from src/fx/features/F1a/ease.ts; measured on REF-BF1a, Grab&Go store locator):
 * - card hover: authored CSS transition 1000 ms cubic-bezier(0.075, 0.82, 0.165, 1) on the photo scale (1 → 1.1)
 *   and the name's translateY (0 → -23.4 px); the sub-line's opacity 200 ms linear.
 * - phone store sheet: rises ~216 ms after the tap on a fitted cubic-bezier(0.382, 0.275, 0, 0.835) over ~318 ms;
 *   the dim layer finishes 0.5 → 1 on cubic-bezier(0.335, 0.961, 0.663, 0.998) over ~383 ms.
 * GSAP Standard "No Charge" License (ADR-012). GSAP drives the map glide, the info card and the sheet only.
 */
import { useGSAP } from "@gsap/react";
import { gsap } from "gsap";
import { CustomEase } from "gsap/CustomEase";

gsap.registerPlugin(useGSAP, CustomEase);

export const HOVER_CSS = "cubic-bezier(0.075, 0.82, 0.165, 1)";
export const HOVER_MS = 1000;
export const LIFT_PX = 23.4;

CustomEase.create("nb-circ", "M0,0 C0.075,0.82 0.165,1 1,1");
CustomEase.create("nb-sheet", "M0,0 C0.382,0.275 0,0.835 1,1");
CustomEase.create("nb-dim", "M0,0 C0.335,0.961 0.663,0.998 1,1");

export const SHEET = { delay: 0.216, duration: 0.318, dimLag: 0.016, dimRest: 0.383 };

/** mirror of a named ease (closing along the same path the sheet opened on) */
export function mirrored(name: string) {
  const e = gsap.parseEase(name);
  return (t: number) => 1 - e(1 - t);
}

export { gsap, useGSAP };
