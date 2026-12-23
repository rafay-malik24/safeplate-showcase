# SafePlate Boston: every query, in plain English

> This guide covers the **course version** (MySQL), frozen at tag `course-final`; its file paths point there. The
> live app runs on Cloudflare D1 (ADR-014): the same formulas, computed once per data load in
> `worker/src/data/derive.ts` and `snapshots.ts`.

This guide is for explaining the database to someone else (a TA, a classmate, a teammate). Each entry says
what question the SQL answers, how it does it, and which SQL features it shows off. File names point to
the real code.

- `db/schema/` holds the database itself: tables, lookups, indexes, views, procedures and triggers.
- `db/queries/` holds 13 standalone showcase queries you can run in MySQL Workbench.

---

## 1. The big picture in one paragraph

The City publishes one huge spreadsheet: one row per *violation*, with no inspection ID. Our Python
loader (`etl/load.py`) cleans it and splits it into proper tables: places, inspections, violations and
lookups. Our app never does math in JavaScript. Every number on screen comes from a **view**, a **stored
function** or a **stored procedure**. The API calls a procedure, gets rows back, and turns them into JSON.
The one piece of "automatic" behavior is a **trigger**: when a new failed inspection is inserted, MySQL
itself creates alerts for everyone following that restaurant.

```
CSV (907,582 rows) ─► etl/load.py ─► 14 tables ─► views + procedures ─► Fastify API ─► React screens
                                                    ▲
                            trigger on INSPECTION ──┘  (creates ALERT rows on a fail or closure)
```

## 2. The tables (matches the ER diagram in the proposal)

