/**
 * RiskMeter: SafePlate's own estimate, 0–100, lower is better (never an official City rating).
 * Neutral colours only (status colours stay in the result stickers). The meaning is always in text:
 *   chip   — "Risk 23" (+ band word, + mini meter at md) — kit.js K.risk
 *   number — "RISK / 18", a plain number — home-d.js D.risk
 *   bar    — the full 0–100 meter with band ticks and the caption, for the Restaurant page
 * `null` = not enough recent inspections for an estimate.
 */
import { motion, useReducedMotion } from "motion/react";
import { cx, vars } from "./cx";
import { riskBand, riskSentence } from "./format";

export interface RiskMeterProps {
  score: number | null;
  variant?: "chip" | "number" | "bar";
  /** chip size; md adds the mini meter */
  size?: "sm" | "md";
  /** chip: show the band word ("Low") */
  band?: boolean;
  /** chip: force the mini meter at sm */
  meter?: boolean;
  /** bar: the caption under the meter (default: "SafePlate's estimate, 0–100, lower is better.") */
  caption?: string | false;
  className?: string;
}

const clamp = (n: number) => Math.max(0, Math.min(100, n));

export function RiskMeter({ score, variant = "chip", size = "sm", band, meter, caption, className }: RiskMeterProps) {
  const reduce = useReducedMotion();
  if (variant === "number") {
    if (score == null)
      return (
        <p className={cx("uk-risknum", className)}>
          <span className="uk-risknum__k">Risk</span><b aria-hidden="true">–</b>
          <span className="sr-only"> not estimated: not enough recent inspections</span>
        </p>
      );
    return (
      <p className={cx("uk-risknum", className)} title={riskSentence(score)}>
        <span className="uk-risknum__k">Risk</span><b>{score}</b>
        <span className="sr-only"> of 100, {riskBand(score).word.toLowerCase()}. SafePlate's estimate, lower is better.</span>
      </p>
    );
  }
  if (variant === "bar") {
    const cap = caption === false ? null : (caption ?? "SafePlate's estimate, 0–100, lower is better.");
    if (score == null)
      return (
        <div className={cx("uk-riskbar", className)}>
          <div className="uk-riskbar__top"><span className="uk-riskbar__n uk-display">–</span><span className="uk-riskbar__band">Not estimated</span></div>
          <p className="uk-riskbar__cap">Not enough recent inspections for SafePlate's estimate.</p>
        </div>
      );
    const v = clamp(score);
    const b = riskBand(v);
    return (
      <div className={cx("uk-riskbar", className)}>
        <div className="uk-riskbar__top">
          <span className="uk-riskbar__n uk-display" aria-hidden="true">{v}<small>/ 100</small></span>
          <span className="uk-riskbar__band" aria-hidden="true">{b.word}</span>
          <span className="sr-only">{riskSentence(v)}</span>
        </div>
        <div className="uk-riskbar__track" aria-hidden="true">
          <motion.i
            className="uk-riskbar__fill"
            initial={reduce ? false : { scaleX: 0 }}
            animate={{ scaleX: Math.max(0.03, v / 100) }}
            transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
          />
          <span className="uk-riskbar__ticks"><i /><i /><i /><i /><i /></span>
        </div>
        <div className="uk-riskbar__scale" aria-hidden="true"><span>0 · lower is better</span><span>100</span></div>
        {cap ? <p className="uk-riskbar__cap">{cap}</p> : null}
      </div>
    );
  }
  if (score == null)
    return (
      <span className={cx("uk-risk", "uk-risk--none", className)} title="Not enough recent inspections for an estimate">
        <span className="uk-risk__k">Risk</span><b aria-hidden="true">–</b>
        <span className="sr-only"> not estimated: not enough recent inspections</span>
      </span>
    );
  const b = riskBand(score);
  return (
    <span className={cx("uk-risk", `uk-risk--${size}`, className)} title={`SafePlate risk estimate: ${score} of 100 (${b.word.toLowerCase()}). Lower is better.`}>
      {size === "md" || meter ? <span className="uk-risk__meter" aria-hidden="true"><i style={vars({ "--v": `${Math.max(4, clamp(score))}%` })} /></span> : null}
      <span className="uk-risk__k">Risk</span>
      <b className="uk-risk__v">{score}</b>
      {band ? <span className="uk-risk__band" aria-hidden="true">{b.word}</span> : null}
      <span className="sr-only"> of 100, {b.word.toLowerCase()}. SafePlate's estimate, lower is better.</span>
    </span>
  );
}
