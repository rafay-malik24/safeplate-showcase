/**
 * Search text rules (ported from the MySQL version's fn_search_key / v_search_text and its use of SOUNDEX).
 *   searchKey: lower case, accents dropped ("Café" -> "cafe"), apostrophes dropped ("Joe's" -> "joes"), every
 *              other run of non-letters/digits (including "&") turned into one space.
 *   soundex:   MySQL's SOUNDEX (first letter + digit codes, vowels skipped without breaking a run, at least 4
 *              characters, never truncated), so close spellings match the way they did.
 */

export const FILLER = new Set(["and", "the", "of", "at", "n"]);

export function searchKey(text: string | null | undefined): string {
  if (!text) return "";
  return text
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/['’`]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** searchKey of several parts joined with spaces (CONCAT_WS: empty parts skipped). */
export const keyOf = (...parts: (string | null | undefined)[]) => searchKey(parts.filter((p) => p != null && p !== "").join(" "));

// A-Z → MySQL's soundex digit ('0' = skipped: vowels, H, W, Y)
const MAP = "01230120022455012623010202";

export function soundex(word: string): string {
  let out = "";
  let last = "";
  for (const ch of word.toUpperCase()) {
    const i = ch.charCodeAt(0) - 65;
    const isAz = i >= 0 && i < 26;
    if (!out) {
      if (!/\p{L}/u.test(ch)) continue;
      out = ch;
      last = isAz ? MAP[i]! : "0";
      continue;
    }
    if (!/\p{L}/u.test(ch)) continue;
    const code = isAz ? MAP[i]! : "0";
    if (code !== "0" && code !== last) {
      out += code;
      last = code;
    }
  }
  return out ? out.padEnd(4, "0") : "";
}

/** The words of a query in search normal form, filler words dropped (unless that leaves nothing). */
export function queryWords(q: string): { key: string; words: string[] } {
  const raw = searchKey(q);
  const all = [...new Set(raw.split(" ").filter((w) => w !== ""))];
  const kept = all.filter((w) => !FILLER.has(w));
  if (kept.length === 0) return { key: raw, words: all };
  const key = ` ${raw} `.replace(/ (?:and|the|of|at|n)(?= )/g, "").trim();
  return { key, words: kept };
}

/** Does `word` start a word anywhere in `key` (a search-normal-form string)? */
export const startsWord = (key: string, word: string) => key.startsWith(word) || key.includes(" " + word);
