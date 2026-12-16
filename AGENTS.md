# Engineering Instructions

These instructions apply to the Event Management App backend. Follow them for every change.

## Architecture

- Keep HTTP concerns in Express routes/controllers, business rules in services, persistence in Prisma query modules under `src/queries/` using the `.queries.ts` filename convention, and shared schemas/types in dedicated modules.
- Keep modules focused and dependencies flowing inward; do not put database or business logic in route handlers.
- Preserve the distinction between `Organizer` and `Attendee` in domain types and authorization rules.
- Inspect existing code and configuration before modifying them. Explain the implementation plan before substantial changes.

## TypeScript and API

- Use strict TypeScript, explicit public types, narrow unions/enums for roles and statuses, and avoid `any` and unsafe casts.
- Define versioned, resource-oriented REST endpoints with consistent success and error response shapes.
- Validate every untrusted body, query, parameter, and relevant header with Zod before use. Return client-safe 4xx errors for invalid input.
- Derive types from shared schemas where practical; never trust client-provided role, identity, capacity, or registration state.

## Authentication and authorization

- Authenticate requests before protected operations and authorize on the server for every resource and action.
- Authentication must happen before authorization. Unauthenticated requests return HTTP 401; authorization failures return HTTP 403.
- Role checks must use `req.user.role`, populated from the current PostgreSQL user record by authentication middleware.
- Enforce ownership and role checks in the service layer as well as at the route boundary; never rely on hidden UI controls.
- Use secure password hashing, never store plaintext passwords and protect authentication tokens against accidental exposure.
- Never expose credentials, tokens, password hashes, internal stack traces, or unnecessary personal data in responses or logs.
- Public registration intentionally supports both `ORGANIZER` and `ATTENDEE` roles; this is a product decision with privilege-escalation tradeoffs and must remain covered by tests.
- Event cancellation intentionally preserves all booking history, including confirmed bookings recorded before cancellation; cancellation must not delete or rewrite historical bookings.
- Keep authentication rate limits, explicit body-size limits, security headers, and environment-based CORS allowlists enabled. The default in-memory rate limiter is process-local and must be replaced or coordinated with shared storage for multi-instance deployments.
- Keep Express's proxy trust disabled unless deployment topology is explicitly reviewed; never trust forwarded client IP headers blindly when enforcing rate limits.
- Passwords must be limited to bcrypt's 72 UTF-8 byte input maximum before hashing or comparison. Never log passwords, authorization headers, tokens, connection strings, or sensitive request bodies.

## Database and domain safety

- Use Prisma for database access and parameterized operations. Never build SQL from untrusted strings.
- Keep transactions short and explicit for multi-step state changes; handle rollback and retry behavior deliberately.
- Use UTC timestamps for persisted event instants and retain the event's IANA timezone identifier for displaying local event time.
- Ensure event capacity cannot be reduced below the number of active registrations.
- Enforce event capacity atomically at the database/service boundary. Prevent duplicate registrations with a database uniqueness constraint and safe conflict handling; do not rely only on a pre-check.
- Treat migrations and schema changes as deliberate, reviewed changes. Do not modify production data or connect to Neon during ordinary development tasks without explicit authorization.

## Errors and logging

- Use centralized error handling with stable public error codes/messages and appropriate HTTP status codes.
- Log actionable structured context (request ID, operation, actor ID where safe) without secrets or sensitive payloads. Avoid logging full request bodies and authorization headers.
- Fail closed on unknown roles, malformed configuration, and authorization failures.

## Testing and verification

- Add or update Vitest unit/service tests for business rules and Supertest integration tests for API behavior, validation, authorization, capacity, and duplicate registration cases.
- Test both successful and failure paths, including transaction/conflict behavior and role boundaries. Keep tests deterministic and isolated.
- After changes, run relevant tests plus available TypeScript, lint, formatting, and build checks. Never weaken security or tests just to make a check pass.

## Configuration and secrets

- Read configuration from environment variables, validate it at startup, and document required variable names without values.
- Never expose secrets or commit `.env` files. Use `.env.example` only with safe placeholders, and ensure secrets are excluded from logs, fixtures, snapshots, and error messages.

## Review and completion

- Keep changes focused and reviewable; do not install packages, alter unrelated files, or introduce speculative abstractions.
- Before handoff, inspect the diff and report changed files, checks performed and their results, and unresolved issues. Do not claim verification that was not run.
- After implementation, run configured static checks, relevant automated tests, and a change review before completion.
- Never bypass Git hooks or CI checks, and never weaken lint rules merely to silence failures.
- Report unresolved dependency security advisories and verification blockers explicitly in the handoff.
