/**
 * Following + alerts (design-lab/ui/following.js).
 * - Alerts inbox: a Fail or Closed City result at a place you follow (the database trigger's rule), grouped by day,
 *   unread dot + tint + "Unread" for screen readers, relative time, the dated result sticker, what it was before;
 *   mark one or all as read (optimistic; the tab bar / rail / bell badge follows); focus moves to the next unread.
 * - The places you follow: latest result + date, risk estimate, what changed since you followed (from the
 *   inspection history), the last five results oldest to newest, Unfollow with an 8 s Undo toast.
 * - Email alert settings. New account (no follows): how following works + places nearby to follow.
 * - Signed out: a calm explainer with Sign in (Google; the first sign-in creates the account).
 * Desktop: inbox beside the followed list + settings. Phone: segmented tabs (Alerts · Following · Settings).
 */
import "./following.css";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import type { Alert, Follow, LatestResult } from "@safeplate/shared";
import { PushedBack, Screen, ZoomLink, useAnnounce, useArea, useIsDesktop } from "../../app";
import { placeDistanceM, useAlerts, useFollow, useFollows, useNearby, useReadAlert, useReadAllAlerts, useSession, useUnfollow } from "../../data";
import {
  Button, Carousel, EmptyState, ErrorState, Icon, IconButton, PlacePhoto, ResultMark, RiskMeter, SkeletonCarousel,
  formatDate, formatDistance, placeName, plural, RESULT_LABEL, resultIcon, useToast,
} from "../../ui";
import { bostonDay, dayLabel, monthYear, photoOf, relTime, violationLine } from "./helpers";
import { FollowablePlaceCard, Steps } from "./parts";
import { EmailAlertsCard } from "../account/alertPrefs";

/** links to another tab's root reset that tab's stack (cross-fade), like a tab tap */
const TAB = { sp: { nav: "tab" as const } };
type TabKey = "alerts" | "follows" | "settings";

export default function FollowingScreen() {
  const session = useSession();
  const follows = useFollows();
  const alerts = useAlerts();
  const signedIn = session.status === "signedIn";
  const loading = session.status === "loading" || (signedIn && (follows.isPending || alerts.isPending));
  let body: ReactNode;
  if (!signedIn) body = <SignedOut />;
  else if (follows.isError || alerts.isError || !follows.data || !alerts.data)
    body = (
      <>
        <Header />
        <ErrorState className="fo-error" onRetry={() => { void follows.refetch(); void alerts.refetch(); }} retrying={follows.isFetching || alerts.isFetching} />
      </>
    );
  else body = <SignedIn follows={follows.data.items} alerts={alerts.data} email={session.user?.email ?? null} />;
  return (
    <Screen title="Following" skeleton="list" loading={loading}>
      {body}
    </Screen>
  );
}

function Header({ sub }: { sub?: string }) {
  const desktop = useIsDesktop();
  if (!desktop)
    return (
      <div className="fo-mhead">
        <PushedBack />
        <h1 className="fo-title">Following</h1>
        <IconButton icon="search" label="Find places to follow" to="/search" state={TAB} />
      </div>
    );
  return (
    <div className="fo-head">
      <div className="fo-head__t">
        <h1 className="fo-title">Following</h1>
        {sub ? <p className="fo-sub">{sub}</p> : null}
      </div>
      <Button to="/search" state={TAB} icon="search">Find places to follow</Button>
    </div>
  );
}

/* ------------------------------------------------------------------ signed out */

