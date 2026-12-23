/**
 * Follow for screens (Restaurant, Search, Chain): signed in → optimistic follow / unfollow (the data layer updates
 * the cache at once and rolls back on error) + a toast with Undo; signed out → a calm sign-in prompt (a Sheet)
 * that sends the person to /login with ?next=<this page> so they come straight back.
 *
 *   const follow = useFollowActions();
 *   <FollowToggle following={follow.isFollowing(p.licenseNo)} onChange={(v) => follow.set(p, v)} … />
 *   {follow.prompt}
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useLocation } from "react-router";
import type { EstablishmentSummary } from "@safeplate/shared";
import { useFollow, useFollows, useMe, useUnfollow } from "../../data";
import { Button, Sheet, placeName, useToast } from "../../ui";

export interface FollowActions {
  signedIn: boolean;
  isFollowing: (licenseNo: string) => boolean;
  /** follow (true) or unfollow (false); signed out it opens the sign-in prompt */
  set: (place: EstablishmentSummary, next: boolean) => void;
  pending: boolean;
  /** render once: the sign-in prompt sheet */
  prompt: ReactNode;
}

export function useFollowActions(): FollowActions {
  const me = useMe();
  const signedIn = !!me.data;
  const follows = useFollows();
  const follow = useFollow();
  const unfollow = useUnfollow();
  const toast = useToast();
  const [asking, setAsking] = useState<EstablishmentSummary | null>(null);
  const location = useLocation();

  const isFollowing = useCallback((licenseNo: string) => !!follows.data?.items.some((f) => f.licenseNo === licenseNo), [follows.data]);

  const latest = useRef<FollowActions["set"]>(() => {});
  // a tap before the session (or the follow list) has loaded waits for it, then does what the person asked
  const waiting = useRef<{ place: EstablishmentSummary; next: boolean } | null>(null);
  const loading = me.isPending || (signedIn && follows.isPending);
  useEffect(() => {
    const w = waiting.current;
    if (!w || loading) return;
    waiting.current = null;
    if (signedIn && isFollowing(w.place.licenseNo) === w.next) return; // already so
    latest.current(w.place, w.next);
  }, [loading, signedIn]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = useCallback<FollowActions["set"]>((place, next) => {
    if (loading) { waiting.current = { place, next }; return; }
    if (!signedIn) { setAsking(place); return; }
    const name = placeName(place);
    const failed = () => toast({ text: `Couldn't update Following for ${name}. Check your connection and try again.`, icon: "offline" });
    if (next) follow.mutate({ licenseNo: place.licenseNo, place }, { onError: failed });
    else unfollow.mutate({ licenseNo: place.licenseNo }, { onError: failed });
    toast({
      text: next ? `Following ${name}. We'll tell you when the City posts a new result.` : `Unfollowed ${name}.`,
      icon: next ? "check" : "follow",
      action: { label: "Undo", sr: next ? `following ${name}` : `unfollowing ${name}`, onClick: () => latest.current(place, !next) },
    });
  }, [loading, signedIn, follow, unfollow, toast]);
  latest.current = set;

  const next = encodeURIComponent(location.pathname + location.search);
  const close = () => setAsking(null);
  const name = asking ? placeName(asking) : "";
  const prompt = (
    <Sheet
      open={!!asking}
      onClose={close}
      title="Sign in to follow"
      footer={
        <div className="rx-signin__acts">
          <Button variant="primary" to={`/login?next=${next}`} onClick={close} full>Sign in</Button>
          <Button variant="tertiary" onClick={close}>Not now</Button>
        </div>
      }
    >
      <div className="rx-signin">
        <p>Following {name || "a place"} needs a free SafePlate account.</p>
        <p>When the City posts a new inspection result for a place you follow, we send you an alert with the result and its date. You can unfollow at any time.</p>
      </div>
    </Sheet>
  );

  return { signedIn, isFollowing, set, pending: follow.isPending || unfollow.isPending, prompt };
}
