/**
 * Admin (role 'admin', from ADMIN_EMAILS). POST /admin/inspections is the live demo of trg_inspection_after_insert:
 * one D1 batch (a transaction) inserts the inspection (the trigger alerts followers on a fail or closure) and its
 * violations; then that place's stored values are derived again and this isolate's caches cleared.
 */
import type { Hono } from "hono";
import { cache } from "../cache";
import { deriveInspections, derivePlaces } from "../data/derive";
import { list } from "../data/sql";
import { AppError, badRequest, notFound } from "../errors";
import { addRoute } from "../route";
import type { AppEnv } from "../types";

const STATUS: Record<string, "Pass" | "Fail"> = { pass: "Pass", fail: "Fail" };

function realDate(iso: string) {
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso;
}

export default function admin(app: Hono<AppEnv>) {
  addRoute(
    app,
    "adminInspection",
    async ({ c, body }) => {
      const { licenseNo, date, resultCode, violations } = body;
      if (!realDate(date)) throw badRequest("date: not a real calendar date.");
      const rows = violations.map((v) => {
        const status = v.status === undefined ? null : STATUS[v.status.trim().toLowerCase()];
        if (status === undefined) throw badRequest("Violation status must be Pass or Fail.");
        return { code: v.code, status, comments: v.comments ?? null };
      });
      const sql = c.var.sql;
      if (!(await sql.first("SELECT 1 FROM ESTABLISHMENT WHERE license_no = ?", [licenseNo]))) throw notFound("No place with that license number.");
      if (!(await sql.first("SELECT 1 FROM RESULT_TYPE WHERE result_code = ?", [resultCode]))) throw badRequest("Unknown result code.");
      const codes = [...new Set(rows.map((r) => r.code))];
      if (codes.length) {
        const known = new Set((await sql.all<{ c: string }>("SELECT violation_code AS c FROM VIOLATION_TYPE WHERE violation_code IN (SELECT value FROM json_each(?))", [list(codes)])).map((r) => r.c));
        const unknown = codes.find((x) => !known.has(x));
        if (unknown) throw badRequest(`Unknown violation code: ${unknown}`);
      }
      const at = `${date} ${new Date().toISOString().slice(11, 19)}`;
      if (await sql.first("SELECT 1 FROM INSPECTION WHERE license_no = ? AND inspected_at = ?", [licenseNo, at]))
        throw new AppError(409, "conflict", "That place already has an inspection at this time. Try again in a second.");
      const idOf = "(SELECT inspection_id FROM INSPECTION WHERE license_no = ? AND inspected_at = ?)";
      await sql.batch([
        { sql: "INSERT INTO INSPECTION (license_no, result_code, inspected_at) VALUES (?, ?, ?)", params: [licenseNo, resultCode, at] },
        ...rows.map((v) => ({
          sql: `INSERT INTO INSPECTION_VIOLATION (inspection_id, violation_code, status, comments) VALUES (${idOf}, ?, ?, ?)`,
          params: [licenseNo, at, v.code, v.status, v.comments],
        })),
      ]);
      const head = await sql.first<{ id: number; alerts: number }>(
        `SELECT i.inspection_id AS id, (SELECT COUNT(*) FROM ALERT a WHERE a.inspection_id = i.inspection_id) AS alerts
         FROM INSPECTION i WHERE i.license_no = ? AND i.inspected_at = ?`,
        [licenseNo, at],
      );
      if (!head) throw new Error("inserted inspection not found");
      await deriveInspections(sql, { licenseNos: [licenseNo] });
      await derivePlaces(sql, { licenseNos: [licenseNo] });
      cache.clear();
      return { inspectionId: Number(head.id), alertsCreated: Number(head.alerts) };
    },
    { bodyLimit: 256 * 1024 },
  );

  addRoute(app, "adminDeleteReview", async ({ c, params }) => {
    const { changes } = await c.var.sql.run("DELETE FROM REVIEW WHERE review_id = ?", [params.id]);
    if (changes === 0) throw notFound("No review with that id.");
    cache.clear("rvi:");
    return { ok: true as const };
  });
}
