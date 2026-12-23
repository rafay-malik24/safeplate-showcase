/**
 * Display preferences: theme Light / Dark / System (A1 Stainless light is the default) and an in-app Reduce
 * motion switch (on top of the OS prefers-reduced-motion). Stored in localStorage ("safeplate-prefs") as
 * preferences only; public/theme-init.js applies the theme before first paint.
 *
 *   const { theme, setTheme, resolvedTheme, reduceMotion, setReduceMotion } = usePreferences();
 *   const reduce = useReduceMotion(); // OS setting OR the in-app switch → instant / opacity-only motion
 */
import { MotionConfig } from "motion/react";
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from "react";
import { useMedia } from "../lib/useMedia";

export type ThemePref = "light" | "dark" | "system";
interface Stored { theme: ThemePref; reduceMotion: boolean }
const KEY = "safeplate-prefs";

function load(): Stored {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || "{}") as Partial<Stored>;
    return { theme: raw.theme === "light" || raw.theme === "dark" ? raw.theme : "system", reduceMotion: raw.reduceMotion === true };
  } catch {
    return { theme: "system", reduceMotion: false };
  }
}

export interface Preferences {
  theme: ThemePref;
  resolvedTheme: "light" | "dark";
  setTheme: (t: ThemePref) => void;
  /** the in-app switch only */
  reduceMotion: boolean;
  setReduceMotion: (on: boolean) => void;
  /** OS setting OR the in-app switch */
  reduce: boolean;
}

const Ctx = createContext<Preferences>({
  theme: "system", resolvedTheme: "light", setTheme: () => {}, reduceMotion: false, setReduceMotion: () => {}, reduce: false,
});
export const usePreferences = () => useContext(Ctx);
export const useReduceMotion = () => useContext(Ctx).reduce;

/** the /fx lab writes palette tokens inline on <html>; the app's stylesheet tokens must win again */
function clearLabTokens(html: HTMLElement) {
  for (const name of Array.from(html.style)) if (name.startsWith("--sp-")) html.style.removeProperty(name);
  delete html.dataset.palette;
  delete html.dataset.paletteKind;
  delete html.dataset.type;
}

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const [stored, setStored] = useState<Stored>(load);
  const systemDark = useMedia("(prefers-color-scheme: dark)");
  const osReduce = useMedia("(prefers-reduced-motion: reduce)");
  const resolvedTheme = stored.theme === "system" ? (systemDark ? "dark" : "light") : stored.theme;

  useLayoutEffect(() => {
    const html = document.documentElement;
    clearLabTokens(html);
    html.dataset.theme = resolvedTheme;
    html.style.colorScheme = resolvedTheme;
    if (stored.reduceMotion) html.dataset.rm = "1";
    else delete html.dataset.rm;
  }, [resolvedTheme, stored.reduceMotion]);

  useEffect(() => {
    try { localStorage.setItem(KEY, JSON.stringify(stored)); } catch { /* storage blocked: the choice lasts this visit */ }
  }, [stored]);

  const setTheme = useCallback((theme: ThemePref) => setStored((s) => ({ ...s, theme })), []);
  const setReduceMotion = useCallback((reduceMotion: boolean) => setStored((s) => ({ ...s, reduceMotion })), []);
  const value = useMemo<Preferences>(
    () => ({ theme: stored.theme, resolvedTheme, setTheme, reduceMotion: stored.reduceMotion, setReduceMotion, reduce: osReduce || stored.reduceMotion }),
    [stored, resolvedTheme, setTheme, setReduceMotion, osReduce],
  );
  return (
    <Ctx.Provider value={value}>
      <MotionConfig reducedMotion={stored.reduceMotion ? "always" : "user"}>{children}</MotionConfig>
    </Ctx.Provider>
  );
}
