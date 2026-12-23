<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/safeplate-logo-dark.png">
    <img src="docs/images/safeplate-logo.png" alt="SafePlate" width="314">
  </picture>
</h1>

<p align="center"><b>Check a Boston restaurant's City health-inspection record before you eat there.</b></p>

<p align="center">
  <img alt="Cloudflare Workers and D1" src="https://img.shields.io/badge/Cloudflare-Workers%20%2B%20D1-F38020?style=flat-square&logo=cloudflare&logoColor=white">
  <img alt="React 19" src="https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white">
  <img alt="Data: City of Boston, PDDL" src="https://img.shields.io/badge/data-City%20of%20Boston%20%C2%B7%20PDDL-555?style=flat-square">
</p>

<p align="center">
  <a href="#screenshots"><b>Screenshots</b></a> ·
  <a href="#architecture"><b>Architecture</b></a> ·
  <a href="docs/architecture.md"><b>All diagrams</b></a> ·
  <a href="docs/decisions.md"><b>Decisions</b></a> ·
  <a href="#run-it-locally"><b>Run it locally</b></a> ·
  <a href="#project-map"><b>Code map</b></a>
</p>

<img src="docs/images/screens/home.webp" alt="SafePlate home screen: cuisine shortcuts, filter chips, the Help me choose banner and recently inspected places near Fenway" width="100%">

> This repository has SafePlate's source code as of December 13, 2026, copied from my development repository
> without its commit history, along with the docs and architecture diagrams.

## What it is

The City of Boston inspects every restaurant, café, food truck and market it licenses, and it publishes the results
as open data. Almost nobody looks them up before grabbing lunch. The published inspections file is one row per cited
violation with no inspection ID, so it is hard to read as a history of one place. SafePlate turns those records into
an app: you can see what is near you on a map, read a place's inspection history in plain English, compare it with
its neighborhood or the rest of its chain, and follow your regular spots so you get an alert when one fails.

It is for anyone choosing where to eat in Boston, on a phone or a desktop. The default area is Fenway, near
Northeastern, where the project started as a two-person team project for CS 3200 (Database Design). After the course
I rebuilt it on Cloudflare to put it in front of real users. The data comes from two City of Boston datasets on Analyze Boston, Food
Establishment Inspections and Active Food Establishment Licenses, which are published under the Open Data Commons
Public Domain Dedication and License (PDDL). SafePlate is independent of the City. Its 0 to 100 risk score is my own
estimate and the app labels it that way.

## What it does

### Shipped on main

- Nearby shows places within a quarter, half or one mile on a map, with a dashed ring for the radius and a list
  beside it that gives the same information in words, nearest first. You can filter by the latest result (Pass,
  Fail or Closed) and measure from your own location or from the center of any Boston neighborhood.
- Search works by name, street, neighborhood or cuisine, with filters for latest result, risk, neighborhood,
  cuisine, inspection date and violation type, for example places cited for pests in the last 12 months.
  Suggestions appear while you type, and close misspellings still find the place.
- Each restaurant page has the latest City result, the risk estimate, every inspection on a timeline with each
  violation in plain English, comparisons with the neighborhood and with Boston, kitchens nearby, and user reviews.
- On a chain location, a comparison lists every branch of the chain side by side, lowest risk estimate first.
- Home is a feed for the chosen area with cuisine shortcuts, the newest City results nearby, and Help me choose,
  four quick questions that re-rank nearby places as you answer them.
- Insights cover all of Boston or one neighborhood over the last 12 months: pass rates, results by month, the most
  common violations, neighborhoods side by side, how long places take to pass again after a fail, and whether
  well-reviewed places also pass their inspections.
- When a new Fail or Closed result is recorded for a place you follow, a database trigger creates an alert that
  shows up in Following and on the bell.
- Browsing, search and the map need no account. Signing in, with Google only, lets you follow places and post
  reviews, and deleting the account removes your follows, alerts, reviews and sessions.
- An admin can record an inspection, which shows the alert trigger working, and remove reviews.
- One command brings the live database up to date from newly downloaded City files while keeping every account,
  follow and review. A monthly GitHub issue reminds me to run it.

Every result shows its inspection date, and the app shows when the City data was last loaded. All screens have phone
and desktop layouts, light and dark themes, and keyboard and screen-reader support built to WCAG 2.2 AA.

### In progress and planned

The first production launch on Cloudflare is in progress: production credentials, the full data import and the
first deploy. After that, the plan is:

