# SafePlate decisions

These are the decisions recorded in SafePlate's [decision records](decisions/) and dated decision log, rewritten here in my
own words. Each one covers the context at the time, what I chose, the options the record names, why, and what
followed. Some date from the course version and were later replaced or extended. I kept them because they explain
the current design.

| # | Decision | Recorded | Status |
|---|---|---|---|
| 1 | [Move to Cloudflare Workers and D1](#1-move-to-cloudflare-workers-and-d1) | Dec 2026 | Accepted |
| 2 | [Store derived values once per data load](#2-store-derived-values-once-per-data-load) | Dec 2026 | Accepted |
| 3 | [Search, suggestions and Nearby on an in-memory catalog](#3-search-suggestions-and-nearby-on-an-in-memory-catalog) | Dec 2026 | Accepted |
| 4 | [Google sign-in only](#4-google-sign-in-only) | Dec 2026 | Accepted, replaces course passwords |
| 5 | [Server-side sessions, hashed tokens and CSRF tokens](#5-server-side-sessions-hashed-tokens-and-csrf-tokens) | Dec 2026 | Accepted, carried over |
| 6 | [A spend guard of my own](#6-a-spend-guard-of-my-own) | Dec 2026 | Accepted |
| 7 | [Google Maps with an OpenStreetMap fallback](#7-google-maps-with-an-openstreetmap-fallback) | Dec 2026 | Accepted |
| 8 | [Alerts come from a database trigger](#8-alerts-come-from-a-database-trigger) | Dec 2026 | Accepted, carried over |
| 9 | [Manual City download, scripted refresh](#9-manual-city-download-scripted-refresh) | Dec 2026 | Accepted |
| 10 | [Plain SQL, no ORM](#10-plain-sql-no-orm) | Nov 2026 | Accepted |
| 11 | [One shared contract in an npm workspace](#11-one-shared-contract-in-an-npm-workspace) | Nov 2026 | Accepted |
| 12 | [TypeScript for the API](#12-typescript-for-the-api) | Nov 2026 | Accepted, framework changed in Dec 2026 |
| 13 | [Responsive web app, PWA later](#13-responsive-web-app-pwa-later) | Nov 2026 | Accepted, PWA planned |
| 14 | [The risk score and its calibration](#14-the-risk-score-and-its-calibration) | Dec 2026 | Accepted |
| 15 | [Privacy and fairness rules for data and pictures](#15-privacy-and-fairness-rules-for-data-and-pictures) | Dec 2026 | Accepted |
| 16 | [Permissive licenses only](#16-permissive-licenses-only) | Nov 2026 | Accepted |

## 1. Move to Cloudflare Workers and D1

**Context.** The course was over and the graded version was frozen at a tag. I wanted SafePlate in front of real
users, with sign-in that needs no passwords, the database on Cloudflare's own service, and no chance of a runaway
cloud bill.

**Decision.** One Worker running Hono serves the React build as static assets and the `/api/v1` routes, backed by one
D1 database. The course schema moved to SQLite `STRICT` tables. The Worker runs on the Paid plan.

**Options considered.** The record compares the Free and Paid plans. I ruled out the Free plan by measurement:
building the search catalog uses more CPU than the Free plan allows per request, and the first import writes millions
of rows, far beyond the Free plan's daily write allowance. No other host is part of the record.

**Why.** There is no server to run, static files are free and run no code, and costs fall close to zero at low
traffic. Because D1 is SQLite, the course schema carried over almost table for table.

**Consequences.** D1 bills by rows read, and that shaped decisions 2 and 3. Derived values now have to be rebuilt on
every data load, so the data refresh needed its own path that keeps users' rows (decision 9). The code also works
within D1's per-statement limits: a list of IDs goes into a query as one JSON parameter, and the import file is split
into statements under the size limit.

## 2. Store derived values once per data load

**Context.** In the course version, MySQL views and procedures computed each place's latest result, recent results,
risk score and search keys on every read. That is fine on a local database. D1 bills per row read, and those
computations read a place's whole inspection history.

**Decision.** A derive step in TypeScript computes those values once per data load and stores them on the place and
inspection rows. Data-wide answers (city and neighborhood insights, recovery tables, risk distributions, lookups) are
stored as finished JSON in a snapshot table, and each snapshot is checked against its API schema before it is stored.

**Options considered.** Keep computing on read, as the course views did, or store per load.

**Why.** A list of 20 cards reads about 20 rows instead of thousands. Every time window counts back from the data's
as-of date, not from the clock, so the stored values stay correct between loads.

**Consequences.** Every load and refresh has to re-derive. The admin tool re-derives the one place it changes and
clears that Worker instance's caches. The formulas now live in TypeScript, so before switching I measured parity with
the MySQL version. Risk scores, latest results and counts matched with zero differences.

## 3. Search, suggestions and Nearby on an in-memory catalog

**Context.** The course version ran search, suggestions and Nearby as stored procedures. Run as D1 queries, every
search or keystroke-driven suggestion would scan the active places, and each of those reads would be billed.

**Decision.** Each Worker instance loads the search fields of every active place (about 4,100 rows) and keeps them in
memory for a short time. Matching, ranking, filtering, facet counts and distances happen there, and D1 is read only
for the cards on the current page. The rules are a step-by-step port of the course procedures: normalized words,
dropped filler words, word-start matching across name, cuisine, neighborhood and street, sound-alike matching only
when nothing else matches, and a similar-names fallback after that.

**Options considered.** The record compares this only with a scan per request.

**Why.** Search and suggestions run often. With the catalog, each request costs one small D1 read.

**Consequences.** Each instance holds its own copy, which is fine because the data only changes on a load. The port
brought two small behavior changes, and I kept both. A name with an apostrophe now counts as an exact word match for
the spelling without it, so those places rank first. Ties now have a fixed order, where MySQL's order was arbitrary.

## 4. Google sign-in only

**Context.** The course version had email and password accounts with bcrypt hashing, a rate limit on login and a
temporary pause after repeated failures. For real users I didn't want to hold passwords at all.

**Decision.** Google OpenID Connect is the only sign-in, using the authorization code flow with PKCE. The state,
nonce and verifier travel in a short-lived HMAC-signed cookie, so nothing is stored server-side before sign-in.
Before an account is touched, the ID token's issuer, audience, expiry, nonce and verified-email claims are checked.
Accounts are keyed by Google's stable account ID, and the first sign-in creates the account. The admin role comes
only from a server-side allowlist and is re-applied at every sign-in, so taking someone off the list demotes them.

**Options considered.** Keeping the course version's passwords.

**Why.** No passwords to store, leak or reset. Keying accounts on Google's account ID rather than the email address
closes off takeover through a reused address.

**Consequences.** Following and reviewing need a Google account; browsing needs none. Sign-in has its own per-IP
rate limit. The old register route still exists and opens sign-in. The sample-data mode has no Google, so it shows
two clearly labelled demo sign-in buttons instead.

## 5. Server-side sessions, hashed tokens and CSRF tokens

**Context.** Signed-in users can follow places, post reviews and delete their accounts. Each of those is a state
change that a cross-site request could try to forge. This design came from the course version and survived the move
unchanged.

**Decision.** Sessions live in a database table. The cookie holds a random 32-byte token, and the table stores only
its SHA-256. Sessions have an idle expiry and an absolute expiry, and every sign-in replaces the previous session.
Every POST and DELETE must carry an Origin (or Referer) equal to the app's own origin and a CSRF token header that is
an HMAC of the session's hash.

**Options considered.** JWTs, which the project's design notes contrast with server-side sessions.

**Why.** A server-side session can be revoked at once on sign-out or account deletion. Storing only the hash means a
leaked database can't be replayed as a login. SameSite=Lax already keeps the cookie off cross-site POSTs, and the
Origin check and the token add two more layers.

**Consequences.** Each signed-in request costs one indexed lookup, and the last-seen time is written at most every
few minutes. The client fetches a CSRF token lazily and drops it whenever the session changes.

## 6. A spend guard of my own

**Context.** Cloudflare's Paid plan has no hard spending cap; its budget alerts only send email. Google's budgets for
Maps only alert too. I wanted a ceiling on the bill that I control.

**Decision.** Cost control comes in layers:

- rate limits through Cloudflare's rate-limiting binding: per IP on the API, per IP on sign-in, per user on writes;
- a per-request CPU cap far below the platform default, and sampled logs;
- read paths built to touch few rows (decisions 2 and 3);
- a scheduled guard that reads the billing cycle's usage from Cloudflare's GraphQL Analytics API, prices the overage,
  and at a budget I set raises a kill flag (the API then answers 503) and turns off the Worker's public route;
- on Google's side, a Maps browser key restricted by referrer and to the Maps JavaScript API, with a daily quota,
  which is the only hard stop Google offers.

**Options considered.** Relying on Cloudflare's and Google's budget alerts alone.

**Why.** Email alerts don't stop spending. A guard that takes the site offline does.

**Consequences.** When the guard trips, the whole site stays offline until I investigate, clear the flag and
redeploy. That is the intended behavior. A failed usage read is logged and never trips the guard, so an analytics
outage can't take the site down. The guard needs a narrowly scoped Cloudflare API token, kept with the Worker's
other credentials.

## 7. Google Maps with an OpenStreetMap fallback

**Context.** Nearby started with Leaflet and OpenStreetMap tiles through my own small React wrapper. I chose not to
use react-leaflet because its Hippocratic-2.1 license is outside the project's license policy (decision 16). For
the launch I wanted Google's base map.

**Decision.** Nearby uses the Google Maps JavaScript API when a browser key is configured and Google accepts it. With
no key, a refused key, or a script that fails to load, the same component falls back to Leaflet and OpenStreetMap
with the same pins, radius ring and behavior. The Google script loads only when the Nearby map first appears. One map
object is kept for the whole visit and reused on later Nearby visits, and it is rebuilt only when the theme changes,
because Google's dark scheme is fixed when a map is created.

**Options considered.** Staying on Leaflet and OpenStreetMap alone, as the course version did.

**Why.** It gives a better base map when the key works and a page that still works when it doesn't. Each new Google
map is a billed load, so reusing one per visit keeps the cost down.

**Consequences.** On both maps the pins are pointer shortcuts, and the list beside the map is the keyboard and
screen-reader way to pick a place. Google's logo and terms stay visible. OpenStreetMap attribution is always shown,
and tiles are never cached or prefetched. The page's Content Security Policy allows Google Maps' hosts.

## 8. Alerts come from a database trigger

**Context.** Followers should hear about a failed inspection however it enters the database: a data load, a refresh
or the admin tool.

**Decision.** An AFTER INSERT trigger on inspections creates an alert for every follower when the new result falls
in the fail or closed group. Alerts come only from new inspections. Loading history flips a switch first, so years
of old inspections never flood anyone's inbox.

**Options considered.** An earlier design also had alerts for risk-score changes. I dropped them, and the Following
screen shows what changed in a place's history instead.

**Why.** One rule in one place covers every insert path. A closure is worse than a fail, so both trigger alerts.

**Consequences.** In SQLite the bulk-load switch is a row in a settings table, because SQLite has no session
variables. A unique key on user and inspection makes the trigger's insert idempotent. Alerts are in-app only: an
inbox and a count on the bell.

## 9. Manual City download, scripted refresh

**Context.** Once real users have accounts, follows and reviews, the database can't simply be rebuilt from scratch.
The first-load import only works on an empty database. I also checked whether the City data could be fetched
automatically. Analyze Boston's robots.txt disallows its API and datastore paths, and its dataset pages answer
scripts with a bot challenge.

**Decision.** The download stays a person in a browser, once a month, with a GitHub Actions workflow that opens a
reminder issue. Everything after the download is one command. It builds the data, compares it with the live database
on natural keys, applies only the changed rows, and then plans again to confirm nothing is left.

**Options considered.** Polling the portal, which I ruled out because of robots.txt and the bot challenge (I don't
work around either), and reusing the first-load import, which can't run against a live database.

**Why.** It respects the publisher's rules and keeps the costly part small: a refresh reads a slice of the live data
and writes only what changed.

**Consequences.** City rows are never deleted. A missing place is marked Inactive, and a missing inspection stays.
New inspections go through the alert trigger, and live row IDs stay the same, so links keep working. The command
stops without writing if the new files are older than the live data, look cut short, or would change far more than
a normal month. By default it re-checks inspections over a recent window, which is where the City adds and corrects
records, and an option widens the window for older corrections. If the City grants automated access, the same
command can run in CI.

## 10. Plain SQL, no ORM

**Context.** The course graded the SQL itself, and an ORM or query builder would hide or generate it. The code still
had to be safe from injection in both TypeScript and Python.

**Decision.** Handwritten SQL. The schema, constraints, indexes and trigger live in plain SQL files. Every value is a
bound parameter. Sort orders and filters are enums mapped to fixed code paths, and no statement is ever built from
user text.

**Options considered.** An ORM (Prisma, TypeORM or a Drizzle schema), a query builder (Knex or Kysely), or plain SQL
files with thin helpers.

**Why.** Every statement stays visible and reviewable. In the course version, views, procedures and triggers carried
the logic, and ORMs treat those as second-class.

**Consequences.** Row types are maintained by hand and checked against the shared zod schemas. After the move to D1,
the derived logic moved into TypeScript build code, but the rule still holds: no ORM, no query builder and no
generated schema.

## 11. One shared contract in an npm workspace

**Context.** The frontend and the API have to agree on every request and response. The frontend was built first on
sample data that the real API would replace later, so the sample data needed the API's exact shape. Two students
shared one repository, so setup had to be a single install.

**Decision.** An npm workspace with three packages. The shared package exports a route table and zod schemas for
every endpoint. The server registers its routes from that table, and the client builds its typed fetchers from it.

**Options considered.** Separate repos or published packages, duplicated types on each side, an OpenAPI spec with
code generation, or npm workspaces with zod.

**Why.** One install and one lockfile. zod validates at runtime on the server and types the client at compile time,
and the sample data is typed by the same schemas.

**Consequences.** The shared package depends only on zod and must stay free of Node-only or browser-only code.
Switching from sample data to the real API was a data-source change, not a refactor, and the move from Fastify to
Hono kept the same contract. Responses are checked against their schemas at runtime too, so any drift becomes a
server error instead of bad data in the client. zod runs in its jitless mode so its parsing stays within the strict
Content Security Policy.

## 12. TypeScript for the API

**Context.** The course proposal listed Flask for the API. The frontend was React with TypeScript, the course graded
the SQL rather than the API language, and I wanted one schema source for client and server along with mature cookie,
CSRF, header and rate-limit support. The ETL stayed in Python with pandas.

**Decision.** For the course, Fastify on Node with TypeScript. For Cloudflare, the API moved to Hono on Workers (see
decision 1), still in TypeScript and still registered from the same route table.

**Options considered.** Flask, Express and Fastify for the course version.

**Why.** One language across the API and the UI, and one schema source. Fastify had first-party security plugins and
in-process request injection for fast tests.

**Consequences.** The ETL writes to the database directly rather than going through the API. The project needs a
current Node LTS. The course write-up had to note the change from the proposal.

## 13. Responsive web app, PWA later

**Context.** SafePlate has to work on desktops and phones, and checking what is near you is a phone-first task. Two
students had one semester, and the graded work was the database. App-store accounts cost money, and native builds
would add a second UI codebase.

**Decision.** One responsive, mobile-first React app, with phone layouts designed for phones (bottom navigation,
bottom sheets, 44-pixel touch targets) rather than squeezed desktop pages, and installable as a PWA. The PWA part is
planned and not built yet.

**Options considered.** Native iOS and Android apps, React Native or Expo, or a responsive web app plus a PWA.

**Why.** One codebase for desktop and mobile, location from the browser, and an offline app shell later.

**Consequences.** iOS limits what PWAs can do (no background sync, web push only for installed apps), so alerts are
in-app. Geolocation needs HTTPS outside localhost. When the service worker arrives it will cache only the app shell,
never API responses with user data and never map tiles. Accessibility is tested at desktop and phone widths.

## 14. The risk score and its calibration

**Context.** The City publishes results, not a summary. A diner comparing places needs one number, and it must be
clearly labelled as my estimate, not a City rating. Boston fails about half of its inspections, so the scale had to
be calibrated against the real data.

**Decision.** A score from 0 to 100, where lower is better, over inspections in the 24 months before the data's
as-of date. Cited violations add points weighted by severity and by how recent the visit was, failed or closed
inspections add more, and two or more failures add a repeat-failure bump. A saturating curve keeps the result within
0 to 100. A place with no visits in the window gets no score. The app explains the estimate on its About and Account
pages.

**Options considered.** Two values of the curve's constant, compared on the real data.

**Why.** With the first value, 22% of active places scored High, because so many inspections end in a fail. The
second puts roughly the worst tenth of active places in the High band, with a median around 50.

**Consequences.** A re-measurement a day later found about 11% of active places in the High band. The formula
carried over unchanged from the course views to the D1 derive step.

## 15. Privacy and fairness rules for data and pictures

**Context.** SafePlate puts a public judgment, a failed inspection, next to a business's name, and it can use a
person's location. Both need care.

**Decision.** A set of rules:

- a user's location is used for the one request that needs it and is never stored, cached or logged; without it,
  distances are measured from a default point or a chosen neighborhood's center, and the app says so;
- logs never contain cookies, tokens, request bodies or query strings;
- owner names from the City files are kept only for business entities, and personal names are never loaded;
- the City data has no photos, so pictures are licensed stock images of dishes, chosen by cuisine, and places whose
  latest result is a fail or closure get a neutral photo;
- no logos anywhere, including university logos for campus dining halls, which get a "Campus dining" label and a
  generic photo instead; restaurant names appear only as factual data.

**Options considered.** Letter tiles instead of photos, which I turned down, and university logos for campus dining,
which I declined.

**Why.** Logos are trademarks, there is no legal source of them for thousands of local places, and a brand or a
school's logo next to a fail would read as that brand's or school's statement. Stock photos of dishes are never a
restaurant's own, so nothing shown beside a failed inspection looks like the business speaking.

**Consequences.** Every image is credited in an image credits file, under the Unsplash or Pexels license. Deleting an
account removes everything the user owns, while City results stay public because they are the City's records.

## 16. Permissive licenses only

**Context.** Every runtime dependency either ships to users' browsers or runs the service. The project has had a
license policy since its first day, and each package's license is checked before it is added.

**Decision.** Runtime packages must use MIT, ISC, BSD, Apache-2.0 or an equivalent permissive license, and fonts must
use the SIL Open Font License. Anything GPL, AGPL or unclear needs an explicit decision first. Two exceptions are on
record. GSAP is used under its Standard "No Charge" License. A few build and test tools under MPL-2.0 or LGPL (the
accessibility checker, Tailwind's CSS engine, and an image library inside Wrangler's local simulator) never ship to
users.

**Options considered.** react-leaflet, rejected for its Hippocratic-2.1 license, in favor of a thin wrapper around
Leaflet (BSD-2-Clause). For the course ETL, mysql-connector-python (GPL-2.0 with a FOSS exception) was passed over in
favor of PyMySQL (MIT).

**Why.** A short approved list means most packages need no discussion, and anything outside it gets a recorded
decision instead of slipping in unnoticed.

**Consequences.** A script regenerates the third-party license list from the lockfile, with the exceptions marked.
The app uses Geologica and SUSE Mono (SIL OFL) and Tabler Icons (MIT).

---

© 2026 Rafay Malik. All rights reserved. Documentation only.
