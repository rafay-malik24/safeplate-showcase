/**
 * "How it compares" (design-lab/ui/restaurant-parts.js R.swarm): every licensed kitchen in scope as a dot on one
 * 0–100 axis (a beeswarm), this kitchen as a ringed accent marker with its name, the scope's median as a line.
 * Boston ↔ neighborhood chips re-lay the dots (transform transitions, stilled under reduced motion); hover or touch
 * names the nearest dot; "Show as a table" is the text equivalent. SafePlate's estimate, 0–100, lower is better.
 */
import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import type { EstablishmentDetail, RiskScope } from "@safeplate/shared";
import { useReduceMotion } from "../../app";
import { ChipGroup, Icon, cx, placeName, riskBand, RISK_BANDS } from "../../ui";

type Pt = { licenseNo: string; name: string; risk: number };
interface Laid { q: Pt; x: number; y: number }
const PAD = 12;

function layout(list: Pt[], self: string, width: number, r: number) {
  const x = (s: number) => PAD + (s / 100) * (width - 2 * PAD);
  const pts: Laid[] = list.filter((q) => q.licenseNo !== self).map((q) => ({ q, x: x(q.risk), y: 0 })).sort((a, b) => a.x - b.x || (a.q.name < b.q.name ? -1 : 1));
  const placed: Laid[] = [];
  const gap = r * 2 + 1, step = gap * 0.6;
  let ext = 8;
  for (const pt of pts) {
    let best = 0;
    for (let k = 0; k < 90; k++) {
      const y = (k % 2 ? -1 : 1) * Math.ceil(k / 2) * step;
      let ok = true;
      for (let j = placed.length - 1; j >= 0 && placed[j]!.x > pt.x - gap; j--) {
        if (Math.hypot(placed[j]!.x - pt.x, placed[j]!.y - y) < gap) { ok = false; break; }
      }
      if (ok) { best = y; break; }
    }
    pt.y = best;
    placed.push(pt);
    ext = Math.max(ext, Math.abs(best));
  }
  return { pts, x, ext };
}

const scopeWhere = (s: RiskScope) => (s.scope === "city" ? "Boston" : s.label) + " kitchens";

