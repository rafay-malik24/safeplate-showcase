"""
SafePlate Boston ETL: City of Boston CSVs -> a SQLite file for Cloudflare D1 (or the MySQL version's database).

    etl/.venv/Scripts/python -I etl/load.py --sqlite data/build/safeplate.sqlite   # D1 (npm run d1:build runs this)
    etl/.venv/Scripts/python -I etl/load.py            # MySQL, as safeplate_migrator (the course version)
    ... --dry-run                                       # clean + summarize, write nothing
    ... --db safeplate_test                             # another MySQL database

Inputs (data/raw/, gitignored, never committed):
    food_inspections.csv   Food Establishment Inspections (one row per violation, no inspection ID)
    active_licenses.csv    Active Food Establishment Licenses (no license number)

What it does (docs/ARCHITECTURE.md 4.3):
  1. Cleans the inspections file and rebuilds inspections by grouping rows on (license, result timestamp).
  2. Builds one ESTABLISHMENT per license: neighborhood from the city field or ZIP, cuisine from name keywords,
     chains from normalized names (3+ active locations), business-entity owners only (no personal names).
  3. Joins the licenses file on property ID + normalized name to confirm active status and fill coordinates.
  4. Upserts everything keyed on natural keys, so re-running is safe; @disable_alerts = 1 keeps the alert
     trigger quiet while history loads. Parameterized executemany only, ~5,000 rows per transaction.
  5. Prints row counts per table and every rejected row count with its reason.
"""

from __future__ import annotations

import argparse
import csv
import os
import re
import sqlite3
import sys
import time
from collections import Counter
from pathlib import Path

import pandas as pd
from dotenv import dotenv_values

try:  # only the MySQL path needs it
    import pymysql
except ImportError:  # pragma: no cover
    pymysql = None

ROOT = Path(__file__).resolve().parent.parent
ETL = ROOT / "etl"
CHUNK = 5000
TZ = "America/New_York"
LAT = (42.0, 42.6)
LNG = (-71.4, -70.8)
KNOWN_RESULTS = {
    "HE_Pass", "Pass", "PassViol", "NoViol", "HE_Fail", "Fail", "Failed", "HE_FAILNOR", "HE_FailExt",
    "HE_Hearing", "HE_TSOP", "HE_Closure", "HE_VolClos", "Closed", "HE_Filed", "HE_NotReq", "HE_OutBus",
    "HE_Hold", "HE_Misc", "DATAERR",
}
SEVERITY = {"*": 1, "**": 2, "***": 3}
ENTITY = re.compile(r"\b(LLC|L\.L\.C|INC|INCORPORATED|CORP|CORPORATION|CO|COMPANY|LTD|LLP|LP|TRUST|GROUP|"
                    r"ENTERPRISES?|HOLDINGS?|ASSOC\w*|PARTNERS(HIP)?|FOODS?|RESTAURANTS?|MANAGEMENT|SERVICES?|"
                    r"UNIVERSITY|COLLEGE|HOSPITAL|SCHOOL|CHURCH|CITY OF|COMMONWEALTH)\b", re.I)

rejected: Counter[str] = Counter()


def log(msg: str) -> None:
    print(msg, flush=True)


# ------------------------------------------------------------------ mapping files

