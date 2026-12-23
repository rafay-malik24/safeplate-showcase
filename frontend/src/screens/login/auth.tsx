/**
 * Sign in, shared by /account (signed out), /login and /register (which now opens /login). Google is the only way
 * in: "Continue with Google" is a plain link to /api/v1/auth/google/start, a full-page visit that comes back to
 * ?next= (same-site paths only) signed in, or to /login?error=<code> with a message below. SafePlate never sees a
 * password. The same button creates the account the first time. On the sample data there is no Google, so two
 * labelled demo buttons sign in as the seeded accounts instead.
 */
import "./auth.css";
import { useEffect, useId, useRef } from "react";
import { Navigate, useLocation, useNavigate, useSearchParams } from "react-router";
import { Link } from "react-router";
import type { User } from "@safeplate/shared";
import { MobileHeader, Screen, TAB_ROOT, useAnnounce } from "../../app";
import { DEMO_ADMIN, DEMO_USER, getMockControl, googleSignInUrl, useDemoSignIn, useSession } from "../../data";
import { Button, Icon } from "../../ui";
import { safeNext } from "../following/helpers";

type Level = 2 | 3;

/** /login?error= codes set by the API's Google callback */
const SIGN_IN_ERRORS: Record<string, { title: string; line: string }> = {
  cancelled: { title: "Sign-in was cancelled", line: "Nothing was shared. Continue with Google when you're ready." },
  expired: { title: "That sign-in timed out", line: "It took longer than 10 minutes or started in another tab. Try again." },
  unverified: { title: "Your Google email isn't verified", line: "Verify your email with Google, then try again." },
  busy: { title: "Too many sign-in attempts", line: "Wait a minute and try again." },
  failed: { title: "We couldn't sign you in with Google", line: "Try again. If it keeps happening, try again later." },
};

function SignInError({ code, level }: { code: string; level: Level }) {
  const ref = useRef<HTMLDivElement>(null);
  const tid = useId();
  useEffect(() => { ref.current?.focus({ preventScroll: false }); }, [code]);
  const e = SIGN_IN_ERRORS[code] ?? SIGN_IN_ERRORS.failed!;
  const H = `h${level + 1}` as "h3";
  return (
    <div ref={ref} className="ac-summary" role="alert" tabIndex={-1} aria-labelledby={tid}>
      <H id={tid}><span className="ac-err__ic" aria-hidden="true"><Icon name="fail" size={14} /></span>{e.title}</H>
      <p>{e.line}</p>
    </div>
  );
}

/** shown only while the app runs on the sample data */
export function DemoNote() {
  if (!getMockControl()) return null;
  return (
    <p className="ac-demo">
      <Icon name="info" size={18} />
      <span>
        Sample data: there's no Google sign-in here. Continue as <b>{DEMO_USER.name}</b> ({DEMO_USER.email}) or as the demo admin
        ({DEMO_ADMIN.email}).
      </span>
    </p>
  );
}

export interface SignInPanelProps {
  /** heading level of the panel's title */
  level: Level;
  /** same-site path to return to after signing in */
  next: string | null;
  /** sample data only: called after a demo sign-in (the Google sign-in leaves the page instead) */
  onDone?: (user: User, how: string) => void;
}

export function SignInPanel({ level, next, onDone }: SignInPanelProps) {
  const [params] = useSearchParams();
  const error = params.get("error");
  const demo = useDemoSignIn();
  const mock = !!getMockControl();
  const H = `h${level}` as "h2";
  const asDemo = async (email: string) => {
    const u = await demo.signInAs(email);
    onDone?.(u, `Signed in as ${u.name}.`);
  };
  return (
    <div>
      <div className="ac-formhead">
        <H>Sign in to SafePlate</H>
        <p>Use your Google account. New here? The same button creates your account.</p>
      </div>
      {error ? <SignInError code={error} level={level} /> : null}
      <div className="ac-form">
        {mock ? (
          <>
            <Button variant="primary" size="lg" full loading={demo.isPending && demo.variables === DEMO_USER.email} onClick={() => void asDemo(DEMO_USER.email)}>
              Continue as {DEMO_USER.name} (demo)
            </Button>
            <Button size="lg" full loading={demo.isPending && demo.variables === DEMO_ADMIN.email} onClick={() => void asDemo(DEMO_ADMIN.email)}>
              Continue as the demo admin
            </Button>
          </>
        ) : (
          <Button variant="primary" size="lg" full href={googleSignInUrl(next)}>Continue with Google</Button>
        )}
        <p className="ac-legal">
          Google shares your name and email with SafePlate, nothing else, and SafePlate never sees your password. By continuing you
          agree to the <Link to="/terms">terms</Link> and <Link to="/privacy">privacy notice</Link>.
        </p>
      </div>
      <DemoNote />
    </div>
  );
}

