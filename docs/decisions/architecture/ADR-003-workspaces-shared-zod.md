# ADR-003: npm workspaces with shared zod schemas

- ID: ADR-003 · Status: Accepted · Date: 2026-11-26

## Context
Frontend and backend must agree on every request and response. Phase 1 builds the Style Lab on
mock data that the real API will later replace, so the mocks must already have the API's shape.
Two students work in one repo; setup must be one `npm install`.

## Options considered
1. **Separate repos / packages published to a registry**: − overhead for a two-person project.
2. **Duplicate types in frontend and backend**: + simple. − drift; validation written twice.
3. **OpenAPI spec + codegen**: + language-neutral. − extra toolchain; generated code to review.
4. **npm workspaces (shared, backend, frontend) with zod schemas in shared/**: + one install, one
   lockfile; zod validates at runtime on the server and types the client at compile time;
   mocks typed by the same schemas. − shared/ must stay free of Node- or browser-only code.

## Decision
npm workspaces. `@safeplate/shared` exports zod schemas and inferred types for every endpoint.
For now it is consumed as TypeScript source (exports → src/index.ts), which Vite and `tsc`
(moduleResolution "bundler") handle directly. Phase 4 decides how the backend consumes it at
runtime (build step or tsx) and updates this record only if that changes the approach.

## Consequences
- shared/ depends only on zod.
- Frontend mocks (src/mocks) are typed with shared types, so swapping to the API is a data-source
  change, not a refactor.
- Fastify uses the same schemas for validation and response serialization (Phase 4).

## Links
- shared/src/schemas.ts, shared/src/api.ts · frontend/src/mocks/ · ADR-001
