/**
 * SearchCombobox: a search field with suggestions as you type, used by the Search screen (phone + the desktop heading)
 * and the desktop top bar. ARIA 1.2 combobox: the input (role=combobox, aria-expanded, aria-controls,
 * aria-activedescendant) over a listbox of grouped options.
 *
 *   empty + focused   recent searches (this device only, clearable), when there are any
 *   1 character       "Search for “q”"
 *   2+ characters     + places (name, neighborhood, dated result, distance from the chosen point), cuisines
 *                     ("Thai · 24 places", applies that cuisine group) and neighborhoods, from GET /establishments/suggest
 *                     (debounced 150 ms; the last list stays while the next loads, so it doesn't flicker)
 *
 * Keys: Down / Up move through the options (wrapping), Enter picks one (or searches for the text), Escape closes (and,
 * when already closed, clears), Tab moves on as usual. Focus stays in the field, so nothing is trapped; the list closes
 * on blur or a click outside. The app's polite live region says how many suggestions there are. Desktop: a dropdown
 * under the field; phone (`mobile`): inline in `host`, under the sticky field, with a Cancel button. Plain text only.
 */
import { forwardRef, useEffect, useId, useImperativeHandle, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cuisineGroupLabel, SUGGEST_MIN, useSuggest, type LatLng } from "../data";
import { useAnnounce } from "../lib/announce";
import { slug } from "../lib/slug";
import { Button, IconButton } from "../ui/Button";
import { cx } from "../ui/cx";
import { formatDistance, plural } from "../ui/format";
import { Icon, type IconName } from "../ui/Icon";
import { ResultMark } from "../ui/ResultMark";
import type { Recent } from "./recents";
import "./search-combobox.css";

export type Choice =
  | { kind: "query"; value: string }
  | { kind: "place"; licenseNo: string; name: string }
  | { kind: "hood"; slug: string; label: string }
  | { kind: "cuisine"; id: string; label: string }
  | { kind: "recent"; recent: Recent };

/** what a choice adds to the recent searches (null: nothing, e.g. an empty query) */
export function recentOf(c: Choice): Recent | null {
  switch (c.kind) {
    case "query": return c.value ? { kind: "q", value: c.value.toLowerCase(), label: c.value } : null;
    case "place": return { kind: "place", value: c.licenseNo, label: c.name };
    case "hood": return { kind: "hood", value: c.slug, label: c.label };
    case "cuisine": return { kind: "cuisine", value: c.id, label: c.label };
    case "recent": return c.recent;
  }
}

/** where a choice goes from outside the Search screen (the top bar) */
export function choiceHref(c: Choice): string {
  const r = c.kind === "recent" ? c.recent : null;
  if (c.kind === "place" || r?.kind === "place") return `/r/${encodeURIComponent(c.kind === "place" ? c.licenseNo : r!.value)}`;
  if (c.kind === "hood" || r?.kind === "hood") return `/search?hood=${encodeURIComponent(c.kind === "hood" ? c.slug : r!.value)}`;
  if (c.kind === "cuisine" || r?.kind === "cuisine") return `/search?cuisine=${encodeURIComponent(c.kind === "cuisine" ? c.id : r!.value)}`;
  const q = c.kind === "query" ? c.value.trim() : r!.label;
  return q ? `/search?q=${encodeURIComponent(q)}` : "/search";
}

export interface SearchComboboxHandle { focus(): void; close(): void }

export interface SearchComboboxProps {
  /** the committed query (the Search URL's q; "" in the top bar) */
  value: string;
  /** the person is using the field (focused, list allowed); the list shows when there is something to show */
  open: boolean;
  setOpen: (open: boolean) => void;
  onChoose: (c: Choice) => void;
  recents: Recent[];
  onClearRecents: () => void;
  /** the chosen point (location chip): suggestions show distances and put the nearest first */
  origin: LatLng | null;
  /** the search landmark's name (unique per page) */
  region: string;
  placeholder: string;
  /** phone: the list goes inline into `host` (in the page flow, under the sticky field) and a Cancel button shows */
  mobile?: boolean;
  host?: HTMLElement | null;
  /** tells the page whether the list is showing (the phone hides the results meanwhile) */
  onShownChange?: (shown: boolean) => void;
  autoFocus?: boolean;
  className?: string;
}

const LABEL = "Search restaurants, cuisines, neighborhoods";
const KIND: Record<Recent["kind"], string | null> = { q: null, hood: "Neighborhood", cuisine: "Cuisine", place: "Restaurant" };
const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");

function useDebounced<T>(v: T, ms: number) {
  const [d, setD] = useState(v);
  useEffect(() => { const t = window.setTimeout(() => setD(v), ms); return () => window.clearTimeout(t); }, [v, ms]);
  return d;
}

