/**
 * The navigation stack (port of design-lab/app-ui.js openIn / popIn / settleFrame).
 *
 * Every history entry the user moves through becomes a page LAYER in the stage. Pages below the top stay mounted
 * but hidden (visibility + inert), so Back returns to them exactly as they were: scroll position, open panels,
 * carousel offsets, the card you tapped. Each layer freezes its own route element and location (useLocation in a
 * hidden page keeps reporting that page's URL). Motion (motion/react animate(), WAAPI-accelerated transform +
 * opacity only):
 *   phone   push = iOS slide (new in from the right, old drifts to -30 % under a dim), Back = the reverse;
 *           a ZoomLink tap = the page grows out of the card photo, Back shrinks into it (when on screen);
 *           tab = cross-fade with a tiny scale; Back with nothing under it = the new page slides in from the left
 *   desktop push = fade + rise 10 px; Back = fade out; tab = cross-fade
 *   reduced motion (OS or in-app) = instant
 *   phone edge swipe (design-lab/app-ui.js edge()): drag from the left edge of a pushed page and the page follows the
 *           finger with the one under it sliding back in; let go past 35 % (or with a flick) and it pops from where
 *           it is, else it settles back. A tap on the edge strip goes to whatever is under it. It is a shortcut only:
 *           every pushed page has a Back button (MobileHeader / PushedBack), and browser Back works.
 * A change of only the query string or hash on the same path updates the top page in place (filters, tabs).
 * After a navigation, focus moves to the new page's h1 (once it exists) and the title is announced politely;
 * after Back, focus returns to the control you left from.
 */
import { animate, type AnimationPlaybackControls, type DOMKeyframesDefinition } from "motion/react";
import { Component, createContext, Suspense, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ErrorInfo, type FocusEvent, type ReactNode, type RefObject } from "react";
import { flushSync } from "react-dom";
import { UNSAFE_LocationContext, useLocation, useMatches, useNavigate, useNavigationType, useOutlet, type Location, type NavigationType } from "react-router";
import { useAnnounce } from "../../lib/announce";
import { useIsDesktop } from "../../lib/useMedia";
import { cx } from "../../ui/cx";
import { ErrorState } from "../../ui/EmptyState";
import { PageSkeleton } from "../../ui/Skeleton";
import { clipFrames, EASE_CSS_IN, EASE_CSS_OUT, EASE_IOS, EASE_OUT, MAX_STACK, MS, sec } from "../motion";
import { useReduceMotion } from "../preferences";
import { docTitle, preloadScreens, screenById, TAB_ROOT, type ScreenRoute } from "../routes";
import { LayerContext, type LayerInfo } from "./layer";
import { readSp, type TabId, type ZoomOrigin } from "./state";

type Kind = "init" | "push" | "zoom" | "pop" | "unzoom" | "tab" | "replace" | "back-new" | "forward";
interface Layer {
  id: number;
  key: string;
  location: Location;
  navType: NavigationType;
  element: ReactNode;
  tab: TabId;
  zoom: ZoomOrigin | null;
  meta: ScreenRoute;
}
interface Tr { seq: number; kind: Kind; inId: number; outId: number | null }
interface St { key: string; idx: number; stack: Layer[]; leaving: Layer[]; tr: Tr | null }
interface Pending { outlet: ReactNode; meta: ScreenRoute; navType: NavigationType }

const histIdx = () => { const s = window.history.state as { idx?: number } | null; return typeof s?.idx === "number" ? s.idx : 0; };
let trSeq = 0;

