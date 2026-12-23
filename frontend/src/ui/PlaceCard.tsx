/**
 * PlaceCard (tile) and PlaceRow (list row): kit.js K.storeCard. Photo (decorative, falls back to the designed
 * tile), name (one line; its link covers the card and zoom-opens the Restaurant page), "Neighborhood · Cuisine ·
 * 0.4 mi", the dated result sticker, SafePlate's risk estimate, and option D's last-three-inspection slots.
 * Plain props typed by @safeplate/shared; no data fetching. Follow shows when `onFollowChange` is given.
 */
import type { ReactNode } from "react";
import type { EstablishmentSummary, NearbyEstablishment } from "@safeplate/shared";
import type { To } from "react-router";
import { ZoomLink } from "../app/zoom";
import { cx } from "./cx";
import { formatDistance } from "./format";
import { FollowToggle } from "./FollowToggle";
import { InspectionSlots, type SlotItem } from "./InspectionSlots";
import { PlacePhoto } from "./PlacePhoto";
import { ResultMark } from "./ResultMark";
import { RiskMeter } from "./RiskMeter";

export interface PlaceCardProps {
  place: EstablishmentSummary | NearbyEstablishment;
  /** default: /r/<licenseNo> */
  href?: To;
  photo?: { src: string; srcSet?: string } | null;
  /** cuisine word for the meta line (not in the City data) */
  cuisine?: string | null;
  /** overrides the distance from distanceM ("0.4 mi") */
  distance?: string | null;
  /** extra meta parts after the defaults */
  meta?: string[];
  /** the last inspections, newest first (option D slots); omit to hide the slots */
  inspections?: SlotItem[];
  /** total inspections on record (for "+N more") */
  inspectionTotal?: number;
  following?: boolean;
  onFollowChange?: (next: boolean) => void;
  /** heading level of the name (default 3: under an h2 section) */
  level?: 2 | 3 | 4;
  /** extra line under the facts ("Passed again 21 days later") */
  extra?: ReactNode;
  /** put the result sticker on the photo instead of under the name */
  stickerOnPhoto?: boolean;
  eager?: boolean;
  className?: string;
}

export const placeName = (p: EstablishmentSummary) => p.dbaName || p.businessName;

function metaLine(p: PlaceCardProps["place"], cuisine?: string | null, distance?: string | null, extra?: string[]) {
  const d = distance ?? ("distanceM" in p ? formatDistance(p.distanceM) : null);
  return [p.neighborhood, cuisine, d, ...(extra ?? [])].filter(Boolean).join(" · ");
}

export function PlaceCard(props: PlaceCardProps) {
  const { place: p, href, photo, cuisine, distance, meta, inspections, inspectionTotal, following = false, onFollowChange, level = 3, extra, stickerOnPhoto, eager, className } = props;
  const name = placeName(p);
  const to = href ?? `/r/${encodeURIComponent(p.licenseNo)}`;
  const H = `h${level}` as "h3";
  const sticker = <ResultMark latest={p.latestResult} size="sm" />;
  return (
    <article className={cx("uk-card", "uk-card--tile", className)} data-zoom-origin={p.licenseNo}>
      <div className="uk-card__media" data-zoom-photo="">
        <PlacePhoto name={name} src={photo?.src} srcSet={photo?.srcSet} sizes="(max-width: 767px) 256px, 280px" neighborhood={p.neighborhood} result={p.latestResult?.category} eager={eager} />
        {stickerOnPhoto ? sticker : null}
        {onFollowChange ? <FollowToggle name={name} following={following} onChange={onFollowChange} /> : null}
      </div>
      <div className="uk-card__body">
        <H className="uk-card__title">
          <ZoomLink className="uk-card__link" to={to} zoomId={p.licenseNo} name={name}>{name}</ZoomLink>
        </H>
        <p className="uk-card__meta">{metaLine(p, cuisine, distance, meta)}</p>
        <div className="uk-card__facts">
          {stickerOnPhoto ? null : sticker}
          <RiskMeter score={p.riskScore} />
        </div>
        {extra ? <div className="uk-card__extra">{extra}</div> : null}
        {inspections ? <InspectionSlots items={inspections} total={inspectionTotal} name={name} moreHref={to} /> : null}
      </div>
    </article>
  );
}

/** list row: 88 px square thumb · name / meta / facts · follow; slots under it across the row */
export function PlaceRow(props: PlaceCardProps) {
  const { place: p, href, photo, cuisine, distance, meta, inspections, inspectionTotal, following = false, onFollowChange, level = 3, extra, className } = props;
  const name = placeName(p);
  const to = href ?? `/r/${encodeURIComponent(p.licenseNo)}`;
  const H = `h${level}` as "h3";
  return (
    <article className={cx("uk-card", "uk-card--row", className)} data-zoom-origin={p.licenseNo}>
      <div className="uk-card__media" data-zoom-photo="">
        <PlacePhoto name={name} src={photo?.src} srcSet={photo?.srcSet} sizes="96px" neighborhood={p.neighborhood} result={p.latestResult?.category} small />
      </div>
      <div className="uk-card__body">
        <H className="uk-card__title">
          <ZoomLink className="uk-card__link" to={to} zoomId={p.licenseNo} name={name}>{name}</ZoomLink>
        </H>
        <p className="uk-card__meta">{metaLine(p, cuisine, distance, meta)}</p>
      </div>
      <div className="uk-card__facts">
        <ResultMark latest={p.latestResult} size="sm" />
        <RiskMeter score={p.riskScore} />
        {extra ? <div className="uk-card__extra">{extra}</div> : null}
      </div>
      {onFollowChange ? (
        <div className="uk-card__end"><FollowToggle name={name} following={following} onChange={onFollowChange} variant="row" /></div>
      ) : null}
      {inspections ? <InspectionSlots items={inspections} total={inspectionTotal} name={name} moreHref={to} /> : null}
    </article>
  );
}