The architecture notes draw them as an ER diagram, with keys and cardinalities
([Architecture → Data model](architecture.md#5-data-model)).

| Table | One row is… | Key points |
|---|---|---|
| `NEIGHBORHOOD` | a Boston neighborhood (22) | `name` UNIQUE |
| `CHAIN` | a restaurant chain (Starbucks, Dunkin', …) | built by the ETL: 3+ active locations with the same normalized name |
| `ESTABLISHMENT` | one food license (a restaurant, café, market, truck) | PK `license_no`. FK to neighborhood (RESTRICT) and to chain (SET NULL). CHECKs keep lat/lng inside Boston and require both or neither. |
| `RESULT_TYPE` | one City result code (`HE_Pass`, `HE_Fail`, …) | `category` is our grouping: pass/fail/closed/other. `is_failure` is a **generated column** computed from `category`, so the two can't disagree. |
| `INSPECTION` | one inspection visit | surrogate PK `inspection_id`, UNIQUE(`license_no`, `inspected_at`). Rebuilt by grouping CSV rows. |
| `VIOLATION_TYPE` | one violation code (458) | severity 1–3 (CHECK), category FK, plain-English line |
| `VIOLATION_CATEGORY` | pests, temperature, hygiene, … | lookup for the violation-type filter |
| `INSPECTION_VIOLATION` | one violation cited at one visit | surrogate PK, because the same code can appear twice in one visit |
| `APP_USER` | an account | email UNIQUE, bcrypt hash only, role ENUM |
| `FOLLOW` | "user follows place" | composite PK (`user_id`, `license_no`), so you can't follow twice |
| `ALERT` | "this place you follow failed" | UNIQUE(`user_id`, `inspection_id`); only the trigger creates these |
| `REVIEW` | a user's 1–5 rating and text for a place | UNIQUE(`user_id`, `license_no`): one review per person per place |
| `USER_SESSION` | a signed-in browser | stores only the SHA-256 of the cookie token (infrastructure, not in the ER) |
| `DATA_LOAD` | one ETL run | its "as of" date anchors every time window (infrastructure, not in the ER) |

**Why 3NF:** every non-key column depends on the whole key and nothing else.
- Result labels live in `RESULT_TYPE`, violation descriptions in `VIOLATION_TYPE`, and neighborhood and
  chain names in their own tables, instead of being repeated on every row.
- The two values that *could* go stale are never stored: a place's latest result and its risk score.
  Both are computed on read.

**Delete rules:**
- Deleting a user cascades to their sessions, follows, alerts and reviews. That's "delete my account".
- Deleting a place cascades to its inspections.
- You can't delete a neighborhood or result type that's still in use (RESTRICT).

## 3. The "as of" date (why the numbers don't drift)

`v_as_of` returns the as-of date the ETL stored in `DATA_LOAD` on its last run: the newest inspection in the
loaded file (Nov 2, 2026 for our download).
Every window is measured from it: "last 12 months", the 24-month risk window and "inspected within 30
days". If we used today's date instead, every score would slowly change even though no new data arrived.

## 4. Views and the risk function (`db/schema/04_views.sql`)

### `v_risk_score` + `fn_risk_score(license_no)`: SafePlate's risk estimate, 0–100, lower is better
- **What it answers:** "How worried should I be about this place, based on its recent inspections?"
- **How:** over the last 24 months, each inspection's weight fades linearly with age: `r = 1 − months_ago / 24`.
  - **V** = for each *cited* violation, severity weight × r. Minor = 1, moderate = 3, critical = 5.
  - **F** = 8 × r for each failed or closed inspection.
  - **R** = 12 extra if it failed 2+ times in the window (repeat failure).
  - **risk** = `ROUND(100 × (1 − e^(−(V+F+R)/40)))`. This curve rises fast at first, then flattens, so it
    never passes 100.
  - **No inspections** in 24 months → NULL ("not enough recent data").
- **Calibration:** K = 40 was chosen on the real data. About the worst 11% of active places score "High"
  (80+) and the median is about 50. With K = 30, 22% of places were "High", because Boston fails about
  half its inspections, often for minor things.
- **Worked example:** one failed inspection 6 months ago with 2 minor + 1 critical violation.
  - r = 1 − 6/24 = 0.75
  - V = (1 + 1 + 5) × 0.75 = 5.25 and F = 8 × 0.75 = 6, so the total is 11.25
  - risk = 100 × (1 − e^(−11.25/40)) ≈ **25** ("Low")
- **"Cited" means** violation status `Fail` (or no status). Re-inspections list earlier violations again
  marked `Pass` (fixed); those don't count.
- **SQL features:** GROUP BY over a derived table, JOIN LATERAL, CASE, EXP, TIMESTAMPDIFF, and a stored
  FUNCTION.
- **Why a view and a function:** the formula lives once, in the view.
  - **Bulk work** joins the view. "Sort by lowest risk", "Boston's median" and neighborhood averages
    compute every place in one pass (about 1 s for 4,500 places).
  - **One place at a time:** `fn_risk_score` reads a single place from the view. MySQL pushes the
    `WHERE license_no = ?` inside the GROUP BY, so it takes about 1 ms. Calling a function once per place
    for all 4,500 places took about 5 s, and that's why bulk work uses the view.

### `v_inspection_summary`: one row per inspection with its violation counts
A `JOIN LATERAL` counts the cited and critical violations for each inspection. LATERAL means "for each
row on the left, run this subquery", so asking for one restaurant only counts that restaurant's
violations.

### `v_latest_inspection`: each place's latest result
`ROW_NUMBER() OVER (PARTITION BY license_no ORDER BY inspected_at DESC)` numbers each place's
inspections newest first, and we keep number 1. Only pass, fail and closed count. "Other" visits like
"Filed" are skipped, so the latest result is always a real verdict.

### `v_establishment_card`: what every card in the app shows
Place + neighborhood + latest result + risk score. The latest result here is a "top 1 per place"
LATERAL subquery. It gives the same answer as `v_latest_inspection`, but a page of 20 cards then reads
20 small index ranges instead of ranking all 220,000 inspections in Boston.

### `v_recovery`: recovery tracking
- **One row per failed inspection, with:**
  - `next_pass_at`: the first pass after it.
  - `days_to_recover`: `DATEDIFF` from the fail to that pass.
  - `is_repeat_failure`: true if the very next result was another fail.
- **How:** each "next" is a `JOIN LATERAL (… WHERE same place AND later ORDER BY inspected_at LIMIT 1)`,
  which jumps straight to the right row through the (license, date) index.
- **Why not window functions:** the first version used `LEAD()` and `MIN() OVER (ROWS BETWEEN 1 FOLLOWING
  AND UNBOUNDED FOLLOWING)`. EXPLAIN ANALYZE showed MySQL evaluating that frame in multiple passes over all
  220,000 inspections, which took about 20 s; the LATERAL version takes about 1 s. That's a good story to
  tell about query tuning. Showcase query 03 still demonstrates `LEAD()` on a short window, where it's fast.
- **SQL features:** two LATERAL derived tables, DATEDIFF, COALESCE on a boolean.

### `v_risk_score`, `v_chain_locations`, `v_as_of`
Small helpers: every place's score, chains with active location counts, and the as-of date.

## 5. What each screen runs (`db/schema/05_procedures.sql`)

All list procedures share one trick:
1. They fill a temporary table `tmp_page` with the place IDs they want, in order.
2. They call `sp_emit_cards()`, which returns two result sets: the cards, and each place's last 5 results
   (`ROW_NUMBER()` per place, `COUNT(*) OVER` for the total).

That way every list in the app looks the same and the card SQL exists once.

| Screen | Procedure | What it answers | SQL worth pointing at |
|---|---|---|---|
| Nearby ("Check where I am") | `sp_nearby(lat, lng, radius, limit)` | Active places within N meters, nearest first | **Spatial:** `ST_Distance_Sphere(POINT(lng, lat), …)`. A **bounding box** on the indexed lat/lng columns first, so MySQL only measures a few hundred places, not 11,000. The user's location is never stored or logged. |
| Search + filters | `sp_search(q, results, neighborhoods, cuisines, risk range, within days, violation, exclude violation, lat, lng, sort, limit, offset)` | Search by name/street/neighborhood/cuisine with every filter, plus a count for each filter option. Typos and partial matches come back flagged "similar" (see "How search matches" below). | **JSON_TABLE** splits the query into words; **REGEXP_REPLACE** normalizes text; **SOUNDEX** for close spellings; **FULLTEXT** `MATCH … AGAINST` for ranking. **EXISTS / NOT EXISTS** for "cited / not cited for pests". **Facets:** each candidate gets a yes/no flag per filter, so one GROUP BY counts "what you'd get if you picked this". Sort via a `CASE` whitelist; LIMIT/OFFSET clamped inside the procedure. |
| Search suggestions (while typing) | `sp_suggest(q, lat, lng, limit)` | Up to 6 places whose name starts with your words, plus matching cuisines ("th" → Thai) and neighborhoods ("end" → South End) | the same word rules; `GROUP BY … HAVING` so the cuisine test runs once per label instead of once per place |
| Restaurant page | `sp_establishment_detail(license)` | The card + license info, chain, followers, review average | correlated subqueries, LEFT JOIN |
| Restaurant timeline | `sp_establishment_history(license)` | Every inspection and violation, newest first | join of 4 tables, ORDER BY severity |
| "How it compares" | `sp_risk_distribution(neighborhood or NULL)` | Median risk in Boston / in this neighborhood, plus every place's dot | **Median** with `ROW_NUMBER()` and `COUNT(*) OVER ()`: take the middle one or two rows |
| Chain comparison | `sp_chain_comparison(chain)` | Every active branch side by side | view + shared card output |
| Following | `sp_follows(user)` | The places you follow | only `WHERE user_id = ?` rows |
| Alerts inbox | `sp_alerts(user)` | Your alerts, each with the visit *before* it | LATERAL "previous result" subquery |
| Insights: recovery | `sp_recovery(kind, neighborhood, limit)` | Median days to pass again, share recovered, places that failed again, and "passed again" / "failed again" lists | window functions over `v_recovery`, median, `COUNT(DISTINCT IF(...))` |
| Insights: Boston / neighborhood | `sp_city_insights(neighborhood or NULL)` | Inspections, pass rate vs last year, critical citations, month-by-month chart, top 8 violations | conditional aggregation `SUM(category = 'pass')`, GROUP BY month |
| Insights: neighborhoods side by side | `sp_neighborhood_insights()` | Every neighborhood's fail rate, average risk, months and top 5 violations | **top-N per group:** `ROW_NUMBER() OVER (PARTITION BY neighborhood ORDER BY COUNT(*) DESC)` ≤ 5 |
| Insights: reviews vs inspections | `sp_reviews_vs_inspections(min_reviews)` | Do well-reviewed places also pass? | `GROUP BY … HAVING COUNT(*) >= ?`, AVG |
| Admin demo | `sp_admin_add_inspection(license, date, code)` | Records a new inspection, which fires the alert trigger | `SIGNAL SQLSTATE '45000'` for bad input, `LAST_INSERT_ID()` |

The API also runs a few plain statements for accounts, sessions, follows and reviews. They live in
`backend/src/db/queries.ts`, always with `?` placeholders and always with `AND user_id = ?` on anything
that belongs to a user.

### How search matches (`sp_search`, `sp_suggest`, `fn_search_key`, `v_search_text`)

Example: someone types **"Burg and Shaw"** looking for *Burg & Shaw*.

1. **Normalize.** `fn_search_key` lower-cases the text, drops apostrophes ("Joe's" → "joes") and turns
   every other symbol into a space, so "&" becomes a space. The view `v_search_text` applies the same
   rule to every place's name, and to its "everything" text: name + cuisine + neighborhood + street.
2. **Split into words.** `JSON_TABLE` turns "burg and shaw" into rows: burg, and, shaw. Filler words
   (and, the, of, at) are dropped, leaving burg and shaw.
3. **Tier 1: every word starts a word somewhere.** It works like `' ' || text LIKE '% burg%'`, so
   "burg" matches "Burg" (and would match "Burger"). Burg & Shaw matches both words, so it's the result.
   Because the "everything" text includes cuisine and neighborhood, "pizza fenway" works too.
4. **Tier 2: only if tier 1 found nothing, close spellings.** A word may instead *sound like* a word in
   the name. `SOUNDEX('pizatalia') = SOUNDEX('pizzatalia') = 'P234'`, with words of 4+ letters and
   lengths within 2. That's why a typo still finds Pizzatalia. It only runs when needed, because it's the
   expensive step.
5. **Tier 3: only if still nothing, similar names.** Places whose name has at least half the real words
   (3+ letters) are returned. The response says `similar: true`, and the app shows "No exact match,
   showing similar names".
6. **Ranking:**
   - +10 if the name starts with the whole query;
   - +6 if the name contains the whole query at a word start;
   - +3 per word found in the name, +1 per word found anywhere, +1 per sound-alike;
   - plus the FULLTEXT score.
   With a location, nearer places break ties.

**Safety.**
- User text is only ever a bound value, never part of the SQL.
- It's normalized to letters, digits and spaces before matching.
- A query made only of symbols ("%") is matched *literally*, with LIKE's wildcards escaped, so "%"
  finds the place literally named "Corner Cafe 100%" and not everything.

**Speed.**
- Search takes about 1 s; most of that is finding each place's latest result.
- Suggestions take about 0.2 s. The cuisine part was 2.3 s until its test moved from `WHERE` (which
  MySQL pushed down to every place) to `HAVING` (once per cuisine label).

## 6. Triggers (`db/schema/06_triggers.sql`)

- **`trg_inspection_after_insert`** (the alerts feature):
  - After any new inspection, if its category is fail or closed, it does `INSERT INTO ALERT …
    SELECT … FROM FOLLOW WHERE license_no = NEW.license_no`. Every follower gets one alert.
  - The ETL sets `@disable_alerts = 1` while loading 20 years of history, so nobody gets 50 old alerts.
  - The unique key makes it safe to fire twice.
  - Demo: `db/queries/12_alert_trigger_demo.sql`, or the Admin page in the app.
- **`trg_app_user_before_insert` / `_before_update`:** store emails trimmed and lower-case, so
  "Sam@Example.com" and "sam@example.com" can't become two accounts.

## 7. Indexes and why each exists (`db/schema/03_indexes.sql`)

| Index | Serves |
|---|---|
| UNIQUE `INSPECTION(license_no, inspected_at)` | a place's history, "latest result", the trigger |
| `INSPECTION(inspected_at)` | "last 12 months" windows and monthly charts |
| `ESTABLISHMENT(latitude, longitude)` | the nearby bounding box |
| FULLTEXT `ESTABLISHMENT(business_name, dba_name)` | name search |
| `ESTABLISHMENT(license_status, neighborhood_id)`, `(cuisine_group)`, `(chain_id, license_status)` | filters and chain comparison |
| `INSPECTION_VIOLATION(inspection_id, violation_code, status)` | counting violations per inspection without reading the row (a *covering* index) |
| `ALERT(user_id, is_read, created_at)` | inbox and unread badge |
| `FOLLOW(license_no)` | the trigger finding every follower of a place |

## 8. The 13 showcase queries (`db/queries/`)

| # | Question | Shows |
|---|---|---|
| 01 | Latest result of every active place in Fenway | window-function view, joins |
| 02 | Places that failed 3+ times in 24 months | GROUP BY + HAVING |
| 03 | After a fail, what happened at the next visit, by neighborhood | LEAD() over a named WINDOW, CTE, conditional AVG |
| 04 | Branches of the biggest chain compared | stored function, LATERAL, scalar subquery |
| 05 | What's within 400 m of Northeastern | spatial distance + bounding box |
| 06 | Cited for pests but not for temperature | EXISTS / NOT EXISTS |
| 07 | Most-cited violations and their share | `SUM(COUNT(*)) OVER ()` |
| 08 | Reviews vs inspections | aggregate derived table + CASE |
| 09 | Pass rate by neighborhood, this year vs last | CTEs, conditional aggregation |
| 10 | Monthly fail rate with a 3-month rolling average | window frame `ROWS BETWEEN 2 PRECEDING` |
| 11 | Lowest-risk places in the South End, ranked | RANK, PERCENT_RANK |
| 12 | The alert trigger, live, rolled back | trigger + transaction |
| 13 | Data profile after the load | UNION ALL of counts, NOT EXISTS |

## 9. Questions you'll probably get, with short answers

- **"The CSV has no inspection ID. How do you know which violations belong to one inspection?"**
  We group rows by license number + result timestamp. Each group becomes one INSPECTION row with an
  AUTO_INCREMENT ID, and its violations point to it. 907,582 rows become 220,100 inspections.
- **"Why is the risk score not a column?"** It depends on time and on every inspection, so storing it
  would go stale. It's computed by a function on read, which also keeps the formula in one place.
- **"How do you join the licenses file without a license number?"** On property ID + a normalized
  business name (upper case, no punctuation, no "LLC"/"Inc."/store numbers). We fall back to name +
  address when the property ID is missing. 3,034 of 3,360 rows match.
- **"Where do neighborhoods come from?"** The ZIP code first. The City's "city" field is a mailing
  city: most South End places say "Roxbury". The city field wins only when it names a neighborhood that
  ZIP actually touches.
- **"How do you stop SQL injection?"**
  - Every value is a `?` placeholder (`pool.execute`).
  - Procedures never build SQL from strings.
  - The sort column is picked by a `CASE` whitelist.
  - Search text is cleaned before full-text search.
  - The API's MySQL user can't change the schema.
- **"Why does the API user have so few permissions?"** `safeplate_app` can read and write rows and
  call procedures. It can't create, drop or alter anything. The loader and schema use a different
  account.
- **"Why stored procedures instead of queries in JavaScript?"** The course grades the SQL, and it keeps
  every computation in one reviewable place.
- **"What's 'conditional'?"** Boston has no conditional pass. We map the City's 20 result codes to
  pass, fail, closed or other in `02_lookups.sql`. "Failed, more time given" (`HE_FailExt`) still counts
  as a fail.
- **"Is the location stored?"** No. Nearby gets lat/lng for that one request. The procedure uses them
  and stores only distances in a temporary table that it drops. The API strips them from its logs.
