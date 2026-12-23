/**
 * SearchField (kit.js K.searchField): a search landmark (role="search") with a 48 px pill, a visually hidden
 * label, the search icon, an optional Clear button, and Enter to submit. The pill's :focus-within ring is the
 * focus indicator. Controlled (`value` + `onChange`) or uncontrolled (`defaultValue`).
 */
import { forwardRef, useId, useImperativeHandle, useRef, useState, type FormEvent } from "react";
import { IconButton } from "./Button";
import { cx } from "./cx";
import { Icon } from "./Icon";

export interface SearchFieldProps {
  /** accessible label of the input */
  label?: string;
  /** name of the search landmark (unique per page) */
  region?: string;
  placeholder?: string;
  value?: string;
  defaultValue?: string;
  onChange?: (q: string) => void;
  onSubmit?: (q: string) => void;
  /** show a Clear button while there is text */
  clearable?: boolean;
  size?: "md" | "lg";
  disabled?: boolean;
  autoFocus?: boolean;
  className?: string;
}

export const SearchField = forwardRef<HTMLInputElement | null, SearchFieldProps>(function SearchField(
  { label = "Search restaurants, cuisines, neighborhoods", region = "Search restaurants", placeholder, value, defaultValue = "", onChange, onSubmit, clearable = true, size = "md", disabled, autoFocus, className },
  ref,
) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  useImperativeHandle(ref, () => input.current as HTMLInputElement);
  const [own, setOwn] = useState(defaultValue);
  const q = value ?? own;
  const set = (v: string) => { if (value === undefined) setOwn(v); onChange?.(v); };
  const submit = (e: FormEvent) => { e.preventDefault(); onSubmit?.(q); };
  return (
    <form role="search" aria-label={region} className={cx("uk-search", `uk-search--${size}`, disabled && "is-disabled", className)} onSubmit={submit}>
      <label className="sr-only" htmlFor={id}>{label}</label>
      <Icon name="search" size={20} className="uk-search__icon" />
      <input
        ref={input}
        id={id}
        type="search"
        className="uk-search__input"
        placeholder={placeholder ?? "Search restaurants, cuisines, neighborhoods"}
        autoComplete="off"
        enterKeyHint="search"
        value={q}
        disabled={disabled}
        autoFocus={autoFocus}
        onChange={(e) => set(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Escape" && q) { e.preventDefault(); set(""); } }}
      />
      {clearable && q && !disabled ? (
        <IconButton icon="close" label="Clear search" className="uk-search__clear" onClick={() => { set(""); input.current?.focus(); }} />
      ) : null}
    </form>
  );
});
