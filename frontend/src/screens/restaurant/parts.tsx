/**
 * Restaurant detail parts (design-lab/ui/restaurant-parts.js UI.rd), laid out by the screen: severity glyph and
 * tiles, a violation in plain language (then the City's code and wording, the inspector's note, corrected on site),
 * a visit's violations grouped Critical / Major / Minor, SafePlate's risk estimate (number + band word + neutral
 * 0–100 meter + "What this means"), the "Reading a result" key, the license facts. (The chain's other locations are
 * ChainCompare.tsx.)
 * Status colours only ever appear inside the result stickers.
 */
import { useId, useState, type ReactNode } from "react";
import type { EstablishmentDetail, Severity } from "@safeplate/shared";
import { Icon, ResultMark, cx, formatDate, plural, riskBand, useAsOf, vars, RISK_BANDS } from "../../ui";
import { capDate, RESULT_LINE, SEV, SEV_LINE, SEVERITY, type Visit } from "./facts";

type H = 2 | 3 | 4 | 5;
const Hn = ({ level, className, id, tabIndex, children }: { level: H; className?: string; id?: string; tabIndex?: number; children: ReactNode }) => {
  const T = `h${level}` as "h2";
  return <T className={className} id={id} tabIndex={tabIndex}>{children}</T>;
};

export function SevGlyph({ s }: { s: Severity }) {
  return <span className="rx-sev" data-sev={s} aria-hidden="true"><i /><i /><i /></span>;
}

/** three tiles: count + glyph + "Critical" */
export function SevTiles({ counts, label = "Violations by severity" }: { counts: Record<Severity, number>; label?: string }) {
  return (
    <ul className="rd-sevtiles" aria-label={label}>
      {SEV.map((s) => (
        <li key={s} className={counts[s] ? undefined : "is-zero"}>
          <b>{counts[s]}</b>
          <span><SevGlyph s={s} />{SEVERITY[s]}</span>
        </li>
      ))}
    </ul>
  );
}