- a custom domain, which makes Cloudflare's edge cache and firewall rules available for the site;
- an installable PWA with an offline app shell that never caches API responses or map tiles;
- a settings API for alert preferences, and a download of your own data;
- a landing page, suggestions in the phone Home search field, and a performance pass against Lighthouse targets.

If the City ever grants automated access to its data portal, the refresh can run unattended in CI.

## Screenshots

From the app running on the real City data, with results as of Nov 2, 2026. Photos in the app are illustrative stock
photos, never a restaurant's own.

**Nearby.** Places within half a mile on a map, with the same places listed in words beside it, nearest first.

<img src="docs/images/screens/nearby.webp" alt="Nearby screen: a list of places within half a mile on the left, a map with pass and fail pins on the right" width="100%">

<table>
  <tr>
    <td width="50%"><img src="docs/images/screens/restaurant.webp" alt="Restaurant page: name, address, latest City result and a risk estimate of 27 out of 100, Low"></td>
    <td width="50%"><img src="docs/images/screens/restaurant-inspections.webp" alt="The Inspections section: a timeline of visits by date with the selected visit's result and violations"></td>
  </tr>
  <tr>
    <td>A restaurant page: the latest City result and SafePlate's own 0 to 100 risk estimate.</td>
    <td>Every visit on a timeline, with what the inspector found in plain English.</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/screens/search-pizza.webp" alt="Search results for pizza: 161 kitchens with their latest result and risk"></td>
    <td width="50%"><img src="docs/images/screens/chain-compare.webp" alt="Compare with other Starbucks locations: branches ranked by risk estimate, with this location marked"></td>
  </tr>
  <tr>
    <td>Search by name, street, neighborhood or cuisine, with filters.</td>
    <td>Compare one branch of a chain with its other Boston locations.</td>
  </tr>
</table>

**Insights.** Boston-wide results for the last 12 months, by neighborhood.

<img src="docs/images/screens/insights.webp" alt="Boston-wide insights: 12,393 inspections, 52% passed, a monthly chart and how inspections ended" width="100%">

**On a phone.**

<table>
  <tr>
    <td width="33%"><img src="docs/images/screens/phone-home.webp" alt="Home on a phone"></td>
    <td width="33%"><img src="docs/images/screens/phone-nearby.webp" alt="Nearby on a phone: the map above a sheet with the list"></td>
    <td width="33%"><img src="docs/images/screens/phone-restaurant.webp" alt="A restaurant page on a phone: latest result, risk and the Follow button"></td>
  </tr>
</table>

## Architecture

```mermaid
flowchart LR
    diner["Diner<br/>phone or desktop"] --> spa["React web app<br/>in the browser"]
    subgraph cf ["Cloudflare"]
        assets["Static assets<br/>React build"]
        worker["Worker<br/>Hono API at /api/v1"]
        d1db[("D1<br/>SQLite")]
        cron["Cron trigger<br/>spend guard"]
        worker --> d1db
        cron --> d1db
    end
    spa -->|"pages and scripts"| assets
    spa -->|"JSON requests"| worker
    worker -->|"code exchange"| gsign["Google sign-in<br/>OpenID Connect"]
    spa -.->|"map"| maps["Google Maps<br/>or OpenStreetMap"]
    city["City of Boston CSVs<br/>Analyze Boston"] -->|"ETL, build, refresh"| d1db
```

One Cloudflare Worker runs the whole server side. Pages and assets come straight from the static React build without
running any Worker code, and only requests under `/api` reach the Hono app. The API reads from a D1 (SQLite) database
in which each place's latest result, risk score and search keys are computed once per data load, and data-wide
answers such as the insights are stored as finished JSON snapshots, so a typical request reads a handful of rows.
Search, suggestions and Nearby run in memory over a short-lived catalog of active places. Google handles sign-in, and
the Nearby map uses Google Maps with Leaflet and OpenStreetMap as the fallback. A scheduled job in the same Worker
watches the account's usage and can take the site offline before a bill gets out of hand.

More detail, including the data model, the request lifecycle and the course-era design, is in
[docs/architecture.md](docs/architecture.md).

## Key flows

### Signing in with Google

```mermaid
sequenceDiagram
    autonumber
    actor U as User
    participant B as Browser
    participant W as Worker
    participant G as Google
    participant DB as D1
    U->>B: Continue with Google
    B->>W: GET auth/google/start
    Note over W: sign-in rate limit, then new<br/>state, nonce and PKCE verifier
    W-->>B: redirect to Google with a signed flow cookie
    B->>G: account chooser and consent
    G-->>B: redirect back with code and state
    B->>W: GET auth/google/callback
    Note over W: flow cookie signature and age,<br/>state must match
    W->>G: exchange the code with the PKCE verifier
    G-->>W: ID token
    Note over W: issuer, audience, expiry,<br/>nonce and verified email checked
    W->>DB: create or update APP_USER by Google account ID
    W->>DB: drop the old session, store the new token hash
    W-->>B: redirect back into the app with an HttpOnly session cookie
```

