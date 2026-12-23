/**
 * "Compare with other <Chain> locations" (the Compare section, for a place in a chain). One factual line on where this
 * location's risk estimate sits among the chain's active Boston locations (counted from the lowest, plus the chain
 * median; never "best" or "worst"), then the locations sorted by estimate, lowest first, those without one last:
 * address and neighborhood, distance from the chosen area, the latest City result (icon + label + date) and the
 * estimate. This location's row says "This location" (a label and a bar, not colour alone); every other row opens
 * its Restaurant page. The first 5 rows show, plus this location's when it sits lower down; "Show all N locations"
 * expands in place, moves focus to the first newly shown row and says so politely. The full sortable table (with
 * critical violations) is /chains/:id. Data: GET /chains/:id/compare (useChainCompare).
 */
import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import type { EstablishmentDetail, EstablishmentSummary } from "@safeplate/shared";
import { useAnnounce, useArea } from "../../app";
import { placeDistanceM, useChainCompare } from "../../data";
import { Button, ErrorState, Icon, ResultMark, RiskMeter, Skeleton, TextLink, cx, formatDistance, placeName, plural } from "../../ui";
import { chainLine } from "./facts";

const FIRST = 5;

/** lowest estimate first, no estimate last; then by neighborhood and address (a calm, stable order) */
const byRisk = (a: EstablishmentSummary, b: EstablishmentSummary) =>
  (a.riskScore ?? 1000) - (b.riskScore ?? 1000)
  || (a.neighborhood ?? "").localeCompare(b.neighborhood ?? "")
  || a.address.localeCompare(b.address)
  || a.licenseNo.localeCompare(b.licenseNo);

export function ChainCompare({ place }: { place: EstablishmentDetail }) {
  const chain = place.chain!;
  const q = useChainCompare(chain.id);
  const area = useArea();
  const announce = useAnnounce();
  const uid = useId();
  const [all, setAll] = useState(false);
  const listEl = useRef<HTMLOListElement>(null);
  const btn = useRef<HTMLButtonElement | HTMLAnchorElement>(null);
  const pending = useRef<{ row?: number; btn?: boolean } | null>(null);

  const rows = useMemo(() => {
    const locs = q.data?.locations ?? [];
    // this location is always one of them, even if the list left it out
    const list = !locs.length || locs.some((l) => l.licenseNo === place.licenseNo) ? locs : [place, ...locs];
    return list.slice().sort(byRisk);
  }, [q.data, place]);

  const selfAt = rows.findIndex((r) => r.licenseNo === place.licenseNo);
  // collapsed: the first 5, and this location's row when it sits lower down
  const few = [...Array(Math.min(FIRST, rows.length)).keys(), ...(selfAt >= FIRST ? [selfAt] : [])];
  const shown = all ? rows.map((_, i) => i) : few;
  const hidden = rows.length - shown.length;

  useLayoutEffect(() => {
    const p = pending.current;
    pending.current = null;
    if (p?.row != null) listEl.current?.querySelector<HTMLAnchorElement>(`[data-i="${p.row}"] a`)?.focus();
    else if (p?.btn) btn.current?.scrollIntoView({ block: "nearest" });
  }, [all]);

  const toggle = () => {
    if (all) {
      setAll(false);
      pending.current = { btn: true };
      announce(`Showing ${few.length} of ${rows.length} ${chain.name} locations.`);
      return;
    }
    // the first row that wasn't shown before
    const firstNew = rows.findIndex((_, i) => i >= FIRST && i !== selfAt);
    setAll(true);
    pending.current = { row: firstNew };
    announce(`Showing all ${rows.length} ${chain.name} locations, lowest risk estimate first.`);
  };

  const count = q.data ? rows.length : place.chainLocationCount ?? null;
  const intro = `${chain.name} has ${count ? plural(count, "location") : "several locations"} in Boston. Each one has its own license and its own City inspections.`;
  const self = selfAt >= 0 ? rows[selfAt]! : place;

  const head = (
    <div className="rcl-head">
      <span className="rcl-icon" aria-hidden="true"><Icon name="store" size={22} /></span>
      <div className="rcl-head__t">
        <h3 className="rcl-t">Compare with other {chain.name} locations</h3>
        <p className="rcl-sub">{intro}</p>
      </div>
      <span className="rcl-full">
        <TextLink to={`/chains/${chain.id}`} sr={`of ${chain.name}`}>{count && count > 1 ? `Compare all ${count} locations` : "Open the chain's page"}</TextLink>
      </span>
    </div>
  );

  if (q.isPending) {
    return (
      <div className="rcl" aria-busy="true">
        {head}
        <div className="rcl-sk" aria-hidden="true">
          <Skeleton w="72%" h={18} r={6} />
          <Skeleton h={58} r={8} />
          <Skeleton h={58} r={8} />
          <Skeleton h={58} r={8} />
        </div>
      </div>
    );
  }
  if (q.isError) {
    return (
      <div className="rcl">
        {head}
        <ErrorState compact level={4} title="The other locations didn't load" body="Check your connection and try again."
          onRetry={() => void q.refetch()} retrying={q.isFetching} />
      </div>
    );
  }

  const listId = `${uid}-locs`;
  return (
    <div className="rcl">
      {head}
      <p className="rcl-say">{chainLine(self.riskScore, rows.map((r) => r.riskScore), chain.name)}</p>
      {rows.length > 1 ? (
        <>
          <ol className="rcl-list" id={listId} ref={listEl} aria-label={`${chain.name} locations, lowest risk estimate first`}>
            {shown.map((i, k) => {
              const r = rows[i]!;
              const me = i === selfAt;
              const dist = placeDistanceM(r, area.origin);
              const meta = [r.neighborhood ?? "Boston", dist != null ? `${formatDistance(dist)} from you` : null].filter(Boolean).join(" · ");
              return (
                <li key={r.licenseNo} data-i={i} aria-current={me ? "true" : undefined}
                  className={cx("rcl-row", me && "is-self", k > 0 && shown[k - 1] !== i - 1 && "is-gap")}>
                  <div className="rcl-where">
                    <p className="rcl-addr">
                      {me ? <span className="rcl-name">{r.address}</span> : (
                        <Link className="rcl-name rcl-link" to={`/r/${encodeURIComponent(r.licenseNo)}`}>
                          {r.address}<span className="sr-only">, {placeName(r)}</span>
                        </Link>
                      )}
                      {me ? <span className="rcl-this"><Icon name="pin" size={14} />This location</span> : null}
                    </p>
                    <p className="rcl-meta">{meta}</p>
                  </div>
                  <span className="rcl-res"><ResultMark latest={r.latestResult} size="sm" /></span>
                  <span className="rcl-risk"><RiskMeter score={r.riskScore} size="sm" /></span>
                </li>
              );
            })}
          </ol>
          {hidden > 0 || all ? (
            <div className="rcl-more">
              <Button ref={btn} variant="secondary" size="sm" icon={all ? "chevron-up" : "chevron-down"} aria-controls={listId} onClick={toggle}>
                {all ? "Show fewer locations" : `Show all ${rows.length} locations`}
              </Button>
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
