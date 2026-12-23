/**
 * PlacePhoto: fills its positioned parent (the card's 3:2 or 1:1 media box). The City data has no photos, so
 * `src` is optional; without one (or when the image fails) it shows a designed tile: the name's initials, a small
 * result mark and a tint picked per neighborhood. Never a broken image. Photos are decorative (alt=""): the
 * place name and the dated result next to it carry the meaning. Mock photos: frontend/public/media (licensed,
 * logged in docs/IMAGE_CREDITS.md, never an identifiable restaurant).
 */
import { useState } from "react";
import type { ResultCategory } from "@safeplate/shared";
import { cx, vars } from "./cx";
import { initials, tintIndex } from "./format";
import { Icon } from "./Icon";
import { resultIcon, resultTone } from "./ResultMark";

export interface PlacePhotoProps {
  name: string;
  src?: string | null;
  srcSet?: string;
  sizes?: string;
  neighborhood?: string | null;
  /** the latest result, drawn as a small mark on the fallback tile */
  result?: ResultCategory | null;
  eager?: boolean;
  /** small thumbnails (rows): smaller initials and mark */
  small?: boolean;
  className?: string;
}

/** srcset for a frontend/public/media stem ("pho-overhead" → 480/960/1440 webp) */
export const mediaSrc = (stem: string, widths: number[] = [480, 960, 1440]) => ({
  src: `/media/${stem}-${widths[1] ?? widths[0]}.webp`,
  srcSet: widths.map((w) => `/media/${stem}-${w}.webp ${w}w`).join(", "),
});

export function PlacePhoto({ name, src, srcSet, sizes = "300px", neighborhood, result, eager, small, className }: PlacePhotoProps) {
  const [failed, setFailed] = useState<string | null>(null);
  if (src && failed !== src) {
    return (
      <span className={cx("uk-photo", className)}>
        <img src={src} srcSet={srcSet} sizes={sizes} alt="" loading={eager ? "eager" : "lazy"} decoding="async" onError={() => setFailed(src)} />
      </span>
    );
  }
  return (
    <span className={cx("uk-photo", "uk-photo--tile", small && "uk-photo--small", className)} style={vars({ "--ui-tile": `var(--ui-tile-${tintIndex(neighborhood)})` })} aria-hidden="true">
      <span className="uk-photo__initials">{initials(name)}</span>
      {result ? (
        <span className={cx("uk-photo__mark", `is-${resultTone(result)}`)}>
          <Icon name={resultIcon(result)} size={small ? 14 : 18} />
        </span>
      ) : null}
    </span>
  );
}
