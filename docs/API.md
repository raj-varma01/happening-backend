# API reference

Base URL: `/api/v1`

Successful responses use `{ "data": ... }`, except the health response. Errors use `{ "error": { "code": "...", "message": "..." } }`. Dates are serialized as ISO 8601 strings. Protected routes require `Authorization: Bearer <access-token>`; authentication verifies the JWT and then loads the current user from PostgreSQL. Missing/invalid authentication is `401 UNAUTHORIZED`; a valid user with the wrong role is `403 FORBIDDEN`.

## Common headers and validation

`Content-Type: application/json` is expected for JSON bodies. Request bodies are limited to 100 KB. Unknown body, query, and parameter fields are rejected by strict Zod schemas where a schema is defined. UUID path parameters must be valid UUIDs. Invalid JSON returns `400 INVALID_JSON`, oversized bodies return `413 REQUEST_TOO_LARGE`, and schema failures return `400 VALIDATION_ERROR`.

Every response includes an `X-Request-Id` response header. Unexpected server errors return `500 INTERNAL_SERVER_ERROR` without stack traces or database details.

## Health

### `GET /health`

Authentication: none.

Example:

```bash
curl http://localhost:3000/api/v1/health
```

Response `200`:

```json
{ "status": "ok" }
```

## Authentication

### `POST /auth/register`

Authentication: none. Roles: request may register as `ORGANIZER` or `ATTENDEE`.

Body: `name` string 1–120 characters, `email` email string, `password` at least 8 characters and at most 72 UTF-8 bytes, and `role` equal to `ORGANIZER` or `ATTENDEE`.

```bash
curl -X POST http://localhost:3000/api/v1/auth/register \
  -H 'Content-Type: application/json' \
  -d '{"name":"Ada Organizer","email":"ada@example.test","password":"correct horse battery staple","role":"ORGANIZER"}'
```

Response `201`:

```json
{
  "data": {
    "user": {
      "id": "uuid",
      "name": "Ada Organizer",
      "email": "ada@example.test",
      "role": "ORGANIZER",
      "createdAt": "2026-01-01T00:00:00.000Z",
      "updatedAt": "2026-01-01T00:00:00.000Z"
    },
    "accessToken": "<jwt>"
  }
}
```

Other statuses: `400 VALIDATION_ERROR` or `PASSWORD_TOO_LONG`; `409 USER_EMAIL_CONFLICT`; `429 RATE_LIMIT_EXCEEDED`; `500 INTERNAL_SERVER_ERROR`.

### `POST /auth/login`

Authentication: none. Body: `email` and `password` using the same validation rules. Email is trimmed and lowercased.

```bash
curl -X POST http://localhost:3000/api/v1/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"ada@example.test","password":"correct horse battery staple"}'
```

Response `200` has the same `{ data: { user, accessToken } }` shape as registration. Other statuses: `400 VALIDATION_ERROR` or `PASSWORD_TOO_LONG`; `401 INVALID_CREDENTIALS`; `429 RATE_LIMIT_EXCEEDED`; `500 INTERNAL_SERVER_ERROR`.

### `GET /auth/me`

Authentication: required. Roles: `ORGANIZER` or `ATTENDEE`.

```bash
curl http://localhost:3000/api/v1/auth/me -H 'Authorization: Bearer <jwt>'
```

Response `200`:

```json
{
  "data": {
    "user": {
      "id": "uuid",
      "name": "Ada Organizer",
      "email": "ada@example.test",
      "role": "ORGANIZER",
      "createdAt": "2026-01-01T00:00:00.000Z",
      "updatedAt": "2026-01-01T00:00:00.000Z"
    }
  }
}
```

Other statuses: `401 UNAUTHORIZED`, `404 USER_NOT_FOUND`, `500 INTERNAL_SERVER_ERROR`.

## Events and public discovery

Event bodies use `title` (1–200), required non-empty `description`, required non-empty `location` (maximum 255), integer `capacity` from 1 through 2147483647 inclusive, offset-aware ISO dates `startsAt` and `endsAt`, and `timeZone` (1–64 characters). Description and location are trimmed; omitted, null, empty, and whitespace-only values are rejected on create. On patch they may be omitted, but an explicitly supplied value must be non-empty. The capacity upper bound matches PostgreSQL's signed 32-bit `integer` storage range. The service additionally requires a valid IANA timezone and `endsAt` after `startsAt`. New events are `DRAFT`.

The existing database columns for description and location remain nullable for backward compatibility with older records. API validation enforces the required-field contract for all new writes, so no schema migration is necessary.

### `GET /events`

