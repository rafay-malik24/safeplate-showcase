/**
 * Every app route (docs/APP_BUILD_BRIEF.md "Routes"), its document title, the tab it belongs to, the skeleton
 * the shell shows while its code loads, and its lazy screen module (src/screens/<name>/index.tsx, default export).
 */
import type { ComponentType } from "react";
import type { SkeletonKind } from "../ui/Skeleton";
import type { TabId } from "./nav/state";

export interface ScreenRoute {
  id: string;
  /** react-router path ("/" = index route) */
  path: string;
  /** document title ("Nearby · SafePlate Boston"); a Screen can refine it (the restaurant's name) */
  title: string;
  /** the tab this route roots (tab roots reset the stack); null = a detail page, it keeps the tab it was opened from */
  tab: TabId | null;
  skeleton: SkeletonKind;
  load: () => Promise<{ default: ComponentType }>;
}

export const SCREENS: ScreenRoute[] = [
  { id: "home", path: "/", title: "Home", tab: "home", skeleton: "feed", load: () => import("../screens/home") },
  { id: "nearby", path: "/nearby", title: "Nearby", tab: "nearby", skeleton: "map", load: () => import("../screens/nearby") },
  { id: "search", path: "/search", title: "Search", tab: "search", skeleton: "list", load: () => import("../screens/search") },
  { id: "choose", path: "/choose", title: "Help me choose", tab: null, skeleton: "list", load: () => import("../screens/choose") },
  { id: "area", path: "/area", title: "Choose an area", tab: null, skeleton: "list", load: () => import("../screens/area") },
  { id: "restaurant", path: "/r/:licenseNo", title: "Restaurant", tab: null, skeleton: "detail", load: () => import("../screens/restaurant") },
  { id: "chain", path: "/chains/:id", title: "Chain comparison", tab: null, skeleton: "list", load: () => import("../screens/chain") },
  { id: "following", path: "/following", title: "Following", tab: "following", skeleton: "list", load: () => import("../screens/following") },
  { id: "insights", path: "/insights", title: "Insights", tab: "insights", skeleton: "grid", load: () => import("../screens/insights") },
  { id: "account", path: "/account", title: "Account", tab: "account", skeleton: "form", load: () => import("../screens/account") },
  { id: "login", path: "/login", title: "Sign in", tab: null, skeleton: "form", load: () => import("../screens/login") },
  { id: "register", path: "/register", title: "Sign in", tab: null, skeleton: "form", load: () => import("../screens/register") },
  { id: "privacy", path: "/privacy", title: "Privacy", tab: null, skeleton: "record", load: () => import("../screens/privacy") },
  { id: "about", path: "/about", title: "About", tab: null, skeleton: "record", load: () => import("../screens/about") },
  { id: "terms", path: "/terms", title: "Terms", tab: null, skeleton: "record", load: () => import("../screens/terms") },
  { id: "admin", path: "/admin", title: "Admin", tab: null, skeleton: "form", load: () => import("../screens/admin") },
];

/** dev tooling only (never in a production build) */
export const DEV_SCREENS: ScreenRoute[] = import.meta.env.DEV
  ? [{ id: "dev-ui", path: "/dev/ui", title: "UI kit", tab: null, skeleton: "record", load: () => import("../dev/UiKitchen") }]
  : [];

export const NOT_FOUND: ScreenRoute = { id: "not-found", path: "*", title: "Page not found", tab: null, skeleton: "record", load: () => import("../screens/not-found") };

export const ALL_SCREENS = [...SCREENS, ...DEV_SCREENS, NOT_FOUND];
export const screenById = (id: string | undefined) => ALL_SCREENS.find((s) => s.id === id) ?? NOT_FOUND;

/** where each tab's stack starts */
export const TAB_ROOT: Record<TabId, string> = { home: "/", nearby: "/nearby", search: "/search", following: "/following", insights: "/insights", account: "/account" };

export const SITE = "SafePlate Boston";
export const docTitle = (t: string | null | undefined) => (!t || t === "Home" ? SITE : `${t} · ${SITE}`);

/** warm every screen chunk once the first page is idle, so later navigations start at once */
export function preloadScreens() {
  const run = () => ALL_SCREENS.forEach((s) => void s.load().catch(() => null));
  if ("requestIdleCallback" in window) window.requestIdleCallback(run, { timeout: 4000 });
  else setTimeout(run, 1500);
}