SafePlate never sees a password. The first sign-in creates the account, accounts are keyed by Google's stable account
ID rather than the email address, and the database stores only a hash of the session token.

### A Nearby search, with the map fallback

```mermaid
sequenceDiagram
    autonumber
    actor U as Diner
    participant App as Web app
    participant W as Worker
    participant DB as D1
    participant GM as Google Maps
    participant OSM as OpenStreetMap
    U->>App: opens Nearby and picks a radius
    App->>W: GET establishments/nearby with a point and radius
    Note over W: headers, kill flag, rate limit,<br/>zod checks the query
    alt catalog already in memory
        Note over W: reuse the cached catalog
    else first request in a while
        W->>DB: load the active-place catalog
    end
    Note over W: bounding box, then great-circle<br/>distance, nearest first
    W->>DB: read the matching cards in one query
    W-->>App: places with distances
    alt Maps key set and accepted
        App->>GM: load the map once per visit
        GM-->>App: Google map with pins and radius ring
    else no key, key refused or script blocked
        App->>OSM: Leaflet loads map tiles
        OSM-->>App: OpenStreetMap with the same pins and ring
    end
    App-->>U: map and an equivalent list, nearest first
```

The point is used for that one request. It is never stored, cached or logged, in the browser or on the server.

## Tech stack

| Layer | Choice | Why |
|---|---|---|
| Hosting | Cloudflare Workers, Paid plan | One deployable unit and no server to run; static files cost nothing. The Free plan's CPU and daily write limits could not hold the catalog build or the data import, which I measured. |
| API | Hono on TypeScript | Runs inside the Worker, with every route registered straight from the shared contract. |
| Database | Cloudflare D1 (SQLite, `STRICT` tables) | The course schema carried over almost table for table, with foreign keys, checks and the alert trigger still in SQL. |
| Data access | Plain SQL with bound parameters, no ORM | Kept from the course: every statement is visible and reviewable. |
| Contract | zod schemas in a shared npm workspace package | One definition validates requests and responses on the server and types the client. |
| Frontend | React 19, Vite, React Router, TanStack Query | Lazy-loaded screens, cached server state, real loading and error states. |
| Styling | Tailwind with CSS-variable design tokens | Light and dark themes switch at runtime. |
| Motion | GSAP for timelines, Motion for small UI interactions | Never both on one element, and both respect reduced-motion settings. |
| Maps | Google Maps JavaScript API, with Leaflet and OpenStreetMap as fallback | Google's map when the key works, a free map when it doesn't. |
| Sign-in | Google OpenID Connect, code flow with PKCE | No passwords stored anywhere. |
| ETL | Python with pandas | Cleans the City files and rebuilds inspections from violation rows. |
| Build and refresh | TypeScript scripts on Node's built-in SQLite, plus Wrangler | The same derive and snapshot code as the Worker, run once per data load. |
| Tests | Vitest on a local D1, Playwright with axe-core | API and security tests, and browser and accessibility tests at desktop and phone sizes. |
| Automation | GitHub Actions | A monthly issue reminds me to refresh the City data. |

## Key decisions

| Decision | Why | Tradeoff |
|---|---|---|
| One Cloudflare Worker serves the app and the API, on D1 | No server to run, near-zero cost at low traffic, and SQLite kept the course schema | Platform limits shape the design: rows read are billed and CPU per request is capped |
| Store derived values once per data load instead of computing them on every read | D1 bills by rows read. Stored per-place values turn thousands of rows into one | Every load or refresh has to re-derive, and the admin tool re-derives the one place it touches |
| Google sign-in only | No passwords to store, leak or reset | People without a Google account can browse but cannot follow or review |
| Server-side sessions with hashed tokens | Revocable on sign-out and account deletion; a leaked database can't be replayed | One indexed lookup per signed-in request |
| Alerts come from a database trigger | Any path that inserts a failing inspection alerts followers, whether a refresh or the admin tool | Loading history has to switch the trigger off first |
| My own spend guard | Cloudflare's Paid plan has no hard spending cap, only email alerts | When it trips, the whole site goes offline until I restore it |
| Google Maps with an OpenStreetMap fallback | A better base map when the key works, and a working page when it doesn't | Each new Google map is a billed load, so the app keeps one map per visit |
| Manual City download, scripted refresh | The portal's robots.txt and bot challenge rule out polling, and I don't work around them | Someone has to download two files each month |

