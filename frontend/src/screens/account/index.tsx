/**
 * Account (design-lab/ui/account.js).
 * - Signed out: Continue with Google beside "Why have an account?", then Display settings and About the data.
 * - Signed in: profile (name, email, followed places + unread alerts → Following), email alerts, display settings
 *   (theme Light / Dark / System and Reduce motion, saved in this browser), profile and sign-in, data and privacy
 *   (location is used per request only and never stored; what an account keeps; delete with a confirmation sheet),
 *   About the data with links to Privacy, About and Terms, and Sign out.
 */
import "../login/auth.css";
import "./account.css";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { PushedBack, Screen, useAnnounce, usePreferences, type ThemePref } from "../../app";
import { useAlerts, useDeleteMe, useFollows, useSession } from "../../data";
import { Button, FieldError, Icon, ResultMark, Segmented, Sheet, TextLink, useToast, useAsOf, plural, type IconName } from "../../ui";
import { SignInPanel, WhyPanel } from "../login/auth";
import { EmailAlertsCard } from "./alertPrefs";

const TAB = { sp: { nav: "tab" as const } };

export default function AccountScreen() {
  const session = useSession();
  const title = useRef<HTMLHeadingElement>(null);
  const focusTitle = useRef(false);
  const signedIn = session.status === "signedIn" && !!session.user;
  // after signing in, out or deleting, focus returns to the page title
  useEffect(() => {
    if (!focusTitle.current) return;
    focusTitle.current = false;
    title.current?.focus({ preventScroll: false });
  }, [signedIn]);
  const announce = useAnnounce();
  return (
    <Screen title="Account" skeleton="form" loading={session.status === "loading"}>
      <PushedBack bar />
      <div className="ac-head">
        <div className="ac-head__t">
          <h1 className="ac-title" ref={title} tabIndex={-1}>Account</h1>
          {signedIn ? null : <p className="ac-sub">Sign in to follow places and get alerts.</p>}
        </div>
      </div>
      {signedIn ? (
        <SignedIn onLeave={() => { focusTitle.current = true; }} />
      ) : (
        <>
          <div className="ac-auth">
            <section className="ac-panel">
              <h2 className="sr-only">Sign in</h2>
              <SignInPanel level={3} next="/account" onDone={(_u, how) => { focusTitle.current = true; announce(how); }} />
            </section>
            <WhyPanel />
          </div>
          <div className="ac-grid">
            <DisplayCard />
            <AboutCard />
          </div>
        </>
      )}
    </Screen>
  );
}

/* ------------------------------------------------------------------ signed in */

function SignedIn({ onLeave }: { onLeave: () => void }) {
  const session = useSession();
  const u = session.user!;
  const follows = useFollows();
  const alerts = useAlerts();
  const toast = useToast();
  const announce = useAnnounce();
  const [deleting, setDeleting] = useState(false);
  const f = follows.data?.items.length ?? 0;
  const n = alerts.data?.unread ?? 0;
  const initial = (u.name || u.email).trim().charAt(0).toUpperCase();

  const signOut = async () => {
    onLeave();
    await session.signOut();
    toast({ text: "Signed out. Your follows stay saved to your account.", icon: "check" });
    announce("Signed out.");
  };

  return (
    <>
      <section className="ac-profile">
        <span className="ac-avatar" aria-hidden="true">{initial}</span>
        <div className="ac-profile__t">
          <h2>{u.name}</h2>
          <p>{u.email}</p>
          {u.role === "admin" ? <p>Admin account · <Link to="/admin">Alert trigger demo</Link></p> : null}
        </div>
        <div className="ac-stats">
          <Stat n={f} label="Following" sr={f === 1 ? " place you follow" : " places you follow"} />
          <Stat n={n} label="Unread alerts" sr={n === 1 ? " unread alert" : " unread alerts"} />
        </div>
      </section>
      <div className="ac-grid">
        <div className="ac-col">
          <EmailAlertsCard variant="ac" email={u.email} />
          <DisplayCard />
          <section className="ac-card">
            <CardHead icon="user" title="Profile and sign-in" />
            <ul className="ac-rows" role="list">
              <Row title="Name" line={u.name} />
              <Row title="Email" line={u.email} />
              <Row title="Sign-in" line="With your Google account. SafePlate never sees or stores your Google password." />
              <Row title="Signed-in session" line="A secure cookie keeps you signed in. It ends when you sign out, after 7 days without use, or after 30 days." />
            </ul>
          </section>
        </div>
        <div className="ac-col">
          <section className="ac-card">
            <CardHead icon="shield" title="Data and privacy" line="What we keep, and how to remove it." />
            <ul className="ac-rows" role="list">
              <Row title="Location" line="Used for each search only, never stored or logged." end={<span className="ac-tag"><Icon name="lock" size={16} />Not stored</span>} />
              <Row title="What your account keeps" line="Your email, name, the places you follow, your alerts and any reviews you post." end={<TextLink to="/privacy" sr="notice">Privacy</TextLink>} />
              <Row
                title="Delete your account"
                line="Removes your account, follows, alerts and reviews. City results stay public."
                end={<Button variant="secondary" size="sm" icon="trash" onClick={() => setDeleting(true)}>Delete account</Button>}
              />
            </ul>
          </section>
          <AboutCard />
          <div className="ac-out">
            <p>Signed in as {u.email}</p>
            <Button icon="logout" loading={session.pending} onClick={() => void signOut()}>Sign out</Button>
          </div>
        </div>
      </div>
      <DeleteSheet open={deleting} follows={f} onClose={() => setDeleting(false)} onDeleted={onLeave} />
    </>
  );
}

