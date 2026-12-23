/**
 * Unread alerts count for the Following tab, the rail and the top-bar bell. A slot for now: the shell reads
 * useUnreadAlerts(); the data layer (or the Following screen) feeds it by rendering
 *   <UnreadAlertsProvider count={alerts.data?.unread ?? 0}>…</UnreadAlertsProvider>
 * or by calling setUnreadAlerts(n) from useUnreadAlertsSetter(). 0 hides the badge.
 */
import { createContext, useContext, useMemo, useState, type ReactNode } from "react";

interface UnreadState { count: number; set: (n: number) => void }
const Ctx = createContext<UnreadState>({ count: 0, set: () => {} });

export const useUnreadAlerts = () => useContext(Ctx).count;
export const useUnreadAlertsSetter = () => useContext(Ctx).set;

/** `count` given = controlled by the parent; otherwise held here and set with useUnreadAlertsSetter() */
export function UnreadAlertsProvider({ count, children }: { count?: number; children: ReactNode }) {
  const [own, set] = useState(0);
  const value = useMemo(() => ({ count: count ?? own, set }), [count, own]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
