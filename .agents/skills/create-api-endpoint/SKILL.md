---
name: create-api-endpoint
description: Implement or extend a secure Express REST endpoint in this Event Management backend, including Zod validation, service-layer business rules, authorization, tests, and verification.
---

# Create API Endpoint

Use this skill when implementing a new or changed Express REST endpoint in this repository. Follow the root `AGENTS.md` as the higher-level engineering contract.

## Scope and safety

- Do not install packages, create unrelated application files, connect to Neon, create migrations, or change `package.json` unless the user explicitly expands the task.
- Never duplicate existing functionality. First locate existing routes, controllers, services, validators, repositories, middleware, error types, and tests.
- Never bypass authentication or authorization. Never trust client-supplied identity, role, ownership, or permissions; derive identity from the authenticated server-side context.
- Ask for clarification before editing when essential endpoint behavior, authorization, response semantics, or acceptance criteria are ambiguous.
- Before substantial edits, state a concise implementation plan and the files expected to change.

## Procedure

1. **Understand the requirement.** Identify the HTTP method and resource path, actor roles (`Organizer` or `Attendee`), permitted actions, request and response shapes, status codes, expected errors, ownership rules, domain invariants, and explicit acceptance criteria. Note assumptions and ask about any essential ambiguity.

2. **Inspect the existing design.** Read `AGENTS.md`, then inspect the repository structure and relevant existing routes, controllers, services, validators/schemas, middleware, Prisma data-access code, error handling, configuration, and Vitest/Supertest tests. Reuse established conventions and confirm the endpoint does not already exist under another name or route.

3. **Plan before editing.** Explain the request flow and proposed changes: route registration, authentication/authorization middleware, Zod schemas, controller behavior, service operations, persistence/transaction needs, error mapping, and tests. Keep the plan focused on the acceptance criteria.

4. **Define and validate input.** Create or extend Zod schemas for every untrusted body, path parameter, query parameter, and relevant header. Reject malformed or unknown input according to project conventions before business logic runs. Infer TypeScript types from schemas where practical. Never accept identity, role, capacity, registration state, or ownership as authoritative client input.

5. **Implement business logic in the service layer.** Keep domain rules, ownership checks, role checks, capacity checks, duplicate-registration prevention, and persistence coordination in services or data-access modules—not route handlers. Use Prisma safely and keep multi-step changes in short, explicit transactions. Preserve UTC instants and IANA event timezones where relevant.

6. **Keep controllers HTTP-focused.** Controllers should read validated input and authenticated context, call the service, and map results to the established response shape and status code. Do not put SQL/Prisma calls or business decisions in controllers. Register the endpoint through the existing router structure.

7. **Enforce security server-side.** Authenticate protected requests before the operation. Enforce role and resource-ownership rules at the route boundary and again in the service layer where appropriate. Fail closed for missing or invalid identity, unknown roles, and unauthorized resources. Do not expose tokens, credentials, hashes, stack traces, or unnecessary personal data.

8. **Handle expected errors consistently.** Reuse centralized error types and error middleware. Map validation, authentication, authorization, not-found, conflict, capacity, and database failure cases to the project’s stable public error format and suitable status codes. Translate uniqueness/transaction conflicts safely without leaking internals. Log only safe structured context; never log secrets or authorization headers.

9. **Add focused tests.** Add service/unit tests for business rules and failure paths. Add Supertest integration tests for the route’s success response, validation failures, authentication, each relevant role boundary, ownership checks, not-found/conflict behavior, capacity limits, and duplicate registration prevention. Keep tests deterministic, isolated, and consistent with existing fixtures/helpers.

10. **Run verification.** Run the relevant Vitest tests, then available TypeScript checks, linting, formatting, and build checks using the repository’s configured commands. Do not weaken security, assertions, or tests to make a check pass. Never claim a check passed unless it was actually executed; report unavailable commands and failures accurately.

11. **Review and report.** Inspect the final diff for accidental files, duplicated behavior, authorization gaps, secret exposure, unsafe input handling, and inconsistent responses. Report changed files, checks performed and their exact results, assumptions, and unresolved issues. Stop and ask the user when an unresolved issue requires a product or security decision.

## Completion criteria

The endpoint is complete only when its acceptance criteria are covered, input is validated, authentication/authorization and ownership are enforced server-side, business logic is outside controllers, expected errors follow project conventions, relevant tests and available static checks have been run, and the final diff has been reviewed.
