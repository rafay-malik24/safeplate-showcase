-- =====================================================================================================
-- SafePlate Boston · d1/schema.sql · every table, key, index and trigger for Cloudflare D1 (SQLite).
--
-- Ported from the MySQL schema (git tag course-final, db/schema/01-06). The big change: values the MySQL
-- version derived on every read through views (each place's latest result, recent results, risk score,
-- violation counts per inspection, search keys) are computed once per data load (scripts/d1-build.ts →
-- worker/src/data/derive.ts) and stored, so a list of 20 cards reads 20 rows instead of scanning inspection
-- history. D1 bills per row read, so this is also the main cost control. Data-wide insights are stored as
-- finished JSON in SNAPSHOT.
--
-- Times are TEXT 'YYYY-MM-DD HH:MM:SS': inspection times in Boston local time (as the City publishes them),
-- app timestamps in UTC. D1 enforces foreign keys.
-- =====================================================================================================

DROP TABLE IF EXISTS SNAPSHOT;
DROP TABLE IF EXISTS SETTING;
DROP TABLE IF EXISTS DATA_LOAD;
DROP TABLE IF EXISTS USER_SESSION;
DROP TABLE IF EXISTS ALERT;
DROP TABLE IF EXISTS REVIEW;
DROP TABLE IF EXISTS FOLLOW;
DROP TABLE IF EXISTS APP_USER;
DROP TABLE IF EXISTS INSPECTION_VIOLATION;
DROP TABLE IF EXISTS INSPECTION;
DROP TABLE IF EXISTS ESTABLISHMENT;
DROP TABLE IF EXISTS VIOLATION_TYPE;
DROP TABLE IF EXISTS VIOLATION_CATEGORY;
DROP TABLE IF EXISTS RESULT_TYPE;
DROP TABLE IF EXISTS CHAIN;
DROP TABLE IF EXISTS NEIGHBORHOOD;

-- ------------------------------------------------------------------ City data: lookups

CREATE TABLE NEIGHBORHOOD (
  neighborhood_id INTEGER PRIMARY KEY,
  name            TEXT NOT NULL UNIQUE
) STRICT;

-- Restaurant chains: 3+ active locations with the same normalized name (grouped by the ETL).
CREATE TABLE CHAIN (
  chain_id   INTEGER PRIMARY KEY,
  chain_name TEXT NOT NULL UNIQUE
) STRICT;

-- The City's result codes grouped into SafePlate's categories (d1/lookups.sql).
CREATE TABLE RESULT_TYPE (
  result_code TEXT PRIMARY KEY,
  description TEXT NOT NULL,
  category    TEXT NOT NULL CHECK (category IN ('pass', 'conditional', 'fail', 'closed', 'other'))
) STRICT;

CREATE TABLE VIOLATION_CATEGORY (
  category_slug TEXT PRIMARY KEY CHECK (category_slug GLOB '[a-z]*' AND category_slug NOT GLOB '*[^a-z-]*'),
  label         TEXT NOT NULL
) STRICT;

-- severity: `*` = 1 (minor), `**` = 2, `***` = 3 (critical).
CREATE TABLE VIOLATION_TYPE (
  violation_code    TEXT PRIMARY KEY,
  description       TEXT NOT NULL,
  severity          INTEGER NOT NULL CHECK (severity BETWEEN 1 AND 3),
  category          TEXT NOT NULL DEFAULT 'other' REFERENCES VIOLATION_CATEGORY (category_slug) ON UPDATE CASCADE,
  plain_description TEXT
) STRICT;

-- ------------------------------------------------------------------ City data: places and inspections

