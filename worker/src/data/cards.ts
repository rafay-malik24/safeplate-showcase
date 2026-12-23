/**
 * List cards: one indexed read per place, everything a card shows is stored on ESTABLISHMENT (derive.ts).
 * Replaces the MySQL version's sp_emit_cards (v_establishment_card + v_inspection_summary + a window over history).
 */
import type { EstablishmentSummary, LatestResult, ResultCategory } from "@safeplate/shared";
import { isoDate } from "./dates";
import { list, type Sql } from "./sql";

export const CARD_COLS = `e.license_no, e.business_name, e.dba_name, e.address, e.zip, e.neighborhood_id, n.name AS neighborhood,
  e.latitude, e.longitude, e.chain_id, e.license_status, e.cuisine, e.cuisine_group, e.latest_inspection_id, e.latest_at,
  e.latest_code, e.latest_label, e.latest_category, e.latest_violation_count, e.latest_critical_count, e.risk_score,
  e.inspection_count, e.recent_json`;
export const CARD_FROM = "ESTABLISHMENT e LEFT JOIN NEIGHBORHOOD n ON n.neighborhood_id = e.neighborhood_id";

export interface CardRow {
  license_no: string;
  business_name: string;
  dba_name: string | null;
  address: string | null;
  zip: string | null;
  neighborhood_id: number | null;
  neighborhood: string | null;
  latitude: number | null;
  longitude: number | null;
  chain_id: number | null;
  license_status: string;
  cuisine: string | null;
  cuisine_group: string | null;
  latest_inspection_id: number | null;
  latest_at: string | null;
  latest_code: string | null;
  latest_label: string | null;
  latest_category: ResultCategory | null;
  latest_violation_count: number | null;
  latest_critical_count: number | null;
  risk_score: number | null;
  inspection_count: number;
  recent_json: string;
}

export interface LatestCols {
  latest_at: string | null;
  latest_code: string | null;
  latest_label: string | null;
  latest_category: ResultCategory | null;
  latest_violation_count: number | null;
  latest_critical_count: number | null;
}

export function latestOf(r: LatestCols): LatestResult | null {
  if (r.latest_code == null || r.latest_at == null) return null;
  return {
    code: r.latest_code,
    label: r.latest_label ?? r.latest_code,
    category: r.latest_category ?? "other",
    date: isoDate(r.latest_at),
    violationCount: Number(r.latest_violation_count ?? 0),
    criticalCount: Number(r.latest_critical_count ?? 0),
  };
}

export function toSummary(c: CardRow): EstablishmentSummary {
  return {
    licenseNo: c.license_no,
    businessName: c.business_name,
    dbaName: c.dba_name,
    address: c.address ?? "",
    zip: c.zip ?? "",
    neighborhood: c.neighborhood,
    latitude: c.latitude,
    longitude: c.longitude,
    chainId: c.chain_id,
    latestResult: latestOf(c),
    riskScore: c.risk_score,
    photoUrl: null,
    cuisine: c.cuisine,
    cuisineGroup: c.cuisine_group,
    recentResults: JSON.parse(c.recent_json) as LatestResult[],
    inspectionCount: Number(c.inspection_count),
  };
}

/** Cards for these places, in the order given (unknown licenses are skipped). */
export async function cards(sql: Sql, licenseNos: readonly string[]): Promise<{ list: EstablishmentSummary[]; rows: CardRow[]; byLicense: Map<string, EstablishmentSummary> }> {
  if (licenseNos.length === 0) return { list: [], rows: [], byLicense: new Map() };
  const rows = await sql.all<CardRow>(`SELECT ${CARD_COLS} FROM ${CARD_FROM} WHERE e.license_no IN (SELECT value FROM json_each(?))`, [list(licenseNos)]);
  const byRow = new Map(rows.map((r) => [r.license_no, r]));
  const ordered = licenseNos.flatMap((l) => {
    const r = byRow.get(l);
    return r ? [r] : [];
  });
  const summaries = ordered.map(toSummary);
  return { list: summaries, rows: ordered, byLicense: new Map(summaries.map((s) => [s.licenseNo, s])) };
}