Authentication: none. Returns only `PUBLISHED` events whose `startsAt` is strictly later than the request time. Query parameters: optional offset-aware `startsAtFrom`, `startsAtTo`, `location` substring, `limit` 1–100 (default 20), and `offset` ≥ 0 (default 0). Date filters are intersected with the upcoming-only condition, so a past `startsAtFrom` cannot include already-started events. `startsAtTo` must not precede `startsAtFrom`.

```bash
curl 'http://localhost:3000/api/v1/events?location=Bengaluru&limit=20&offset=0'
```

Response `200`: `{ "data": { "events": [<event>] } }`. Other statuses: `400 VALIDATION_ERROR`, `500 INTERNAL_SERVER_ERROR`.

### `GET /events/:id`

Authentication: optional. A published event is public. A draft, cancelled, or completed event is visible only to its owning organizer; other callers receive not-found behavior. Parameter: UUID `id`.

```bash
curl http://localhost:3000/api/v1/events/11111111-1111-4111-8111-111111111111
```

Response `200`: `{ "data": { "event": <event> } }`. A public event includes `confirmedBookingCount` and `remainingCapacity`; both count only `CONFIRMED` bookings, so cancelled bookings do not consume capacity. The response does not include attendee identities or booking rows. Other statuses: `400 VALIDATION_ERROR`, `404 EVENT_NOT_FOUND`, `500 INTERNAL_SERVER_ERROR`.

### `GET /events/mine`

Authentication: required. Allowed role: `ORGANIZER`; returns all events owned by the current organizer.

```bash
curl http://localhost:3000/api/v1/events/mine -H 'Authorization: Bearer <organizer-jwt>'
```

Response `200`: `{ "data": { "events": [<event>] } }`. Other statuses: `401 UNAUTHORIZED`, `403 FORBIDDEN`, `500 INTERNAL_SERVER_ERROR`.

### `POST /events`

Authentication: required. Allowed role: `ORGANIZER`. Body: event fields described above; organizer identity comes from the authenticated database user, not the body.

```bash
curl -X POST http://localhost:3000/api/v1/events \
  -H 'Authorization: Bearer <organizer-jwt>' -H 'Content-Type: application/json' \
  -d '{"title":"Launch meetup","capacity":50,"startsAt":"2027-01-10T10:00:00.000Z","endsAt":"2027-01-10T12:00:00.000Z","timeZone":"Asia/Kolkata"}'
```

Response `201`: `{ "data": { "event": <event with status DRAFT> } }`. Other statuses: `400 VALIDATION_ERROR`, `400 INVALID_EVENT_DATES`, `400 INVALID_TIMEZONE`, `400 INVALID_CAPACITY`, `400 INVALID_TITLE`, `401 UNAUTHORIZED`, `403 FORBIDDEN`, `500 INTERNAL_SERVER_ERROR`.

### `GET /events/:id/attendees`

Authentication: required. Allowed role: `ORGANIZER`; the current user must own the event. Parameter: UUID `id`. The response contains only active confirmed registrations, ordered by registration time ascending with attendee ID as a deterministic tie-breaker. A rebooked attendee's timestamp is the new confirmed booking's `createdAt`; cancelled booking rows are excluded.

```bash
curl http://localhost:3000/api/v1/events/11111111-1111-4111-8111-111111111111/attendees \
  -H 'Authorization: Bearer <organizer-jwt>'
```

Response `200`:

```json
{
  "data": {
    "attendees": [
      {
        "attendeeId": "uuid",
        "name": "Ada Attendee",
        "email": "ada.attendee@example.test",
        "registeredAt": "2026-01-01T00:00:00.000Z"
      }
    ]
  }
}
```

An event without active registrations returns an empty `attendees` array. Other statuses: `400 VALIDATION_ERROR`, `401 UNAUTHORIZED`, `403 FORBIDDEN`, `404 EVENT_NOT_FOUND`, `500 INTERNAL_SERVER_ERROR`.

### `PATCH /events/:id`

Authentication: required. Allowed role: `ORGANIZER`, and the current user must own the event. Parameter: UUID `id`. Body: one or more event fields except `status` and `organizerId`; an empty body is invalid. Event dates and timezone are revalidated. When supplied, `capacity` must be an integer from 1 through 2147483647 inclusive. Capacity cannot be reduced below confirmed bookings.

```bash
curl -X PATCH http://localhost:3000/api/v1/events/11111111-1111-4111-8111-111111111111 \
  -H 'Authorization: Bearer <organizer-jwt>' -H 'Content-Type: application/json' \
  -d '{"title":"Updated launch meetup"}'
```

