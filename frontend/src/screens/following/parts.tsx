/** Pieces the Following screen shares with Insights and Account: a followable place card, how-following-works steps. */
import { useLocation, useNavigate } from "react-router";
import type { EstablishmentSummary, NearbyEstablishment } from "@safeplate/shared";
import { useAnnounce } from "../../app";
import { useFollowToggle } from "../../data";
import { Icon, PlaceCard, placeName, type IconName } from "../../ui";
import type { ReactNode } from "react";
import { photoOf } from "./helpers";

/** a PlaceCard whose bookmark follows / unfollows (signed out: opens Sign in and comes back here) */
export function FollowablePlaceCard({ place, level = 3, extra }: { place: EstablishmentSummary | NearbyEstablishment; level?: 2 | 3 | 4; extra?: ReactNode }) {
  const ft = useFollowToggle(place.licenseNo);
  const navigate = useNavigate();
  const loc = useLocation();
  const announce = useAnnounce();
  const name = placeName(place);
  return (
    <PlaceCard
      place={place}
      photo={photoOf(place)}
      cuisine={place.cuisine ?? null}
      level={level}
      extra={extra}
      following={ft.isFollowing}
      onFollowChange={() => {
        if (!ft.toggle(place)) {
          navigate(`/login?next=${encodeURIComponent(loc.pathname + loc.search)}`);
          return;
        }
        announce(ft.isFollowing ? `Unfollowed ${name}.` : `Following ${name}.`);
      }}
    />
  );
}

export function Steps({ label = "How following works" }: { label?: string }) {
  const step = (icon: IconName, t: string, s: string) => (
    <li className="fo-step">
      <span className="fo-step__ic" aria-hidden="true"><Icon name={icon} size={22} /></span>
      <b>{t}</b>
      <small>{s}</small>
    </li>
  );
  return (
    <ol className="fo-steps" aria-label={label}>
      {step("search", "Find a place", "By name, cuisine or neighborhood.")}
      {step("follow", "Tap Follow", "On any card or restaurant page.")}
      {step("bell", "Get the new result", "A Fail or Closed result shows up here, with its date.")}
    </ol>
  );
}
