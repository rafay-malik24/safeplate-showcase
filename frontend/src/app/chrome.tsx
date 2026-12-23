/**
 * Persistent chrome (kit.js K.brand / K.rail / K.topBar / K.location / K.mobileHeader / K.tabBar, app-ui.js
 * makeProgress). The Shell renders the rail, top bar and tab bar ONCE above every page layer, so during a
 * transition only the content moves and the tapped tab is already active (the lab's "persistent chrome").
 * Screens put <MobileHeader> at the top of their content on the phone (it scrolls with the page).
 */
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { useIsDesktop } from "../lib/useMedia";
import { IconButton } from "../ui/Button";
import { cx } from "../ui/cx";
import { useAsOf } from "../ui/asOf";
import { Icon, type IconName } from "../ui/Icon";
import { useRecents } from "../components/recents";
import { choiceHref, recentOf, SearchCombobox, type Choice } from "../components/SearchCombobox";
import { useArea } from "./area";
import { useUnreadAlerts } from "./badges";
import { useNav } from "./nav/NavStage";
import { useLayer } from "./nav/layer";
import type { TabId } from "./nav/state";
import { useReduceMotion } from "./preferences";
import { TAB_ROOT } from "./routes";

export interface NavItem { id: TabId; label: string; icon: IconName; badge?: boolean }
/** the six destinations (rail) — the phone tab bar shows TABS */
export const NAV: NavItem[] = [
  { id: "home", label: "Home", icon: "home" },
  { id: "nearby", label: "Nearby", icon: "map" },
  { id: "search", label: "Search", icon: "search" },
  { id: "following", label: "Following", icon: "follow", badge: true },
  { id: "insights", label: "Insights", icon: "chart" },
  { id: "account", label: "Account", icon: "user" },
];
export const TABS: TabId[] = ["home", "nearby", "search", "following", "account"];
const TAB_STATE = { sp: { nav: "tab" as const } };

/** brand: the "SafePlate" wordmark alone (no mark, no city); a tab link to Home */
export function Brand({ className }: { className?: string }) {
  return (
    <Link className={cx("uk-brand", className)} to="/" state={TAB_STATE} aria-label="SafePlate, Home">
      <span className="uk-brand__word" aria-hidden="true">SafePlate</span>
    </Link>
  );
}

/** a tab bar / rail destination: active = the stack's tab (filled icon); re-tapping the active root scrolls to top */
function useTabLink(id: TabId) {
  const nav = useNav();
  const active = nav.activeTab === id;
  const onClick = (e: MouseEvent) => {
    if (active && nav.atTabRoot && nav.depth === 1 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      nav.scrollToTop();
    }
  };
  // aria-current: "page" on the tab's own root, "true" while deeper in that tab's stack
  const current = active ? (nav.atTabRoot ? ("page" as const) : ("true" as const)) : undefined;
  return { active, current, onClick };
}

function UnreadSr({ n }: { n: number }) {
  return n ? <span className="sr-only">, {n} new alert{n === 1 ? "" : "s"}</span> : null;
}

function RailLink({ item, unread }: { item: NavItem; unread: number }) {
  const t = useTabLink(item.id);
  return (
    <li>
      <Link className="uk-rail__a" to={TAB_ROOT[item.id]} state={TAB_STATE} aria-current={t.current} onClick={t.onClick}>
        <Icon name={item.icon} size={22} filled={t.active} />
        <span className="uk-rail__label">{item.label}</span>
        {item.badge && unread ? <span className="uk-rail__count" aria-hidden="true">{unread}</span> : null}
        {item.badge ? <UnreadSr n={unread} /> : null}
      </Link>
    </li>
  );
}

/** desktop left rail: brand + collapse button, the six destinations, the data credit */
export function Rail({ id, onToggle, collapsed }: { id: string; onToggle: () => void; collapsed: boolean }) {
  const unread = useUnreadAlerts();
  const asOf = useAsOf();
  return (
    <nav className="uk-rail" id={id} aria-label="Main">
      <div className="uk-rail__head">
        <Brand />
        <IconButton icon="sidebar" label="Collapse sidebar" tooltip className="uk-rail__toggle" aria-controls={id} aria-expanded={!collapsed} data-rail-toggle="" onClick={onToggle} />
      </div>
      <ul className="uk-rail__list">
        {NAV.map((n) => <RailLink key={n.id} item={n} unread={unread} />)}
      </ul>
      <p className="uk-rail__foot">Data: City of Boston, Analyze Boston{asOf.label ? <><br />Results as of {asOf.label}</> : null}</p>
    </nav>
  );
}

