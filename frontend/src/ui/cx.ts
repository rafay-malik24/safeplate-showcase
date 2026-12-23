import type { CSSProperties } from "react";

/** className join: falsy parts dropped. */
export const cx = (...parts: (string | false | null | undefined | 0)[]) => parts.filter(Boolean).join(" ");

/** inline CSS custom properties: style={vars({ "--v": "40%" })} */
export const vars = (v: Record<`--${string}`, string | number>, extra?: CSSProperties): CSSProperties => ({ ...(v as CSSProperties), ...extra });