The full reasoning, with options considered and consequences, is in [docs/decisions.md](docs/decisions.md).

## Security, privacy and cost controls

### Sign-in, sessions and requests

- Google OpenID Connect with PKCE. The state, nonce and verifier travel in a short-lived, signed, HttpOnly cookie,
  so nothing is stored server-side before sign-in. The ID token's issuer, audience, expiry, nonce and verified-email
  claims are checked before an account is created or updated.
- Sessions live on the server. The browser holds a random token in an HttpOnly, SameSite cookie with the `__Host-`
  prefix over HTTPS, and the database keeps only its SHA-256 hash. Every sign-in issues a new session, and sessions
  end after an idle limit and an absolute limit.
- Every state-changing request must come from the app's own origin and carry a CSRF token bound to the session.
  Rows that belong to a user are always read and written together with the session's user ID.
- The admin role comes only from a server-side allowlist and is re-applied at every sign-in.
- Every request and response is checked against its zod schema. SQL uses bound parameters only, and sort orders and
  filters are fixed enums. User text is rendered as plain text.
- Pages and the API send a strict Content Security Policy, HSTS and anti-framing headers. The app and API share one
  origin, so there is no CORS.

### Privacy

- Your location is used for one request and never stored or logged. Logs never contain cookies, tokens, request
  bodies or query strings.
- From the City's owner fields, only business entities are kept. Personal names are never loaded.
- Photos in the app are licensed stock images of dishes, never a restaurant's own photos or logos, so nothing shown
  next to a failed inspection reads as a brand's statement.

### Cost

- Per-IP rate limits on the API and on sign-in, and per-user limits on writes, using Cloudflare's rate-limiting
  binding.
- A per-request CPU cap set far below the platform default, and sampled logs.
- Cheap reads by design: stored per-place values, JSON snapshots and the in-memory catalog. Data-wide answers are
  cached inside each Worker instance, and public GET responses can be reused by the browser for a short time. Edge
  caching for public data is planned with the custom domain.
- A spend guard. A scheduled job reads the billing cycle's usage from Cloudflare's analytics API and prices anything
  above the plan's included amounts. At a budget I set, it raises a kill flag so the API answers 503, and it turns
  off the Worker's public route.
- The Google Maps browser key is restricted to the site's address and to the Maps JavaScript API, with a daily quota
  cap in Google Cloud. The map loads only on Nearby and is reused for the whole visit.

## Testing and quality

The Worker suite runs on Vitest against a throwaway local D1 through Wrangler. I counted 36 test blocks across its
three files. They cover the API and security (sessions, CSRF, one user trying to reach another user's data, a Google
callback with a wrong state, cookie, nonce, audience, issuer or expiry or an unverified email, hostile search text,
the rate limit and the kill flag), the spend guard's math and trip, and the data refresh. Some blocks loop over
several hostile inputs.

The browser suite runs on Playwright against the app's built-in sample data at desktop and phone sizes, with axe-core
accessibility checks and a gate of zero violations. I counted 112 test blocks in its 10 spec files, and several of
them expand per route or per theme. A separate check covers color contrast for every palette in light and dark.

An end-to-end script visits every screen against the real City data on a local stack, then signs in, follows a
place, posts a review and deletes the account, cleaning up after itself.

When I moved from MySQL to D1 I measured parity with the course version. Risk scores, latest results and counts had
zero differences, and 113 of 119 compared API responses were identical. The rest differ for documented reasons, such
as a fixed order for ties and better ranking for names with apostrophes.

TypeScript checks all three workspace packages, and a response that drifts from the shared contract fails type
checking. Dependencies are audited before each batch of work, and a script regenerates the third-party license list
from the lockfile.

## Status and roadmap

| Area | Status |
|---|---|
| Course version: MySQL with views, stored procedures and triggers, Fastify API, password sign-in | Done and graded; frozen at a git tag |
| Move to Cloudflare Workers and D1, Google sign-in, Google Maps with fallback, cost guards | Built and tested on main |
| City data refresh that keeps user data, with a monthly reminder | Built and tested on main |
| Production setup and first deploy | In progress |
| Custom domain, edge caching for public data, firewall rules | Planned |
| Installable PWA with an offline app shell | Planned |
| Alert preference settings and a personal data download | Planned |
| Landing page and performance pass | Planned |

## Run it locally

You need **Node.js 24+**, **Python 3.12+** and **Git**. No database server: D1 runs locally inside Wrangler.