export function Swarm({ place, scopes }: { place: EstablishmentDetail; scopes: RiskScope[] }) {
  const reduce = useReduceMotion();
  const name = placeName(place);
  const risk = place.riskScore ?? 0;
  const usable = useMemo(() => scopes.filter((s) => s.points?.length), [scopes]);
  const [scopeIx, setScopeIx] = useState(0);
  const [W, setW] = useState(0);
  const [animated, setAnimated] = useState(false);
  const [hot, setHot] = useState<number | null>(null);
  const plot = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const tip = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = plot.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW((w) => (Math.abs(el.clientWidth - w) > 1 ? el.clientWidth : w)));
    ro.observe(el);
    setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  const geo = useMemo(() => {
    if (!W || !usable.length) return null;
    const maxExt = W < 480 ? 58 : 72;
    let r = W < 480 ? 2.4 : 3;
    let lays = usable.map((s) => layout(s.points!, place.licenseNo, W, r));
    while (r > 1.7 && Math.max(...lays.map((l) => l.ext)) > maxExt) { r -= 0.2; lays = usable.map((s) => layout(s.points!, place.licenseNo, W, r)); }
    const ext = Math.max(...lays.map((l) => l.ext));
    const mid = 44 + ext + r + 8;
    const axisY = mid + ext + r + 12;
    return { r, lays, mid, axisY, H: axisY + 24, X: lays[0]!.x, all: usable[0]!.points!.filter((q) => q.licenseNo !== place.licenseNo) };
  }, [W, usable, place.licenseNo]);

  if (!usable.length || place.riskScore == null) {
    return <p className="rd-none"><Icon name="info" size={18} />There isn't an estimate for this kitchen yet, so there's nothing to compare.</p>;
  }
  const s = usable[Math.min(scopeIx, usable.length - 1)]!;
  const others = s.points!.filter((q) => q.licenseNo !== place.licenseNo);
  const n = Math.max(1, others.length);
  const lower = others.filter((q) => q.risk < risk).length, higher = others.filter((q) => q.risk > risk).length;
  const where = scopeWhere(s);
  const median = s.median ?? 0;
  const say =
    risk > median ? <>{name}'s estimate is higher than <b>{Math.round((lower / n) * 100)}%</b> of {where}.</>
    : risk < median ? <>{name}'s estimate is lower than <b>{Math.round((higher / n) * 100)}%</b> of {where}.</>
    : <>{name}'s estimate is right at the median for {where}.</>;
  const band = riskBand(risk);

  // the current scope's positions for every Boston dot (dots outside the scope fade out where they would sit)
  const lay = geo ? geo.lays[Math.min(scopeIx, geo.lays.length - 1)]! : null;
  const pos = lay ? new Map(lay.pts.map((p) => [p.q.licenseNo, p])) : null;
  const dots = geo && lay && pos ? geo.all.map((q) => {
    const p = pos.get(q.licenseNo);
    return { q, x: p ? p.x : lay.x(q.risk), y: p ? geo.mid + p.y : geo.mid, on: !!p };
  }) : [];

  // median label beside its line, on the side away from this kitchen; flip if it would leave the plot
  let medAnchor: "start" | "end" = "start", medDx = 6, stemTop = 20;
  if (geo && lay) {
    const mx = lay.x(median), fx = lay.x(risk), tw = `Median ${median}`.length * 6.6;
    const sides: ("end" | "start")[] = mx < fx ? ["end", "start"] : ["start", "end"];
    const box = (side: string) => (side === "end" ? [mx - 6 - tw, mx - 6] : [mx + 6, mx + 6 + tw]) as [number, number];
    const fits = (b: [number, number]) => b[0] >= 2 && b[1] <= W - 2;
    const clear = (b: [number, number]) => !(b[0] - 6 < fx && b[1] + 6 > fx);
    const side = sides.find((sd) => fits(box(sd)) && clear(box(sd))) ?? sides.find((sd) => fits(box(sd))) ?? sides[0]!;
    medAnchor = side; medDx = side === "end" ? -6 : 6;
    stemTop = clear(box(side)) ? 20 : 40;
  }

  const onMove = (e: PointerEvent) => {
    const el = svg.current;
    if (!el || !geo) return;
    const rb = el.getBoundingClientRect();
    if (!rb.width) return;
    const k = W / rb.width;
    const mx = (e.clientX - rb.left) * k, my = (e.clientY - rb.top) * k;
    let best: number | null = null, bd = 14;
    dots.forEach((d, i) => { if (!d.on) return; const dd = Math.hypot(d.x - mx, d.y - my); if (dd < bd) { bd = dd; best = i; } });
    setHot(best);
  };
  const hd = hot != null ? dots[hot] : null;

  const pickScope = (v: string | null) => { if (v == null) return; setAnimated(true); setScopeIx(Number(v)); setHot(null); };

  return (
    <div className={cx("rd-swarm", (!animated || reduce) && "is-still")}>
      <div className="rd-swarm__top">
        <p className="rd-say">{say}</p>
        {usable.length > 1 ? (
          <ChipGroup label="Compare with" value={String(scopeIx)} onChange={pickScope}
            options={usable.map((x, i) => ({ id: String(i), label: x.scope === "city" ? "All of Boston" : x.label }))} />
        ) : null}
      </div>
      <div ref={plot} className="rd-swarm__plot" onPointerMove={onMove} onPointerLeave={() => setHot(null)}>
        {geo && lay ? (
          <svg ref={svg} className="rd-swarm__svg" role="img" viewBox={`0 0 ${W} ${geo.H}`} width={W} height={geo.H}
            aria-label={`Risk estimates of ${s.points!.length} ${where} on a 0 to 100 scale. ${name} is at ${risk}; the median is ${median}.`}>
            <line className="axis" x1={PAD} x2={W - PAD} y1={geo.axisY} y2={geo.axisY} />
            {[0, 20, 40, 60, 80, 100].map((t) => (
              <g key={t}>
                <line className="axis" x1={geo.X(t)} x2={geo.X(t)} y1={geo.axisY} y2={geo.axisY + 5} />
                <text x={geo.X(t)} y={geo.axisY + 19} textAnchor={t === 0 ? "start" : t === 100 ? "end" : "middle"}>{t}</text>
              </g>
            ))}
            <g className="medg" style={{ transform: `translateX(${lay.x(median).toFixed(1)}px)` }}>
              <line className="med" x1={0} x2={0} y1={40} y2={geo.axisY} />
              <text y={34} x={medDx} textAnchor={medAnchor}>Median {median}</text>
            </g>
            <g className="dots">
              {dots.map((d, i) => (
                <circle key={d.q.licenseNo} className={cx("dot", i === hot && "is-hot")} r={geo.r} cx={0} cy={0}
                  style={{ transform: `translate(${d.x.toFixed(1)}px,${d.y.toFixed(1)}px)`, opacity: d.on ? 1 : 0 }} />
              ))}
            </g>
            <FocusMark W={W} x={lay.x(risk)} mid={geo.mid} r={geo.r} stemTop={stemTop} name={name} risk={risk} />
          </svg>
        ) : <div className="rd-swarm__ph" />}
        <div ref={tip} className={cx("rd-tip", hd && hd.y - 56 < 0 && "is-below")} aria-hidden="true"
          style={hd ? { opacity: 1, left: Math.max(90, Math.min(W - 90, hd.x)), top: hd.y } : undefined}>
          {hd ? <><b>{hd.q.name}</b>risk {hd.q.risk} · {riskBand(hd.q.risk).word.toLowerCase()}</> : null}
        </div>
      </div>
      <p className="rd-note">Risk estimate, 0–100, lower is better. Only this kitchen is labelled; hover a dot for its name.</p>
      <dl className="rd-stats">
        <div><dt>{name}</dt><dd>{risk}</dd></div>
        {usable.map((x) => <div key={x.scope}><dt>{x.scope === "city" ? "Boston" : x.label} median</dt><dd>{x.median ?? "–"}</dd></div>)}
      </dl>
      <details className="rd-table">
        <summary><span>Show as a table</span><Icon name="chevron-down" size={18} /></summary>
        <div className="rd-table__wrap">
          <table>
            <caption>{s.points!.length} {where} by risk band. {name}: {risk} ({band.word.toLowerCase()}).</caption>
            <thead><tr><th scope="col">Risk band</th><th scope="col" className="n">Kitchens</th></tr></thead>
            <tbody>
              {RISK_BANDS.map((b) => (
                <tr key={b.from}>
                  <th scope="row">{b.word} ({b.from}–{b.to}){b.word === band.word ? ` · ${name}` : ""}</th>
                  <td className="n">{s.points!.filter((x) => x.risk >= b.from && x.risk <= b.to).length}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

function FocusMark({ W, x, mid, r, stemTop, name, risk }: { W: number; x: number; mid: number; r: number; stemTop: number; name: string; risk: number }) {
  // "Name · 61" over this kitchen's dot, kept inside the plot (13 px bold ≈ 8 px a character); a long name is
  // shortened on a narrow plot, the score never is
  const per = 8, tail = ` · ${risk}`;
  const fit = Math.max(4, Math.floor((W - 4) / per) - tail.length);
  const label = (name.length > fit ? name.slice(0, fit - 1).trimEnd() + "…" : name) + tail;
  const tw = label.length * per;
  const left = Math.max(2, Math.min(x - tw / 2, W - 2 - tw));
  return (
    <g className="focus">
      <line className="stem" x1={x} x2={x} y1={stemTop} y2={mid - r * 3 - 2} />
      <circle className="halo" cx={x} cy={mid} r={r * 3 + 3} />
      <circle className="core" cx={x} cy={mid} r={r * 2.6} />
      <text className="ink" x={left} y={14} textAnchor="start">{label}</text>
    </g>
  );
}
