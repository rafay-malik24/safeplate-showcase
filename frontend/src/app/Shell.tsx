/**
 * The app shell (design-lab/app-ui.js + kit.js K.app): desktop = fixed left rail (240 px, collapsible, state
 * remembered) + fixed top bar (64 px) + the page stage; phone = the page stage + fixed bottom tab bar.
 * The chrome is rendered once (persistent); page layers move under it. Landmarks: nav (rail / tab bar),
 * header (desktop top bar), main (the stage). The skip link is first in the tab order.
 */
import { animate } from "motion/react";
import { useCallback, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useIsFetching } from "@tanstack/react-query";
import { useIsDesktop } from "../lib/useMedia";
import { cx } from "../ui/cx";
import { ProgressBar, Rail, SkipLink, TabBar, TopBar } from "./chrome";
import { EASE_CSS_OUT, EASE_IOS, MS, sec } from "./motion";
import { useNavController } from "./nav/NavStage";
import { useReduceMotion } from "./preferences";

const RAIL_KEY = "safeplate-rail";
const readRail = () => { try { return localStorage.getItem(RAIL_KEY) === "collapsed"; } catch { return false; } };

export default function Shell() {
  const desktop = useIsDesktop();
  const reduce = useReduceMotion();
  const stage = useRef<HTMLElement>(null);
  const app = useRef<HTMLDivElement>(null);
  const { api, layers, NavProvider } = useNavController(stage);
  const fetching = useIsFetching();
  const railId = useId();
  const [collapsed, setCollapsed] = useState(readRail);
  const [railAnim, setRailAnim] = useState(false);

  /* K.setRail: the rail slides out/in (transform) while the content glides from where it was (FLIP), one curve */
  const toggleRail = useCallback(() => {
    const root = app.current;
    const next = !collapsed;
    try { localStorage.setItem(RAIL_KEY, next ? "collapsed" : "open"); } catch { /* storage blocked */ }
    const movers = root ? [stage.current, ...Array.from(root.querySelectorAll<HTMLElement>(".uk-top > :not(.uk-top__end):not(.uk-top__menu):not(.uk-top__brand)"))].filter((x): x is HTMLElement => !!x) : [];
    const before = movers.map((el) => el.getBoundingClientRect().left);
    flushSync(() => { setCollapsed(next); setRailAnim(!reduce); });
    const focusTarget = () => root?.querySelector<HTMLElement>(next ? ".uk-top__menu" : ".uk-rail__toggle")?.focus({ preventScroll: true });
    if (!root || reduce) { setRailAnim(false); focusTarget(); return; }
    const t = { duration: sec(MS.rail), ease: EASE_IOS };
    const runs: Promise<unknown>[] = [];
    movers.forEach((el, i) => {
      const dx = before[i]! - el.getBoundingClientRect().left;
      if (Math.abs(dx) > 0.5) runs.push(animate(el, { transform: [`translateX(${dx}px)`, "translateX(0px)"] }, t).finished);
    });
    const rail = root.querySelector<HTMLElement>(".uk-rail");
    if (rail) {
      runs.push(animate(rail, { transform: next ? ["translateX(0%)", "translateX(-100%)"] : ["translateX(-100%)", "translateX(0%)"] }, t).finished);
      Array.from(rail.children).forEach((c) =>
        runs.push(animate(c, { opacity: next ? [1, 0, 0] : [0, 0, 1] }, { ...t, times: next ? [0, 0.6, 1] : [0, 0.35, 1] }).finished));
    }
    root.querySelectorAll<HTMLElement>(next ? ".uk-top__menu, .uk-top__brand" : ".uk-rail__toggle").forEach((el) =>
      runs.push(animate(el, { opacity: [0, 1] }, { duration: sec(220), delay: sec(120), ease: EASE_CSS_OUT }).finished));
    const clear = () => {
      movers.forEach((el) => { el.style.transform = ""; });
      if (rail) { rail.style.transform = ""; Array.from(rail.children).forEach((c) => { (c as HTMLElement).style.opacity = ""; }); }
      root.querySelectorAll<HTMLElement>(".uk-top__menu, .uk-top__brand, .uk-rail__toggle").forEach((el) => { el.style.opacity = ""; });
      setRailAnim(false);
    };
    Promise.all(runs).then(clear, clear);
    window.setTimeout(focusTarget, 60);
  }, [collapsed, reduce]);

  return (
    <NavProvider value={api}>
      <div
        ref={app}
        id="sp-app"
        className={cx("uk-app", desktop ? "is-desktop" : "is-mobile", desktop && collapsed && "is-rail-collapsed", railAnim && "is-rail-anim")}
      >
        <SkipLink />
        {desktop ? <Rail id={railId} collapsed={collapsed} onToggle={toggleRail} /> : null}
        {desktop ? <TopBar railId={railId} collapsed={collapsed} onToggle={toggleRail} /> : null}
        <main id="main" ref={stage} className="sp-stage" tabIndex={-1}>
          {layers}
        </main>
        {desktop ? null : <TabBar />}
        {desktop ? <ProgressBar active={api.pending || fetching > 0} /> : null}
      </div>
    </NavProvider>
  );
}