-- One row per food license. legal_owner keeps business entities only; personal names are never stored.
-- The columns after cuisine_group are derived per data load (worker/src/data/derive.ts), never by hand.
CREATE TABLE ESTABLISHMENT (
  license_no             TEXT PRIMARY KEY,
  business_name          TEXT NOT NULL,
  dba_name               TEXT,
  legal_owner            TEXT,
  address                TEXT,
  zip                    TEXT,
  property_id            INTEGER,
  latitude               REAL CHECK (latitude IS NULL OR latitude BETWEEN 42.0 AND 42.6),
  longitude              REAL CHECK (longitude IS NULL OR longitude BETWEEN -71.4 AND -70.8),
  license_category       TEXT NOT NULL,
  category_description   TEXT,
  license_status         TEXT NOT NULL CHECK (license_status IN ('Active', 'Inactive', 'Deleted')),
  issued_at              TEXT,
  expires_at             TEXT,
  neighborhood_id        INTEGER REFERENCES NEIGHBORHOOD (neighborhood_id) ON UPDATE CASCADE,
  chain_id               INTEGER REFERENCES CHAIN (chain_id) ON DELETE SET NULL ON UPDATE CASCADE,
  cuisine                TEXT,
  cuisine_group          TEXT,
  -- derived: the latest decisive (pass / fail / closed) inspection
  latest_inspection_id   INTEGER,
  latest_at              TEXT,
  latest_code            TEXT,
  latest_label           TEXT,
  latest_category        TEXT,
  latest_violation_count INTEGER,
  latest_critical_count  INTEGER,
  -- derived: decisive inspections, the newest 5 as JSON, the risk estimate (NULL = no visits in 24 months)
  inspection_count       INTEGER NOT NULL DEFAULT 0,
  recent_json            TEXT NOT NULL DEFAULT '[]',
  risk_score             INTEGER CHECK (risk_score IS NULL OR risk_score BETWEEN 0 AND 100),
  -- derived: violation categories cited in the 12 months before the as-of date (",temperature,pests,")
  cited_cats             TEXT NOT NULL DEFAULT ',',
  -- derived: search normal form of the names, and of everything about the place (names, cuisine, area, street)
  name_key               TEXT NOT NULL DEFAULT '',
  all_key                TEXT NOT NULL DEFAULT '',
  CHECK ((latitude IS NULL) = (longitude IS NULL))
) STRICT;

-- One row per (license, result time); inspection_id is a surrogate key. violation_count / critical_count are
-- the cited violations (status 'Fail' or none), derived per data load.
CREATE TABLE INSPECTION (
  inspection_id   INTEGER PRIMARY KEY,
  license_no      TEXT NOT NULL REFERENCES ESTABLISHMENT (license_no) ON DELETE CASCADE ON UPDATE CASCADE,
  result_code     TEXT NOT NULL REFERENCES RESULT_TYPE (result_code) ON UPDATE CASCADE,
  inspected_at    TEXT NOT NULL,
  violation_count INTEGER NOT NULL DEFAULT 0,
  critical_count  INTEGER NOT NULL DEFAULT 0,
  UNIQUE (license_no, inspected_at)
) STRICT;

-- status: 'Fail' = cited at this visit; 'Pass' = a previously cited violation found corrected.
CREATE TABLE INSPECTION_VIOLATION (
  inspection_violation_id INTEGER PRIMARY KEY,
  inspection_id           INTEGER NOT NULL REFERENCES INSPECTION (inspection_id) ON DELETE CASCADE ON UPDATE CASCADE,
  violation_code          TEXT NOT NULL REFERENCES VIOLATION_TYPE (violation_code) ON UPDATE CASCADE,
  status                  TEXT CHECK (status IS NULL OR status IN ('Pass', 'Fail')),
  status_date             TEXT,
  comments                TEXT
) STRICT;

-- ------------------------------------------------------------------ App data

-- Accounts come from Google sign-in only: google_sub is Google's stable account id. No passwords are stored.
CREATE TABLE APP_USER (
  user_id       INTEGER PRIMARY KEY,
  google_sub    TEXT NOT NULL UNIQUE CHECK (length(google_sub) BETWEEN 1 AND 255),
  name          TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
  email         TEXT NOT NULL CHECK (email LIKE '_%@_%' AND length(email) <= 254),
  role          TEXT NOT NULL DEFAULT 'diner' CHECK (role IN ('diner', 'owner', 'admin')),
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%S', 'now')),
  last_login_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%S', 'now'))
) STRICT;

CREATE TABLE FOLLOW (
  user_id     INTEGER NOT NULL REFERENCES APP_USER (user_id) ON DELETE CASCADE,
  license_no  TEXT NOT NULL REFERENCES ESTABLISHMENT (license_no) ON DELETE CASCADE ON UPDATE CASCADE,
  followed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%S', 'now')),
  PRIMARY KEY (user_id, license_no)
) STRICT;

-- Created only by trg_inspection_after_insert when a followed place fails or is closed.
CREATE TABLE ALERT (
  alert_id      INTEGER PRIMARY KEY,
  user_id       INTEGER NOT NULL REFERENCES APP_USER (user_id) ON DELETE CASCADE,
  inspection_id INTEGER NOT NULL REFERENCES INSPECTION (inspection_id) ON DELETE CASCADE,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%S', 'now')),
  is_read       INTEGER NOT NULL DEFAULT 0 CHECK (is_read IN (0, 1)),
  UNIQUE (user_id, inspection_id)
) STRICT;