Response `200`: `{ "data": { "event": <event> } }`. Other statuses: `400 VALIDATION_ERROR`, `400 INVALID_EVENT_DATES`, `400 INVALID_TIMEZONE`, `400 INVALID_CAPACITY`, `400 INVALID_TITLE`, `401 UNAUTHORIZED`, `403 FORBIDDEN`, `404 EVENT_NOT_FOUND`, `409 EVENT_CAPACITY_CONFLICT`, `409 EVENT_CONCURRENCY_CONFLICT`, `500 INTERNAL_SERVER_ERROR`.

### `POST /events/:id/publish`

Authentication: required. Allowed role: `ORGANIZER` and owner. Parameter: UUID `id`. Only `DRAFT` events can be published; event validity is checked again.

```bash
curl -X POST http://localhost:3000/api/v1/events/11111111-1111-4111-8111-111111111111/publish \
  -H 'Authorization: Bearer <organizer-jwt>'
```

Response `200`: `{ "data": { "event": <event with status PUBLISHED> } }`. Other statuses: `400 VALIDATION_ERROR`, `400 INVALID_EVENT_DATES`, `400 INVALID_TIMEZONE`, `400 INVALID_CAPACITY`, `401 UNAUTHORIZED`, `403 FORBIDDEN`, `404 EVENT_NOT_FOUND`, `409 EVENT_STATUS_CONFLICT`, `409 EVENT_CONCURRENCY_CONFLICT`, `500 INTERNAL_SERVER_ERROR`.

### `POST /events/:id/cancel`

Authentication: required. Allowed role: `ORGANIZER` and owner. Parameter: UUID `id`. Cancellation is idempotent for an already cancelled event and preserves all booking rows/history.

```bash
curl -X POST http://localhost:3000/api/v1/events/11111111-1111-4111-8111-111111111111/cancel \
  -H 'Authorization: Bearer <organizer-jwt>'
```

Response `200`: `{ "data": { "event": <event with status CANCELLED> } }`. Other statuses: `400 VALIDATION_ERROR`, `401 UNAUTHORIZED`, `403 FORBIDDEN`, `404 EVENT_NOT_FOUND`, `409 EVENT_CONCURRENCY_CONFLICT`, `500 INTERNAL_SERVER_ERROR`.

### `DELETE /events/:id`

Authentication: required. Allowed role: `ORGANIZER` and owner. Parameter: UUID `id`. Deletion is rejected when related bookings exist.

```bash
curl -X DELETE http://localhost:3000/api/v1/events/11111111-1111-4111-8111-111111111111 \
  -H 'Authorization: Bearer <organizer-jwt>'
```

Response `204`: no body. Other statuses: `400 VALIDATION_ERROR`, `401 UNAUTHORIZED`, `403 FORBIDDEN`, `404 EVENT_NOT_FOUND`, `409 EVENT_DELETE_CONFLICT`, `500 INTERNAL_SERVER_ERROR`.

## Attendee bookings

### `POST /events/:id/bookings`

Authentication: required. Allowed role: `ATTENDEE`. Parameter: UUID event `id`; no body is required. The event must be published and not started. Capacity is checked atomically.

```bash
curl -X POST http://localhost:3000/api/v1/events/11111111-1111-4111-8111-111111111111/bookings \
  -H 'Authorization: Bearer <attendee-jwt>'
```

Response `201`:

```json
{
  "data": {
    "booking": {
      "id": "uuid",
      "eventId": "uuid",
      "attendeeId": "uuid",
      "status": "CONFIRMED",
      "createdAt": "2026-01-01T00:00:00.000Z",
      "updatedAt": "2026-01-01T00:00:00.000Z"
    }
  }
}
```

Other statuses: `400 VALIDATION_ERROR`, `401 UNAUTHORIZED`, `403 FORBIDDEN`, `404 EVENT_NOT_FOUND`, `409 EVENT_NOT_BOOKABLE`, `409 EVENT_ALREADY_STARTED`, `409 EVENT_CAPACITY_FULL`, `409 BOOKING_ALREADY_CONFIRMED`, `409 BOOKING_CONCURRENCY_CONFLICT`, `500 INTERNAL_SERVER_ERROR`.

### `GET /bookings/mine`

Authentication: required. Allowed role: `ATTENDEE`. Returns the current attendee’s confirmed and cancelled bookings, newest first.

```bash
curl http://localhost:3000/api/v1/bookings/mine -H 'Authorization: Bearer <attendee-jwt>'
```

Response `200`: `{ "data": { "bookings": [<booking>] } }`. Other statuses: `401 UNAUTHORIZED`, `403 FORBIDDEN`, `500 INTERNAL_SERVER_ERROR`.

### `POST /bookings/:id/cancel`

