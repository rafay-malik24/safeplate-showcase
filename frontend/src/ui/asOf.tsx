/**
 * The data's as-of date ("results as of Nov 1, 2026"), from the API's /meta (the app's providers put it here, so
 * ui/ stays free of data fetching). Null until /meta has answered; copy that quotes it leaves the date out until then,
 * and date arithmetic ("7 weeks ago", "in the last 12 months") falls back to today.
 */
import { createContext, useContext, useMemo, type ReactNode } from "react";
import { formatDate, yearOf } from "./format";

export interface AsOf {
  /** YYYY-MM-DD, or null while unknown */
  iso: string | null;
  /** "Nov 1, 2026", or null while unknown */
  label: string | null;
  /** the date to count from: the as-of date, or today while it's unknown */
  ref: string;
  /** ref's year */
  year: number;
}

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const make = (iso: string | null): AsOf => {
  const ref = iso ?? today();
  return { iso, label: iso ? formatDate(iso) : null, ref, year: yearOf(ref) };
};

const AsOfContext = createContext<AsOf>(make(null));

export function AsOfProvider({ iso, children }: { iso: string | null | undefined; children: ReactNode }) {
  const value = useMemo(() => make(iso ? iso.slice(0, 10) : null), [iso]);
  return <AsOfContext.Provider value={value}>{children}</AsOfContext.Provider>;
}

export const useAsOf = () => useContext(AsOfContext);

/** " · results as of Nov 1, 2026" style suffixes: the text when the date is known, else "" */
export const asOfSuffix = (a: AsOf, before = " · results as of ") => (a.label ? `${before}${a.label}` : "");