function computeNext(prev: St, loc: Location, p: Pending, idx: number, nextId: () => number): St {
  const top = prev.stack[prev.stack.length - 1]!;
  const sp = readSp(loc.state);
  const base = { key: loc.key, idx };
  const mk = (tab: TabId, zoom: ZoomOrigin | null = null): Layer => ({ id: nextId(), key: loc.key, location: loc, navType: p.navType, element: p.outlet, tab, zoom, meta: p.meta });
  const tr = (kind: Kind, inId: number, outId: number | null): Tr => ({ seq: ++trSeq, kind, inId, outId });

  // same page, new query/hash (filters, in-page anchors): update the top layer in place, no motion
  if (loc.pathname === top.location.pathname && !sp.nav && !sp.zoom) {
    const updated: Layer = { ...top, key: loc.key, location: loc, navType: p.navType, element: p.outlet };
    return { ...base, stack: [...prev.stack.slice(0, -1), updated], leaving: prev.leaving, tr: prev.tr };
  }
  if (p.navType === "POP") {
    const i = prev.stack.findIndex((l) => l.key === loc.key);
    if (i >= 0 && i < prev.stack.length - 1) {
      const under = prev.stack[i]!;
      return { ...base, stack: prev.stack.slice(0, i + 1), leaving: [top], tr: tr(top.zoom && i === prev.stack.length - 2 ? "unzoom" : "pop", under.id, top.id) };
    }
    if (idx < prev.idx) {
      const l = mk(p.meta.tab ?? "home");
      return { ...base, stack: [l], leaving: [top], tr: tr("back-new", l.id, top.id) };
    }
    const l = mk(p.meta.tab ?? top.tab);
    return { ...base, stack: [...prev.stack, l].slice(-MAX_STACK), leaving: [], tr: tr("forward", l.id, top.id) };
  }
  if (sp.nav === "tab" || sp.nav === "back") {
    const l = mk(p.meta.tab ?? "home");
    return { ...base, stack: [l], leaving: [top], tr: tr(sp.nav === "tab" ? "tab" : "back-new", l.id, top.id) };
  }
  if (p.navType === "REPLACE") {
    const l = mk(top.tab);
    return { ...base, stack: [...prev.stack.slice(0, -1), l], leaving: [top], tr: tr("replace", l.id, top.id) };
  }
  const l = mk(top.tab, sp.zoom ?? null);
  return { ...base, stack: [...prev.stack, l].slice(-MAX_STACK), leaving: [], tr: tr(sp.zoom ? "zoom" : "push", l.id, top.id) };
}

/* ------------------------------------------------------------------ context for the shell + screens */

export interface NavApi {
  /** the tab the current stack lives in (rail / tab bar highlight) */
  activeTab: TabId;
  /** true when the current page is that tab's root */
  atTabRoot: boolean;
  /** pages in the stack (1 = a tab root or a deep link) */
  depth: number;
  /** Back: pop the stack, or (nothing under) open `fallback` / the tab root sliding in from the left */
  back: (fallback?: string) => void;
  /** scroll the current page to the top (re-tapping the active tab) */
  scrollToTop: () => void;
  /** a page is still loading its code after a navigation (desktop progress bar) */
  pending: boolean;
}
const NavCtx = createContext<NavApi>({ activeTab: "home", atTabRoot: true, depth: 1, back: () => {}, scrollToTop: () => {}, pending: false });
export const useNav = () => useContext(NavCtx);

/* ------------------------------------------------------------------ the controller (used by Shell) */

interface LayerEls { outer: HTMLDivElement | null; inner: HTMLDivElement | null; dim: HTMLDivElement | null; content: HTMLDivElement | null; scroller: HTMLDivElement | null }
/** the phone's edge-swipe Back: begin (true when a drag may start), move (px dragged), end (px, px/ms flick speed) */
interface EdgeApi { begin: () => boolean; move: (dx: number) => void; end: (dx: number, v: number) => void; cancel: (dx: number) => void }
type Part = [Element | null | undefined, DOMKeyframesDefinition, { duration: number; ease?: readonly number[] | "linear"; times?: number[] }];

