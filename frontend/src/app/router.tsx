/**
 * Routes: the app screens (routes.ts). Screens load lazily; the shell shows the route's skeleton while a screen's
 * code loads (NavStage), and every chunk is warmed once the first page is idle (routes.ts preloadScreens).
 * (The Phase 1B/1C effects lab that used to live under /fx is archived on the `archive/effects-lab` branch.)
 */
import { lazy } from "react";
import { createBrowserRouter, type RouteObject } from "react-router";
import { ALL_SCREENS } from "./routes";

const screenRoutes: RouteObject[] = ALL_SCREENS.map((sc) => {
  const Cmp = lazy(sc.load);
  const base = { element: <Cmp />, handle: { screen: sc.id } };
  return sc.path === "/" ? { index: true, ...base } : { path: sc.path.replace(/^\//, ""), ...base };
});

// The app tree (providers, shell, data layer) loads lazily.
const Boot = () => null;
export const router = createBrowserRouter([
  {
    path: "/",
    HydrateFallback: Boot,
    lazy: async () => ({ Component: (await import("./providers")).default }),
    children: [{ lazy: async () => ({ Component: (await import("./Shell")).default }), children: screenRoutes }],
  },
]);
