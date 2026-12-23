/**
 * Help me choose = Rafay's pick "the re-rank feature": design-lab/fx/21-re-rank.js (after Vitra's Office Chair
 * Finder by Build in Amsterdam, REF-BF8a) ported to React in the A1 tokens. One floating question card over the
 * field of nearby kitchens, each a round photo plate. Every answer (walk time on a range slider, neighborhood,
 * "only kitchens that passed their latest inspection", craving) re-ranks the field live: ~290 ms after the answer
 * every plate glides to its new slot at once (GSAP Flip, 1000 ms, cubic-bezier(0.42, 0, 0.21, 1), no stagger);
 * full matches grow large toward the centre with their name and dated result, near misses shrink, the rest shrink
 * further (600 ms, cubic-bezier(0.19, 1, 0.22, 1)). Prev / next + "Step 2 of 4" in place of Vitra's step
 * interstitial. DOM order = rank order (best match first) for screen readers; the card announces "N matches"
 * politely. Reduced motion: the field re-orders instantly. GSAP only (never Motion) on the plates and panels.
 * The card is the large-area accent ground (--ui-primary-ground), not the lab's lime. A plate opens the Restaurant
 * page with the card-photo zoom.
 */
import { useGSAP } from "@gsap/react";
import { gsap } from "gsap";
import { CustomEase } from "gsap/CustomEase";
import { Flip } from "gsap/Flip";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Credit, MobileHeader, Screen, useIsDesktop, useReduceMotion, ZoomLink } from "../../app";
import { FOOD_GROUPS, useNearby } from "../../data";
import { Button, formatDate, Icon, IconButton, mediaSrc, PlacePhoto, RESULT_LABEL, ResultMark, Skeleton, vars } from "../../ui";
import { ANYWHERE, buildField, NO_ANSWERS, rank, WALK, type Answers, type Plate } from "./field";
import { cloudLayout, gridLayout, measure, type Geo } from "./layout";
import { useAreaPoint } from "../nearby/point";
import "./choose.css";

gsap.registerPlugin(useGSAP, Flip, CustomEase);
const E_MOVE = CustomEase.create("rr-move", "M0,0 C0.42,0 0.21,1 1,1"); // REF-BF8a re-layout (authored)
const E_SCALE = CustomEase.create("rr-scale", "M0,0 C0.19,1 0.22,1 1,1"); // REF-BF8a scale / colour
const MOVE = 1.0, SCALE = 0.6, DELAY = 0.29; // s, REF-BF8a
type FlipState = ReturnType<typeof Flip.getState>;

const srLine = (p: Plate, i: number, k: number, m: number, level: string) =>
  (k === 0 ? "" : `${i + 1}. `) + `${p.name}, ${p.walk} min walk, ${p.hood}, ` +
  (p.kind && p.date ? `latest inspection ${RESULT_LABEL[p.kind]} on ${formatDate(p.date)}.` : "no inspection on record.") +
  (k === 0 ? "" : level === "match" ? " Matches every answer." : ` Matches ${m} of ${k} answers.`);

function Chip({ on, onClick, icon, children }: { on: boolean; onClick: () => void; icon?: "check" | "close"; children: ReactNode }) {
  return (
    <button type="button" className="rr-chip" aria-pressed={on} onClick={onClick}>
      {icon ? <Icon name={icon} size={16} /> : null}
      {children}
    </button>
  );
}

function ChooseSkeleton({ phone }: { phone: boolean }) {
  return (
    <div className="rr-sk" aria-hidden="true">
      {phone ? <div className="rr-sk__head"><Skeleton w={44} h={44} r={999} /><Skeleton w={140} h={18} /><Skeleton w={44} h={44} r={999} /></div> : <div className="rr-sk__head"><Skeleton w={260} h={30} /></div>}
      <div className="rr-sk__field">
        {Array.from({ length: phone ? 20 : 24 }, (_, i) => <span key={i} className="rr-sk__dot"><Skeleton w="100%" h="100%" r={999} /></span>)}
      </div>
      <div className="rr-sk__card"><Skeleton w="100%" h={phone ? 220 : 170} r={16} /></div>
    </div>
  );
}

