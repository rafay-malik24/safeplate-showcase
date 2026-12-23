import { createContext, useCallback, useContext, useState, type ReactNode } from "react";

/** One polite live region per page for "Followed", counts, and loading updates (WCAG 4.1.3). */
const Ctx = createContext<(msg: string) => void>(() => {});

export function AnnouncerProvider({ children }: { children: ReactNode }) {
  const [msg, setMsg] = useState("");
  const announce = useCallback((m: string) => {
    setMsg("");
    // Re-set on the next frame so repeated identical messages are announced again.
    requestAnimationFrame(() => setMsg(m));
  }, []);
  return (
    <Ctx.Provider value={announce}>
      {children}
      <div aria-live="polite" aria-atomic="true" className="sr-only">
        {msg}
      </div>
    </Ctx.Provider>
  );
}

export const useAnnounce = () => useContext(Ctx);