export interface ViolationLike {
  code: string;
  description: string;
  plain?: string | null;
  comments?: string | null;
  status?: string | null;
}
/** one violation: plain language first, then the City's code + wording, the inspector's note, corrected on site */
export function ViolationItem({ x, seen, tags }: { x: ViolationLike; seen?: ReactNode; tags?: ReactNode }) {
  const fixed = x.status === "Corrected";
  return (
    <li className="rd-v">
      <p className="rd-v__plain">{x.plain || x.description}</p>
      <p className="rd-v__code">City code {x.code}: {x.description}</p>
      {x.comments ? <p className="rd-v__note">Inspector's note: <q>{x.comments}</q></p> : null}
      {seen}
      {fixed || tags ? (
        <p className="rd-v__tags">
          {tags}
          {fixed ? <span className="rd-v__fixed"><Icon name="check" size={16} />Corrected during the visit</span> : null}
        </p>
      ) : null}
    </li>
  );
}

/** a visit's violations grouped Critical / Major / Minor (heading level `level`) */
export function Groups({ visit, level = 4, lines = false }: { visit: Visit; level?: H; lines?: boolean }) {
  if (!visit.violations.length) return <p className="rd-none"><Icon name="check" size={18} />No violations recorded at this visit.</p>;
  return (
    <div className="rd-groups">
      {SEV.map((s) => {
        const list = visit.violations.filter((x) => x.severity === s);
        if (!list.length) return null;
        return (
          <div key={s} className="rd-group">
            <Hn level={level} className="rd-group__h"><SevGlyph s={s} />{SEVERITY[s]}<span className="sr-only">, </span><span className="rd-group__n">{list.length}</span></Hn>
            {lines ? <p className="rd-group__line">{SEV_LINE[s]}</p> : null}
            <ul className="rd-vlist">{list.map((x) => <ViolationItem key={x.id} x={x} />)}</ul>
          </div>
        );
      })}
    </div>
  );
}

/** SafePlate's estimate: "61 /100", band word, neutral meter, caption, recent change, "What this means" */
export function RiskBlock({ place, level = 2, size = "md", title = "Risk estimate" }: { place: EstablishmentDetail; level?: H; size?: "md" | "sm"; title?: string }) {
  const id = useId();
  const { ref } = useAsOf();
  const [open, setOpen] = useState(false);
  const score = place.riskScore;
  const how = (
    <>
      <button type="button" className="uk-link rd-howbtn" aria-expanded={open} aria-controls={`${id}-how`} onClick={() => setOpen((o) => !o)}>
        <Icon name="info" size={18} /><span>What this means</span>
      </button>
      <div className="rd-how" id={`${id}-how`} hidden={!open}>
        <p>We weigh every City inspection from the last 24 months. Recent visits count most, and critical violations count more than minor ones.</p>
        <p>It's our reading of the City's data, not a City grade. Kitchens with too few recent visits show no estimate.</p>
      </div>
    </>
  );
  if (score == null)
    return (
      <div className={cx("rd-risk", `rd-risk--${size}`)}>
        <Hn level={level} className="rd-risk__t">{title}</Hn>
        <div className="rd-risk__fig">
          <p className="rd-risk__num"><b aria-hidden="true">–</b></p>
          <p className="rd-risk__band"><span className="rd-risk__word">Not estimated</span><span className="rd-risk__k">0–100 · lower is better</span></p>
        </div>
        <p className="rd-risk__cap">SafePlate's estimate, 0–100, lower is better. There aren't enough recent inspections to estimate this kitchen.</p>
        {how}
      </div>
    );
  const v = Math.max(0, Math.min(100, score));
  const band = riskBand(v);
  const change = place.riskChange;
  return (
    <div className={cx("rd-risk", `rd-risk--${size}`)}>
      <Hn level={level} className="rd-risk__t">{title}</Hn>
      <div className="rd-risk__fig">
        <p className="rd-risk__num"><b>{v}</b><span aria-hidden="true">/100</span><span className="sr-only"> out of 100,</span></p>
        <p className="rd-risk__band"><span className="rd-risk__word">{band.word}</span><span className="rd-risk__k">0–100 · lower is better</span></p>
      </div>
      <div className="rd-meter" aria-hidden="true">
        <div className="rd-meter__track">
          {RISK_BANDS.map((b) => {
            const f = Math.max(0, Math.min(1, (v - b.from) / (b.to + 1 - b.from)));
            return <span key={b.from} className="rd-meter__seg"><i style={vars({ "--f": `${(b.to === 100 && v === 100 ? 100 : f * 100).toFixed(1)}%` })} /></span>;
          })}
        </div>
        <span className="rd-meter__mark" style={vars({ "--v": `${v}%` })} />
      </div>
      <div className="rd-ticks" aria-hidden="true">{[0, 20, 40, 60, 80, 100].map((t) => <span key={t} style={{ left: `${t}%` }}>{t}</span>)}</div>
      <p className="rd-risk__cap">SafePlate's estimate, 0–100, lower is better. Built from recent City inspections.</p>
      {change ? (
        <p className="rd-risk__chg">
          {change.to >= change.from ? "Up from " : "Down from "}{change.from} in the {formatDate(capDate(change.at, ref))} update: an older visit left the 24-month window.
        </p>
      ) : null}
      {how}
    </div>
  );
}

/** "Reading a result" (stickers + one line each) and severity */
export function ResultKey({ level = 4 }: { level?: H }) {
  return (
    <div className="rd-key">
      <Hn level={level} className="rd-key__t">Reading a result</Hn>
      <ul>
        {(["pass", "fail", "closed", "other"] as const).map((k) => (
          <li key={k}><ResultMark category={k} size="sm" /><span>{RESULT_LINE[k]}</span></li>
        ))}
      </ul>
      <Hn level={level} className="rd-key__t">Violation severity</Hn>
      <ul>
        {SEV.map((s) => <li key={s}><span className="rd-key__sev"><SevGlyph s={s} />{SEVERITY[s]}</span><span>{SEV_LINE[s]}</span></li>)}
      </ul>
    </div>
  );
}

/** license no., license, address, neighborhood, inspections on file, followers */
export function About({ place, visits, since }: { place: EstablishmentDetail; visits: number; since: string | null }) {
  const row = (k: string, v: ReactNode) => <div><dt>{k}</dt><dd>{v}</dd></div>;
  return (
    <dl className="rd-about">
      {row("License no.", place.licenseNo)}
      {row("License", [place.licenseCategory, place.licenseStatus].filter(Boolean).join(" · ") || "On file with the City")}
      {row("Address", `${place.address}, Boston, MA ${place.zip}`)}
      {row("Neighborhood", place.neighborhood ?? "Boston")}
      {row("City inspections", since ? `${plural(visits, "visit")} since ${formatDate(since)}` : "None on file yet")}
      {row("Followers", plural(place.followerCount, "person", "people") + " following")}
    </dl>
  );
}