1. **Install the code.**
   ```bash
   git clone https://github.com/rafay-malik24/safeplate-showcase safeplate
   cd safeplate
   npm install
   ```
2. **Download the data.**
   - From Analyze Boston, download the CSV of
     [Food Establishment Inspections](https://data.boston.gov/dataset/food-establishment-inspections) and save
     it as `data/raw/food_inspections.csv`.
   - Download the CSV of
     [Active Food Establishment Licenses](https://data.boston.gov/dataset/active-food-establishment-licenses) and
     save it as `data/raw/active_licenses.csv`.
   - These files are never committed.
3. **Build the data and load the local D1.** About a minute.
   ```bash
   python -m venv etl/.venv
   etl/.venv/Scripts/python -m pip install -r etl/requirements.txt    # macOS/Linux: etl/.venv/bin/python
   npm run d1:build          # ETL → data/build/safeplate.sqlite → derived values, snapshots → d1-data.sql
   npm run d1:local          # schema + lookups + data into the local D1 (.wrangler/)
   ```
4. **Local settings.** Copy `worker/.dev.vars.example` to `worker/.dev.vars` and fill in `SESSION_SECRET`. With
   `DEV_LOGIN=1` you can sign in at `http://localhost:5173/api/v1/auth/dev?email=you@example.com` without Google;
   the e-mail in `ADMIN_EMAILS` gets the Admin demo. Optional: `VITE_GOOGLE_MAPS_API_KEY` in `frontend/.env.local`
   for the Google map.
5. **Start the app.**
   ```bash
   npm run dev               # the Worker on :8787 + the app on :5173
   ```
   Open <http://localhost:5173>.

To try the interface without any data, run `npm run dev:mock`. It uses built-in sample data. Deploying to
Cloudflare: [docs/DEPLOY.md](docs/DEPLOY.md).

### Useful commands

| Command | What it does |
|---|---|
| `npm run dev` / `npm run dev:mock` | App + Worker on the local D1 / app only on sample data |
| `npm run d1:build` · `npm run d1:local` | Build the data from the City CSVs · load it into the local D1 |
| `npm run d1:refresh` | Update the live data from newly downloaded CSVs, keeping every account, follow and review (`-- --dry-run` to preview; [docs/DEPLOY.md](docs/DEPLOY.md#refreshing-the-city-data)) |
| `npm run typecheck` · `npm run build` | TypeScript checks · production build |
| `npm run test:api` | Worker API + security tests (a throwaway local D1) |
| `npm run test:a11y` | Browser tests with axe accessibility checks, desktop + phone (sample data) |
| `npm run test:e2e` | With `npm run dev` running: every screen on the real data + sign in, follow, review, delete account |
| `npm run deploy` | Build the app and deploy the Worker ([docs/DEPLOY.md](docs/DEPLOY.md)) |
| `npm run licenses` | Regenerate the third-party license list |

## Project map

| Path | What's there |
|---|---|
| `d1/` | `schema.sql` (tables, indexes, the alert trigger) · `lookups.sql` |
| `etl/` | `load.py` + the mapping files it reads (ZIP → neighborhood, cuisine keywords, violation categories, chain merges) |
| `worker/` | The Cloudflare Worker: `src/` (Hono app, routes, sessions, Google sign-in, spend guard), `scripts/d1-build.ts`, `test/`, `wrangler.jsonc` |
| `shared/` | zod schemas + the route table for every API request and response |
| `frontend/` | React app: `src/screens/` (one folder per screen), `src/ui/` (components), `src/data/` (API client + sample data) |
| `scripts/` | Dev launcher, license list; `docs-images/` renders the README images |
| `docs/` | [Architecture](docs/architecture.md) · [Decisions](docs/decisions.md) and the [decision records](docs/decisions/) · [DEPLOY](docs/DEPLOY.md) · [SECURITY](docs/SECURITY.md) · [ACCESSIBILITY](docs/ACCESSIBILITY.md) · [DESIGN_SYSTEM](docs/DESIGN_SYSTEM.md) · [QUERIES](docs/QUERIES.md) |
| `docs/images/` | Logo and screenshots used in this README (the C4 diagrams describe the course version) |

---

© 2026 Rafay Malik. All rights reserved. The code is public to read and run, but it is not open source.
Third-party code, fonts and images keep their own licenses: [docs/THIRD_PARTY_LICENSES.md](docs/THIRD_PARTY_LICENSES.md), [docs/IMAGE_CREDITS.md](docs/IMAGE_CREDITS.md).
Data: City of Boston, Analyze Boston. Maps: Google Maps, or © OpenStreetMap contributors.
