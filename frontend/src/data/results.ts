/**
 * The City's inspection result codes and SafePlate's category for each (mirror of db/schema/02_lookups.sql RESULT_TYPE,
 * the codes still in use). Boston has no conditional result: every code is pass, fail, closed or other. "other"
 * rows (Filed, Re-inspection not required, Out of business) appear in a place's inspection history but are never its
 * latest result. Used by the admin demo's result picker and the mock adapter.
 */
import type { ResultCategory } from "@safeplate/shared";

export interface ResultCode {
  code: string;
  /** RESULT_TYPE.description, as the API sends it in `label` */
  label: string;
  category: ResultCategory;
}

export const RESULT_CODES = [
  { code: "HE_Pass", label: "Passed", category: "pass" },
  { code: "HE_Fail", label: "Failed", category: "fail" },
  { code: "HE_FailExt", label: "Failed, more time given to fix", category: "fail" },
  { code: "HE_Hearing", label: "Failed, sent to a hearing", category: "fail" },
  { code: "HE_TSOP", label: "Permit suspended", category: "closed" },
  { code: "HE_VolClos", label: "Closed voluntarily", category: "closed" },
  { code: "HE_Closure", label: "Closed by the City", category: "closed" },
  { code: "HE_Filed", label: "Filed, no pass or fail given", category: "other" },
  { code: "HE_NotReq", label: "Re-inspection not required", category: "other" },
  { code: "HE_OutBus", label: "Out of business", category: "other" },
] as const satisfies readonly ResultCode[];

export type ResultCodeId = (typeof RESULT_CODES)[number]["code"];
export const resultCode = (code: string): ResultCode | undefined => RESULT_CODES.find((t) => t.code === code);
/** the categories a place's latest result can have (v_latest_inspection skips "other") */
export const LATEST_CATEGORIES = ["pass", "fail", "closed"] as const satisfies readonly ResultCategory[];
