/**
 * Email alert settings (design-lab/ui/following.js + account.js "Email alerts"), shared by Following and Account.
 * Alerts exist only for a Fail or Closed result (the database trigger), so the choices are "when a place fails or
 * is closed" and "don't email me". The API has no settings route yet, so the choice lives in memory for this
 * visit (nothing is stored); it is saved on change with a short "Saved" line and a polite announcement.
 */
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { useAnnounce } from "../../app";
import { Icon } from "../../ui";

export type EmailPref = "fail" | "off";
export const EMAIL_OPTIONS: { id: EmailPref; title: string; line: string }[] = [
  { id: "fail", title: "When a place fails or is closed", line: "One email per Fail or Closed result, with its date and what was found." },
  { id: "off", title: "Don't email me", line: "Alerts still show up in Following and on the bell." },
];

let current: EmailPref = "fail";
const subs = new Set<() => void>();
const store = {
  get: () => current,
  set(v: EmailPref) { current = v; subs.forEach((f) => f()); },
  subscribe(f: () => void) { subs.add(f); return () => { subs.delete(f); }; },
};
export const useEmailPref = () => useSyncExternalStore(store.subscribe, store.get, store.get);

/** the radio card; `variant` picks the screen's class prefix (fo = Following, ac = Account) */
export function EmailAlertsCard({ variant, email, level = 2 }: { variant: "fo" | "ac"; email?: string | null; level?: 2 | 3 }) {
  const value = useEmailPref();
  const announce = useAnnounce();
  const id = useId();
  const [saved, setSaved] = useState(false);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const H = `h${level}` as "h2";
  const p = variant;
  const choose = (o: (typeof EMAIL_OPTIONS)[number]) => {
    store.set(o.id);
    setSaved(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setSaved(false), 3000);
    announce(`Saved. Email: ${o.title.toLowerCase()}.`);
  };
  return (
    <section className={p === "fo" ? "fo-set" : "ac-card"}>
      <div className={p === "fo" ? "fo-set__head" : "ac-card__head"}>
        <span className={p === "fo" ? "fo-set__ic" : "ac-ic"} aria-hidden="true"><Icon name={p === "fo" ? "mail" : "bell"} size={22} /></span>
        <H id={`${id}-h`}>Email alerts</H>
        <p className={p === "fo" ? "fo-saved" : "ac-saved"} aria-hidden="true">{saved ? <><Icon name="check" size={18} />Saved</> : null}</p>
        <p>{email ? `Sent to ${email}.` : "Sent to the address on your account."}</p>
      </div>
      <fieldset className={`${p}-fs`} aria-labelledby={`${id}-h`}>
        {EMAIL_OPTIONS.map((o) => (
          <label key={o.id} className={`${p}-radio`}>
            <input type="radio" name={`${id}-email`} value={o.id} className={`${p}-hide`} checked={value === o.id} onChange={(e) => { if (e.target.checked) choose(o); }} />
            <span className={`${p}-radio__t`}><b>{o.title}</b><small>{o.line}</small></span>
            <span className={`${p}-rdot`} aria-hidden="true" />
          </label>
        ))}
      </fieldset>
      <p className={`${p}-note`}>
        {p === "fo"
          ? "Alerts for places you follow always appear here. They come from the City's inspection data as it is published."
          : "New Fail or Closed results for places you follow always appear in Following and on the bell."}
      </p>
    </section>
  );
}
