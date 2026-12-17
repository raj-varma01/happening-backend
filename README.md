# Event Management API

The Event Management API is a versioned Express/TypeScript backend for creating and discovering events, registering attendees, and exposing role-specific dashboards. It supports two intentionally distinct roles:

- **Organizer**: creates, lists, publishes, edits, cancels, and deletes owned events; views the organizer dashboard.
- **Attendee**: discovers published events, creates and cancels bookings, lists booking history, and views the attendee dashboard.

Public registration accepts either role. That is an intentional product decision and carries privilege-escalation risk; organizer actions are still protected by database-backed authentication, role checks, and ownership checks.

The complete endpoint reference is in [docs/API.md](./docs/API.md).

Public event discovery returns only published events that have not started. Public event details expose `confirmedBookingCount` and `remainingCapacity`, calculated from active confirmed bookings only. Organizers can retrieve a safe, deterministic attendee roster from `GET /api/v1/events/:id/attendees` for events they own.

## Technology and architecture

- Node.js 22+ and TypeScript 5.9 in strict mode
- Express 5, Zod 4, Helmet, CORS, and express-rate-limit
- JWT access tokens signed with HS256
- bcrypt password hashing
- Prisma 7 with the Neon PostgreSQL adapter
- Vitest and Supertest for unit, mocked API, and PostgreSQL integration tests
- ESLint, Prettier, Husky, and lint-staged

HTTP concerns are kept in routes, middleware, and controllers. Services contain business rules and authorization checks. Prisma query modules under `src/queries/` contain persistence operations. Schemas and shared types are kept in dedicated modules.

Each request follows this flow:

```text
routes → middleware (request ID, validation, authentication, authorization) → controllers
       → services → Prisma query modules → PostgreSQL (Neon)
```

The application mounts routes below `/api/v1`. Authentication resolves the JWT subject against the current PostgreSQL user record before `req.user` is populated; authorization then checks that database-backed role.

## Directory structure

```text
.
├── prisma/
│   ├── migrations/             Existing Prisma migrations
│   └── schema.prisma           User, Event, and Booking models
├── src/
│   ├── config/                 Environment and Prisma setup
│   ├── controllers/            HTTP-to-service adapters
│   ├── errors/                 Public application errors
│   ├── middleware/             Request ID, validation, auth, and errors
│   ├── queries/                Prisma persistence modules (*.queries.ts)
│   ├── routes/                 Versioned Express routers
│   ├── services/               Domain rules and authorization
│   ├── types/                  Express request typing
│   ├── utils/                  JWT and password helpers
│   ├── validators/             Zod request schemas
│   ├── app.ts                  Express app and global middleware
│   └── server.ts               HTTP server entry point
├── tests/                      Unit and mocked API tests
├── tests/integration/          PostgreSQL integration tests and setup
├── .github/workflows/ci.yml    Quality CI workflow
└── .husky/pre-commit           lint-staged pre-commit hook
```

## Local setup

### Prerequisites

Install Node.js 22 or newer, npm, Git, and access to a PostgreSQL-compatible Neon database. Do not use a production database for local or integration testing.

### Install and configure

```bash
npm ci
cp .env.example .env
```

Set values in `.env` using placeholders such as these; do not commit real secrets:

```dotenv
PORT=3000
DATABASE_URL="postgresql://USER:PASSWORD@HOST/DATABASE?sslmode=require"
DATABASE_URL_UNPOOLED="postgresql://USER:PASSWORD@HOST/DATABASE?sslmode=require"
NODE_ENV=development
JWT_SECRET="replace-with-at-least-32-random-characters"
CORS_ORIGINS="http://localhost:3000"
LOGIN_RATE_LIMIT_WINDOW_MS=900000
LOGIN_RATE_LIMIT_MAX=10
REGISTER_RATE_LIMIT_WINDOW_MS=3600000
REGISTER_RATE_LIMIT_MAX=5
```

`DATABASE_URL` is required by the application. `JWT_SECRET` must contain at least 32 characters. In production, `CORS_ORIGINS` must be a non-empty comma-separated allowlist. The application validates all supported environment variables at startup.

### Set up Neon PostgreSQL

1. Create a Neon project and a database/role in the Neon console.
2. Copy the pooled connection string into `DATABASE_URL` and, where applicable, the direct/unpooled string into `DATABASE_URL_UNPOOLED`.
3. Keep the credentials in the local `.env` only. Never put real values in documentation, fixtures, logs, or Git.
4. Apply the existing migration and generate the client:

```bash
npx prisma migrate deploy
npx prisma generate
```

This project currently has the existing initial migration under `prisma/migrations/`. No schema or migration is created by normal application startup.

### Run locally

```bash
npm run dev
```

The development server listens on `PORT` (default `3000`). The health endpoint is `GET /api/v1/health`.

### Build and run production output

```bash
npm run build
NODE_ENV=production npm start
```

Set a production database URL, JWT secret, and explicit CORS allowlist before starting production output.

### Activate Husky hooks

In a writable Git environment, install dependencies and run the configured prepare step:

```bash
npm ci
npm run prepare
```

The pre-commit hook runs `npx lint-staged`, which applies the configured ESLint and Prettier checks to staged source, test, configuration, and documentation files. The managed environment used for this project has read-only Git configuration, so Husky activation was not verified there.

## Testing and quality scripts

