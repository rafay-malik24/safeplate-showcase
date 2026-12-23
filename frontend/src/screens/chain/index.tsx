/**
 * Chain comparison `/chains/:id`: one chain's Boston locations side by side. Not in the app-ui lab, so it is set in
 * the same kit language: restaurant-c.js's record header + summary cells and dense table, insights.js's sortable
 * header buttons. Per location: the latest City result (icon + label + date), SafePlate's risk estimate (0–100,
 * lower is better), critical violations in the 12 months to the data's as-of date, and the last inspection.
 * Desktop: an accessible table (caption, row headers, sort buttons in the column headers with aria-sort, the
 * change announced politely). Phone: stacked cards with a Sort control. Each location opens its Restaurant page
 * (card-photo zoom on the phone). Calm and factual: the default order is by neighborhood, never a ranking.
 */
import { useMemo, useState } from "react";
import { useParams } from "react-router";
import type { EstablishmentSummary, LatestResult } from "@safeplate/shared";
import { MobileHeader, Screen, ZoomLink, useAnnounce, useIsDesktop } from "../../app";
import { isApiError, useChainCompare } from "../../data";
import {
  Button, ChipGroup, EmptyState, ErrorState, Icon, PlacePhoto, ResultMark, RiskMeter, Skeleton,
  cx, formatDate, plural, riskBand,
} from "../../ui";
import { ago, daysBetween } from "../restaurant/facts";
import { useAsOf, type AsOf } from "../../ui";
import { cardPhoto } from "../restaurant/photo";
import "./chain.css";

type Key = "location" | "result" | "risk" | "critical" | "last";
type Dir = "asc" | "desc";
const COLS: { key: Key; label: string; short: string; num?: boolean }[] = [
  { key: "location", label: "Location", short: "location" },
  { key: "result", label: "Latest result", short: "latest result" },
  { key: "risk", label: "Risk estimate", short: "risk estimate" },
  { key: "critical", label: "Critical, last 12 months", short: "critical violations in the last 12 months", num: true },
  { key: "last", label: "Last inspection", short: "last inspection" },
];
/** the order a result reads in a sorted column (calm: it groups, it doesn't rank names) */
const RESULT_ORDER = { pass: 0, conditional: 1, fail: 2, closed: 3, other: 4 } as const;

interface Row {
  p: EstablishmentSummary;
  latest: LatestResult | null;
  critical12: number;
  visits12: number;
  where: string;
}

function rowsOf(list: EstablishmentSummary[], ref: string): Row[] {
  return list.map((p) => {
    const recent = (p.recentResults ?? (p.latestResult ? [p.latestResult] : [])).filter((r) => daysBetween(r.date, ref) <= 365);
    return {
      p,
      latest: p.latestResult,
      critical12: recent.reduce((n, r) => n + (r.criticalCount ?? 0), 0),
      visits12: recent.length,
      where: p.neighborhood ?? "Boston",
    };
  });
}

function sortRows(rows: Row[], key: Key, dir: Dir): Row[] {
  const val = (r: Row): number | string => {
    if (key === "location") return `${r.where} ${r.p.address}`;
    if (key === "result") return r.latest ? RESULT_ORDER[r.latest.category] * 1e9 - Number(r.latest.date.replace(/-/g, "")) : 9e9;
    if (key === "risk") return r.p.riskScore ?? 999;
    if (key === "critical") return r.critical12;
    return r.latest ? r.latest.date : "";
  };
  return rows.slice().sort((a, b) => {
    const va = val(a), vb = val(b);
    const c = typeof va === "string" ? va.localeCompare(vb as string) : va - (vb as number);
    return (dir === "asc" ? c : -c) || a.where.localeCompare(b.where) || a.p.address.localeCompare(b.p.address);
  });
}

const sortWords = (key: Key, dir: Dir) =>
  key === "location" ? (dir === "asc" ? "A to Z" : "Z to A")
  : key === "result" ? (dir === "asc" ? "pass first" : "fail first")
  : key === "last" ? (dir === "desc" ? "newest first" : "oldest first")
  : dir === "asc" ? "lowest first" : "highest first";

export default function ChainScreen() {
  const { id } = useParams();
  const chainId = Number(id);
  const valid = Number.isInteger(chainId) && chainId > 0;
  const q = useChainCompare(valid ? chainId : null);
  const notFound = !valid || (isApiError(q.error) && (q.error.status === 404 || q.error.status === 400));
  const title = q.data ? `${q.data.chain.chainName} locations` : notFound ? "Chain comparison" : "Chain comparison";
  return (
    <Screen title={title} skeleton={<ChainSkeleton />} loading={valid && q.isPending}>
      <MobileHeader back />
      {notFound ? (
        <div className="ch">
          <h1 className="sr-only">Chain not found</h1>
          <EmptyState icon="store" title="We couldn't find that chain"
            body="There's no chain with that number in SafePlate's list. It may have changed, or the link may be mistyped."
            actions={<Button variant="primary" icon="search" to="/search" state={{ sp: { nav: "tab" } }}>Search restaurants</Button>} />
        </div>
      ) : q.isError || !q.data ? (
        <div className="ch">
          <h1>Chain comparison</h1>
          <ErrorState title="This comparison didn't load" body="We couldn't load these locations. Check your connection and try again."
            onRetry={() => void q.refetch()} retrying={q.isFetching} />
        </div>
      ) : (
        <Compare name={q.data.chain.chainName} locations={q.data.locations} />
      )}
    </Screen>
  );
}

