# SafePlate architecture

This document goes one level deeper than the [README](../README.md). It covers the system's parts, how a request
moves through the Worker, the data model, how City data gets in, sign-in and alerts, the cost guard, deployment, and
how the current Cloudflare design grew out of the MySQL course version.

Contents:

1. [System context and containers](#1-system-context-and-containers)
2. [Inside the Worker](#2-inside-the-worker)
3. [Request lifecycle](#3-request-lifecycle)
4. [API surface](#4-api-surface)
5. [Data model](#5-data-model)
6. [Data pipeline and refresh](#6-data-pipeline-and-refresh)
7. [Sessions and CSRF](#7-sessions-and-csrf)
8. [Alerts](#8-alerts)
9. [Spend guard](#9-spend-guard)
10. [Deployment](#10-deployment)
11. [Origin: the course version and the move to Cloudflare](#11-origin-the-course-version-and-the-move-to-cloudflare)
12. [Repository layout](#12-repository-layout)

## 1. System context and containers

```mermaid
flowchart TB
    diner["Diner<br/>browser on phone or desktop"]
    admin["Admin<br/>allowlisted Google account"]
    subgraph cf ["Cloudflare"]
        assets["Static assets<br/>React build, SPA fallback"]
        worker["Worker<br/>Hono API"]
        limits["Rate-limit bindings"]
        cron["Cron trigger<br/>spend guard"]
        d1db[("D1 database")]
        worker --> limits
        worker --> d1db
        cron --> d1db
    end
    gauth["Google OpenID Connect"]
    gmaps["Google Maps JavaScript API"]
    osm["OpenStreetMap tiles"]
    cfapi["Cloudflare analytics<br/>and Workers APIs"]
    diner --> assets
    diner --> worker
    admin --> worker
    worker --> gauth
    diner -.-> gmaps
    diner -.-> osm
    cron --> cfapi
```

Everything server-side is one Worker. Cloudflare serves the React build as static assets, with a single-page-app
fallback for client routes, and only paths under `/api` run Worker code. The same Worker has a scheduled handler
that runs the spend guard. The browser talks to Google twice: during sign-in, when it is redirected to Google's
consent screen, and on Nearby, when it loads the Google map. If Google's map is unavailable, it loads OpenStreetMap
tiles through Leaflet instead.

## 2. Inside the Worker

```mermaid
flowchart LR
    entry["Worker entry"] -->|"fetch"| mw["Hono middleware<br/>headers, kill flag, limits,<br/>Origin, session, CSRF"]
    entry -->|"scheduled"| guard["Spend guard"]
    mw --> reg["Route registrar<br/>from the shared contract"]
    reg --> rPlaces["Places<br/>nearby, search, detail, reviews"]
    reg --> rData["Data<br/>meta, lookups, insights"]
    reg --> rAuth["Auth<br/>Google OIDC, CSRF, logout"]
    reg --> rMe["Me<br/>follows, alerts, delete account"]
    reg --> rAdmin["Admin<br/>record inspection, remove review"]
    rPlaces --> catalog["Search catalog<br/>in memory"]
    rPlaces --> cards["Card reader"]
    rMe --> cards
    rData --> snaps["Snapshot reader"]
    rAdmin --> derive["Derive per-place values"]
    rAuth --> sess["Sessions and CSRF"]
    catalog --> sqlLayer["SQL layer<br/>bound parameters only"]
    cards --> sqlLayer
    snaps --> sqlLayer
    derive --> sqlLayer
    sess --> sqlLayer
    rMe --> sqlLayer
    sqlLayer --> d1db[("D1")]
    guard --> d1db
    guard --> cfapi["Cloudflare APIs<br/>usage and routes"]
```

A few pieces do most of the work.

The route registrar reads the shared route table, which holds each route's method, path, access level and zod
schemas for params, query, body and response. It parses the input, runs the handler, and checks the output against
the response schema before sending it. A response that drifts from the contract fails type checking at build time,
and one that slips through at runtime becomes a 500 instead of reaching the client.

The search catalog holds the search fields of every active place (about 4,100) in memory. Each Worker instance
loads it from D1 and keeps it for a short while. Search, suggestions and Nearby run against it and then read only
the cards for the page being shown. The matching rules were ported step by step from the course version's stored
procedures: text is normalized and filler words are dropped, every word must start a word in the place's name,
cuisine, neighborhood or street, and sound-alike matching and a similar-names fallback apply only when nothing
matches.

The snapshot reader serves data-wide answers (city and neighborhood insights, recovery tables, risk distributions,
lookups) from JSON built once per data load. A small time-limited cache inside each Worker instance holds snapshots,
lookups and the catalog. Nothing user-specific or location-specific ever goes into it.

The derive module computes each place's stored values. The build script runs it for every place, and the admin tool
runs it again for the one place it changes. The build script and the Worker share it through one small SQL
interface with two implementations: D1 in the Worker and Node's built-in SQLite in the build.

## 3. Request lifecycle

```mermaid
flowchart TD
    req["Incoming request"] --> isApi{"Path under /api/ ?"}
    isApi -->|"no"| staticAsset["Static asset or SPA index<br/>no Worker code runs"]
    isApi -->|"yes"| hdr["Security headers added<br/>to every response"]
    hdr --> killChk{"Kill flag set?"}
    killChk -->|"yes"| r503["503 paused"]
    killChk -->|"no"| ipChk{"Per-IP limit OK?"}
    ipChk -->|"no"| r429["429 with Retry-After"]
    ipChk -->|"yes"| isWrite{"POST or DELETE?"}
    isWrite -->|"no"| routeDef["Route from the shared table"]
    isWrite -->|"yes"| originChk{"Origin is the app?"}
    originChk -->|"no"| r403["403"]
    originChk -->|"yes"| csrfChk{"CSRF token valid<br/>for this session?"}
    csrfChk -->|"no"| r403
    csrfChk -->|"yes"| writeChk{"Per-user write limit OK?"}
    writeChk -->|"no"| r429
    writeChk -->|"yes"| routeDef
    routeDef --> authChk{"Access level met?"}
    authChk -->|"no"| r401["401 or 403"]
    authChk -->|"yes"| inChk{"Input passes zod?"}
    inChk -->|"no"| r400["400 with a short message"]
    inChk -->|"yes"| handler["Handler reads catalog,<br/>snapshots or D1"]
    handler --> outChk{"Response matches<br/>its schema?"}
    outChk -->|"no"| r500["500, logged without data"]
    outChk -->|"yes"| ok200["200 JSON"]
```

Request bodies must be JSON and stay under a size limit. Errors always use the same small envelope of a code and a
readable message, and they never include SQL or stack traces. Public GET responses that are the same for everyone
are marked cacheable by the browser for a short time. Anything that depends on the session is sent with `no-store`. The API's own Content Security Policy allows nothing to load, and it also sends `nosniff`, a
no-referrer policy, anti-framing headers and same-origin resource and opener policies.

## 4. API surface

All routes live under `/api/v1` and are defined once in the shared contract.

| Area | Routes | Access |
|---|---|---|
| Service | health check, data freshness (last load and as-of date) | public |
| Places | nearby, search, suggestions, place detail, inspection history, reviews for a place | public |
| Reviews | post or replace your review of a place | signed in |
| Chains and lookups | chain list, chain comparison, neighborhoods, violation categories, most-cited violation types | public |
| Insights | recovery after a fail, reviews compared with inspections, neighborhood and city insights | public |
| Auth | Google sign-in start and callback, current user, CSRF token, sign out | mixed |
| Me | list, add and remove follows; list alerts and mark one read; delete account | signed in |
| Admin | record an inspection, remove a review | admin |

## 5. Data model

The schema is plain SQL in SQLite `STRICT` tables, with foreign keys, check constraints, an index for each query
pattern it serves, and one trigger. The diagram shows the entities, their keys and a few important columns.

```mermaid
erDiagram
    NEIGHBORHOOD |o--o{ ESTABLISHMENT : "locates"
    CHAIN |o--o{ ESTABLISHMENT : "groups"
    ESTABLISHMENT ||--o{ INSPECTION : "receives"
    RESULT_TYPE ||--o{ INSPECTION : "classifies"
    INSPECTION ||--o{ INSPECTION_VIOLATION : "cites"
    VIOLATION_TYPE ||--o{ INSPECTION_VIOLATION : "describes"
    VIOLATION_CATEGORY ||--o{ VIOLATION_TYPE : "groups"
    APP_USER ||--o{ USER_SESSION : "holds"
    APP_USER ||--o{ FOLLOW : "makes"
    ESTABLISHMENT ||--o{ FOLLOW : "followed in"
    APP_USER ||--o{ REVIEW : "writes"
    ESTABLISHMENT ||--o{ REVIEW : "reviewed in"
    APP_USER ||--o{ ALERT : "receives"
    INSPECTION ||--o{ ALERT : "triggers"

    NEIGHBORHOOD {
        int neighborhood_id PK
        string name
    }
    CHAIN {
        int chain_id PK
        string chain_name
    }
    ESTABLISHMENT {
        string license_no PK
        string business_name
        int neighborhood_id FK
        int chain_id FK
        float latitude
        float longitude
        string license_status
        string latest_category
        int risk_score
    }
    RESULT_TYPE {
        string result_code PK
        string category
    }
    INSPECTION {
        int inspection_id PK
        string license_no FK
        string result_code FK
        string inspected_at
    }
    INSPECTION_VIOLATION {
        int inspection_violation_id PK
        int inspection_id FK
        string violation_code FK
        string status
    }
    VIOLATION_TYPE {
        string violation_code PK
        int severity
        string category FK
    }
    VIOLATION_CATEGORY {
        string category_slug PK
        string label
    }
    APP_USER {
        int user_id PK
        string google_sub UK
        string role
    }
    USER_SESSION {
        string token_hash PK
        int user_id FK
        string expires_at
    }
    FOLLOW {
        int user_id FK
        string license_no FK
    }
    REVIEW {
        int review_id PK
        int user_id FK
        string license_no FK
        int rating
    }
    ALERT {
        int alert_id PK
        int user_id FK
        int inspection_id FK
        int is_read
    }
    DATA_LOAD {
        int load_id PK
        string as_of_date
    }
    SETTING {
        string key PK
        string value
    }
    SNAPSHOT {
        string key PK
        string json
    }
```

The tables fall into three groups.

City data: neighborhoods, chains, result types, violation categories and types, places (one per food license),
inspections and the violations cited at each one. The City publishes one row per violation with no inspection ID,
so the ETL rebuilds inspections by grouping rows on license and result time, and each inspection gets a surrogate
key. The City's result codes map to pass, fail, closed or other. Boston's data has no conditional pass, and visits
in the "other" group show on the timeline but never count as the latest result.

People: accounts, sessions, follows, reviews and alerts. An account is keyed by Google's stable account ID, and
there is no password column. Follows use the pair of user and place as their key, and a user can have one review per
place. An alert is unique per user and inspection. Deleting an account cascades to everything it owns.

Bookkeeping: `DATA_LOAD` records each load and the date the City data runs to, and every time window in the app
("last 12 months", "last 24 months") counts back from that date rather than from the clock. `SETTING` holds switches
that SQL can read, such as the flag that keeps the alert trigger quiet during history loads and the spend guard's
kill flag. `SNAPSHOT` holds the precomputed JSON answers.

Several columns on `ESTABLISHMENT` and `INSPECTION` are derived once per data load: the latest decisive result and
its violation counts, the number of decisive inspections, the newest five results as JSON, the risk score, the
violation categories cited in the last 12 months, and normalized search keys. The course version computed the same
values in views on every read. Their formulas are unchanged.

The risk score is SafePlate's own 0 to 100 estimate, where lower is better. It looks at inspections in the 24 months
before the as-of date. Each cited violation adds points weighted by severity (minor, major, critical) and by how
recent the visit was, each failed or closed inspection adds more, and two or more failures add a repeat-failure
bump. A saturating curve keeps the total between 0 and 100. A place with no visits in the window gets no score
("not enough recent data"). The curve's constant was calibrated on the real data so that roughly the worst tenth of
active places land in the High band.

## 6. Data pipeline and refresh

```mermaid
flowchart LR
    dl["Browser download<br/>two City CSVs"] --> etl["ETL in Python<br/>clean, group inspections,<br/>neighborhoods, cuisines, chains"]
    etl --> buildDb[("Local SQLite build<br/>same schema as D1")]
    buildDb --> der["Derive per-place values"]
    der --> snp["Build JSON snapshots"]
    snp --> firstLoad{"First load?"}
    firstLoad -->|"yes"| imp["Export and import<br/>into an empty D1"]
    firstLoad -->|"no"| plan["Plan a refresh<br/>diff on natural keys"]
    plan --> guards{"Guards pass?"}
    guards -->|"no"| halt["Stop and write nothing"]
    guards -->|"yes"| apply["Apply only changed rows<br/>alerts fire for new fails"]
    imp --> d1db[("D1")]
    apply --> d1db
```

The ETL turns the City's inspections file (roughly 900,000 violation rows) into about 11,300 places, 220,000
inspections and 834,000 violation records. Along the way it:

- assigns each place one of 22 Boston neighborhoods by ZIP code first, because the City's "city" field is a mailing
  city and is often wrong for the neighborhood;
- labels a cuisine from keywords in the business name, since the City data has no cuisine field;
- groups chains, defined as three or more active locations under the same normalized name, with a small overrides
  file for merges and exclusions;
- joins the licenses file on property ID and normalized name to confirm which places are active and to fill in
  coordinates;
- keeps owner names only for business entities and never loads personal names.

Then the build step derives the stored values, builds the snapshots and either writes an import file for an empty
database or hands the result to the refresh.

The refresh brings a live database up to date without touching anything users made. It reads a small slice of the
live data (places, chains, violation types, snapshots, and the inspections of a recent window with a fingerprint of
their violations), compares it with the fresh build on natural keys, and writes only what changed. Live row IDs stay
the same, so links keep working. City rows are never deleted: a place missing from the new files is marked
Inactive, and an inspection missing from them stays. New inspections go in through the alert trigger, so followers
get their alerts. Before writing anything, the refresh checks that the new files are not older than the live data,
not cut short, and not changing far more than a normal month would; if any check fails it stops. A dry-run mode
prints the plan without writing, and every statement is safe to run twice.

The download itself stays manual. Analyze Boston's robots.txt disallows its API paths, and its dataset pages answer
scripts with a bot challenge. SafePlate does not try to get around either.

## 7. Sessions and CSRF

The Google sign-in sequence is in the [README](../README.md#signing-in-with-google). This is what happens after it,
on a state-changing request and on sign-out.

```mermaid
sequenceDiagram
    autonumber
    actor U as User
    participant B as Browser
    participant W as Worker
    participant DB as D1
    U->>B: taps Follow on a place
    B->>W: GET auth/csrf
    W->>DB: look up the session by token hash
    W-->>B: CSRF token bound to this session
    B->>W: POST me/follows with X-CSRF-Token
    Note over W: Origin check, session lookup,<br/>CSRF check, per-user write limit
    W->>DB: confirm the place exists
    W->>DB: insert FOLLOW for the session user
    W-->>B: 200 with the follow
    U->>B: signs out
    B->>W: POST auth/logout with X-CSRF-Token
    W->>DB: delete the session row
    W-->>B: session cookie cleared
```

The session cookie holds a random 32-byte token. It is HttpOnly and SameSite=Lax, has no Domain attribute, and over
HTTPS it gets the `__Host-` prefix and the Secure flag. The database stores only the token's SHA-256. A session
expires after an idle period and after an absolute lifetime, and both are checked in SQL on every lookup. Every
sign-in deletes the previous session and creates a new one.

The CSRF token is an HMAC over the session's hash, or over a fixed anonymous value before sign-in, so it changes
whenever the session does, and the client fetches a fresh one when that happens. SameSite=Lax already keeps the
cookie off cross-site POSTs. The Origin check and the CSRF token are two more layers on top.

Inside the API, every row that belongs to a user is matched on both its ID and the session's user ID, so one user
can never read, mark or delete another user's follows or alerts.

## 8. Alerts

```mermaid
sequenceDiagram
    autonumber
    participant Src as Refresh or admin tool
    participant DB as D1
    participant T as Alert trigger
    actor F as Follower
    participant W as Worker
    Src->>DB: insert a new INSPECTION row
    DB->>T: AFTER INSERT, same transaction
    alt result is fail or closed and alerts are on
        T->>DB: one ALERT per follower of that place
    else pass or other result, or a history load
        Note over T: no rows
    end
    Src->>DB: update the stored values for that place
    F->>W: GET me/alerts
    W->>DB: alerts for the session user only
    W-->>F: alerts with the visit before each, unread count
```

Alerts come only from the trigger. Any path that inserts a failing inspection notifies followers, and no
application code can create an alert by itself. The unique key on user and inspection makes the trigger's insert
idempotent. SQLite has no session variables, so the bulk-load switch is a row in `SETTING` that the trigger reads.
Alerts are in-app, shown in an inbox and as a count on the bell.

## 9. Spend guard

```mermaid
stateDiagram-v2
    [*] --> Serving
    Serving --> Checking: scheduled run
    Checking --> Serving: estimate under budget
    Checking --> Serving: usage read failed, logged only
    Checking --> Tripped: estimate at or over budget
    Tripped --> Offline: kill flag set, public route off
    Offline --> Serving: I fix the cause, clear the flag, redeploy
```

Cloudflare's Paid plan has no hard spending cap; its budget alerts only send email. The guard fills that gap. On a
schedule, it reads the current billing cycle's account usage from Cloudflare's GraphQL Analytics API: Worker
requests and CPU time, and D1 rows read and written. It prices whatever is above the plan's included amounts. If the
estimate reaches the budget I set, it writes the kill flag, so every API request answers 503, and it switches off the
Worker's public route through the Cloudflare API, which takes the whole site offline. A failed usage read is logged
and never takes the site down. Cloudflare's own budget email stays on as a second signal. Getting back online is a
manual step on purpose: I look at what happened, fix the cause, clear the flag and redeploy.

The guard is the last of several layers. Before it come the rate limits, the per-request CPU cap, sampled logs, and
read paths built to touch as few rows as possible. On the Google side, the Maps browser key is restricted by
referrer and API, and it has a daily quota cap.

## 10. Deployment

```mermaid
flowchart LR
    subgraph local ["My machine"]
        raw["City CSVs<br/>downloaded by hand"]
        bld["ETL and build"]
        rfr["Refresh command"]
        wr["Wrangler deploy"]
        raw --> bld
        bld --> rfr
    end
    subgraph gh ["GitHub"]
        repo["Development repo<br/>private"]
        act["Actions<br/>monthly reminder issue"]
    end
    subgraph cfd ["Cloudflare"]
        wk["Worker<br/>API and static assets"]
        db[("D1")]
        cr["Cron trigger"]
        wk --> db
        cr --> wk
    end
    subgraph gc ["Google Cloud"]
        oauth["OAuth client"]
        mapsKey["Maps browser key<br/>restricted, with quota"]
    end
    bld -->|"first import"| db
    rfr -->|"changed rows only"| db
    wr -->|"build and deploy"| wk
    act -.->|"reminds me"| raw
    wk --> oauth
```

A deploy builds the frontend and then deploys the Worker with the build attached as static assets. Credentials are
set on the Worker through Wrangler and never committed to the repository. The configuration is validated with zod on
first use, and a validation error names the setting that is wrong but never its value. Data loads and refreshes run from my machine
with my Wrangler login, so they need no extra credentials in CI. The only workflow in GitHub Actions opens the
monthly reminder issue, using the built-in token with permission to write issues.

## 11. Origin: the course version and the move to Cloudflare

SafePlate started as a two-person team project for CS 3200 (Database Design) at Northeastern. The course graded the
SQL, so all database logic had to be plain SQL: tables, constraints, indexes, views, stored procedures and triggers,
with no ORM and no query builder. The graded version is frozen at the `course-final` git tag in the private repo.
In December 2026 I took it further and moved it to Cloudflare to put it in front of real users.

```mermaid
flowchart LR
    subgraph course ["Course version, tag course-final"]
        direction TB
        cBrowser["Browser"] --> cApi["Fastify API<br/>Node + TypeScript"]
        cApi -->|"app user, least privilege"| cDb[("MySQL 8<br/>views, procedures, triggers")]
        cEtl["ETL<br/>Python + PyMySQL"] -->|"migrator user"| cDb
        cBrowser -.-> cOsm["OpenStreetMap tiles"]
    end
    subgraph current ["Current, on Cloudflare"]
        direction TB
        nBrowser["Browser"] --> nWorker["Worker<br/>Hono + TypeScript"]
        nWorker --> nDb[("D1<br/>stored derived values")]
        nBuild["ETL and build<br/>Python, TypeScript"] --> nDb
        nWorker --> nGoogle["Google sign-in"]
        nBrowser -.-> nMaps["Google Maps<br/>OSM fallback"]
    end
    course -->|"ported Dec 2026"| current
```

| Aspect | Course version | Current |
|---|---|---|
| Hosting | One process on a local machine | One Cloudflare Worker |
| API | Fastify on Node, routes from the shared contract | Hono on Workers, routes from the same contract |
| Database | MySQL 8, with separate least-privilege accounts for the app and for schema changes | Cloudflare D1 (SQLite) |
| Derived values | Views, SQL functions and stored procedures, computed on every read | Computed once per data load and stored per place or as JSON snapshots |
| Search and Nearby | Stored procedures using FULLTEXT, SOUNDEX and spherical distance | An in-memory catalog that applies the same rules |
| Alerts | MySQL AFTER INSERT trigger, silenced during loads by a session variable | SQLite AFTER INSERT trigger, silenced by a settings row |
| Sign-in | Email and password with bcrypt | Google OpenID Connect only |
| Map | Leaflet with OpenStreetMap | Google Maps, with Leaflet and OpenStreetMap as fallback |
| Cost controls | None needed for a local app | Rate limits, CPU cap, cheap reads, spend guard, Maps key limits |

At the tag I count 14 tables, 10 views, 2 SQL functions, 16 stored procedures and 3 triggers. There are also 13
showcase queries written up for the course: joins, aggregation, subqueries, window functions and a spatial query.
Some of the most useful work went into query tuning against the real data with `EXPLAIN ANALYZE`. The recovery view
(how long a place takes to pass again after a fail) first used window functions over every inspection and took about
20 seconds. Rewriting it as two `LATERAL` top-1 lookups on the license-and-time index brought it to about one second.
Moving the risk formula out of a per-row function into one set-based view cut the risk-filtered search from 5.3 to
2.5 seconds.

The move to D1 changed where computation happens. D1 bills by rows read, and recomputing a latest result or a risk
score on every request means reading a place's whole inspection history. Storing those values per data load means a
list of 20 cards reads about 20 rows. The SQL logic moved into TypeScript build code with the same formulas, and I
checked parity against the MySQL version before switching (see [Testing and quality](../README.md#testing-and-quality)). The schema, the
constraints and the alert trigger stayed in SQL.

## 12. Repository layout

The code in this repository is an npm workspace with three packages plus supporting folders:

- `shared/` holds the API contract: the route table and the zod schemas for every request and response. The Worker
  and the frontend both import it.
- `worker/` is the Cloudflare Worker: the Hono app and middleware, routes grouped by area, sessions and Google
  sign-in, the spend guard, and the data code (derive, catalog, snapshots, text normalization). It also holds the
  build and refresh scripts, the Vitest suite and the Wrangler configuration.
- `frontend/` is the React app: one folder per screen, a UI kit, the app shell with navigation and motion, a data
  layer with an HTTP client and a sample-data adapter that follows the same contract, licensed photos, and the
  Playwright suite.
- `d1/` holds the schema and lookup rows as plain SQL.
- `etl/` holds the Python loader and the mapping files it reads: ZIP to neighborhood, cuisine keywords, violation
  categories, plain-English violation wording, and chain overrides.
- `scripts/` holds the dev launcher, the license report generator and documentation image rendering.
- `docs/` holds the deploy guide, security controls, accessibility notes, the design system, the query notes and
  the decision records.

The monthly data-refresh reminder is a GitHub workflow in my development repository. It is not copied here, so this
repository does not open those issues.

Because the sample-data adapter follows the same contract as the API, the frontend can run entirely on built-in
data. The browser tests and early design work used that mode.