function SignedOut() {
  return (
    <>
      <Header sub="Sign in to follow places and see their new results." />
      <div className="fo-onb">
        <div>
          <h2 className="fo-onb__t">Follow places to see their new results</h2>
          <p className="fo-onb__p">
            When the City posts a Fail or Closed result for a place you follow, it shows up here with its date. Following needs
            a free account. Searching, the map and every result stay open to everyone.
          </p>
          <div className="fo-onb__acts">
            <Button variant="primary" icon="login" to="/login?next=%2Ffollowing">Sign in</Button>
          </div>
          <p className="fo-privacy">
            <Icon name="lock" size={20} />
            <span>An account keeps your email, name and the places you follow. Your location is never stored.</span>
          </p>
        </div>
        <Steps />
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ signed in */

function SignedIn({ follows, alerts, email }: { follows: Follow[]; alerts: { items: Alert[]; unread: number }; email: string | null }) {
  const desktop = useIsDesktop();
  const root = useRef<HTMLDivElement>(null);
  const n = alerts.unread;
  const f = follows.length;
  const sub = `${f ? `${plural(f, "place")} you follow` : "Not following any places yet"} · ${n ? plural(n, "unread alert") : "no unread alerts"}`;
  const [tab, setTab] = useState<TabKey>(f ? "alerts" : "follows");

  const alertsSec = <AlertsSection alerts={alerts} srHeading={!desktop} />;
  const followsSec = <FollowsSection follows={follows} srHeading={!desktop} root={root} inlineOnboarding={!desktop} />;
  const settings = <section className="fo-sec"><EmailAlertsCard variant="fo" email={email} /></section>;

  if (!desktop) {
    return (
      <div ref={root}>
        <Header />
        <PhoneTabs tab={tab} onTab={setTab} unread={n} count={f} panels={{ alerts: alertsSec, follows: followsSec, settings }} />
      </div>
    );
  }
  return (
    <div ref={root}>
      <Header sub={sub} />
      {f ? null : <Onboarding level={2} />}
      <div className="fo-grid">
        {alertsSec}
        <div className="fo-side">
          <div hidden={!f}>{followsSec}</div>
          {settings}
        </div>
      </div>
    </div>
  );
}

function PhoneTabs({ tab, onTab, unread, count, panels }: { tab: TabKey; onTab: (t: TabKey) => void; unread: number; count: number; panels: Record<TabKey, ReactNode> }) {
  const id = useId();
  const refs = useRef<Partial<Record<TabKey, HTMLButtonElement | null>>>({});
  const defs: { id: TabKey; label: string; n: number; sr: string; plain?: boolean }[] = [
    { id: "alerts", label: "Alerts", n: unread, sr: unread ? `, ${unread} unread` : "" },
    { id: "follows", label: "Following", n: count, sr: count ? `, ${plural(count, "place")}` : "", plain: true },
    { id: "settings", label: "Settings", n: 0, sr: "" },
  ];
  const onKey = (e: KeyboardEvent, i: number) => {
    const k = e.key, len = defs.length;
    const j = k === "ArrowRight" ? (i + 1) % len : k === "ArrowLeft" ? (i - 1 + len) % len : k === "Home" ? 0 : k === "End" ? len - 1 : -1;
    if (j < 0) return;
    e.preventDefault();
    onTab(defs[j]!.id);
    refs.current[defs[j]!.id]?.focus();
  };
  return (
    <>
      <div className="fo-seg">
        <div className="fo-seg__track" role="tablist" aria-label="Following sections">
          {defs.map((d, i) => (
            <button
              key={d.id}
              ref={(el) => { refs.current[d.id] = el; }}
              type="button"
              role="tab"
              id={`${id}-tab-${d.id}`}
              aria-controls={`${id}-panel-${d.id}`}
              aria-selected={tab === d.id}
              tabIndex={tab === d.id ? 0 : -1}
              onClick={() => onTab(d.id)}
              onKeyDown={(e) => onKey(e, i)}
            >
              <span>{d.label}</span>
              {d.n ? <span className={d.plain ? "fo-seg__n fo-seg__n--plain" : "fo-seg__n"} aria-hidden="true">{d.n}</span> : null}
              {d.sr ? <span className="sr-only">{d.sr}</span> : null}
            </button>
          ))}
        </div>
      </div>
      {defs.map((d) => (
        <div key={d.id} className="fo-panel" role="tabpanel" id={`${id}-panel-${d.id}`} aria-labelledby={`${id}-tab-${d.id}`} tabIndex={0} hidden={tab !== d.id}>
          {panels[d.id]}
        </div>
      ))}
    </>
  );
}

/* ------------------------------------------------------------------ alerts */

function AlertsSection({ alerts, srHeading }: { alerts: { items: Alert[]; unread: number }; srHeading: boolean }) {
  const readOne = useReadAlert();
  const readAll = useReadAllAlerts();
  const announce = useAnnounce();
  const hid = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const inbox = useRef<HTMLDivElement>(null);
  const focusAfter = useRef<{ index: number; id: number } | null>(null);
  const n = alerts.unread;

  const groups = useMemo(() => {
    const out: { day: string; items: Alert[] }[] = [];
    for (const a of alerts.items) {
      const d = dayLabel(a.createdAt);
      const g = out.find((x) => x.day === d);
      if (g) g.items.push(a);
      else out.push({ day: d, items: [a] });
    }
    return out;
  }, [alerts.items]);

  // after "Mark read", focus moves to the next unread alert's button (or the heading when none are left)
  useLayoutEffect(() => {
    const t = focusAfter.current;
    if (!t || !alerts.items.find((a) => a.alertId === t.id)?.isRead) return; // wait for the optimistic update
    focusAfter.current = null;
    const btns = Array.from(inbox.current?.querySelectorAll<HTMLElement>(".fo-read") ?? []);
    (btns[Math.min(t.index, btns.length - 1)] ?? heading.current)?.focus();
  }, [alerts]);

  const markOne = (a: Alert, btn: HTMLElement) => {
    const all = Array.from(inbox.current?.querySelectorAll<HTMLElement>(".fo-read") ?? []);
    focusAfter.current = { index: Math.max(0, all.indexOf(btn)), id: a.alertId };
    readOne.mutate({ id: a.alertId });
    const left = Math.max(0, n - 1);
    announce(`Marked as read: ${a.businessName}. ${left ? `${plural(left, "unread alert")} left.` : "No unread alerts."}`);
  };
  const markAll = () => {
    readAll.mutate();
    heading.current?.focus({ preventScroll: true });
    announce("All alerts marked as read.");
  };

  return (
    <section className="fo-sec fo-alerts">
      <div className="fo-sechead">
        <h2 id={hid} ref={heading} tabIndex={-1} className={srHeading ? "sr-only" : undefined}>Alerts</h2>
        {n ? <span className="fo-new">{n} new</span> : null}
        <div className="fo-sechead__end">
          {n ? (
            <button type="button" className="fo-markall" onClick={markAll}>
              <Icon name="check" size={18} />Mark all read
            </button>
          ) : null}
        </div>
      </div>
      <div className="fo-inbox" ref={inbox}>
        {alerts.items.length ? (
          groups.map((g) => (
            <div key={g.day} className="fo-group">
              <h3 className="fo-day">{g.day}</h3>
              <ul className="fo-alist" role="list">
                {g.items.map((a) => <AlertItem key={a.alertId} a={a} onRead={markOne} onOpen={() => { if (!a.isRead) readOne.mutate({ id: a.alertId }); }} />)}
              </ul>
            </div>
          ))
        ) : (
          <EmptyState compact level={3} icon="bell" title="No alerts yet" body="When a place you follow gets a Fail or Closed result from the City, it shows up here with its date." />
        )}
      </div>
    </section>
  );
}

function AlertItem({ a, onRead, onOpen }: { a: Alert; onRead: (a: Alert, btn: HTMLElement) => void; onOpen: () => void }) {
  const desktop = useIsDesktop();
  const unread = !a.isRead;
  const p = a.establishment;
  const name = p ? placeName(p) : a.businessName;
  const photo = photoOf(p);
  const prev = a.previousResult ?? null;
  // the City's wording when it says more than the sticker ("Permit suspended", "Failed, sent to a hearing")
  const wording = a.result.code === "HE_Pass" || a.result.code === "HE_Fail" ? null : a.result.label || null;
  const facts = [wording, violationLine(a.violationCount, a.criticalCount)].filter(Boolean).join(" · ") || null;
  return (
    <li className={unread ? "fo-al is-unread" : "fo-al"} data-zoom-origin={`alert-${a.alertId}`}>
      {unread ? <span className="fo-al__dot" aria-hidden="true" /> : null}
      <span className="fo-al__media" aria-hidden="true" data-zoom-photo="">
        <PlacePhoto name={name} src={photo?.src} srcSet={photo?.srcSet} sizes="56px" neighborhood={p?.neighborhood} result={a.result.category} small />
      </span>
      <div className="fo-al__body">
        <p className="fo-al__top">
          {unread ? <span className="sr-only">Unread. </span> : null}
          <span className="fo-al__kind">New inspection result</span>
          <time dateTime={a.createdAt}>{relTime(a.createdAt)}</time>
        </p>
        <p className="fo-al__name">
          <ZoomLink className="fo-al__link" to={`/r/${encodeURIComponent(a.licenseNo)}`} name={name} onClick={onOpen}>{name}</ZoomLink>
          {p?.neighborhood ? <span className="fo-al__where">{p.neighborhood}</span> : null}
        </p>
        <div className="fo-al__facts">
          <ResultMark category={a.result.category} date={a.inspectionDate} size="sm" />
          {facts ? <span>{facts}</span> : null}
        </div>
        {prev ? (
          <p className="fo-al__prev">
            Before:<Icon name={resultIcon(prev.category)} size={15} />
            <span>{RESULT_LABEL[prev.category]}, <time dateTime={prev.date}>{formatDate(prev.date)}</time></span>
          </p>
        ) : null}
      </div>
      {unread ? (
        <div className="fo-al__end">
          {desktop ? (
            <Button variant="secondary" size="sm" icon="check" srLabel={name} className="fo-read" onClick={(e) => onRead(a, e.currentTarget)}>Mark read</Button>
          ) : (
            <IconButton icon="check" label={`Mark read: ${name}`} variant="outline" className="fo-read" onClick={(e) => onRead(a, e.currentTarget)} />
          )}
        </div>
      ) : null}
    </li>
  );
}

/* ------------------------------------------------------------------ follows */

function FollowsSection({ follows, srHeading, root, inlineOnboarding }: { follows: Follow[]; srHeading: boolean; root: RefObject<HTMLDivElement | null>; inlineOnboarding: boolean }) {
  const unfollow = useUnfollow();
  const follow = useFollow();
  const toast = useToast();
  const announce = useAnnounce();
  const hid = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const btns = useRef(new Map<string, HTMLButtonElement>());
  const focusTo = useRef<{ licenseNo: string | null } | null>(null);
  const empty = !follows.length;
  const prevLen = useRef(follows.length);

  // the first follow from the suggestions replaces them: focus lands on this list's heading
  useEffect(() => {
    const was = prevLen.current;
    prevLen.current = follows.length;
    const lost = !document.activeElement || document.activeElement === document.body || !document.activeElement.isConnected;
    if (was === 0 && follows.length > 0 && lost) heading.current?.focus({ preventScroll: true });
  }, [follows.length]);

  // focus after Unfollow / Undo: the next card's Unfollow (or the new-account suggestions when none are left)
  useEffect(() => {
    const t = focusTo.current;
    if (!t) return;
    const el = t.licenseNo ? btns.current.get(t.licenseNo) : null;
    if (el && follows.some((f) => f.licenseNo === t.licenseNo)) {
      focusTo.current = null;
      el.focus();
    } else if (!t.licenseNo) {
      focusTo.current = null;
      root.current?.querySelector<HTMLElement>(".fo-onb a, .fo-onb button")?.focus();
    }
  }, [follows, root]);

  const doUnfollow = (f: Follow) => {
    const i = follows.findIndex((x) => x.licenseNo === f.licenseNo);
    const next = follows[i + 1] ?? follows[i - 1] ?? null;
    focusTo.current = { licenseNo: next?.licenseNo ?? null };
    const name = f.establishment ? placeName(f.establishment) : f.businessName;
    unfollow.mutate({ licenseNo: f.licenseNo });
    toast({
      text: `Unfollowed ${name}`,
      icon: "check",
      duration: 8000,
      action: {
        label: "Undo",
        sr: `unfollow ${name}`,
        onClick: () => {
          focusTo.current = { licenseNo: f.licenseNo };
          follow.mutate({ licenseNo: f.licenseNo, ...(f.establishment ? { place: f.establishment } : {}) });
          announce(`Following ${name} again.`);
        },
      },
    });
  };

  return (
    <section className="fo-sec fo-follows">
      <div className={empty ? "fo-sechead is-collapsed" : "fo-sechead"}>
        <h2 id={hid} ref={heading} tabIndex={-1} className={srHeading ? "sr-only" : undefined}>Places you follow</h2>
        {empty ? null : <span className="fo-sechead__meta">{plural(follows.length, "place")} · newest result first</span>}
      </div>
      {empty ? (
        inlineOnboarding ? <Onboarding level={3} /> : null
      ) : (
        <ul className="fo-flist" role="list" aria-labelledby={hid}>
          <AnimatePresence initial={false}>
            {follows.map((f) => (
              <motion.li
                key={f.licenseNo}
                layout="position"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1, transition: { duration: 0.2 } }}
                exit={{ opacity: 0, scale: 0.98, transition: { duration: 0.16, ease: [0.4, 0, 1, 1] } }}
                transition={{ layout: { duration: 0.28, ease: [0.22, 1, 0.36, 1] } }}
              >
                <FollowCard f={f} onUnfollow={doUnfollow} btnRef={(el) => { if (el) btns.current.set(f.licenseNo, el); else btns.current.delete(f.licenseNo); }} />
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      )}
    </section>
  );
}

function FollowCard({ f, onUnfollow, btnRef }: { f: Follow; onUnfollow: (f: Follow) => void; btnRef: (el: HTMLButtonElement | null) => void }) {
  const desktop = useIsDesktop();
  const area = useArea();
  const p = f.establishment;
  const name = p ? placeName(p) : f.businessName;
  const photo = photoOf(p);
  const latest = p?.latestResult ?? f.latestResult;
  const recent: LatestResult[] = p?.recentResults?.length ? p.recentResults : latest ? [latest] : [];
  const past = recent.slice(0, 5).reverse(); // oldest → newest
  const since = bostonDay(Date.parse(f.followedAt));
  const isNew = (r: LatestResult) => r.date > since;
  const newer = recent.filter(isNew);
  const before = recent.find((r) => !isNew(r)) ?? null;
  const more = newer.length === recent.length && (p?.inspectionCount ?? 0) > recent.length;
  const dist = p ? placeDistanceM(p, area.origin) : null;
  const meta = [p?.neighborhood ?? f.neighborhood, p?.cuisine, dist != null ? formatDistance(dist) : null].filter(Boolean).join(" · ");
  const followed = monthYear(f.followedAt);
  const changes = (
    <>
      <span>
        {newer.length ? <b>{more ? `${newer.length}+ new results` : plural(newer.length, "new result")}</b> : "No new results"}
        {desktop ? " since you followed" : ` since you followed in ${followed}`}
      </span>
      {before ? (
        <span className="fo-chg__was">
          Before:<Icon name={resultIcon(before.category)} size={15} />
          <span>{RESULT_LABEL[before.category]}, <time dateTime={before.date}>{formatDate(before.date)}</time></span>
        </span>
      ) : null}
    </>
  );
  const stripLabel = `Last ${past.length} ${past.length === 1 ? "result" : "results"}, oldest to newest: ${past.map((r) => `${RESULT_LABEL[r.category]} ${formatDate(r.date)}${isNew(r) ? " (new since you followed)" : ""}`).join(", ")}`;
  return (
    <article className="fo-card" data-zoom-origin={f.licenseNo}>
      <div className="fo-card__media" aria-hidden="true" data-zoom-photo="">
        <PlacePhoto name={name} src={photo?.src} srcSet={photo?.srcSet} sizes="72px" neighborhood={p?.neighborhood ?? f.neighborhood} result={latest?.category} small />
      </div>
      <div className="fo-card__body">
        <h3 className="fo-card__title">
          <ZoomLink className="fo-card__link" to={`/r/${encodeURIComponent(f.licenseNo)}`} name={name}>{name}</ZoomLink>
        </h3>
        {meta ? <p className="fo-card__meta">{meta}</p> : null}
        {desktop ? <p className="fo-card__since">Following since {followed}</p> : null}
        <div className="fo-card__facts">
          <ResultMark latest={latest} size="sm" />
          <RiskMeter score={p?.riskScore ?? f.riskScore} />
        </div>
        <p className="fo-chg"><Icon name="history" size={16} />{changes}</p>
      </div>
      <div className="fo-strip">
        {past.length ? (
          <>
            <span aria-hidden="true">Last {past.length}</span>
            <span className="fo-marks" role="img" aria-label={stripLabel}>
              {past.map((r, i) => (
                <span key={r.date + i} className={i === past.length - 1 ? "is-last" : undefined} title={`${RESULT_LABEL[r.category]} · ${formatDate(r.date)}`}>
                  <Icon name={resultIcon(r.category)} size={16} />
                </span>
              ))}
            </span>
          </>
        ) : (
          <span>No inspections on record yet</span>
        )}
        <span className="fo-strip__end">
          <Button ref={btnRef as (el: HTMLButtonElement | HTMLAnchorElement | null) => void} variant="secondary" size="sm" srLabel={name} className="fo-unf" onClick={() => onUnfollow(f)}>Unfollow</Button>
        </span>
      </div>
    </article>
  );
}

/* ------------------------------------------------------------------ new account: how following works */

function Onboarding({ level }: { level: 2 | 3 }) {
  const desktop = useIsDesktop();
  const area = useArea();
  const near = useNearby({ lat: area.origin.lat, lng: area.origin.lng, radius: 1500, limit: 40 });
  const recent = useMemo(
    () => (near.data?.items ?? []).slice().sort((a, b) => (b.latestResult?.date ?? "").localeCompare(a.latestResult?.date ?? "") || a.distanceM - b.distanceM).slice(0, 8),
    [near.data],
  );
  const H = `h${level}` as "h2";
  return (
    <div className="fo-onb-wrap">
      <div className="fo-onb">
        <div>
          <H className="fo-onb__t">Follow places to see their new results</H>
          <p className="fo-onb__p">When the City posts a Fail or Closed result for a place you follow, it shows up here with its date. You choose whether we email you too.</p>
          <div className="fo-onb__acts">
            <Button variant="primary" icon="search" to="/search" state={TAB}>Search kitchens</Button>
            <Button icon="map" to="/nearby" state={TAB}>See what's nearby</Button>
          </div>
        </div>
        <Steps />
      </div>
      {near.isPending ? (
        <SkeletonCarousel n={desktop ? 4 : 2} />
      ) : (
        <Carousel
          className="uk-row"
          level={level}
          title="Recently inspected near you"
          sub="Tap the bookmark to follow a place"
          items={recent.map((p) => <FollowablePlaceCard key={p.licenseNo} place={p} level={level === 2 ? 3 : 4} />)}
          empty={<EmptyState compact level={level === 2 ? 3 : 4} icon="search" title="Nothing nearby to show" body="Search by name, cuisine or neighborhood to find a place to follow." />}
        />
      )}
    </div>
  );
}