export function useNavController(stage: RefObject<HTMLElement | null>) {
  const location = useLocation();
  const navType = useNavigationType();
  const outlet = useOutlet();
  const matches = useMatches();
  const navigate = useNavigate();
  const desktop = useIsDesktop();
  const reduce = useReduceMotion();
  const announce = useAnnounce();
  const meta = screenById((matches[matches.length - 1]?.handle as { screen?: string } | undefined)?.screen);
  const pending = useRef<Pending>({ outlet, meta, navType });
  pending.current = { outlet, meta, navType };
  const ids = useRef(0);
  const [st, setSt] = useState<St>(() => {
    const first: Layer = { id: ++ids.current, key: location.key, location, navType, element: outlet, tab: meta.tab ?? "home", zoom: null, meta };
    return { key: location.key, idx: histIdx(), stack: [first], leaving: [], tr: { seq: ++trSeq, kind: "init", inId: first.id, outId: null } };
  });

  useLayoutEffect(() => {
    if (st.key === location.key) return;
    setSt((prev) => (prev.key === location.key ? prev : computeNext(prev, location, pending.current, histIdx(), () => ++ids.current)));
  }, [location, st.key]);

  const els = useRef(new Map<number, LayerEls>());
  const activeEls = useRef(new Map<number, HTMLElement>());
  const titles = useRef(new Map<number, string>());
  const running = useRef<{ seq: number; finish: () => void } | null>(null);
  /** px an edge swipe had dragged when it let go: the pop continues from there */
  const dragged = useRef<number | null>(null);
  /** the layer under the top, shown (not parked) while an edge swipe drags */
  const [peekId, setPeekId] = useState<number | null>(null);
  const top = st.stack[st.stack.length - 1]!;
  const topRef = useRef(top);
  topRef.current = top;

  const applyTitle = useCallback(() => {
    const t = topRef.current;
    document.title = docTitle(titles.current.get(t.id) ?? t.meta.title);
  }, []);
  const setTitle = useCallback((id: number, title: string | null) => {
    if (title) titles.current.set(id, title); else titles.current.delete(id);
    if (id === topRef.current.id) applyTitle();
  }, [applyTitle]);
  useEffect(() => { applyTitle(); }, [top.id, applyTitle]);

  /* progress: from a navigation to a NEW page until its code has loaded (≥ 160 ms, as the lab) */
  const ready = useRef(new Set<number>());
  const [pendingId, setPendingId] = useState<number | null>(top.id);
  const pendingAt = useRef(performance.now());
  const onReady = useCallback((id: number) => {
    ready.current.add(id);
    setPendingId((cur) => {
      if (cur !== id) return cur;
      const wait = Math.max(0, 160 - (performance.now() - pendingAt.current));
      window.setTimeout(() => setPendingId((c) => (c === id ? null : c)), wait);
      return cur;
    });
  }, []);

  /* focus: the new page's h1 once it exists (a loading page shows its skeleton first); after Back, the control
     you left from (or the card you zoomed out of) */
  const focusHeading = useCallback((id: number, then?: () => void) => {
    const root = els.current.get(id)?.outer;
    if (!root) return;
    const moved = () => { const a = document.activeElement; return a && a !== document.body && a !== root && !(a as HTMLElement).classList?.contains("sp-layer"); };
    const tryFocus = () => {
      if (!root.isConnected || topRef.current.id !== id) return true;
      if (moved()) return true;
      const h = root.querySelector<HTMLElement>(".sp-scroll__content h1");
      if (!h || h.closest("[aria-busy='true']")) return false;
      if (!h.hasAttribute("tabindex")) h.setAttribute("tabindex", "-1");
      h.focus({ preventScroll: true });
      then?.();
      return true;
    };
    if (tryFocus()) return;
    const mo = new MutationObserver(() => { if (tryFocus()) { mo.disconnect(); window.clearTimeout(t); } });
    mo.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-busy"] });
    const t = window.setTimeout(() => { mo.disconnect(); if (!moved()) els.current.get(id)?.scroller?.focus({ preventScroll: true }); then?.(); }, 5000);
  }, []);

  const restoreFocus = useCallback((underId: number, from: Layer) => {
    const root = els.current.get(underId)?.outer;
    if (!root) return;
    let el: HTMLElement | null = activeEls.current.get(underId) ?? null;
    if (el && (!el.isConnected || !root.contains(el))) el = null;
    if (!el && from.zoom) {
      const o = root.querySelector<HTMLElement>(`[data-zoom-origin="${CSS.escape(from.zoom.id)}"]`);
      el = o?.querySelector<HTMLElement>("a[href], button") ?? null;
    }
    if (el) el.focus({ preventScroll: true });
    else focusHeading(underId);
  }, [focusHeading]);

  /* run the transition for each new state.tr */
  useLayoutEffect(() => {
    const tr = st.tr;
    if (!tr) return;
    if (running.current?.seq === tr.seq) return; // StrictMode's second effect run: keep the transition going
    running.current?.finish();
    const inL = els.current.get(tr.inId);
    const outL = tr.outId != null ? els.current.get(tr.outId) : undefined;
    const outLayer = tr.outId != null ? [...st.stack, ...st.leaving].find((l) => l.id === tr.outId) : undefined;
    const isNew = tr.kind !== "pop" && tr.kind !== "unzoom";
    if (tr.kind !== "init" && isNew && !ready.current.has(tr.inId)) { pendingAt.current = performance.now(); setPendingId(tr.inId); }

    // remember where focus was in the page we leave; keep focus inside the incoming page meanwhile
    const a = document.activeElement as HTMLElement | null;
    if (outL?.outer && a && outL.outer.contains(a) && tr.outId != null) activeEls.current.set(tr.outId, a);
    // (a tab bar / rail tap moves focus into the page too: the new h1 is focused once it exists)
    if (tr.kind !== "init" && inL?.outer && !inL.outer.contains(a)) inL.outer.focus({ preventScroll: true });

    const afterFocus = () => {
      if (tr.kind === "init") return;
      const say = () => announce(document.title);
      if (isNew) focusHeading(tr.inId, say);
      else if (outLayer) { restoreFocus(tr.inId, outLayer); say(); }
    };
    let done = false;
    let guard = 0;
    const touched: HTMLElement[] = [];
    const finish = () => {
      if (done) return;
      done = true;
      window.clearTimeout(guard);
      ctrls.forEach((c) => { try { c.stop(); } catch { /* gone */ } });
      for (const el of touched) { el.style.transform = ""; el.style.opacity = ""; el.style.transformOrigin = ""; el.style.zIndex = ""; el.classList.remove("is-entering", "is-zooming"); }
      if (running.current?.finish === finish) running.current = null;
      setSt((s) => (s.tr?.seq === tr.seq ? { ...s, leaving: [], tr: null } : s));
      setPeekId(null);
      afterFocus();
    };
    const ctrls: AnimationPlaybackControls[] = [];
    const st0 = stage.current;
    const drag = dragged.current;
    dragged.current = null;
    if (tr.kind === "init" || reduce || !inL?.outer || !outL?.outer || !st0) {
      if (drag != null) { touched.push(...[inL?.outer, inL?.dim, outL?.outer].filter((x): x is HTMLDivElement => !!x)); }
      finish();
      return;
    }

    const W = st0.offsetWidth, H = st0.offsetHeight;
    const S = st0.getBoundingClientRect();
    const parts: Part[] = [];
    const touch = (...xs: (HTMLElement | null | undefined)[]) => xs.forEach((x) => { if (x) touched.push(x); });
    const IN = inL, OUT = outL;
    touch(IN.outer, IN.inner, IN.dim, IN.content, OUT.outer, OUT.inner, OUT.dim, OUT.content);
    const T = (ms: number, ease: readonly number[] | "linear" = EASE_IOS) => ({ duration: sec(ms), ease });

    const push = () => {
      IN.outer!.classList.add("is-entering");
      parts.push([IN.outer, { transform: ["translateX(100%)", "translateX(0%)"] }, T(MS.push)], [OUT.outer, { transform: ["translateX(0%)", "translateX(-30%)"] }, T(MS.push)], [OUT.dim, { opacity: [0, 1] }, T(MS.push)]);
    };
    const pop = () => {
      OUT.outer!.classList.add("is-entering");
      OUT.outer!.style.zIndex = "2";
      parts.push([OUT.outer, { transform: ["translateX(0%)", "translateX(100%)"] }, T(MS.push)], [IN.outer, { transform: ["translateX(-30%)", "translateX(0%)"] }, T(MS.push)], [IN.dim, { opacity: [1, 0] }, T(MS.push)]);
    };
    /* the pop continuing from where an edge swipe let go (design-lab popParts with `drag`) */
    const popFrom = (dx: number) => {
      const p0 = Math.min(1, dx / (W || 1));
      const t = { duration: sec(Math.max(140, MS.push * (1 - p0))), ease: EASE_OUT };
      OUT.outer!.classList.add("is-entering");
      OUT.outer!.style.zIndex = "2";
      parts.push(
        [OUT.outer, { transform: [`translateX(${dx}px)`, "translateX(100%)"] }, t],
        [IN.outer, { transform: [`translateX(${-30 * (1 - p0)}%)`, "translateX(0%)"] }, t],
        [IN.dim, { opacity: [1 - p0, 0] }, t],
      );
    };
    const tab = () => {
      parts.push([IN.outer, { opacity: [0, 1], transform: ["scale(0.985)", "scale(1)"] }, T(MS.tab, EASE_CSS_OUT)], [OUT.outer, { opacity: [1, 0] }, T(MS.tabOut, EASE_CSS_IN)]);
    };
    const fade = () => {
      parts.push([IN.outer, { opacity: [0, 1] }, T(MS.fade, EASE_CSS_OUT)], [IN.content, { transform: ["translateY(10px)", "translateY(0px)"] }, T(MS.rise, EASE_OUT)], [OUT.outer, { opacity: [1, 0] }, T(MS.fadeOut, EASE_CSS_IN)]);
    };
    const fadeOut = () => {
      OUT.outer!.style.zIndex = "2";
      parts.push(
        [OUT.outer, { opacity: [1, 0] }, T(MS.fadeOut, EASE_CSS_IN)],
        [IN.outer, { opacity: [0, 0, 1] }, { ...T(MS.fade + 40, EASE_CSS_OUT), times: [0, 0.25, 1] }],
        [IN.content, { transform: ["translateY(10px)", "translateY(0px)"] }, T(MS.rise, EASE_OUT)],
      );
    };
    const backNew = () => {
      OUT.outer!.classList.add("is-entering");
      OUT.outer!.style.zIndex = "2";
      parts.push([OUT.outer, { transform: ["translateX(0%)", "translateX(100%)"] }, T(MS.push)], [IN.outer, { transform: ["translateX(-30%)", "translateX(0%)"] }, T(MS.push)], [IN.dim, { opacity: [1, 0] }, T(MS.push)]);
    };
    const zoomRect = (z: ZoomOrigin | null) => {
      if (!z) return null;
      const r = { x: z.rect.x - S.left, y: z.rect.y - S.top, w: z.rect.w, h: z.rect.h };
      return r.w > 40 && r.h > 24 ? r : null;
    };
    const zoom = (r: { x: number; y: number; w: number; h: number }) => {
      const f = clipFrames(W, H, r, 0, 1);
      IN.outer!.classList.add("is-zooming");
      IN.outer!.style.transformOrigin = "0 0";
      IN.inner!.style.transformOrigin = "0 0";
      OUT.outer!.style.transformOrigin = `${r.x + r.w / 2}px ${r.y + r.h / 2}px`;
      parts.push(
        [IN.outer, { transform: f.outer }, T(MS.zoom, "linear")],
        [IN.inner, { transform: f.inner }, T(MS.zoom, "linear")],
        [OUT.outer, { transform: ["scale(1)", "scale(0.95)"] }, T(MS.zoom)],
        [OUT.dim, { opacity: [0, 1] }, T(MS.zoom)],
      );
    };
    const unzoom = (r: { x: number; y: number; w: number; h: number }) => {
      const f = clipFrames(W, H, r, 1, 0);
      const op = f.outer.map((_, i, all) => { const o = i / (all.length - 1); return o < 0.85 ? 1 : 1 - (o - 0.85) / 0.15; });
      OUT.outer!.classList.add("is-zooming");
      OUT.outer!.style.zIndex = "2";
      OUT.outer!.style.transformOrigin = "0 0";
      OUT.inner!.style.transformOrigin = "0 0";
      IN.outer!.style.transformOrigin = `${r.x + r.w / 2}px ${r.y + r.h / 2}px`;
      parts.push(
        [OUT.outer, { transform: f.outer, opacity: op }, T(MS.unzoom, "linear")],
        [OUT.inner, { transform: f.inner }, T(MS.unzoom, "linear")],
        [IN.outer, { transform: ["scale(0.95)", "scale(1)"] }, T(MS.unzoom)],
        [IN.dim, { opacity: [1, 0] }, T(MS.unzoom)],
      );
    };
    const originRect = () => {
      const z = outLayer?.zoom;
      if (!z || !IN.outer) return null;
      const o = IN.outer.querySelector<HTMLElement>(`[data-zoom-origin="${CSS.escape(z.id)}"]`);
      const ph = o?.querySelector<HTMLElement>("[data-zoom-photo]") ?? o;
      if (!ph || !ph.isConnected) return null;
      const b = ph.getBoundingClientRect();
      const r = { x: b.left - S.left, y: b.top - S.top, w: b.width, h: b.height };
      return r.y + r.h > 40 && r.y < H - 60 && r.w > 40 ? r : null;
    };

    if (desktop) {
      if (tr.kind === "tab" || tr.kind === "replace") tab();
      else if (tr.kind === "pop" || tr.kind === "unzoom") fadeOut();
      else fade();
    } else if (drag != null && (tr.kind === "pop" || tr.kind === "unzoom")) popFrom(drag);
    else if (tr.kind === "tab" || tr.kind === "replace") tab();
    else if (tr.kind === "back-new") backNew();
    else if (tr.kind === "pop") pop();
    else if (tr.kind === "unzoom") { const r = originRect(); if (r) unzoom(r); else pop(); }
    else if (tr.kind === "zoom") { const r = zoomRect(st.stack.find((l) => l.id === tr.inId)?.zoom ?? null); if (r) zoom(r); else push(); }
    else push();

    for (const [el, kf, opt] of parts) if (el) ctrls.push(animate(el, kf, opt as never));
    running.current = { seq: tr.seq, finish };
    Promise.all(ctrls.map((c) => c.finished)).then(finish, finish);
    // a safety net: never leave two pages on screen if an animation is dropped
    guard = window.setTimeout(finish, MS.zoom + 400);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [st.tr?.seq]);

  const back = useCallback((fallback?: string) => {
    if (st.stack.length > 1) navigate(-1);
    else navigate(fallback ?? TAB_ROOT[top.tab], { replace: true, state: { sp: { nav: "back" } } });
  }, [st.stack.length, navigate, top.tab]);
  /* the phone's edge swipe: the top page follows the finger, the page under it slides back in */
  const under = st.stack.length > 1 ? st.stack[st.stack.length - 2]! : null;
  const edgeOn = !desktop && !!under && !st.tr && st.leaving.length === 0;
  const dragEls = () => {
    const t = els.current.get(topRef.current.id), u = under ? els.current.get(under.id) : undefined;
    return t?.outer && u?.outer ? { t: t.outer, u: u.outer, dim: u.dim, W: stage.current?.offsetWidth || window.innerWidth } : null;
  };
  const clearDrag = (e: NonNullable<ReturnType<typeof dragEls>>) => {
    for (const el of [e.t, e.u, e.dim]) { if (el) { el.style.transform = ""; el.style.opacity = ""; el.style.zIndex = ""; } }
    e.t.classList.remove("is-entering");
  };
  const edgeRef = useRef<EdgeApi | null>(null);
  edgeRef.current = edgeOn ? {
    begin: () => {
      if (running.current) return false;
      flushSync(() => setPeekId(under!.id));
      const e = dragEls();
      if (!e) { setPeekId(null); return false; }
      e.t.classList.add("is-entering");
      e.t.style.zIndex = "2";
      e.u.style.transform = "translateX(-30%)";
      if (e.dim) e.dim.style.opacity = "1";
      return true;
    },
    move: (dx) => {
      const e = dragEls();
      if (!e) return;
      const p = Math.min(1, dx / e.W);
      e.t.style.transform = `translateX(${dx}px)`;
      e.u.style.transform = `translateX(${-30 * (1 - p)}%)`;
      if (e.dim) e.dim.style.opacity = String(1 - p);
    },
    end: (dx, v) => {
      const e = dragEls();
      if (!e) return;
      if (dx > e.W * 0.35 || v > 0.45) {
        if (reduce) clearDrag(e); else dragged.current = dx;
        back();
        return;
      }
      edgeRef.current?.cancel(dx);
    },
    cancel: (dx) => {
      const e = dragEls();
      if (!e) { setPeekId(null); return; }
      const p = Math.min(1, dx / e.W);
      const done = () => { clearDrag(e); setPeekId(null); };
      if (reduce || dx <= 0) { done(); return; }
      const t = { duration: sec(260), ease: EASE_OUT };
      const runs = [
        animate(e.t, { transform: [`translateX(${dx}px)`, "translateX(0px)"] }, t),
        animate(e.u, { transform: [`translateX(${-30 * (1 - p)}%)`, "translateX(-30%)"] }, t),
        ...(e.dim ? [animate(e.dim, { opacity: [1 - p, 1] }, t)] : []),
      ];
      Promise.all(runs.map((r) => r.finished)).then(done, done);
    },
  } : null;
  const edge = useMemo<EdgeApi>(() => ({
    begin: () => edgeRef.current?.begin() ?? false,
    move: (dx) => edgeRef.current?.move(dx),
    end: (dx, v) => edgeRef.current?.end(dx, v),
    cancel: (dx) => edgeRef.current?.cancel(dx),
  }), []);

  const scrollToTop = useCallback(() => {
    els.current.get(topRef.current.id)?.scroller?.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
  }, [reduce]);

  const firstReady = useRef(false);
  useEffect(() => {
    if (!firstReady.current && pendingId === null) { firstReady.current = true; preloadScreens(); }
  }, [pendingId]);

  const api = useMemo<NavApi>(() => ({
    activeTab: top.tab,
    atTabRoot: location.pathname === TAB_ROOT[top.tab],
    depth: st.stack.length,
    back,
    scrollToTop,
    pending: pendingId !== null,
  }), [top.tab, location.pathname, st.stack.length, back, scrollToTop, pendingId]);

  const register = useCallback((id: number, part: keyof LayerEls, el: HTMLDivElement | null) => {
    const cur = els.current.get(id) ?? { outer: null, inner: null, dim: null, content: null, scroller: null };
    cur[part] = el;
    if (!cur.outer && !cur.inner && !cur.dim && !cur.content && !cur.scroller) els.current.delete(id);
    else els.current.set(id, cur);
  }, []);

  const rendered = [...st.stack, ...st.leaving].sort((a, b) => a.id - b.id);
  const layers = rendered.map((l) => {
    const isTop = l.id === top.id;
    const inTr = !!st.tr && (l.id === st.tr.inId || l.id === st.tr.outId);
    const leaving = st.leaving.includes(l);
    return (
      <LayerView
        key={l.id}
        layer={l}
        active={isTop && !leaving}
        pushed={st.stack.indexOf(l) > 0}
        parked={!isTop && !inTr && !leaving && l.id !== peekId}
        inert={!isTop || leaving}
        edge={isTop && edgeOn ? edge : null}
        register={register}
        onReady={onReady}
        setTitle={setTitle}
      />
    );
  });
  return { api, layers, NavProvider: NavCtx.Provider };
}

/* ------------------------------------------------------------------ one page layer */

class LayerBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  override state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  override componentDidCatch(error: Error, info: ErrorInfo) { console.warn("[app] a screen failed to render:", error.message, info.componentStack?.split("\n")[1] ?? ""); }
  override render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="uk-main">
        <h1>This page didn't load</h1>
        <ErrorState level={2} title="Something went wrong here" body="The rest of SafePlate still works. Try again, or go back." onRetry={() => this.setState({ error: null })} />
      </div>
    );
  }
}