function Stat({ n, label, sr }: { n: number; label: string; sr: string }) {
  return (
    <Link className="ac-stat" to="/following" state={TAB}>
      <b>{n}</b>
      <span aria-hidden="true">{label}</span>
      <span className="sr-only">{sr}</span>
      <Icon name="chevron-right" size={18} />
    </Link>
  );
}

function CardHead({ icon, title, line }: { icon: IconName; title: string; line?: string }) {
  return (
    <div className={line ? "ac-card__head" : "ac-card__head is-single"}>
      <span className="ac-ic" aria-hidden="true"><Icon name={icon} size={22} /></span>
      <h2>{title}</h2>
      {line ? <p>{line}</p> : null}
    </div>
  );
}

function Row({ title, line, end, stack }: { title: string; line: string; end?: ReactNode; stack?: boolean }) {
  return (
    <li className={stack ? "ac-row ac-row--stack" : "ac-row"}>
      <div className="ac-row__t"><b>{title}</b><span>{line}</span></div>
      {end ?? null}
    </li>
  );
}

/* ------------------------------------------------------------------ delete: a confirmation sheet */

function DeleteSheet({ open, follows, onClose, onDeleted }: { open: boolean; follows: number; onClose: () => void; onDeleted: () => void }) {
  const del = useDeleteMe();
  const toast = useToast();
  const announce = useAnnounce();
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (open) setError(null); }, [open]);
  const confirm = async () => {
    setError(null);
    try {
      onDeleted();
      await del.mutateAsync();
      onClose();
      toast({ text: "Your account was deleted.", icon: "check" });
      announce("Your account and everything in it was deleted.");
    } catch {
      setError("Your account wasn't deleted. Check your connection and try again.");
    }
  };
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Delete your account?"
      footer={
        <>
          <Button onClick={onClose}>Keep my account</Button>
          <Button variant="primary" loading={del.isPending} onClick={() => void confirm()}>Delete account</Button>
        </>
      }
    >
      <div className="ac-confirm">
        <p>This removes:</p>
        <ul>
          <li>your account, name and email address</li>
          <li>the {plural(follows, "place")} you follow</li>
          <li>your alerts and email settings</li>
          <li>any reviews you posted</li>
        </ul>
        <p className="ac-muted">City inspection results stay public. This can't be undone.</p>
        {error ? <FieldError>{error}</FieldError> : null}
      </div>
    </Sheet>
  );
}

/* ------------------------------------------------------------------ display + about (signed in and out) */

const THEMES: { id: ThemePref; label: string }[] = [
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
  { id: "system", label: "System" },
];

function DisplayCard() {
  const prefs = usePreferences();
  const rm = useId();
  return (
    <section className="ac-card ac-display">
      <CardHead icon="settings" title="Display" line="Saved in this browser only." />
      <ul className="ac-rows" role="list">
        <li className="ac-row ac-row--stack">
          <div className="ac-row__t"><b>Theme</b><span>Light is the default. System follows your device.</span></div>
          <Segmented label="Theme" hideLabel options={THEMES} value={prefs.theme} onChange={prefs.setTheme} />
        </li>
        <li className="ac-row">
          <div className="ac-row__t">
            <b id={rm}>Reduce motion</b>
            <span>Pages change without sliding and charts stay still. Your device's own setting always applies too.</span>
          </div>
          <button type="button" role="switch" aria-checked={prefs.reduceMotion} aria-labelledby={rm} className="ac-toggle" onClick={() => prefs.setReduceMotion(!prefs.reduceMotion)}>
            <span className="ac-toggle__track" aria-hidden="true"><span className="ac-toggle__knob" /></span>
            <span aria-hidden="true">{prefs.reduceMotion ? "On" : "Off"}</span>
          </button>
        </li>
      </ul>
    </section>
  );
}

function Disclosure({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <li>
      <button type="button" className="ac-disc__btn" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}>
        <span>{title}</span>
        <Icon name="chevron-down" size={18} />
      </button>
      <div className="ac-disc__body" id={id} hidden={!open}>{children}</div>
    </li>
  );
}

function AboutCard() {
  const asOf = useAsOf();
  const res = (kind: "pass" | "fail" | "closed", line: string) => (
    <div className="ac-res"><ResultMark category={kind} /><p>{line}</p></div>
  );
  return (
    <section className="ac-card">
      <CardHead icon="database" title="About the data" line={`Data: City of Boston, Analyze Boston${asOf.label ? ` · as of ${asOf.label}` : ""}`} />
      <ul className="ac-disc" role="list">
        <Disclosure title="Where results come from">
          <p>Every result comes from the City of Boston's food inspection records and active food establishment licenses, published on Analyze Boston. Each result shows its inspection date.</p>
        </Disclosure>
        <Disclosure title="What Pass, Fail and Closed mean">
          {res("pass", "The kitchen met the food code on the day of the inspection.")}
          {res("fail", "The inspector found violations that must be fixed. The City inspects again, and the result can change.")}
          {res("closed", "The City closed the kitchen or suspended its permit until the problems were fixed.")}
        </Disclosure>
        <Disclosure title="How the risk estimate works">
          <p>Risk is SafePlate's estimate from a place's inspections over the last 24 months, 0–100, lower is better. It is not a City grade.</p>
        </Disclosure>
        <Disclosure title="Insights across Boston">
          <p>Pass rates, common violations and neighborhoods, for the 12 months the City's data covers.</p>
          <TextLink to="/insights" state={TAB}>Open Insights</TextLink>
        </Disclosure>
      </ul>
      <ul className="ac-links" role="list" aria-label="More about SafePlate">
        <li><TextLink to="/privacy">Privacy</TextLink></li>
        <li><TextLink to="/about">About</TextLink></li>
        <li><TextLink to="/terms">Terms</TextLink></li>
      </ul>
    </section>
  );
}
