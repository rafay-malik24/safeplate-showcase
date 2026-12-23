/**
 * What the shell carries in history state (location.state.sp) to choose a navigation's motion:
 *   nav: "tab"  — a tab bar / rail / brand tap: cross-fade, the stack resets to that tab
 *   nav: "back" — Back with nothing under it (deep link): the new page slides in from the left
 *   zoom        — a card photo tapped (ZoomLink): on the phone the page grows out of that photo
 * Anything else is a stack push (slide in from the right on the phone, fade + rise on desktop).
 */
import type { To } from "react-router";

export type TabId = "home" | "nearby" | "search" | "following" | "insights" | "account";

export interface ZoomRect { x: number; y: number; w: number; h: number }
export interface ZoomOrigin {
  /** the origin card's id (data-zoom-origin), e.g. the license number: Back zooms into the same card */
  id: string;
  /** the photo's viewport rect at tap time */
  rect: ZoomRect;
  /** the tapped photo (already decoded), shown in the destination's skeleton hero */
  src?: string;
  srcSet?: string;
  /** the place name, shown in the destination's skeleton while it loads */
  name?: string;
}
export interface SpNavState { nav?: "tab" | "back"; zoom?: ZoomOrigin }

export function readSp(state: unknown): SpNavState {
  if (state && typeof state === "object" && "sp" in state) {
    const sp = (state as { sp: unknown }).sp;
    if (sp && typeof sp === "object") return sp as SpNavState;
  }
  return {};
}

/** merge our sp key into any state a caller passes */
export function withSp(state: unknown, sp: SpNavState): Record<string, unknown> {
  const base = state && typeof state === "object" ? (state as Record<string, unknown>) : {};
  return { ...base, sp: { ...readSp(state), ...sp } };
}

export type { To };