-- One review per user per place (posting again replaces it).
CREATE TABLE REVIEW (
  review_id  INTEGER PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES APP_USER (user_id) ON DELETE CASCADE,
  license_no TEXT NOT NULL REFERENCES ESTABLISHMENT (license_no) ON DELETE CASCADE ON UPDATE CASCADE,
  rating     INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  body       TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 2000),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%S', 'now')),
  UNIQUE (user_id, license_no)
) STRICT;

-- Server-side sessions: only the SHA-256 (hex) of the cookie token is stored, so a database leak can't be replayed.
CREATE TABLE USER_SESSION (
  token_hash   TEXT PRIMARY KEY CHECK (length(token_hash) = 64),
  user_id      INTEGER NOT NULL REFERENCES APP_USER (user_id) ON DELETE CASCADE,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%S', 'now')),
  last_seen_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%S', 'now')),
  expires_at   TEXT NOT NULL,
  CHECK (expires_at > created_at)
) STRICT;

-- One row per data load: when, and the date the City data runs to (every time window counts back from it).
CREATE TABLE DATA_LOAD (
  load_id       INTEGER PRIMARY KEY,
  loaded_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%S', 'now')),
  as_of_date    TEXT NOT NULL,
  source_rows   INTEGER NOT NULL,
  rejected_rows INTEGER NOT NULL DEFAULT 0
) STRICT;

-- Switches read by triggers (SQLite has no session variables): disable_alerts = '1' while loading history.
CREATE TABLE SETTING (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
) STRICT;

-- Data-wide answers built once per data load (insights, risk distributions, lookups), as the API's JSON.
CREATE TABLE SNAPSHOT (
  key      TEXT PRIMARY KEY,
  json     TEXT NOT NULL,
  built_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%S', 'now'))
) STRICT;

-- ------------------------------------------------------------------ indexes (each with the query it serves)

-- Nearby: bounding box on latitude, longitude checked from the index entry.
CREATE INDEX ix_establishment_lat_lng ON ESTABLISHMENT (latitude, longitude);
-- The search catalog and lists of active places.
CREATE INDEX ix_establishment_status_hood ON ESTABLISHMENT (license_status, neighborhood_id);
-- Chain comparison.
CREATE INDEX ix_establishment_chain_status ON ESTABLISHMENT (chain_id, license_status);
-- Data-wide time windows (snapshots, the alerts trigger's neighbours).
CREATE INDEX ix_inspection_time ON INSPECTION (inspected_at);
-- A place's violations through its inspections (history; uq (license_no, inspected_at) serves the inspections).
CREATE INDEX ix_iv_inspection ON INSPECTION_VIOLATION (inspection_id, violation_code, status);
-- Alerts inbox (newest first) and the unread badge.
CREATE INDEX ix_alert_user_read_time ON ALERT (user_id, is_read, created_at);
-- The trigger's fan-out: every follower of one license.
CREATE INDEX ix_follow_license ON FOLLOW (license_no);
-- Reviews for one place, newest first.
CREATE INDEX ix_review_license_time ON REVIEW (license_no, created_at);
-- Sign out everywhere and the expired-session sweep.
CREATE INDEX ix_session_user ON USER_SESSION (user_id);
CREATE INDEX ix_session_expires ON USER_SESSION (expires_at);

-- ------------------------------------------------------------------ triggers

-- Automatic alerts: a new fail or closure gives every follower of that place an ALERT row. Loading history
-- sets SETTING disable_alerts = '1' first, so years of old inspections never flood inboxes.
CREATE TRIGGER trg_inspection_after_insert
AFTER INSERT ON INSPECTION
FOR EACH ROW
WHEN COALESCE((SELECT value FROM SETTING WHERE key = 'disable_alerts'), '0') <> '1'
 AND (SELECT category FROM RESULT_TYPE WHERE result_code = NEW.result_code) IN ('fail', 'closed')
BEGIN
  INSERT OR IGNORE INTO ALERT (user_id, inspection_id)
  SELECT f.user_id, NEW.inspection_id FROM FOLLOW f WHERE f.license_no = NEW.license_no;
END;
