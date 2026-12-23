# ADR-001: TypeScript + Fastify instead of the proposal's Flask

- ID: ADR-001 · Status: Accepted · Date: 2026-11-26

## Context
The proposal listed Flask (Python) for the API. The frontend is React + TypeScript, the course
grades the SQL (not the API language), and we want one set of request/response schemas shared by
client and server. Security requirements (4.8) need mature cookie, CSRF, helmet, and rate-limit
support. Python stays for the ETL (pandas), which is fixed by the team.

## Options considered
1. **Flask (Python)**: + matches proposal, same language as ETL. − types and validation duplicated
   between Python and the TS frontend; CSRF/session/rate-limit pieces come from separate extensions.
2. **Express (TypeScript)**: + ubiquitous. − no built-in schema validation or typed plugins;
   slower; error handling for async routes is manual.
3. **Fastify (TypeScript)**: + one language across API and UI; zod schemas shared via shared/;
   first-class TS; encapsulated plugins per area; built-in pino with redaction; official helmet,
   rate-limit, cookie, csrf, static plugins; `inject()` for fast tests. − differs from proposal.

## Decision
Fastify 5 on Node 24 LTS with TypeScript. One language and one schema source for the API and
frontend, and the security plugins we need are first-party.

## Consequences
- The report must note the change from the proposal (this record).
- The ETL stays Python; it talks to MySQL directly, not through the API.
- Team members need Node 24+; README covers setup.
- All SQL remains handwritten (ADR-002); Fastify does not change the database design.

## Links
- docs/ARCHITECTURE.md §4.1, §4.6 · ADR-002, ADR-003 · backend/ (Phase 4)