/** the top bar's search pill with suggestions: a pick opens the place, or Search with that text or filter */
function SiteSearch() {
  const navigate = useNavigate();
  const area = useArea();
  const recents = useRecents();
  const [open, setOpen] = useState(false);
  const choose = (c: Choice) => {
    const r = recentOf(c);
    if (r) recents.add(r);
    navigate(choiceHref(c));
  };
  return (
    <SearchCombobox className="uk-top__search" region="Site search" placeholder="Search restaurants, cuisines, neighborhoods"
      value="" open={open} setOpen={setOpen} onChoose={choose} recents={recents.list} onClearRecents={recents.clear} origin={area.origin} />
  );
}

/** desktop fixed top bar (64 px): [open sidebar + brand when collapsed] location chip, search pill, alerts + account */
export function TopBar({ railId, collapsed, onToggle }: { railId: string; collapsed: boolean; onToggle: () => void }) {
  const unread = useUnreadAlerts();
  return (
    <header className="uk-top">
      <IconButton icon="sidebar" label="Open sidebar" tooltip="below" className="uk-top__menu" aria-controls={railId} aria-expanded={!collapsed} data-rail-toggle="" onClick={onToggle} />
      <Brand className="uk-top__brand" />
      <LocationChip />
      <SiteSearch />
      <div className="uk-top__end">
        <IconButton icon="bell" label="Alerts" to="/following" variant="outline" badge={unread} badgeLabel={unread === 1 ? "new alert" : "new alerts"} />
        <Link className="uk-avatar" to="/account" aria-label="Account"><Icon name="user" size={22} /></Link>
      </div>
    </header>
  );
}

function TabLink({ item, unread }: { item: NavItem; unread: number }) {
  const t = useTabLink(item.id);
  return (
    <li>
      <Link className="uk-tab" to={TAB_ROOT[item.id]} state={TAB_STATE} aria-current={t.current} onClick={t.onClick}>
        <span className="uk-tab__icon">
          <Icon name={item.icon} size={24} filled={t.active} />
          {item.badge && unread ? <span className="uk-badge uk-tab__badge" aria-hidden="true">{unread > 99 ? "99+" : unread}</span> : null}
        </span>
        <span className="uk-tab__label">{item.label}</span>
        {item.badge ? <UnreadSr n={unread} /> : null}
      </Link>
    </li>
  );
}

/** phone bottom tab bar: Home, Nearby, Search, Following, Account (56 px + safe area; filled active icon) */
export function TabBar() {
  const unread = useUnreadAlerts();
  return (
    <nav className="uk-tabs" aria-label="Main">
      <ul>{TABS.map((id) => <TabLink key={id} item={NAV.find((n) => n.id === id)!} unread={unread} />)}</ul>
    </nav>
  );
}

/**
 * location chip: "Showing places near Fenway · near Northeastern". A link to the full-screen area picker (/area, the
 * name-pop screen), opened with the normal push; Back returns. "Your location" there is used once, never stored.
 */
export function LocationChip() {
  const area = useArea();
  const { pathname } = useLocation();
  return (
    <div className="uk-loc">
      <Link className="uk-loc__btn" to="/area" aria-current={pathname === "/area" ? "page" : undefined}>
        <Icon name="pin" size={20} />
        <span className="uk-loc__text">
          <span className="sr-only">Showing places near </span>
          <span className="uk-loc__area">{area.label}</span>
          <span className="uk-loc__sub">{area.sub}</span>
          <span className="sr-only">. Change area</span>
        </span>
        <Icon name="chevron-down" size={16} />
      </Link>
    </div>
  );
}

/** Back: pops the stack (slide / unzoom), or opens `fallback` (default: the tab's root) sliding in from the left */
export function BackButton({ label = "Back", fallback, variant = "icon", className }: { label?: string; fallback?: string; variant?: "icon" | "text"; className?: string }) {
  const nav = useNav();
  if (variant === "text")
    return (
      <button type="button" className={cx("uk-link", className)} onClick={() => nav.back(fallback)}>
        <Icon name="chevron-left" size={18} /><span>{label}</span>
      </button>
    );
  return <IconButton icon="chevron-left" label={label} className={cx("uk-mhead__back", className)} onClick={() => nav.back(fallback)} />;
}