/** "Why have an account?" beside the forms */
export function WhyPanel() {
  const benefit = (icon: "follow" | "bell" | "mail", t: string, line: string) => (
    <li>
      <span className="ac-ic" aria-hidden="true"><Icon name={icon} size={22} /></span>
      <b>{t}</b>
      <small>{line}</small>
    </li>
  );
  return (
    <section className="ac-why">
      <h2>Why have an account?</h2>
      <p className="ac-why__lead">Keep an eye on the places you eat at. We tell you when the City posts a Fail or Closed result for one of them.</p>
      <ul className="ac-benefits" role="list">
        {benefit("follow", "Follow places", "Keep the kitchens you care about in one list.")}
        {benefit("bell", "Get alerts", "See each Fail or Closed result for them, with its date.")}
        {benefit("mail", "Choose your emails", "When a place fails or is closed, or none.")}
      </ul>
      <p className="ac-open"><Icon name="search" size={20} /><span>Searching, the map and every result stay open to everyone. No account needed.</span></p>
      <p className="ac-privacy">
        <Icon name="lock" size={20} />
        <span>
          <b>Your location stays yours</b>
          We use it for each search only and never store it. An account keeps the name and email Google shares, and the places you follow. <Link to="/privacy">Privacy</Link>
        </span>
      </p>
    </section>
  );
}

/** /login: the sign-in panel beside "Why have an account?"; signing in returns to ?next= (same-site paths only). */
export function AuthPage() {
  const session = useSession();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const announce = useAnnounce();
  const next = safeNext(params.get("next"));
  const isTab = (to: string) => (Object.values(TAB_ROOT) as string[]).includes(to.split(/[?#]/)[0]!);
  const done = (_u: User, how: string) => {
    announce(how);
    const to = next ?? "/account";
    // a tab's root (Following, Account…) opens as that tab, like a tab tap; anything else replaces this page
    navigate(to, { replace: true, ...(isTab(to) ? { state: { sp: { nav: "tab" } } } : {}) });
  };
  const signedIn = session.status === "signedIn" && session.user;
  return (
    <Screen title="Sign in" skeleton="form" loading={session.status === "loading"}>
      <MobileHeader back />
      <div className="ac-head">
        <div className="ac-head__t">
          <h1 className="ac-title">Sign in</h1>
          <p className="ac-sub">Sign in to follow places and get alerts. Everything else stays open to everyone.</p>
        </div>
      </div>
      <div className="ac-auth">
        <section className="ac-panel">
          {signedIn ? (
            <div className="ac-already">
              <h2 className="sr-only">Signed in</h2>
              <p>You're signed in as <b>{session.user!.name}</b> ({session.user!.email}).</p>
              <div className="ac-already__acts">
                <Button variant="primary" to={next ?? "/account"} replace state={isTab(next ?? "/account") ? { sp: { nav: "tab" } } : undefined}>{next ? "Continue" : "Go to Account"}</Button>
                {next ? <Button to="/account" replace>Go to Account</Button> : null}
              </div>
            </div>
          ) : (
            <SignInPanel level={2} next={next} onDone={done} />
          )}
        </section>
        <WhyPanel />
      </div>
    </Screen>
  );
}

/** /register: accounts are created by signing in with Google, so it opens /login with the same ?next=. */
export function RegisterRedirect() {
  const { search } = useLocation();
  const next = safeNext(new URLSearchParams(search).get("next"));
  return <Navigate to={next ? `/login?next=${encodeURIComponent(next)}` : "/login"} replace />;
}
