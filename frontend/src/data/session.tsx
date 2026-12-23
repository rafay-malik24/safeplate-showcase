/**
 * Session + location.
 * - SessionProvider / useSession(): who is signed in (from useMe) and signOut. Signing in is Google only: a full-page
 *   visit to /api/v1/auth/google/start (googleSignInUrl), which comes back to the return path with a session cookie.
 *   The app never sees a password. On the sample data (npm run dev:mock) the demo accounts sign in with
 *   useDemoSignIn instead: sam@example.com (diner) or admin@example.com (admin).
 * - useGeolocation(): the device location on request only (a button press), held in this component's state, never
 *   stored or logged; until then (or if it is refused or outside Boston) a labelled demo point near Northeastern.
 */
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { API_PREFIX, Latitude, Longitude, type User } from "@safeplate/shared";
import { useLogout, useMe } from "./hooks";
import { DEMO_POINT, type LatLng } from "./places";

/* ------------------------------------------------------------------ session */

export interface SessionValue {
  user: User | null;
  status: "loading" | "signedIn" | "signedOut";
  isAdmin: boolean;
  signOut(): Promise<void>;
  /** busy while a sign-out is in flight */
  pending: boolean;
}

/** Where "Continue with Google" goes: the API starts the Google sign-in and returns to `next` (a same-site path). */
export function googleSignInUrl(next: string | null | undefined): string {
  return `${API_PREFIX}/auth/google/start?returnTo=${encodeURIComponent(next || "/account")}`;
}

const SessionContext = createContext<SessionValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const me = useMe();
  const logout = useLogout();

  const signOut = useCallback(async () => {
    await logout.mutateAsync();
  }, [logout]);

  const user = me.data ?? null;
  const value = useMemo<SessionValue>(() => ({
    user,
    status: me.isPending ? "loading" : user ? "signedIn" : "signedOut",
    isAdmin: user?.role === "admin",
    signOut,
    pending: logout.isPending,
  }), [user, me.isPending, signOut, logout.isPending]);

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const v = useContext(SessionContext);
  if (!v) throw new Error("useSession needs <DataProvider> (src/data/DataProvider.tsx) above it.");
  return v;
}

/* ------------------------------------------------------------------ location */

export interface Origin extends LatLng {
  /** for copy: "Your location" or "Near Northeastern (demo location)" */
  label: string;
  /** true while the point is the demo point, not the device's */
  isDemo: boolean;
}

/** The demo point (design-lab/fx/21-re-rank.js). Clearly labelled wherever it is used. */
export const DEMO_ORIGIN: Origin = { ...DEMO_POINT, label: "Near Northeastern (demo location)", isDemo: true };

export type GeoStatus = "idle" | "locating" | "located" | "denied" | "unavailable" | "outside" | "error";

export interface Geolocation {
  /** the point to search from: the device's after a successful request, otherwise DEMO_ORIGIN */
  origin: Origin;
  status: GeoStatus;
  /** a calm sentence for status other than idle / locating / located, else null */
  message: string | null;
  /** ask the device once (call from a button press) */
  locate(): void;
  /** forget the device point and go back to the demo point */
  useDemo(): void;
}

const inBoston = (lat: number, lng: number) => Latitude.safeParse(lat).success && Longitude.safeParse(lng).success;

/**
 * The device location, asked for per request only. Nothing is cached or persisted (maximumAge 0, no storage, no
 * logging); the point lives in this hook's state until the component unmounts or useDemo() is called.
 */
export function useGeolocation(): Geolocation {
  const [state, setState] = useState<{ origin: Origin; status: GeoStatus }>({ origin: DEMO_ORIGIN, status: "idle" });

  const locate = useCallback(() => {
    const geo = typeof navigator !== "undefined" ? navigator.geolocation : undefined;
    if (!geo) {
      setState({ origin: DEMO_ORIGIN, status: "unavailable" });
      return;
    }
    setState((s) => ({ ...s, status: "locating" }));
    geo.getCurrentPosition(
      (pos) => {
        const { latitude: lat, longitude: lng } = pos.coords;
        setState(inBoston(lat, lng)
          ? { origin: { lat, lng, label: "Your location", isDemo: false }, status: "located" }
          : { origin: DEMO_ORIGIN, status: "outside" });
      },
      (err) => setState({ origin: DEMO_ORIGIN, status: err.code === err.PERMISSION_DENIED ? "denied" : err.code === err.POSITION_UNAVAILABLE ? "unavailable" : "error" }),
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 0 },
    );
  }, []);

  const useDemo = useCallback(() => setState({ origin: DEMO_ORIGIN, status: "idle" }), []);

  const message =
    state.status === "denied" ? "Location is off for this site, so we're showing places near Northeastern (demo location)."
    : state.status === "unavailable" ? "Your device couldn't share a location, so we're showing places near Northeastern (demo location)."
    : state.status === "outside" ? "You seem to be outside Boston, so we're showing places near Northeastern (demo location)."
    : state.status === "error" ? "We couldn't get your location in time, so we're showing places near Northeastern (demo location)."
    : null;

  return { origin: state.origin, status: state.status, message, locate, useDemo };
}