function ReadySignal({ id, onReady }: { id: number; onReady: (id: number) => void }) {
  useEffect(() => { onReady(id); }, [id, onReady]);
  return null;
}

/**
 * The edge strip (design-lab .ui-edge): 16 px at the left of a pushed page on the phone, aria-hidden (a pointer
 * shortcut; the page's Back button does the same). touch-action pan-y: a vertical swipe still scrolls the page.
 */
function EdgeStrip({ api }: { api: EdgeApi }) {
  const st = useRef<{ id: number; x: number; y: number; lastX: number; lastT: number; v: number; dx: number; drag: boolean } | null>(null);
  const passClick = (el: HTMLElement, x: number, y: number) => {
    el.style.pointerEvents = "none";
    const under = document.elementFromPoint(x, y) as HTMLElement | null;
    el.style.pointerEvents = "";
    const target = under?.closest<HTMLElement>("a, button, input, select, textarea, label, [role=button], [tabindex]") ?? under;
    if (target && target !== el) target.click();
  };
  return (
    <div
      className="sp-edge"
      aria-hidden="true"
      onPointerDown={(e) => {
        if (e.button > 0) return;
        st.current = { id: e.pointerId, x: e.clientX, y: e.clientY, lastX: e.clientX, lastT: performance.now(), v: 0, dx: 0, drag: false };
        try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* capture not supported */ }
      }}
      onPointerMove={(e) => {
        const s = st.current;
        if (!s || e.pointerId !== s.id) return;
        const now = performance.now();
        s.dx = Math.max(0, e.clientX - s.x);
        s.v = (e.clientX - s.lastX) / Math.max(1, now - s.lastT);
        s.lastX = e.clientX; s.lastT = now;
        if (!s.drag && s.dx > 8 && s.dx > Math.abs(e.clientY - s.y)) { if (!api.begin()) { st.current = null; return; } s.drag = true; }
        if (s.drag) api.move(s.dx);
      }}
      onPointerUp={(e) => {
        const s = st.current;
        if (!s || e.pointerId !== s.id) return;
        st.current = null;
        if (!s.drag) { if (Math.abs(e.clientY - s.y) < 10) passClick(e.currentTarget, e.clientX, e.clientY); return; }
        api.end(s.dx, s.v);
      }}
      onPointerCancel={() => { const s = st.current; st.current = null; if (s?.drag) api.cancel(s.dx); }}
    />
  );
}