export interface MobileHeaderProps {
  /** a Back button instead of the location chip */
  back?: boolean | { label?: string; fallback?: string };
  /** centered title (detail pages); the page's h1 stays in the content */
  title?: string;
  /** show the location chip (default true when there's no back button) */
  location?: boolean;
  /** the bell (Alerts) button (default true) */
  bell?: boolean;
  end?: ReactNode;
  /** render on desktop too (default: phone only) */
  always?: boolean;
}

/** phone header row (56 px, scrolls with the page): [Back | location] [title] [end] [bell] */
export function MobileHeader({ back, title, location, bell = true, end, always }: MobileHeaderProps) {
  const desktop = useIsDesktop();
  const unread = useUnreadAlerts();
  const layer = useLayer();
  if (desktop && !always) return null;
  const b = back ? (typeof back === "object" ? back : {}) : null;
  return (
    <header className="uk-mhead">
      {b ? <BackButton label={b.label} fallback={b.fallback} /> : layer.pushed ? <BackButton /> : null}
      {!b && location !== false ? <LocationChip /> : null}
      {title ? <p className="uk-mhead__title">{title}</p> : <span className="uk-mhead__grow" />}
      <div className="uk-mhead__end">
        {end}
        {bell ? <IconButton icon="bell" label="Alerts" to="/following" badge={unread} badgeLabel={unread === 1 ? "new alert" : "new alerts"} /> : null}
      </div>
    </header>
  );
}

/**
 * Back for a tab's root page opened deeper in a stack (Home's "See all" → Search, the bell → Following): on the phone
 * a pushed page always has a visible Back button (the edge swipe is only a shortcut). `bar` = its own header row.
 */
export function PushedBack({ bar, className }: { bar?: boolean; className?: string }) {
  const desktop = useIsDesktop();
  const layer = useLayer();
  if (desktop || !layer.pushed) return null;
  return bar ? <div className={cx("uk-mhead", className)}><BackButton /></div> : <BackButton className={className} />;
}

/** "Skip to content": first in the tab order; lands on the current page's h1 */
export function SkipLink() {
  return (
    <a
      className="uk-skip"
      href="#main"
      onClick={(e) => {
        e.preventDefault();
        const page = document.querySelector<HTMLElement>("#main .sp-layer:not(.is-parked):not([inert])");
        const h = page?.querySelector<HTMLElement>(".sp-scroll__content h1");
        const target = h ?? page?.querySelector<HTMLElement>(".sp-scroll") ?? document.getElementById("main");
        if (target && !target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
        target?.focus();
      }}
    >
      Skip to content
    </a>
  );
}

/** desktop progress bar (NProgress-like): trickles toward ~82 % while busy, completes, fades; static under reduced motion */
export function ProgressBar({ active }: { active: boolean }) {
  const reduce = useReduceMotion();
  const root = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLElement>(null);
  const value = useRef(0);
  const hide = useRef(0);
  useEffect(() => {
    const el = root.current, b = bar.current;
    if (!el || !b) return;
    const set = (v: number) => { value.current = Math.min(1, v); b.style.transform = `scaleX(${value.current.toFixed(3)})`; };
    const snap = (v: number) => { el.classList.add("is-snap"); set(v); void el.offsetWidth; el.classList.remove("is-snap"); };
    if (active) {
      window.clearTimeout(hide.current);
      el.classList.remove("is-done");
      el.classList.add("is-on");
      if (reduce) { snap(1); return; }
      if (value.current >= 1) snap(0);
      set(Math.max(value.current, 0.14));
      const t = window.setInterval(() => set(value.current + (0.82 - value.current) * 0.16), 240);
      return () => window.clearInterval(t);
    }
    if (!el.classList.contains("is-on")) return;
    set(1);
    hide.current = window.setTimeout(() => {
      el.classList.add("is-done");
      hide.current = window.setTimeout(() => { el.classList.remove("is-on", "is-done"); snap(0); }, reduce ? 0 : 320);
    }, reduce ? 80 : 200);
  }, [active, reduce]);
  useEffect(() => () => window.clearTimeout(hide.current), []);
  return <div ref={root} className="sp-progress" aria-hidden="true"><i ref={bar} /></div>;
}