function Compare({ name, locations }: { name: string; locations: EstablishmentSummary[] }) {
  const desktop = useIsDesktop();
  const announce = useAnnounce();
  const asOf = useAsOf();
  const [sort, setSort] = useState<{ key: Key; dir: Dir }>({ key: "location", dir: "asc" });
  const rows = useMemo(() => rowsOf(locations, asOf.ref), [locations, asOf.ref]);
  const sorted = useMemo(() => sortRows(rows, sort.key, sort.dir), [rows, sort]);

  const pick = (key: Key) => {
    const dir: Dir = sort.key === key ? (sort.dir === "asc" ? "desc" : "asc") : key === "last" ? "desc" : "asc";
    setSort({ key, dir });
    announce(`Sorted by ${COLS.find((c) => c.key === key)!.short}, ${sortWords(key, dir)}.`);
  };

  // summary cells
  const counts = { pass: 0, conditional: 0, fail: 0, closed: 0, other: 0 };
  for (const r of rows) if (r.latest) counts[r.latest.category]++;
  const resultLine = (["pass", "conditional", "fail", "closed", "other"] as const).filter((k) => counts[k]).map((k) => `${counts[k]} ${k === "pass" ? "passed" : k === "fail" ? "failed" : k}`).join(" · ") || "No inspections yet";
  const crit = rows.reduce((n, r) => n + r.critical12, 0);
  const newest = rows.filter((r) => r.latest).sort((a, b) => b.latest!.date.localeCompare(a.latest!.date))[0];
  const scored = rows.filter((r) => r.p.riskScore != null).map((r) => r.p.riskScore!);
  const lo = scored.length ? Math.min(...scored) : null, hi = scored.length ? Math.max(...scored) : null;

  return (
    <div className="ch">
      <header className="ch-head">
        <p className="ch-eyebrow"><Icon name="store" size={16} />Chain comparison</p>
        <h1 className="ch-name">{name}</h1>
        <p className="ch-sub">{plural(rows.length, "location")} in Boston. Each one has its own license and its own City inspections{asOf.label ? ` · results as of ${asOf.label}` : ""}.</p>
      </header>

      <dl className="ch-sum">
        <div className="ch-cell"><dt>Locations</dt><dd>{rows.length}<small>{[...new Set(rows.map((r) => r.where))].join(" · ")}</small></dd></div>
        <div className="ch-cell"><dt>Latest results</dt><dd>{resultLine}<small>At each location's most recent visit</small></dd></div>
        <div className="ch-cell"><dt>Critical violations, last 12 months</dt><dd>{crit}<small>Across {plural(rows.reduce((n, r) => n + r.visits12, 0), "visit")} since {formatDate(minusYear(asOf))}</small></dd></div>
        <div className="ch-cell"><dt>Risk estimates</dt><dd>{lo == null ? "Not estimated" : lo === hi ? `${lo}` : `${lo}–${hi}`}<small>SafePlate's estimate, 0–100, lower is better</small></dd></div>
      </dl>

      <section className="ch-sec" aria-labelledby="ch-locs">
        <div className="ch-sechead">
          <h2 className="ch-h2" id="ch-locs">Locations side by side</h2>
          <p className="ch-note">{desktop ? "Select a column heading to sort. " : ""}Open a location for its full inspection record{newest ? ` · newest result ${formatDate(newest.latest!.date)}` : ""}.</p>
        </div>
        {desktop ? (
          <div className="ch-tablewrap">
            <table className="ch-table">
              <caption className="sr-only">
                {name}: {plural(rows.length, "location")} in Boston compared. Latest City result with its date; risk estimate is SafePlate's estimate, 0 to 100, lower is better; critical violations cited in the 12 months to {asOf.label ?? "the latest data"}; last inspection. Column headers sort the table.
              </caption>
              <thead>
                <tr>
                  {COLS.map((c) => (
                    <th key={c.key} scope="col" className={cx(c.num && "n")} aria-sort={sort.key === c.key ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}>
                      <button type="button" className="ch-sort" data-dir={sort.key === c.key ? sort.dir : undefined} onClick={() => pick(c.key)}>
                        <span>{c.label}</span><Icon name="chevron-down" size={14} />
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {sorted.map((r) => (
                  <tr key={r.p.licenseNo} className="ch-row" data-zoom-origin={r.p.licenseNo}
                    onClick={(e) => { if (!(e.target as HTMLElement).closest("a")) e.currentTarget.querySelector<HTMLAnchorElement>("a.ch-link")?.click(); }}>
                    <th scope="row">
                      <span className="ch-loc">
                        <span className="ch-thumb" data-zoom-photo="">
                          <PlacePhoto name={name} {...photoProps(r.p)} sizes="56px" neighborhood={r.p.neighborhood} result={r.latest?.category ?? null} small />
                        </span>
                        <span className="ch-loc__t">
                          <ZoomLink to={`/r/${encodeURIComponent(r.p.licenseNo)}`} zoomId={r.p.licenseNo} name={name} className="ch-link">
                            {r.p.address}<span className="sr-only">, {name}</span>
                          </ZoomLink>
                          <small>{r.where} · License {r.p.licenseNo}</small>
                        </span>
                      </span>
                    </th>
                    <td><ResultMark latest={r.latest} size="sm" /></td>
                    <td><RiskCell score={r.p.riskScore} /></td>
                    <td className={cx("n", !r.critical12 && "is-zero")}>{r.critical12}<small>{plural(r.visits12, "visit")}</small></td>
                    <td>{r.latest ? <><b className="ch-when">{ago(r.latest.date, asOf.ref)}</b><small>{plural(r.p.inspectionCount ?? 0, "inspection")} on file</small></> : "None yet"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <>
            <ChipGroup label="Sort locations by" value={sort.key}
              onChange={(k) => { if (!k) return; const dir: Dir = k === "last" ? "desc" : "asc"; setSort({ key: k, dir }); announce(`Sorted by ${COLS.find((c) => c.key === k)!.short}, ${sortWords(k, dir)}.`); }}
              options={[{ id: "location", label: "Location" }, { id: "last", label: "Latest inspection" }, { id: "risk", label: "Risk estimate" }, { id: "critical", label: "Critical" }]} />
            <ul className="ch-cards">
              {sorted.map((r) => (
                <li key={r.p.licenseNo}>
                  <article className="ch-card" data-zoom-origin={r.p.licenseNo}>
                    <div className="ch-card__top">
                      <span className="ch-card__media" data-zoom-photo="">
                        <PlacePhoto name={name} {...photoProps(r.p)} sizes="72px" neighborhood={r.p.neighborhood} result={r.latest?.category ?? null} small />
                      </span>
                      <div className="ch-card__id">
                        <h3 className="ch-card__t">
                          <ZoomLink to={`/r/${encodeURIComponent(r.p.licenseNo)}`} zoomId={r.p.licenseNo} name={name} className="ch-link ch-card__link">
                            {r.p.address}<span className="sr-only">, {name}</span>
                          </ZoomLink>
                        </h3>
                        <p className="ch-card__meta">{r.where} · License {r.p.licenseNo}</p>
                      </div>
                      <Icon name="chevron-right" size={20} className="ch-card__chev" />
                    </div>
                    <dl className="ch-card__facts">
                      <div><dt>Latest result</dt><dd><ResultMark latest={r.latest} size="sm" /></dd></div>
                      <div><dt>Risk estimate</dt><dd><RiskCell score={r.p.riskScore} /></dd></div>
                      <div><dt>Critical, last 12 months</dt><dd>{r.critical12} <small>in {plural(r.visits12, "visit")}</small></dd></div>
                      <div><dt>Last inspection</dt><dd>{r.latest ? ago(r.latest.date, asOf.ref) : "None yet"}</dd></div>
                    </dl>
                  </article>
                </li>
              ))}
            </ul>
          </>
        )}
        <p className="ch-foot">
          Critical violations are the City's most serious kind (they can make people sick directly), counted at visits since {formatDate(minusYear(asOf))}. Risk is SafePlate's estimate, 0–100, lower is better: our reading of the City's data, not a City grade.
        </p>
      </section>
    </div>
  );
}

function RiskCell({ score }: { score: number | null }) {
  if (score == null) return <RiskMeter score={null} />;
  return <span className="ch-risk"><RiskMeter score={score} size="md" /><span className="ch-risk__band" aria-hidden="true">{riskBand(score).word}</span></span>;
}

const photoProps = (p: EstablishmentSummary) => { const ph = cardPhoto(p); return ph ? { src: ph.src, srcSet: ph.srcSet } : {}; };
function minusYear(asOf: AsOf) {
  const d = new Date(asOf.ref + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() - 365);
  return d.toISOString().slice(0, 10);
}

function ChainSkeleton() {
  const desktop = useIsDesktop();
  return (
    <div className={cx("uk-sk-page", desktop ? "is-desktop" : "is-mobile")} aria-hidden="true">
      <div className="uk-main">
        {desktop ? null : <div className="uk-sk-mhead" style={{ paddingInline: 0 }}><Skeleton w={36} h={36} r={999} /><Skeleton w={28} h={28} r={999} /></div>}
        <div className="ch ch-sk">
          <Skeleton w={150} h={16} r={6} />
          <Skeleton w={desktop ? 320 : "70%"} h={desktop ? 40 : 30} r={8} />
          <Skeleton w={desktop ? 520 : "90%"} h={16} r={6} />
          <Skeleton w="100%" h={desktop ? 96 : 220} r={16} />
          <Skeleton w={220} h={22} r={6} />
          <Skeleton w="100%" h={desktop ? 260 : 380} r={16} />
        </div>
      </div>
    </div>
  );
}