export default function ChooseScreen() {
  const ap = useAreaPoint();
  const origin = ap.point;
  const desktop = useIsDesktop();
  const phone = !desktop;
  const reduce = useReduceMotion();
  const where = ap.located ? "near you" : `near ${ap.label}`;

  // the nearest kitchens to the point (its nearest neighborhoods come from the same rows)
  const q = useNearby(origin ? { lat: origin.lat, lng: origin.lng, radius: 5000, limit: 50 } : null);
  const { plates, hoods } = useMemo(() => buildField(q.data?.items ?? []), [q.data]);
  const N = plates.length;

  const [answers, setAnswers] = useState<Answers>(NO_ANSWERS);
  const [walkShown, setWalkShown] = useState<number>(WALK.start);
  const [step, setStep] = useState(0);
  const ranked = useMemo(() => rank(plates, answers), [plates, answers]);
  const rankedRef = useRef(ranked);
  rankedRef.current = ranked;

  /* ---------- the field: measure, lay out, Flip */
  const wrap = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLElement>(null);
  const field = useRef<HTMLOListElement>(null);
  const els = useRef(new Map<string, HTMLLIElement>());
  const G = useRef<Geo | null>(null);
  const caps = useRef(new Map<string, { w: number; h: number }>());
  const flip = useRef<gsap.core.Timeline | null>(null);
  const pending = useRef<FlipState | null>(null);
  const { contextSafe } = useGSAP({ scope: wrap });

  const remeasure = useCallback(() => {
    const w = wrap.current, c = card.current;
    if (!w) return false;
    const a = w.getBoundingClientRect();
    const b = c?.getBoundingClientRect();
    const g = measure(w.clientWidth, w.clientHeight, b ? { l: b.left - a.left, t: b.top - a.top, r: b.right - a.left, b: b.bottom - a.top } : null);
    if (!g) return false;
    w.style.setProperty("--d", `${g.D}px`);
    G.current = g;
    for (const [id, li] of els.current) {
      const cap = li.querySelector<HTMLElement>(".rr-cap");
      caps.current.set(id, { w: Math.min(cap?.offsetWidth || 200, g.narrow ? 180 : 240), h: (cap?.offsetHeight || 64) + 14 });
    }
    return true;
  }, []);

  const apply = contextSafe((state: FlipState | null) => {
    if (!G.current && !remeasure()) return;
    const g = G.current!;
    const { order, k } = rankedRef.current;
    const items = order.map((t) => ({ level: t.level, capW: caps.current.get(t.plate.id)?.w ?? 200, capH: caps.current.get(t.plate.id)?.h ?? 78 }));
    const pos = k === 0 ? gridLayout(g, order.length) : (cloudLayout(g, items) ?? gridLayout(g, order.length));
    const anim = !!state && !reduce;
    const lis = order.map((t) => els.current.get(t.plate.id)).filter((x): x is HTMLLIElement => !!x);
    if (flip.current) { flip.current.kill(); flip.current = null; }
    gsap.set(lis, { x: 0, y: 0 });
    order.forEach((t, i) => {
      const li = els.current.get(t.plate.id);
      const spot = pos[i];
      if (!li || !spot) return;
      const inner = li.querySelector<HTMLElement>(".rr-in");
      const cap = li.querySelector<HTMLElement>(".rr-cap");
      li.style.left = `${(spot.x - g.D / 2).toFixed(1)}px`;
      li.style.top = `${(spot.y - g.D / 2).toFixed(1)}px`;
      li.style.zIndex = t.level === "match" ? "3" : t.level === "near" ? "2" : "1";
      li.dataset.level = t.level;
      li.style.setProperty("--s", spot.s.toFixed(3));
      const fade = t.level === "far" ? 0.6 : t.level === "near" ? 0.85 : 1;
      const capY = (g.D * spot.s) / 2 + 10;
      if (anim) {
        gsap.to(inner, { scale: spot.s, opacity: fade, duration: SCALE, ease: E_SCALE, delay: DELAY, overwrite: true });
        // every name leaves at once (no label rides across other plates mid-glide); the new set fades in as the
        // plates land (≈ t95 of the move)
        gsap.killTweensOf(cap);
        const ct = gsap.timeline().to(cap, { autoAlpha: 0, duration: 0.15, ease: "power1.out" }).set(cap, { xPercent: -50, y: capY });
        if (spot.cap) ct.to(cap, { autoAlpha: 1, duration: SCALE, ease: E_SCALE }, DELAY + MOVE * 0.62);
      } else {
        gsap.set(inner, { scale: spot.s, opacity: fade, overwrite: true });
        gsap.set(cap, { xPercent: -50, y: capY, autoAlpha: spot.cap ? 1 : 0, overwrite: true });
      }
    });
    if (anim && state) flip.current = Flip.from(state, { duration: MOVE, ease: E_MOVE, delay: DELAY });
  });

  const applyRef = useRef(apply);
  applyRef.current = apply;

  // after every ranking (and the first data): lay out; animate when an answer captured the old positions
  useLayoutEffect(() => {
    if (!N) return;
    const st = pending.current;
    pending.current = null;
    applyRef.current(st);
  }, [ranked, N]);

  // resize (and fonts changing the card's height): re-measure, lay out at once
  useEffect(() => {
    const w = wrap.current, c = card.current;
    if (!w || !N) return;
    let raf = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => { if (remeasure()) applyRef.current(null); });
    });
    ro.observe(w);
    if (c) ro.observe(c);
    return () => { ro.disconnect(); cancelAnimationFrame(raf); };
  }, [N, remeasure]);

  useEffect(() => () => { flip.current?.kill(); }, []);

  /** record where every plate is now, then change the answers (the layout effect plays the Flip) */
  const answer = (key: keyof Answers, val: Answers[keyof Answers]) => {
    if (!reduce && field.current) pending.current = Flip.getState(field.current.querySelectorAll(".rr-tile"));
    setAnswers((a) => ({ ...a, [key]: val }));
  };
  const startOver = () => {
    if (!reduce && field.current) pending.current = Flip.getState(field.current.querySelectorAll(".rr-tile"));
    setAnswers(NO_ANSWERS);
    setWalkShown(WALK.start);
    go(0 - step, false);
  };

  /* ---------- the walk slider answers on commit (pointer release / each key step), like the lab's "change" */
  const range = useRef<HTMLInputElement>(null);
  const answerRef = useRef(answer);
  answerRef.current = answer;
  useEffect(() => {
    const r = range.current;
    if (!r) return;
    const on = () => answerRef.current("walk", +r.value);
    r.addEventListener("change", on);
    return () => r.removeEventListener("change", on);
  }, [N]);

  /* ---------- the card's steps: the old question slides out, the new one in, the step number rolls */
  const panels = useRef<(HTMLDivElement | null)[]>([]);
  const stepNum = useRef<HTMLSpanElement>(null);
  const prevStep = useRef(0);
  const animStep = useRef(true);
  const go = (dir: number, animate = true) => {
    const to = Math.max(0, Math.min(3, step + dir));
    if (to === step) return;
    animStep.current = animate && !reduce;
    setStep(to);
  };
  useLayoutEffect(() => {
    const from = prevStep.current, to = step;
    prevStep.current = to;
    const ps = panels.current.filter((x): x is HTMLDivElement => !!x);
    if (from === to || !ps.length) return;
    gsap.killTweensOf(ps);
    ps.forEach((p, i) => { if (i !== to && !(animStep.current && i === from)) gsap.set(p, { clearProps: "all" }); });
    if (!animStep.current) { gsap.set(ps[to]!, { clearProps: "all" }); return; }
    const dir = to > from ? 1 : -1;
    const out = ps[from]!;
    gsap.fromTo(out, { autoAlpha: 1, x: 0 }, { autoAlpha: 0, x: -dir * 26, duration: 0.2, ease: "power1.in", onComplete: () => { gsap.set(out, { clearProps: "all" }); } });
    gsap.fromTo(ps[to]!, { autoAlpha: 0, x: dir * 26 }, { autoAlpha: 1, x: 0, duration: SCALE, ease: E_SCALE, delay: 0.12 });
    if (stepNum.current) gsap.fromTo(stepNum.current, { yPercent: dir * 100 }, { yPercent: 0, duration: 0.3, ease: E_SCALE });
  }, [step]);

  const { order, k, matches } = ranked;
  const count = k === 0 ? `${N} places nearby` : matches === 0 ? "No full match · closest first" : `${matches} ${matches === 1 ? "match" : "matches"}`;
  const hoodOptions = [...hoods, ANYWHERE];
  const qid = useId();
  const QUESTIONS = [
    {
      title: "How far will you walk?",
      body: (
        <div className="rr-range">
          <input
            ref={range}
            type="range"
            min={WALK.min}
            max={WALK.max}
            step={WALK.step}
            value={walkShown}
            aria-labelledby={`${qid}-0`}
            aria-valuetext={answers.walk == null && walkShown === WALK.start ? undefined : `Up to ${walkShown} minutes`}
            onChange={(e) => setWalkShown(+e.target.value)}
          />
          <div className="rr-ends rr-label" aria-hidden="true"><span>{WALK.min} min</span><span>{WALK.max} min</span></div>
        </div>
      ),
    },
    {
      title: "Which neighborhood?",
      body: <div className="rr-chips">{hoodOptions.map((h) => <Chip key={h} on={answers.hood === h} onClick={() => answer("hood", h)}>{h}</Chip>)}</div>,
    },
    {
      title: "Only kitchens that passed their latest inspection?",
      body: (
        <div className="rr-chips">
          <Chip on={answers.pass === true} icon="check" onClick={() => answer("pass", true)}>Yes</Chip>
          <Chip on={answers.pass === false} icon="close" onClick={() => answer("pass", false)}>No</Chip>
        </div>
      ),
    },
    {
      title: "What are you craving?",
      body: <div className="rr-chips">{FOOD_GROUPS.map((f) => <Chip key={f.id} on={answers.food === f.id} onClick={() => answer("food", f.id)}>{f.label}</Chip>)}</div>,
    },
  ];
  const walkLabel = answers.walk == null && walkShown === WALK.start ? "Drag to choose" : `Up to ${walkShown} min`;

  return (
    <Screen title="Help me choose" skeleton={<ChooseSkeleton phone={phone} />} loading={!origin || q.isPending} bleed credit={false}>
      {phone ? <div className="rr-mhead"><MobileHeader back title="Help me choose" bell={false} end={<IconButton icon="replay" label="Start over" onClick={startOver} />} /></div> : null}
      <div className={`rr ${phone ? "rr--phone" : "rr--desk"}`}>
        {phone ? (
          <h1 className="sr-only">Help me choose</h1>
        ) : (
          <header className="rr-head">
            <div>
              <h1 className="rr-h1">Help me choose</h1>
              <p className="rr-sub">Four questions. The kitchens {where} re-rank as you answer, best match first.</p>
            </div>
            <Button variant="secondary" icon="replay" onClick={startOver}>Start over</Button>
          </header>
        )}
        <div ref={wrap} className="rr-stage">
          <section ref={card} className="rr-card" aria-label="Questions">
            <div className="rr-bar">
              <button type="button" className="rr-nav" aria-label="Previous question" aria-disabled={step === 0} onClick={() => go(-1)}>
                <Icon name="arrow-left" size={18} />
              </button>
              <p className="rr-title rr-label">
                <span className="rr-eyebrow">What's safe to eat {where}</span>
                <span>Step <span className="rr-stepn"><span ref={stepNum}>{step + 1}</span></span> of {QUESTIONS.length}</span>
              </p>
              <button type="button" className="rr-nav" aria-label="Next question" aria-disabled={step === QUESTIONS.length - 1} onClick={() => go(1)}>
                <Icon name="arrow-right" size={18} />
              </button>
            </div>
            <div className="rr-qs">
              {QUESTIONS.map((qn, i) => (
                <div key={qn.title} ref={(el) => { panels.current[i] = el; }} className="rr-q" role="group" aria-labelledby={`${qid}-${i}`} data-off={i !== step ? "" : undefined} inert={i !== step}>
                  <h2 id={`${qid}-${i}`} className="rr-qt">{qn.title}</h2>
                  {qn.body}
                </div>
              ))}
            </div>
            <p className="rr-foot rr-label">
              <span>{walkLabel}</span>
              <span className="rr-count" aria-live="polite">{count}</span>
            </p>
          </section>

          <ol ref={field} className="rr-field" aria-label={`Kitchens ${where}, best match first`}>
            {order.map((t, i) => {
              const p = t.plate;
              const ph = p.photo ? mediaSrc(p.photo, [480]) : null;
              return (
                <li
                  key={p.id}
                  ref={(el) => { if (el) els.current.set(p.id, el); else els.current.delete(p.id); }}
                  className="rr-tile"
                  data-zoom-origin={p.id}
                  style={vars({ "--rot": `${p.rot}deg`, "--z": p.zoom, "--op": `${p.ox}% ${p.oy}%` })}
                >
                  <ZoomLink to={`/r/${encodeURIComponent(p.id)}`} zoomId={p.id} name={p.name} className="rr-in">
                    <span className="sr-only">{srLine(p, i, k, t.m, t.level)}</span>
                    <span className="rr-plate" data-zoom-photo="" aria-hidden="true">
                      <PlacePhoto name={p.name} src={ph?.src} srcSet={ph?.srcSet} sizes="200px" neighborhood={p.hood} />
                    </span>
                  </ZoomLink>
                  <div className="rr-cap" aria-hidden="true">
                    <p className="rr-name">{p.name}</p>
                    <p className="rr-meta rr-label">{p.walk} min · {p.hood}</p>
                    {p.kind && p.date ? <ResultMark category={p.kind} date={p.date} size="sm" /> : <ResultMark size="sm" />}
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      </div>
      <div className="rr-credit"><Credit /></div>
    </Screen>
  );
}