def read_map(name: str) -> list[dict[str, str]]:
    with open(ETL / name, newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def norm_space(s: str) -> str:
    return " ".join(str(s).split())


def norm_name(s: str) -> str:
    """Name key for joins and chains: upper case, no store numbers, punctuation or company suffixes."""
    s = str(s).upper()
    s = re.sub(r"[#№]\s*\d+[A-Z]?\b", " ", s)
    s = re.sub(r"\b(NO|STORE|UNIT|LOC|LOCATION)\.?\s*\d+[A-Z]?\b", " ", s)
    s = re.sub(r"[’'`]", "", s)
    s = re.sub(r"[^A-Z0-9& ]+", " ", s)
    s = re.sub(r"\b(INC|LLC|CORP|CORPORATION|CO|LTD|THE)\b", " ", s)
    s = re.sub(r"\b\d+\b", " ", s)
    return " ".join(s.split())


def display_chain_name(s: str) -> str:
    """'Starbucks Coffee No. 9463' -> 'Starbucks Coffee' (store numbers off, original casing kept)."""
    s = re.sub(r"\s*(#|No\.?|Store|Unit)\s*\d+[A-Za-z]?\b", "", str(s), flags=re.I)
    s = re.sub(r"[\s\-/]+\d+$", "", s)
    return norm_space(s).strip(" -/")


# ------------------------------------------------------------------ cleaning helpers

def to_local(series: pd.Series) -> pd.Series:
    """City timestamps are UTC ('2018-03-20 14:54:25+00'); store Boston local time, naive."""
    ts = pd.to_datetime(series, format="ISO8601", errors="coerce", utc=True)
    return ts.dt.tz_convert(TZ).dt.tz_localize(None).dt.floor("s")


def clean_zip(z) -> str | None:
    if not isinstance(z, str):
        return None
    digits = re.sub(r"\D", "", z)
    if len(digits) == 4:
        digits = "0" + digits
    return digits[:5] if len(digits) >= 5 else None


def parse_location(loc) -> tuple[float | None, float | None]:
    if not isinstance(loc, str):
        return None, None
    m = re.match(r"\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)", loc)
    if not m:
        return None, None
    return in_box(float(m.group(1)), float(m.group(2)))


def in_box(lat, lng) -> tuple[float | None, float | None]:
    try:
        lat, lng = float(lat), float(lng)
    except (TypeError, ValueError):
        return None, None
    if LAT[0] <= lat <= LAT[1] and LNG[0] <= lng <= LNG[1]:
        return round(lat, 6), round(lng, 6)
    return None, None


def none_if_nan(v):
    if v is None:
        return None
    if isinstance(v, float) and pd.isna(v):
        return None
    if v is pd.NaT:
        return None
    try:
        if pd.isna(v):
            return None
    except (TypeError, ValueError):
        pass
    if isinstance(v, pd.Timestamp):
        return v.to_pydatetime()
    return v


# ------------------------------------------------------------------ transform

def build(inspections_csv: Path, licenses_csv: Path):
    t0 = time.time()
    cols = ["businessname", "dbaname", "legalowner", "licenseno", "issdttm", "expdttm", "licstatus", "licensecat",
            "descript", "result", "resultdttm", "violation", "viol_level", "violdesc", "viol_status", "status_date",
            "comments", "address", "city", "zip", "property_id", "location"]
    # namelast / namefirst (personal names) are never read.
    raw = pd.read_csv(inspections_csv, dtype=str, keep_default_na=False, na_values=[""], usecols=cols)
    source_rows = len(raw)
    log(f"read {source_rows:,} inspection rows in {time.time() - t0:.0f}s")

    raw["licenseno"] = raw["licenseno"].str.strip()
    bad_lic = ~raw["licenseno"].fillna("").str.fullmatch(r"[A-Za-z0-9-]{1,32}")
    rejected["bad or missing license number"] += int(bad_lic.sum())
    raw = raw[~bad_lic]

    raw["inspected_at"] = to_local(raw["resultdttm"])
    no_date = raw["inspected_at"].isna()
    rejected["no result date (can't place the inspection in time)"] += int(no_date.sum())
    raw = raw[~no_date]

    raw["result"] = raw["result"].str.strip()
    unknown = ~raw["result"].isin(KNOWN_RESULTS)
    rejected["unknown result code"] += int(unknown.sum())
    raw = raw[~unknown]
    as_of = raw["inspected_at"].max().date()

    # ---- establishments: one per license, attributes from its most recent row
    latest = raw.sort_values("inspected_at").groupby("licenseno", sort=False).tail(1).set_index("licenseno")
    zip_rows = read_map("zip_neighborhoods.csv")
    zip_map = {r["zip"]: r["neighborhood"] for r in zip_rows}
    zip_also = {r["zip"]: {r["neighborhood"], *filter(None, r["also"].split("|"))} for r in zip_rows}
    city_map = {r["city"]: r["neighborhood"] for r in read_map("city_neighborhoods.csv")}
    cuisine_rules = [(re.compile(r["pattern"], re.I), r["cuisine"], r["cuisine_group"]) for r in read_map("cuisine_keywords.csv")]

    def neighborhood(city, zip5):
        """ZIP first (the city field is a mailing city: most South End places say "Roxbury"); the city field wins
        only when it names a neighborhood that ZIP actually touches (zip_neighborhoods.csv `also`), or when the
        ZIP is missing or outside Boston."""
        from_city = None
        parts = [p.strip() for p in str(city or "").upper().split("/") if p.strip() and p.strip() != "BOSTON"]
        for p in parts + [str(city or "").upper().strip(" /")]:
            if p in city_map:
                from_city = city_map[p]
                break
        if zip5 in zip_map:
            return from_city if from_city in zip_also[zip5] else zip_map[zip5]
        return from_city

    def cuisine(name, dba, cat):
        text = f"{name} {dba or ''}"
        for rx, label, group in cuisine_rules:
            if rx.search(text):
                # label "-" = a known false match: no cuisine. group "-" = a label with no Cuisine-filter group
                # (Campus dining: a picture of its own, but not a cuisine to filter by)
                if label == "-":
                    return None, None
                return label, (None if group in ("", "-") else group)
        if cat == "RF":
            return "Food store", "market"
        return None, None

    est = pd.DataFrame(index=latest.index)
    est["business_name"] = latest["businessname"].map(norm_space).str.slice(0, 200)
    est["dba_name"] = latest["dbaname"].map(lambda s: norm_space(s)[:200] if isinstance(s, str) and s.strip() else None)
    est["legal_owner"] = latest["legalowner"].map(
        lambda s: norm_space(s)[:200] if isinstance(s, str) and ENTITY.search(s) else None)
    est["address"] = latest["address"].map(lambda s: norm_space(s)[:200] if isinstance(s, str) else None)
    est["zip"] = latest["zip"].map(clean_zip)
    est["property_id"] = pd.to_numeric(latest["property_id"], errors="coerce")
    points = latest["location"].map(parse_location)
    est["latitude"] = points.map(lambda p: p[0])
    est["longitude"] = points.map(lambda p: p[1])
    est["license_category"] = latest["licensecat"].str.strip().str.slice(0, 8)
    est["category_description"] = latest["descript"].map(lambda s: norm_space(s)[:80] if isinstance(s, str) else None)
    est["license_status"] = latest["licstatus"].where(latest["licstatus"].isin(["Active", "Inactive", "Deleted"]), "Inactive")
    est["issued_at"] = to_local(latest["issdttm"])
    est["expires_at"] = to_local(latest["expdttm"])
    est["neighborhood"] = [neighborhood(c, z) for c, z in zip(latest["city"], est["zip"])]
    cz = [cuisine(n, d, c) for n, d, c in zip(est["business_name"], est["dba_name"], est["license_category"])]
    est["cuisine"] = [c[0] for c in cz]
    est["cuisine_group"] = [c[1] for c in cz]
    est["norm"] = est["business_name"].map(norm_name)

    # ---- licenses file: confirm active status, fill missing coordinates (no license number in it)
    lic = pd.read_csv(licenses_csv, dtype=str, keep_default_na=False, na_values=[""])
    lic["norm"] = lic["businessname"].map(norm_name)
    lic["zip5"] = lic["zip"].map(clean_zip)
    lic["addr"] = lic["address"].map(lambda s: norm_space(s).upper() if isinstance(s, str) else None)
    by_prop: dict[tuple, list[str]] = {}
    by_addr: dict[tuple, list[str]] = {}
    for license_no, r in est.iterrows():
        if pd.notna(r["property_id"]):
            by_prop.setdefault((str(int(r["property_id"])), r["norm"]), []).append(license_no)
        if isinstance(r["address"], str):
            by_addr.setdefault((r["norm"], r["address"].upper(), r["zip"]), []).append(license_no)

    def pick(cands: list[str], cat: str) -> str:
        if len(cands) == 1:
            return cands[0]
        ranked = sorted(cands, key=lambda k: (est.at[k, "license_category"] != cat, est.at[k, "license_status"] != "Active",
                                              -(est.at[k, "issued_at"].value if pd.notna(est.at[k, "issued_at"]) else 0)))
        return ranked[0]

    matched: dict[str, int] = {}
    unmatched = 0
    filled = 0
    for i, r in lic.iterrows():
        cands = by_prop.get((str(r["property_id"]), r["norm"])) if pd.notna(r["property_id"]) else None
        if not cands:
            cands = by_addr.get((r["norm"], r["addr"], r["zip5"]))
        if not cands:
            unmatched += 1
            continue
        k = pick(cands, r["licensecat"])
        matched[k] = i
        est.at[k, "license_status"] = "Active"
        if pd.isna(est.at[k, "latitude"]):
            lat, lng = in_box(r["latitude"], r["longitude"])
            if lat is not None:
                est.at[k, "latitude"], est.at[k, "longitude"] = lat, lng
                filled += 1
    log(f"licenses file: {len(lic):,} rows, {len(matched):,} matched to a license, {unmatched:,} unmatched, "
        f"{filled:,} coordinates filled")

    # ---- chains: normalized names with 3+ active locations (etl/chain_overrides.csv merges and excludes)
    overrides = [(re.compile(r["pattern"]), r["chain_name"]) for r in read_map("chain_overrides.csv")]

    def chain_key(n: str):
        for rx, name in overrides:
            if rx.search(n):
                return None if name == "-" else ("=" + name)
        return n or None

    est["chain_key"] = est["norm"].map(chain_key)
    active = est[est["license_status"] == "Active"]
    counts = active.groupby("chain_key").size()
    chain_keys = set(counts[counts >= 3].index)
    est["chain_key"] = est["chain_key"].where(est["chain_key"].isin(chain_keys))
    chain_names: dict[str, str] = {}
    for key in chain_keys:
        if key.startswith("="):
            chain_names[key] = key[1:]
        else:
            members = active[active["chain_key"] == key]["business_name"].map(display_chain_name)
            chain_names[key] = members.value_counts().index[0][:200]
    # two keys can't share a display name (CHAIN.chain_name is UNIQUE)
    seen: dict[str, str] = {}
    for key, name in sorted(chain_names.items()):
        if name.upper() in seen:
            chain_names[key] = seen[name.upper()]
        else:
            seen[name.upper()] = name
    est["chain_name"] = est["chain_key"].map(chain_names)

    # ---- violation types
    v = raw.dropna(subset=["violation"]).copy()
    v["violation"] = v["violation"].map(norm_space)
    too_long = v["violation"].str.len() > 32
    rejected["violation code longer than 32 characters"] += int(too_long.sum())
    v = v[~too_long]
    v["severity"] = v["viol_level"].map(SEVERITY)
    code_sev = v.dropna(subset=["severity"]).groupby("violation")["severity"].agg(lambda s: int(s.mode().iloc[0]))
    code_desc = v.dropna(subset=["violdesc"]).groupby("violation")["violdesc"].agg(lambda s: norm_space(s.mode().iloc[0]))
    no_type = ~v["violation"].isin(code_sev.index) | ~v["violation"].isin(code_desc.index)
    rejected["violation code with no severity or description anywhere in the file"] += int(no_type.sum())
    v = v[~no_type]

    cat_rules = [(re.compile(r["pattern"], re.I), r["category"]) for r in read_map("violation_categories.csv")]
    plain = {norm_space(r["description"]).lower(): r["plain"] for r in read_map("violation_plain.csv")}

    def category(desc: str) -> str:
        for rx, cat in cat_rules:
            if rx.search(desc):
                return cat
        return "other"

    vtypes = pd.DataFrame({"severity": code_sev, "description": code_desc}).dropna()
    vtypes["description"] = vtypes["description"].str.slice(0, 200)
    vtypes["category"] = vtypes["description"].map(category)
    vtypes["plain"] = vtypes["description"].map(lambda d: plain.get(d.lower()))

    # ---- inspections: group violation rows on (license, local result time)
    keyed = raw[["licenseno", "inspected_at", "result"]]
    groups = keyed.groupby(["licenseno", "inspected_at"], sort=False)["result"]
    insp = groups.agg(lambda s: s.mode().iloc[0]).reset_index()
    conflicts = int((groups.nunique() > 1).sum())
    insp = insp[insp["licenseno"].isin(est.index)]

    # ---- inspection violations
    v["status"] = v["viol_status"].where(v["viol_status"].isin(["Pass", "Fail"]))
    v["status_date"] = to_local(v["status_date"])
    v["comments"] = v["comments"].map(lambda s: str(s).strip() if isinstance(s, str) and s.strip() else None)
    ivs = v[["licenseno", "inspected_at", "violation", "status", "status_date", "comments"]]

    log(f"built in {time.time() - t0:.0f}s: {len(est):,} establishments, {len(insp):,} inspections "
        f"({conflicts:,} with conflicting results -> most common kept), {len(vtypes):,} violation types, "
        f"{len(ivs):,} inspection violations, {len(chain_keys):,} chains; data as of {as_of}")
    return est, vtypes, insp, ivs, as_of, source_rows


# ------------------------------------------------------------------ load

def connect(env: dict, db: str):
    return pymysql.connect(host=env.get("DB_HOST") or "127.0.0.1", port=int(env.get("DB_PORT") or 3306),
                           user=env["DB_MIGRATOR_USER"], password=env["DB_MIGRATOR_PASSWORD"], database=db,
                           charset="utf8mb4", autocommit=False)


def chunks(rows: list, n: int = CHUNK):
    for i in range(0, len(rows), n):
        yield rows[i:i + n]


def upsert(conn, sql: str, rows: list, label: str) -> None:
    t = time.time()
    with conn.cursor() as cur:
        for part in chunks(rows):
            # pandas gives NaN/NaT for missing values; MySQL needs NULL
            values = [tuple(none_if_nan(x) for x in row) for row in part]
            for attempt in range(1, 4):
                try:
                    cur.executemany(sql, values)
                    conn.commit()
                    break
                except pymysql.err.OperationalError as e:
                    # 1213 deadlock / 1205 lock wait: the app was writing the same rows; roll back and retry the chunk
                    conn.rollback()
                    if e.args[0] not in (1205, 1213) or attempt == 3:
                        raise
                    log(f"  {label}: lock conflict, retrying chunk ({attempt}/3)")
                    time.sleep(attempt)
    log(f"  {label}: {len(rows):,} rows ({time.time() - t:.0f}s)")


def load(env: dict, db: str, est, vtypes, insp, ivs, as_of, source_rows) -> None:
    conn = connect(env, db)
    try:
        with conn.cursor() as cur:
            cur.execute("SET @disable_alerts = 1")
            # App timestamps (created_at, loaded_at, sessions) are UTC everywhere; inspection times are Boston
            # local and only ever shown as dates.
            cur.execute("SET time_zone = '+00:00'")
            cur.execute("SELECT neighborhood_id, name FROM NEIGHBORHOOD")
            hood_ids = {name: nid for nid, name in cur.fetchall()}
        missing_hoods = sorted(set(est["neighborhood"].dropna()) - set(hood_ids))
        if missing_hoods:
            raise SystemExit(f"Neighborhoods missing from 02_lookups.sql: {missing_hoods}")

        log("loading:")
        chains = sorted(set(est["chain_name"].dropna()))
        upsert(conn, "INSERT INTO CHAIN (chain_name) VALUES (%s) ON DUPLICATE KEY UPDATE chain_name = VALUES(chain_name)",
               [(c,) for c in chains], "CHAIN")
        with conn.cursor() as cur:
            cur.execute("SELECT chain_id, chain_name FROM CHAIN")
            chain_ids = {name: cid for cid, name in cur.fetchall()}

        upsert(conn,
               "INSERT INTO VIOLATION_TYPE (violation_code, description, severity, category, plain_description) "
               "VALUES (%s, %s, %s, %s, %s) ON DUPLICATE KEY UPDATE description = VALUES(description), "
               "severity = VALUES(severity), category = VALUES(category), plain_description = VALUES(plain_description)",
               [(code, r["description"], int(r["severity"]), r["category"], r["plain"]) for code, r in vtypes.iterrows()],
               "VIOLATION_TYPE")

        est_rows = []
        for k, r in est.iterrows():
            est_rows.append((
                k, r["business_name"], none_if_nan(r["dba_name"]), none_if_nan(r["legal_owner"]), none_if_nan(r["address"]),
                none_if_nan(r["zip"]), None if pd.isna(r["property_id"]) else int(r["property_id"]),
                none_if_nan(r["latitude"]), none_if_nan(r["longitude"]), r["license_category"],
                none_if_nan(r["category_description"]), r["license_status"], none_if_nan(r["issued_at"]),
                none_if_nan(r["expires_at"]), hood_ids.get(r["neighborhood"]) if r["neighborhood"] else None,
                chain_ids.get(r["chain_name"]) if isinstance(r["chain_name"], str) else None,
                none_if_nan(r["cuisine"]), none_if_nan(r["cuisine_group"])))
        upsert(conn,
               "INSERT INTO ESTABLISHMENT (license_no, business_name, dba_name, legal_owner, address, zip, property_id, "
               "latitude, longitude, license_category, category_description, license_status, issued_at, expires_at, "
               "neighborhood_id, chain_id, cuisine, cuisine_group) "
               "VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s) AS new "
               "ON DUPLICATE KEY UPDATE business_name = new.business_name, dba_name = new.dba_name, "
               "legal_owner = new.legal_owner, address = new.address, zip = new.zip, property_id = new.property_id, "
               "latitude = new.latitude, longitude = new.longitude, license_category = new.license_category, "
               "category_description = new.category_description, license_status = new.license_status, "
               "issued_at = new.issued_at, expires_at = new.expires_at, neighborhood_id = new.neighborhood_id, "
               "chain_id = new.chain_id, cuisine = new.cuisine, cuisine_group = new.cuisine_group",
               est_rows, "ESTABLISHMENT")

        upsert(conn,
               "INSERT INTO INSPECTION (license_no, result_code, inspected_at) VALUES (%s, %s, %s) AS new "
               "ON DUPLICATE KEY UPDATE result_code = new.result_code",
               [(r.licenseno, r.result, r.inspected_at.to_pydatetime()) for r in insp.itertuples(index=False)],
               "INSPECTION")

        with conn.cursor() as cur:
            cur.execute("SELECT inspection_id, license_no, inspected_at FROM INSPECTION")
            ids = {(lic, at): iid for iid, lic, at in cur.fetchall()}
        loaded_ids = sorted({ids[(r.licenseno, r.inspected_at.to_pydatetime())] for r in insp.itertuples(index=False)})

        # Violations have no natural key: replace them for every inspection in the file (admin-demo inspections,
        # which aren't in the file, keep theirs).
        t = time.time()
        with conn.cursor() as cur:
            for part in chunks(loaded_ids):
                cur.execute("DELETE FROM INSPECTION_VIOLATION WHERE inspection_id IN ("
                            + ", ".join(["%s"] * len(part)) + ")", part)
                conn.commit()
        log(f"  cleared earlier violations for {len(loaded_ids):,} inspections ({time.time() - t:.0f}s)")

        iv_rows = []
        for r in ivs.itertuples(index=False):
            iid = ids.get((r.licenseno, r.inspected_at.to_pydatetime()))
            if iid is None:
                rejected["violation row whose license has no establishment"] += 1
                continue
            iv_rows.append((iid, r.violation, none_if_nan(r.status), none_if_nan(r.status_date), none_if_nan(r.comments)))
        upsert(conn,
               "INSERT INTO INSPECTION_VIOLATION (inspection_id, violation_code, status, status_date, comments) "
               "VALUES (%s, %s, %s, %s, %s)", iv_rows, "INSPECTION_VIOLATION")

        with conn.cursor() as cur:
            cur.execute("DELETE FROM CHAIN WHERE chain_id NOT IN "
                        "(SELECT chain_id FROM (SELECT DISTINCT chain_id FROM ESTABLISHMENT WHERE chain_id IS NOT NULL) AS used)")
            cur.execute("INSERT INTO DATA_LOAD (as_of_date, source_rows, rejected_rows) VALUES (%s, %s, %s)",
                        (as_of, source_rows, sum(rejected.values())))
            conn.commit()
            log("row counts:")
            for table in ["NEIGHBORHOOD", "CHAIN", "RESULT_TYPE", "VIOLATION_CATEGORY", "VIOLATION_TYPE", "ESTABLISHMENT",
                          "INSPECTION", "INSPECTION_VIOLATION", "APP_USER", "FOLLOW", "ALERT", "REVIEW", "DATA_LOAD"]:
                cur.execute(f"SELECT COUNT(*) FROM {table}")  # table names from the fixed list above
                log(f"  {table:<22}{cur.fetchone()[0]:>10,}")
    finally:
        conn.close()


# ------------------------------------------------------------------ load into SQLite (Cloudflare D1)

def sql_ts(v):
    """Datetime-ish -> 'YYYY-MM-DD HH:MM:SS' text (the D1 schema's time format), or None."""
    v = none_if_nan(v)
    if v is None:
        return None
    if hasattr(v, "strftime"):
        return v.strftime("%Y-%m-%d %H:%M:%S")
    return str(v)


def load_sqlite(path: Path, est, vtypes, insp, ivs, as_of, source_rows) -> None:
    """A fresh SQLite file with d1/schema.sql + d1/lookups.sql and every City row. Derived columns and snapshots
    are filled afterwards by scripts/d1-build.ts. Parameterized executemany only."""
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists():
        path.unlink()
    conn = sqlite3.connect(path)
    try:
        conn.execute("PRAGMA foreign_keys = ON")
        conn.executescript((ROOT / "d1/schema.sql").read_text(encoding="utf-8"))
        conn.executescript((ROOT / "d1/lookups.sql").read_text(encoding="utf-8"))
        conn.execute("INSERT INTO SETTING (key, value) VALUES ('disable_alerts', '1')")
        hood_ids = {name: nid for nid, name in conn.execute("SELECT neighborhood_id, name FROM NEIGHBORHOOD")}
        missing_hoods = sorted(set(est["neighborhood"].dropna()) - set(hood_ids))
        if missing_hoods:
            raise SystemExit(f"Neighborhoods missing from d1/lookups.sql: {missing_hoods}")

        def put(sql: str, rows: list, label: str) -> None:
            t = time.time()
            for part in chunks(rows):
                conn.executemany(sql, part)
            conn.commit()
            log(f"  {label}: {len(rows):,} rows ({time.time() - t:.0f}s)")

        log("loading (SQLite):")
        chains = sorted(set(est["chain_name"].dropna()))
        put("INSERT INTO CHAIN (chain_name) VALUES (?)", [(c,) for c in chains], "CHAIN")
        chain_ids = {name: cid for cid, name in conn.execute("SELECT chain_id, chain_name FROM CHAIN")}

        put("INSERT INTO VIOLATION_TYPE (violation_code, description, severity, category, plain_description) "
            "VALUES (?, ?, ?, ?, ?)",
            [(code, r["description"], int(r["severity"]), r["category"], none_if_nan(r["plain"])) for code, r in vtypes.iterrows()],
            "VIOLATION_TYPE")

        est_rows = []
        for k, r in est.iterrows():
            lat, lng = none_if_nan(r["latitude"]), none_if_nan(r["longitude"])
            est_rows.append((
                k, r["business_name"], none_if_nan(r["dba_name"]), none_if_nan(r["legal_owner"]), none_if_nan(r["address"]),
                none_if_nan(r["zip"]), None if pd.isna(r["property_id"]) else int(r["property_id"]),
                None if lat is None else round(float(lat), 6), None if lng is None else round(float(lng), 6),
                r["license_category"], none_if_nan(r["category_description"]), r["license_status"],
                sql_ts(r["issued_at"]), sql_ts(r["expires_at"]),
                hood_ids.get(r["neighborhood"]) if r["neighborhood"] else None,
                chain_ids.get(r["chain_name"]) if isinstance(r["chain_name"], str) else None,
                none_if_nan(r["cuisine"]), none_if_nan(r["cuisine_group"])))
        put("INSERT INTO ESTABLISHMENT (license_no, business_name, dba_name, legal_owner, address, zip, property_id, "
            "latitude, longitude, license_category, category_description, license_status, issued_at, expires_at, "
            "neighborhood_id, chain_id, cuisine, cuisine_group) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            est_rows, "ESTABLISHMENT")

        put("INSERT INTO INSPECTION (license_no, result_code, inspected_at) VALUES (?, ?, ?)",
            [(r.licenseno, r.result, sql_ts(r.inspected_at)) for r in insp.itertuples(index=False)], "INSPECTION")
        ids = {(lic, at): iid for iid, lic, at in conn.execute("SELECT inspection_id, license_no, inspected_at FROM INSPECTION")}

        iv_rows = []
        for r in ivs.itertuples(index=False):
            iid = ids.get((r.licenseno, sql_ts(r.inspected_at)))
            if iid is None:
                rejected["violation row whose license has no establishment"] += 1
                continue
            iv_rows.append((iid, r.violation, none_if_nan(r.status), sql_ts(r.status_date), none_if_nan(r.comments)))
        put("INSERT INTO INSPECTION_VIOLATION (inspection_id, violation_code, status, status_date, comments) "
            "VALUES (?, ?, ?, ?, ?)", iv_rows, "INSPECTION_VIOLATION")

        conn.execute("DELETE FROM CHAIN WHERE chain_id NOT IN (SELECT DISTINCT chain_id FROM ESTABLISHMENT WHERE chain_id IS NOT NULL)")
        conn.execute("INSERT INTO DATA_LOAD (as_of_date, source_rows, rejected_rows) VALUES (?, ?, ?)",
                     (str(as_of)[:10], int(source_rows), sum(rejected.values())))
        conn.execute("DELETE FROM SETTING WHERE key = 'disable_alerts'")
        conn.commit()
        log("row counts:")
        for table in ["NEIGHBORHOOD", "CHAIN", "RESULT_TYPE", "VIOLATION_CATEGORY", "VIOLATION_TYPE", "ESTABLISHMENT",
                      "INSPECTION", "INSPECTION_VIOLATION", "DATA_LOAD"]:
            n = conn.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0]  # table names from the fixed list above
            log(f"  {table:<22}{n:>10,}")
    finally:
        conn.close()


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--inspections", type=Path, default=ROOT / "data/raw/food_inspections.csv")
    ap.add_argument("--licenses", type=Path, default=ROOT / "data/raw/active_licenses.csv")
    ap.add_argument("--db", help="database name (default: DB_NAME from .env)")
    ap.add_argument("--dry-run", action="store_true", help="clean and summarize only; write nothing")
    ap.add_argument("--sqlite", type=Path, help="write a fresh SQLite file for Cloudflare D1 instead of MySQL")
    args = ap.parse_args()

    env = {**dotenv_values(ROOT / ".env"), **{k: v for k, v in os.environ.items() if k.startswith("DB_")}}
    for f in (args.inspections, args.licenses):
        if not f.exists():
            sys.exit(f"Missing {f}. Download both CSVs from Analyze Boston into data/raw/ (see README).")

    est, vtypes, insp, ivs, as_of, source_rows = build(args.inspections, args.licenses)
    if args.dry_run:
        log("dry run: nothing written")
        log("neighborhoods: " + ", ".join(f"{k} {v}" for k, v in est["neighborhood"].fillna("(none)").value_counts().items()))
        log("violation categories: " + ", ".join(f"{k} {v}" for k, v in vtypes["category"].value_counts().items()))
        log("cuisine groups (active): " + ", ".join(
            f"{k} {v}" for k, v in est[est.license_status == "Active"]["cuisine_group"].fillna("(none)").value_counts().items()))
    elif args.sqlite:
        load_sqlite(args.sqlite, est, vtypes, insp, ivs, as_of, source_rows)
    else:
        if pymysql is None:
            sys.exit("PyMySQL isn't installed; use --sqlite PATH for the D1 build.")
        missing = [k for k in ("DB_MIGRATOR_USER", "DB_MIGRATOR_PASSWORD", "DB_NAME") if not env.get(k)]
        if missing:
            sys.exit(f"Set {', '.join(missing)} in .env first.")
        load(env, args.db or env["DB_NAME"], est, vtypes, insp, ivs, as_of, source_rows)

    log("rejected rows:" if rejected else "rejected rows: none")
    for reason, n in rejected.most_common():
        log(f"  {n:>8,}  {reason}")


if __name__ == "__main__":
    main()