/** the typed text in bold where it appears in `text` (plain text nodes) */
function hl(text: string, t: string): ReactNode {
  const i = t ? norm(text).indexOf(t) : -1;
  if (i < 0 || norm(text).length !== text.length) return text;
  return <>{text.slice(0, i)}<b>{text.slice(i, i + t.length)}</b>{text.slice(i + t.length)}</>;
}

interface Opt { id: string; choice: Choice; node: ReactNode; cls?: string }

export const SearchCombobox = forwardRef<SearchComboboxHandle, SearchComboboxProps>(function SearchCombobox(props, ref) {
  const { value, open, setOpen, onChoose, recents, onClearRecents, origin, region, placeholder, mobile = false, host, onShownChange, autoFocus, className } = props;
  const uid = useId();
  const lb = `${uid}-lb`;
  const input = useRef<HTMLInputElement>(null);
  const zone = useRef<HTMLDivElement>(null);
  const [text, setText] = useState(value);
  const [active, setActive] = useState(-1);
  const suppress = useRef(false);
  const announce = useAnnounce();
  useEffect(() => { setText(value); }, [value]);
  useImperativeHandle(ref, () => ({ focus: () => input.current?.focus({ preventScroll: true }), close: () => setOpen(false) }), [setOpen]);
  useEffect(() => { if (autoFocus) input.current?.focus({ preventScroll: true }); }, [autoFocus]);

  const typed = text.trim();
  const t = norm(typed);
  const dt = useDebounced(typed, 150);
  const sq = useSuggest(open && dt.length >= SUGGEST_MIN ? { q: dt, ...(origin ? { lat: origin.lat, lng: origin.lng } : {}) } : null);
  // the answer for the text (or, while the next one loads, the previous answer); never a list for text that's gone
  const live = typed.length >= SUGGEST_MIN ? sq.data : undefined;
  const settled = !!sq.data && !sq.isPlaceholderData && !sq.isFetching && dt === typed;

  const opts: Opt[] = [];
  const groups: { label: string; items: Opt[] }[] = [];
  const opt = (choice: Choice, node: ReactNode, cls?: string): Opt => { const o = { id: `${uid}-o${opts.length}`, choice, node, cls }; opts.push(o); return o; };
  const disc = (icon: IconName) => <span className="sx-disc" aria-hidden="true"><Icon name={icon} size={20} /></span>;
  const txt = (main: ReactNode, line?: ReactNode) => <span className="sx-txt"><span className="sx-main">{main}</span>{line ? <span className="sx-line">{line}</span> : null}</span>;
  const n = (count: number) => <span className="sx-n"> · {plural(count, "place")}</span>;

  if (!typed) {
    if (recents.length) groups.push({ label: "Recent searches", items: recents.map((r) => opt({ kind: "recent", recent: r }, <>{disc("history")}{txt(r.label, KIND[r.kind])}</>)) });
  } else {
    groups.push({ label: "", items: [opt({ kind: "query", value: typed }, <>{disc("search")}{txt(<>Search for “<b>{typed}</b>”</>)}</>)] });
    if (live?.places.length) groups.push({ label: "Places", items: live.places.map((p) => opt({ kind: "place", licenseNo: p.licenseNo, name: p.businessName }, <>
      {disc("store")}
      {txt(hl(p.businessName, t), [p.neighborhood, p.distanceM != null ? formatDistance(p.distanceM) : null].filter(Boolean).join(" · ") || null)}
      <span className="sx-end"><ResultMark latest={p.latestResult} size="sm" /></span>
    </>, "sx-opt--place")) });
    if (live?.cuisines.length) groups.push({ label: "Cuisines", items: live.cuisines.map((c) => {
      const group = cuisineGroupLabel(c.group) ?? c.label;
      return opt({ kind: "cuisine", id: c.group, label: group }, <>{disc("utensils")}{txt(<>{hl(c.label, t)}{n(c.count)}</>, group !== c.label ? `Cuisine filter: ${group}` : "Cuisine filter")}</>);
    }) });
    if (live?.neighborhoods.length) groups.push({ label: "Neighborhoods", items: live.neighborhoods.map((h) =>
      opt({ kind: "hood", slug: slug(h.name), label: h.name }, <>{disc("pin")}{txt(<>{hl(h.name, t)}{n(h.count)}</>, "Neighborhood filter")}</>)) });
  }
  const shown = open && opts.length > 0;
  const suggestions = opts.length - 1;

  useEffect(() => { onShownChange?.(shown); }, [shown]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setActive(-1); }, [t, open, live]);
  const activeId = shown && active >= 0 && opts[active] ? opts[active]!.id : undefined;
  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView({ block: "nearest" });
  }, [activeId]);

  // the count, once per settled answer, in the app's polite live region
  const msg = !shown ? null
    : !typed ? `${plural(recents.length, "recent search", "recent searches")}. Use the up and down arrow keys to choose one.`
    : typed.length < SUGGEST_MIN || !settled ? null
    : suggestions > 0 ? `${plural(suggestions, "suggestion")} for “${typed}”. Use the up and down arrow keys to choose one.`
    : `No suggestions for “${typed}”. Press Enter to search.`;
  const said = useRef<string | null>(null);
  useEffect(() => {
    if (!open) { said.current = null; return; }
    if (msg && msg !== said.current) { said.current = msg; announce(msg); }
  }, [msg, open, announce]);

  const inZone = (el: EventTarget | null) => !!el && el instanceof Node && (!!zone.current?.contains(el) || !!host?.contains(el));
  // a click anywhere else closes the list (focus may stay where it was, e.g. a click on plain text)
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => { if (!inZone(e.target)) setOpen(false); };
    document.addEventListener("pointerdown", down);
    return () => document.removeEventListener("pointerdown", down);
  }, [open, host]); // eslint-disable-line react-hooks/exhaustive-deps

  const choose = (c: Choice) => {
    setOpen(false);
    const q = c.kind === "query" ? c.value : c.kind === "recent" && c.recent.kind === "q" ? c.recent.label : null;
    // a place, cuisine or neighborhood leaves the field as it was; a query stays in it
    setText(q ?? value);
    onChoose(c);
  };
  const submit = () => choose({ kind: "query", value: typed });

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) { setOpen(true); return; }
      const count = opts.length;
      if (!count) return;
      let i = active + (e.key === "ArrowDown" ? 1 : -1);
      if (i >= count) i = 0;
      if (i < 0) i = count - 1;
      setActive(i);
    } else if (e.key === "Enter") {
      if (e.nativeEvent.isComposing) return;
      e.preventDefault();
      if (shown && opts[active]) choose(opts[active]!.choice);
      else submit();
    } else if (e.key === "Escape") {
      if (shown) { e.preventDefault(); setOpen(false); setActive(-1); }
      else if (text || value) { e.preventDefault(); setText(""); if (value) onChoose({ kind: "query", value: "" }); }
    }
  };

  const listbox = (
    <div
      className={cx("sx-pop", mobile ? "sx-pop--inline" : "sx-pop--drop", shown && "is-open")}
      hidden={!shown}
      // keep focus in the field while picking with a pointer (the footer's button takes focus as usual)
      onPointerDown={(e) => { if (!(e.target as HTMLElement).closest("button")) e.preventDefault(); }}
    >
      <div className="sx-lb" role="listbox" id={lb} aria-label="Search suggestions">
        {groups.map((g, gi) => (
          <div key={gi} className="sx-grp" role="group" aria-label={g.label || "Search"}>
            {g.label ? <div className="sx-h" aria-hidden="true">{g.label}</div> : null}
            {g.items.map((o) => (
              <div key={o.id} id={o.id} role="option" aria-selected={activeId === o.id} className={cx("sx-opt", o.cls, activeId === o.id && "is-active")}
                onClick={() => choose(o.choice)} onPointerMove={() => { const i = opts.indexOf(o); if (i !== active) setActive(i); }}>
                {o.node}
              </div>
            ))}
          </div>
        ))}
      </div>
      {!typed && recents.length ? (
        <div className="sx-foot">
          <Button variant="tertiary" size="sm" onClick={() => { onClearRecents(); input.current?.focus({ preventScroll: true }); announce("Recent searches cleared."); }}>Clear recent searches</Button>
        </div>
      ) : null}
    </div>
  );

  return (
    <div ref={zone} className={cx("sx", shown && "is-open", className)} onBlur={(e) => { if (open && !inZone(e.relatedTarget)) setOpen(false); }}>
      <div className="sx-row">
        <form role="search" aria-label={region} className="uk-search uk-search--md" onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <label className="sr-only" htmlFor={`${uid}-in`}>{LABEL}</label>
          <Icon name="search" size={20} className="uk-search__icon" />
          <input
            ref={input}
            id={`${uid}-in`}
            type="search"
            className="uk-search__input"
            placeholder={placeholder}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            enterKeyHint="search"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={shown}
            aria-controls={lb}
            aria-activedescendant={activeId}
            value={text}
            maxLength={100}
            onChange={(e) => { setText(e.target.value); if (!open) setOpen(true); }}
            onFocus={() => { if (suppress.current) suppress.current = false; else setOpen(true); }}
            onClick={() => { if (!open) setOpen(true); }}
            onKeyDown={onKey}
          />
          {text ? (
            <IconButton icon="close" label="Clear search text" className="uk-search__clear sx-clear"
              onClick={() => { const had = !!value; setText(""); input.current?.focus({ preventScroll: true }); setOpen(true); if (had) onChoose({ kind: "query", value: "" }); }} />
          ) : null}
          {mobile ? null : listbox}
        </form>
        {mobile && open ? (
          <button type="button" className="sx-cancel" onClick={() => { setText(value); setOpen(false); suppress.current = true; input.current?.focus({ preventScroll: true }); }}>Cancel</button>
        ) : null}
      </div>
      {mobile && host ? createPortal(listbox, host) : null}
    </div>
  );
});
