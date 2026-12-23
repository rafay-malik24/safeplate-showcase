# ADR-002: Handwritten SQL, no ORM

- ID: ADR-002 · Status: Accepted · Date: 2026-11-26

## Context
CS 3200 grades the SQL: tables, constraints, indexes, views, stored procedures, and triggers.
An ORM or query builder would hide or generate that SQL. We still need injection-safe access from
TypeScript and Python.

## Options considered
1. **ORM (Prisma, TypeORM, Drizzle schema)**: + migrations and types for free. − generated schema
   and hidden SQL defeat the course goal; views/procedures/triggers are second-class.
2. **Query builder (Knex, Kysely)**: + composable, parameterized. − SQL is still assembled by a
   library; graders see builder calls, not SQL.
3. **Handwritten SQL files + thin mysql2 helpers**: + every statement is visible, reviewable, and
   runnable in Workbench; views/procedures carry the logic; prepared statements via `execute`.
   − we write our own row types and keep them in sync manually.

## Decision
Handwritten SQL. Schema and logic live in db/schema/01–06 and db/queries/; the API's SQL text
lives only in backend/src/db/queries.ts and calls views/procedures. All values bind through `?`.
TypeScript never recomputes what a view or procedure computes (risk score, recovery, nearby).

## Consequences
- Row types in backend are hand-maintained and validated against shared/ zod schemas.
- Identifiers (procedure names, ORDER BY) come from hard-coded whitelists.
- Pagination lives in procedures to avoid the mysql2 `LIMIT ?` gotcha.
- Schema changes require editing numbered SQL files and rerunning scripts/db-reset.

## Links
- docs/ARCHITECTURE.md §4.2–4.5 · docs/SECURITY.md D1–D3 · db/ (Phase 3)