| Script                     | Purpose                                                                                                                            |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `npm run dev`              | Run the development server with `tsx watch`.                                                                                       |
| `npm test`                 | Run Vitest unit, service, query, middleware, security, and mocked API tests; integration tests are excluded by `vitest.config.ts`. |
| `npm run test:integration` | Run PostgreSQL integration tests with `vitest.integration.config.ts`.                                                              |
| `npm run lint`             | Run ESLint.                                                                                                                        |
| `npm run lint:fix`         | Apply ESLint fixes.                                                                                                                |
| `npm run format`           | Format the repository with Prettier.                                                                                               |
| `npm run format:check`     | Check repository formatting without writing.                                                                                       |
| `npm run typecheck`        | Run TypeScript with `--noEmit`.                                                                                                    |
| `npm run check`            | Run lint, formatting, type checking, and the mocked test suite.                                                                    |
| `npm run build`            | Emit the production TypeScript build to `dist/`.                                                                                   |
| `npm start`                | Run `dist/server.js`.                                                                                                              |
| `npm run prepare`          | Initialize Husky hooks.                                                                                                            |

Integration tests require a separate database. Copy `.env.test.example` to `.env.test`, replace only its placeholders, apply the existing migration to that database, and run `npm run test:integration`. The setup refuses to connect when `TEST_DATABASE_URL` is missing or equal to `DATABASE_URL`; it does not connect when that precondition fails. Integration tests clean up their marker data, but the database should still be dedicated to tests.

## Database and concurrency design

The database contains `User`, `Event`, and `Booking` models. Users organize events or own bookings. Events belong to one organizer and have many bookings. Bookings belong to one attendee and one event. Roles are `ORGANIZER` and `ATTENDEE`; event statuses are `DRAFT`, `PUBLISHED`, `CANCELLED`, and `COMPLETED`; booking statuses are `CONFIRMED` and `CANCELLED`.

All persisted instants use PostgreSQL `TIMESTAMPTZ(3)` and are handled as UTC instants. Events also retain an IANA `timeZone` identifier for local display. The schema constrains positive capacity and `endsAt > startsAt`, and foreign keys use restrictive deletes.

The migration creates the partial unique index `bookings_one_active_per_attendee_event` on `(eventId, attendeeId)` where `status = 'CONFIRMED'`. Booking creation uses a serializable transaction and updates the event row first to lock it before checking status and capacity. Serialization conflicts are retried; uniqueness and capacity conflicts become safe application errors. Event updates use serializable transactions and verify capacity cannot fall below confirmed bookings. Cancellation changes a booking to `CANCELLED` and preserves history. Cancelling an event does not delete or rewrite bookings.

The database keeps `Event.description` and `Event.location` nullable for backward compatibility with existing rows. The API contract makes both fields required, trimmed, and non-empty for creation; partial updates reject explicit null or empty values. This is an API validation correction and does not require a migration.

## Mandatory AI-driven development workflow

Codex was used as an implementation assistant under the repository’s [AGENTS.md](./AGENTS.md) engineering contract. `AGENTS.md` defines the architecture, security requirements, validation rules, database invariants, testing expectations, and handoff standards that apply to every change. Reusable skills provide focused procedures; the `$create-api-endpoint` skill standardizes endpoint work around inspection, Zod validation, route authentication/authorization, service-layer rules, query-layer persistence, focused tests, verification, and final diff review.

Development was incremental: each stage inspected the existing implementation, added a focused slice, and ran the relevant unit/API or integration checks where available. Security decisions—such as allowing public registration for both roles, returning a duplicate-email conflict, keeping proxy trust disabled, preserving cancellation history, and using database-backed role checks—remain subject to human review and approval.

The quality loop is automated where configured: ESLint, Prettier, TypeScript, Vitest, lint-staged/Husky pre-commit hooks, and the GitHub Actions workflow enforce checks. AI-generated code is reviewed against `AGENTS.md`, existing tests, the final diff, and actual command output; generated suggestions are not treated as proof of correctness.

Concrete endpoint example: for an event-booking change, Codex first inspected the existing event/booking routes, validators, controllers, services, queries, schema, and tests; confirmed the attendee-only route and UUID validator; kept the controller HTTP-focused; implemented the capacity, published-event, start-time, duplicate, locking, and serializable-transaction rules in the service/query layers; added mocked and PostgreSQL coverage; then ran the available quality commands and reported any environment blockers instead of claiming unverified results.

## Known limitations and outstanding verification

- The complete Supertest suite passed in the managed environment with the required localhost socket permission.
- PostgreSQL integration tests passed against the explicitly authorized disposable database; sanitized results are recorded in the Postman verification report.
- Husky activation is blocked in the managed environment by read-only Git configuration. Activation instructions are provided for a writable Git environment.
- The GitHub Actions workflow is configured for install, Prisma generation, lint, formatting, type checking, mocked tests, and build, but workflow execution has not yet been verified.
- GHSA-7589-6fvf-x4pw remains unresolved on the installed Prisma runtime path (`@prisma/client@7.10.1`, used with the direct `@prisma/adapter-neon@7.10.1` dependency). A forced breaking Prisma downgrade was avoided because it would introduce an unreviewed compatibility and security regression against the implemented Prisma/Neon adapter setup. A fresh `npm audit` lookup could not be completed in the managed environment because registry DNS was unavailable.
- The default `express-rate-limit` store is in-memory and process-local. It is not coordinated across multiple instances; a shared store is required for reliable distributed rate limiting.

The requested documentation-only verification commands are run after the documentation changes:

```bash
npm run format:check
npm run lint
npm run build
git diff --check
```