/**
 * WCAG 2.4.11 for tall focus targets: the browser scrolls a focused element into view past scroll-padding-top (the
 * sticky bars), but leaves one that is already partly visible where it is, so a tall panel reached by Shift+Tab can
 * keep its top under a sticky nav. Bring that top just below the bars.
 */
function keepFocusClear(e: FocusEvent<HTMLDivElement>) {
  const sc = e.currentTarget, el = e.target as HTMLElement;
  if (el === sc || !el.matches(":focus-visible")) return;
  const pad = parseFloat(getComputedStyle(sc).scrollPaddingTop) || 0;
  const line = sc.getBoundingClientRect().top + pad;
  const r = el.getBoundingClientRect();
  if (r.top < line - 1 && r.bottom > line) sc.scrollTop -= line - r.top;
}

function LayerView({ layer, active, pushed, parked, inert, edge, register, onReady, setTitle }: {
  layer: Layer; active: boolean; pushed: boolean; parked: boolean; inert: boolean; edge: EdgeApi | null;
  register: (id: number, part: keyof LayerEls, el: HTMLDivElement | null) => void;
  onReady: (id: number) => void;
  setTitle: (id: number, title: string | null) => void;
}) {
  const scroller = useRef<HTMLDivElement | null>(null);
  const loc = useMemo(() => ({ location: layer.location, navigationType: layer.navType }), [layer.location, layer.navType]);
  const info = useMemo<LayerInfo>(() => ({
    id: layer.id, active, pushed, tab: layer.tab, zoom: layer.zoom, scroller, skeleton: layer.meta.skeleton,
    setTitle: (t) => setTitle(layer.id, t),
  }), [layer.id, active, pushed, layer.tab, layer.zoom, layer.meta.skeleton, setTitle]);
  const id = layer.id;
  return (
    <div ref={(el) => register(id, "outer", el)} className={cx("sp-layer", parked && "is-parked")} inert={inert} tabIndex={-1} data-layer={id} data-screen={layer.meta.id}>
      <div ref={(el) => register(id, "inner", el)} className="sp-layer__inner">
        <div
          ref={(el) => { scroller.current = el; register(id, "scroller", el); }}
          className="sp-scroll"
          tabIndex={0}
          role="region"
          aria-label={layer.meta.title}
          onFocus={keepFocusClear}
        >
          <div ref={(el) => register(id, "content", el)} className="sp-scroll__content">
            <LayerContext.Provider value={info}>
              <UNSAFE_LocationContext.Provider value={loc}>
                <LayerBoundary>
                  <Suspense fallback={<PageSkeleton kind={layer.meta.skeleton} />}>
                    {layer.element}
                    <ReadySignal id={id} onReady={onReady} />
                  </Suspense>
                </LayerBoundary>
              </UNSAFE_LocationContext.Provider>
            </LayerContext.Provider>
          </div>
        </div>
      </div>
      <div ref={(el) => register(id, "dim", el)} className="sp-layer__dim" aria-hidden="true" />
      {edge ? <EdgeStrip api={edge} /> : null}
    </div>
  );
}