Authentication: required. Allowed role: `ATTENDEE`. Parameter: UUID booking `id`. Only the current attendee’s confirmed booking can be cancelled; the row is retained with `CANCELLED` status.

```bash
curl -X POST http://localhost:3000/api/v1/bookings/22222222-2222-4222-8222-222222222222/cancel \
  -H 'Authorization: Bearer <attendee-jwt>'
```

Response `200`: `{ "data": { "booking": <booking with status CANCELLED> } }`. Other statuses: `400 VALIDATION_ERROR`, `401 UNAUTHORIZED`, `403 FORBIDDEN`, `404 BOOKING_NOT_FOUND`, `500 INTERNAL_SERVER_ERROR`.

## Dashboards

### `GET /dashboard/organizer`

Authentication: required. Allowed role: `ORGANIZER`. Data includes `totalOwnedEvents`, counts for draft/published/cancelled/completed events, `totalConfirmedBookings`, `upcomingPublishedEvents`, and up to 100 owned `events`. Each event includes `confirmedBookingCount` and non-negative `remainingCapacity`.

```bash
curl http://localhost:3000/api/v1/dashboard/organizer -H 'Authorization: Bearer <organizer-jwt>'
```

Response `200`:

```json
{
  "data": {
    "totalOwnedEvents": 1,
    "draftEventCount": 0,
    "publishedEventCount": 1,
    "cancelledEventCount": 0,
    "completedEventCount": 0,
    "totalConfirmedBookings": 2,
    "upcomingPublishedEvents": [],
    "events": []
  }
}
```

Other statuses: `401 UNAUTHORIZED`, `403 FORBIDDEN`, `500 INTERNAL_SERVER_ERROR`.

### `GET /dashboard/attendee`

Authentication: required. Allowed role: `ATTENDEE`. Data includes `totalBookings`, confirmed and cancelled counts, upcoming confirmed bookings, past confirmed bookings, and cancelled booking history. The dashboard query returns up to 100 newest bookings; temporal grouping uses the current server time.

```bash
curl http://localhost:3000/api/v1/dashboard/attendee -H 'Authorization: Bearer <attendee-jwt>'
```

Response `200`:

```json
{
  "data": {
    "totalBookings": 1,
    "confirmedBookingCount": 1,
    "cancelledBookingCount": 0,
    "upcomingConfirmedBookings": [],
    "pastConfirmedBookings": [],
    "cancelledBookingHistory": []
  }
}
```

Other statuses: `401 UNAUTHORIZED`, `403 FORBIDDEN`, `500 INTERNAL_SERVER_ERROR`.

## Error code reference

| Code                                                                                                 | Meaning                                                                  |
| ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `UNAUTHORIZED`                                                                                       | Missing, malformed, expired, invalid, or no-longer-valid authentication. |
| `FORBIDDEN`                                                                                          | Authenticated user has the wrong role or does not own the resource.      |
| `VALIDATION_ERROR`                                                                                   | Zod rejected a body, query, or path parameter.                           |
| `INVALID_JSON`, `REQUEST_TOO_LARGE`                                                                  | Body parsing or 100 KB body-limit failure.                               |
| `INVALID_CREDENTIALS`, `USER_EMAIL_CONFLICT`, `PASSWORD_TOO_LONG`                                    | Authentication input or registration conflict.                           |
| `EVENT_NOT_FOUND`, `EVENT_STATUS_CONFLICT`, `EVENT_NOT_BOOKABLE`, `EVENT_ALREADY_STARTED`            | Event lookup or event lifecycle conflict.                                |
| `INVALID_EVENT_DATE`, `INVALID_EVENT_DATES`, `INVALID_TIMEZONE`, `INVALID_CAPACITY`, `INVALID_TITLE` | Event business validation failure.                                       |
| `EVENT_CAPACITY_CONFLICT`, `EVENT_CAPACITY_FULL`, `EVENT_CONCURRENCY_CONFLICT`                       | Event capacity or serializable update conflict.                          |
| `EVENT_DELETE_CONFLICT`                                                                              | Related bookings prevent deletion.                                       |
| `BOOKING_NOT_FOUND`, `BOOKING_ALREADY_CONFIRMED`, `BOOKING_CONCURRENCY_CONFLICT`                     | Booking lookup, duplicate active booking, or transaction conflict.       |
| `RATE_LIMIT_EXCEEDED`                                                                                | Authentication rate limit exceeded.                                      |
| `NOT_FOUND`, `INTERNAL_SERVER_ERROR`                                                                 | Unknown route or unexpected server failure.                              |

The public error handler deliberately omits stack traces, Prisma messages, password hashes, tokens, authorization headers, and other sensitive details.
