# API Reference

NestJS 12 REST API. **Verified against `apps/api/src/` on 2026-10-26.**

- **Base URL (dev):** `http://<host>:3005` — but `main.ts` defaults `API_PORT` to
  **3001**. Set `API_PORT=3005` in `apps/api/.env`; the mobile client assumes 3005.
- **Prefix:** every controller spells out `api/v1/...` itself. There is no global
  prefix and no `enableVersioning()`.
- **Auth:** `Authorization: Bearer <jwt>` on everything except `/auth/*` and `/`.
- **CORS:** `app.enableCors()` with no options — all origins allowed.
- **Validation:** global `ValidationPipe({ transform: true, whitelist: true })`.
  Properties without a `class-validator` decorator on the DTO are **silently
  stripped** from the body.

The canonical client for all of this is
[`packages/api-client`](../../packages/api-client/src/index.ts) — prefer adding a
method there over calling `fetch` anywhere else.

---

## Who can reach you (PRO-8)

Login only (an emergency token is refused). `GET /api/v1/trusted-contacts/review` → `{ alertsIncludePosition, contacts: [{ id, name, state: ok|soon|overdue, dueAt, lastConfirmedAt, profileFields, profilePaused }], needReview }`. `POST /api/v1/trusted-contacts/:id/reconfirm` → 204 (404 for someone else's, a removed one, or one who has not agreed). `POST /api/v1/trusted-contacts/reconfirm` → `{ confirmed }`. `GET /profile/sharing` rows also carry `paused`. See `specs/CONSENT_RECONFIRMATION.md`.

## The cancel PIN and the countdown (DET-8)

`POST /api/v1/settings/cancel-pin` `{ enabled, password }` (login only, 5 a minute, 204; 403 and nothing changed if the password is wrong): records that a cancel PIN is set, so a
manual SOS may ask for a countdown of up to **10 s** instead of 3. The PIN never reaches the server and the flag is in no response. `POST /incidents/:id/cancel` and `POST /sos/cancel`
accept an optional body `{ duress?: boolean }` and answer identically either way; see `specs/DURESS.md`. A contact's `POST /notifications/:attemptId/receipt` also returns `duress` (true only for
their own alert raised under duress).

## Battery on journey positions (RES-15)

`POST /api/v1/safety-sessions/:id/location` snapshots may carry `batteryPct` (0-100, or null: absent while charging). The server keeps the newest fix's reading
on the journey; it is used only by the phone-went-quiet watchdog (`specs/BATTERY_WATCHDOG.md`) and appears in no response and no timeline. `GET /config` also
returns `battery_watchdog` (default false).

## Feature switches (PLAT-6)

`GET /api/v1/config?installId=<8-128 chars>` (public, `no-store`): `{ flags: { shake_trigger, voice_trigger, crash_trigger }, fetchedAt }` for that install.
503 if the flags cannot be read (never the defaults). Nothing about the caller is stored. Flags are changed with `pnpm --filter api flag:set`, not
over HTTP. See `specs/KILL_SWITCH.md`.

## Medical details re-check (PRO-6, rule 7)

`GET /api/v1/settings` also returns `medicalEnteredAt: { bloodType, allergies }` (ISO time, or null when unknown or not set): read-only, and
**never sent back** (the API refuses it with 400; the client strips it). `POST /api/v1/settings/medical/confirm` (login only) marks the saved values
as checked today without changing them. A value's date moves when it changes, is cleared when it is cleared, and is kept when the same value is
re-saved. The incident timeline (`GET /incidents/:id/timeline` and the export) now includes `kind: 'session'` entries for the journey it came from,
with positions as one `POSITIONS_SHARED` line (a count and precision, no coordinate).

## Emergency profile sharing (PRO-6)

All login-only (never an emergency token) and **404 until `PROFILE_SHARING_REGIONS` lists a region** (empty by default). `GET /api/v1/profile/sharing`
(who may read which field), `PUT /api/v1/profile/sharing/:contactId` (`{ fields: ('bloodType'|'allergies')[] }`, replaces the set, `[]` = none; only a
linked, agreed contact), `DELETE /api/v1/profile/sharing` (stop everyone, 204, nobody is told), `GET /api/v1/profile/access` (reads of the owner's
profile: viewer, incident, field names, time; never values). `GET /api/v1/incidents/:id/profile`: a linked contact's read; **404 for every reason it
may not answer** (market off, rehearsal, not linked or agreed, not alerted, has not pressed "I'm responding", withdrew, outside the 2 h tail, cancelled,
nothing granted). Returns `{ from, fields: [{ field, value, enteredAt }], notVerified: true }` and records a `ProfileAccess` row. The device receipt (`POST /notifications/:attemptId/receipt`) now also returns `incidentId`, and an `acknowledged` receipt records which contact is responding (the profile opens only for that). See `specs/EMERGENCY_PROFILE.md`.

## Health

### `GET /`

Public. Returns the string from `AppService.getHello()`. Used by the e2e suite as
a liveness check.

---

## Authentication — `/api/v1/auth`

Public. Login and signup return a signed JWT (`{ email, sub: userId }`, **1-hour
expiry**, HS256, secret from `JWT_SECRET`) **and a `refreshToken`** (opaque, 90 days sliding, 1 year absolute) that renews it: see `specs/SESSIONS.md`. Passwords are hashed with **argon2id**.

`POST /api/v1/auth/refresh` `{ refreshToken }` → `200 { token, refreshToken }` (the old refresh token is used up); every failure is one 401; replay after a 30 s grace revokes the whole login. `POST /api/v1/auth/logout` `{ refreshToken }` → `204`, always. Both are public (the refresh token is the credential) and throttled to 20 a minute.

### `POST /api/v1/auth/login` → `200 OK`

```json
{ "email": "josim@example.com", "password": "password" }
```

| Field      | Rules                      |
| ---------- | -------------------------- |
| `email`    | `@IsEmail`, `@IsNotEmpty`  |
| `password` | `@IsString`, `@IsNotEmpty` |

Response:

```json
{
  "token": "eyJhbGciOi...",
  "user": { "id": "uuid", "email": "josim@example.com", "fullName": "Josim" }
}
```

Errors: `401` `Invalid credentials` (same message for unknown email and wrong
password — deliberate, do not make it specific), `400` on validation failure.

### `POST /api/v1/auth/signup` → `201 Created`

```json
{
  "email": "new@example.com",
  "password": "atleast6",
  "fullName": "New User",
  "name": "New User"
}
```

| Field      | Rules                                     |
| ---------- | ----------------------------------------- |
| `email`    | `@IsEmail`, `@IsNotEmpty`                 |
| `password` | `@IsString`, `@MinLength(6)`              |
| `fullName` | `@IsString`, `@IsOptional`                |
| `name`     | `@IsString`, `@IsOptional` — legacy alias |

Both `fullName` and `name` are accepted; the service resolves
`fullName || name || 'User'`. The client sends both. Response shape matches login.

Errors: `400` `User with this email already exists`.

> No email verification, no password reset, no refresh token, no rate limiting,
> and `MinLength(6)` is the only password rule. See
> [SECURITY_AND_PRIVACY.md](SECURITY.md).

---

## Settings — `/api/v1/settings`

`@UseGuards(JwtAuthGuard)` at the controller level. Always scoped to the caller;
there is no way to read another user's settings.

### `GET /api/v1/settings` → `200 OK`

Composed from the flat `User` row plus its `TrustedContact[]`:

```json
{
  "personalInfo": {
    "fullName": "Josim",
    "bloodType": "O+",
    "allergies": "None"
  },
  "trustedContacts": [{ "id": "uuid", "name": "Mom", "phone": "111-222-3333" }],
  "security": {
    "locationSharingEnabled": true,
    "shareLocationOnSos": true,
    "sendSmsOnSos": false,
    "shakeToSosEnabled": true,
    "voiceActivationEnabled": false,
    "accidentDetectionEnabled": false
  }
}
```

`bloodType` and `allergies` are nullable columns coerced to `""`.

Errors: `404` `User not found` (a valid token for a deleted user), `401` without a token.

### `PUT /api/v1/settings` → `200 OK`

Accepts the same shape; all three sections are optional, and within
`personalInfo` / `security` any subset of fields may be sent (`undefined` fields
are skipped by Prisma). Returns the full re-read settings object.

```json
{
  "personalInfo": {
    "fullName": "Josim",
    "bloodType": "O+",
    "allergies": "Penicillin"
  },
  "security": { "shakeToSosEnabled": false },
  "trustedContacts": [{ "name": "Mom", "phone": "111-222-3333" }]
}
```

**Two behaviors to know before you call this:**

1. The handler is typed `@Body() body: any`, so it **opts out of the global
   ValidationPipe**. Garbage in this body reaches Prisma. ([KI-7](../audit/KNOWN_ISSUES.md))
2. If `trustedContacts` is present, the service **deletes every contact and
   recreates the array**, outside a transaction. Contact `id`s change on every
   save, and a crash between the two statements leaves the user with **no
   emergency contacts**. Omit the key entirely to leave contacts untouched.

---

## Hazard Reports — `/api/v1/hazard-reports`

`@UseGuards(JwtAuthGuard)` at the controller level. Replaces
`/api/v1/danger-zones`, which is **gone, not deprecated** — the shape is
incompatible and there is no transitional alias ([ADR-0010](../adr/0010-hazard-reports-replace-danger-zones.md)).

A hazard report is an observation about a **condition**, with a source, an age,
an expiry and a confirmation count. There is no `severity`, and adding one back
is rejected on sight.

### `GET /api/v1/hazard-reports` → `200 OK`

Live reports from all users, newest first (`reportedAt desc`). Expired reports are
never returned.

| Query  | Default | Max   |
| ------ | ------- | ----- |
| `take` | `50`    | `200` |

```json
[
  {
    "id": "uuid",
    "type": "POOR_LIGHTING",
    "source": "COMMUNITY",
    "description": "Streetlight out on the footbridge",
    "coordinates": {
      "latitude": 51.5074,
      "longitude": -0.1278,
      "accuracyMetres": 12.5
    },
    "reportedAt": "2026-10-26T12:00:00.000Z",
    "expiresAt": "2026-11-25T12:00:00.000Z",
    "confirmationCount": 4,
    "influencesRouting": true
  }
]
```

- `coordinates` are **real latitude and longitude**. `accuracyMetres` is `null`
  when the reporting device did not know — render that as unknown, never as a
  precise point.
- `confirmationCount` is derived from `HazardConfirmation` rows, not a stored
  counter, so it cannot drift.
- `influencesRouting` is the server's verdict: a `COMMUNITY` report needs
  `HAZARD_CONFIRMATION_FLOOR` (3) confirmations; a verified source needs none.
  **Clients must not recompute it** — the floor is policy and lives in one place.
- Still no distance filter. A proximity query needs the device's own location,
  which does not exist yet.

### `POST /api/v1/hazard-reports` → `201 Created`

```json
{
  "type": "POOR_LIGHTING",
  "description": "Streetlight out on the footbridge",
  "latitude": 51.5074,
  "longitude": -0.1278,
  "accuracyMetres": 12.5
}
```

| Field            | Values                                                                                                                                                                |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `type`           | `POOR_LIGHTING` \| `OBSTRUCTED_PATH` \| `BROKEN_INFRASTRUCTURE` \| `UNSAFE_CROSSING` \| `THEFT_REPORTED` \| `HARASSMENT_REPORTED` \| `AGGRESSION_REPORTED` \| `OTHER` |
| `description`    | string, 1–280 chars, **no links, email addresses or phone numbers**                                                                                                   |
| `latitude`       | required, valid latitude                                                                                                                                              |
| `longitude`      | required, valid longitude                                                                                                                                             |
| `accuracyMetres` | optional, 0–10000                                                                                                                                                     |

> **The client sets the location, and must.** The predecessor generated it on the
> server — `` top = `${48 + Math.random() * 4}%` `` — so every report described a
> place nobody had been to. Coordinates are now required and validated; a request
> without them is a `400`, and `severity` is a `400` because the DTO has no such
> field and the pipe uses `forbidNonWhitelisted`.

`userId` comes from the JWT. `source` defaults to `COMMUNITY`; it cannot be set by
a client. `expiresAt` is derived from a per-type TTL (`HAZARD_TTL_DAYS`).

### `POST /api/v1/hazard-reports/:id/confirm` → `201 Created`

Records that a second person has observed the same condition, and re-arms
`expiresAt` from now. Returns the updated report.

| Status | When                                     |
| ------ | ---------------------------------------- |
| `404`  | No such report                           |
| `409`  | The reporter confirming their own report |
| `409`  | This user has already confirmed it       |
| `400`  | `:id` is not a UUID                      |

One row per `(reportId, userId)`, enforced by a unique constraint, so repeated
presses cannot inflate a count.

Not implemented: update, delete, dispute, moderation, proximity query.

---

## AI — `/api/v1/ai`

Guards are applied **per route** here (not at the controller), though all three
are currently guarded. Backed by Google Gemini (`@google/genai`,
`gemini-1.5-flash`) with `process.env.API_KEY`.

**Every endpoint degrades gracefully.** With no key, a parse failure or a thrown
error, it returns a hardcoded fallback and still answers `200`. This is intentional
— never make an emergency feature depend on an LLM round-trip. Preserve it.

### `GET /api/v1/ai/fake-call-script` → `200 OK`

```json
{
  "callerName": "Maya",
  "script": ["Hey! Where are you?", "I'm just around the corner…", "Hurry up!"]
}
```

Fallback: `{ "callerName": "Friend", "script": ["Hey, are you there?", …] }`

### `GET /api/v1/ai/self-defense-tips` → `200 OK`

```json
["Yell 'FIRE!' to get attention.", "Run towards a populated, well-lit area."]
```

An array of strings — the model is asked for `{ tips: [...] }` and the service
unwraps it. Fallback: `["Yell for help!", "Run away if possible!", "Aim for vulnerable spots."]`

### `POST /api/v1/ai/safety-chat` → `200 OK`

```json
{ "message": "I'm walking home alone at night", "history": [] }
```

Response: `{ "response": "…" }`

| Field     | Values                                                                     |
| --------- | -------------------------------------------------------------------------- |
| `message` | required, 1–2000 chars                                                     |
| `history` | optional, ≤20 turns, each `{ role: 'user' \| 'model', parts: [{ text }] }` |

> `history` is accepted by both the client and the service and then **never used**
> — the prompt is built from `message` only, so the assistant has no memory within
> a conversation. ([KI-14](../audit/KNOWN_ISSUES.md))

> The body had no DTO until now, so the global pipe skipped it entirely and an
> unbounded `message` went straight into a metered Gemini call. The length and
> history limits above are the spend bound.

The user message is interpolated directly into the prompt string, which is a
prompt-injection surface; it is low-impact today (the output is only displayed)
but matters once the assistant can act.

---

## Errors

Standard NestJS exception shape:

```json
{
  "statusCode": 400,
  "message": ["email must be an email"],
  "error": "Bad Request"
}
```

`message` is a **string** for thrown `HttpException`s and an **array of strings**
for validation failures. `ApiClient.handleResponse` reads `error.message` and
falls back to `HTTP error! status: ${status}`, so an array arrives at the UI
stringified — worth normalising with an exception filter.

| Code  | When                                                |
| ----- | --------------------------------------------------- |
| `400` | Validation failure, or duplicate email on signup    |
| `401` | Missing/invalid/expired token; bad credentials      |
| `404` | `GET /settings` for a user id that no longer exists |
| `500` | Unhandled — e.g. database unreachable               |

There is no global exception filter, no request logging, and no correlation id.

---

## Endpoints the product needs but does not have

Tracked in [ROADMAP.md](../product/ROADMAP.md); listed here so nobody looks for them twice.

| Planned                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Purpose                                                                                   |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| `POST /api/v1/sos`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Record an incident, fan out to contacts — the real SOS ([KI-3](../audit/KNOWN_ISSUES.md)) |
| `POST /api/v1/journeys`, `PATCH /…/location`, `GET /j/:token`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Real Follow Me with a public tracking link                                                |
| `POST /api/v1/check-ins`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Server-side timer so a dead phone still escalates                                         |
| `POST /api/v1/hazard-reports` takes only `type` (a condition of a place), `latitude`, `longitude` and an optional `accuracyMetres`: **no free text** (a `description` is a 400) and **no theft, harassment or aggression type**. A new account (under 3 days), more than 3 reports an hour or 10 a day, gets 403 or 429; a duplicate within 50 m returns 409 with the existing report. `POST /api/v1/hazard-reports/:id/confirm` takes the confirmer's `latitude` and `longitude` (must be within 200 m; not stored). `POST /api/v1/hazard-reports/:id/flag` takes a `reason` from a fixed list; three different people hide a report. See [`../specs/HAZARD_MODERATION.md`](../specs/HAZARD_MODERATION.md). |

`GET /api/v1/hazard-reports/nearby?lat&lng&radius` | Proximity query (needs the device's own location) |
| `POST /api/v1/devices` | Push token registration |
| `POST /api/v1/auth/refresh`, `/forgot-password` | Session and account recovery |
| `GET /api/v1/me` | Identity without the whole settings payload |

## Journey links (1.11)

| Endpoint                                           | Auth                            | Notes                                                                                                                                                                                                                                                                             |
| -------------------------------------------------- | ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/v1/safety-sessions/:id/links`           | JWT                             | Mint a link: `{ expiresInMinutes?: 15–10080, pin?: "4–8 digits" }`. Returns `path` (`/j/<token>`) **once**; only a SHA-256 of the token is stored. Max 5 live links per journey. Lumo sends nothing (`sentByLumo: false`).                                                        |
| `GET /api/v1/safety-sessions/:id/links`            | JWT                             | Every link with `viewCount`, `lastViewedAt`, `live`, `hasPin`. Never the token.                                                                                                                                                                                                   |
| `DELETE /api/v1/safety-sessions/:id/links/:linkId` | JWT                             | Revoke. Idempotent; unknown id is 404.                                                                                                                                                                                                                                            |
| `GET /api/v1/j/:token`                             | token (+ optional `x-link-pin`) | The link holder's view: exact keys `who, status, expectedArrivalAt, location, asOf, canRespond, responding`. Unknown, expired and revoked are one 404; a missing or wrong PIN is 401 `{ pinRequired }`. `Cache-Control: no-store`. The PIN locks the link after 10 wrong guesses. |
| `POST /api/v1/j/:token/respond`, `/unrespond`      | token (+ PIN)                   | "I'm responding": recorded as someone holding the link, halts or resumes escalation. Only while an incident is active.                                                                                                                                                            |

When a journey ends (arrived, cancelled, expired or closed), every link of it is capped to expire 30 minutes later, so a contact who opens one just
after still reads "This journey has ended" and then it stops working. A link already shorter is left alone.

The app reaches the three owner endpoints through `ApiClient.createJourneyLink / listJourneyLinks / revokeJourneyLink`. It builds the shared URL
from `EXPO_PUBLIC_WEB_URL` + the returned `path`.

## Practice (1.12a)

`GET /api/v1/hazard-reports/nearby?lat&lng[&radiusM][&limit][&cursor]` (signed-in): live reports within a radius (default 2 km, 100 m to 10 km), newest first with an opaque cursor, each with `distanceM`, `ageMinutes` and a `confidence` label (`verified`, `confirmed`, `unconfirmed`), plus `truncated` and `nextCursor`. A label, never a score. See [`../specs/HAZARD_NEARBY.md`](../specs/HAZARD_NEARBY.md).

`POST /api/v1/sos` accepts `mode: "practice"`. The incident it returns has `mode: "practice"` and every attempt has `simulated: true`; nothing
is sent, queued or costed, and the ledger is the simulated one (`SIMULATED_FAILURE` marks the example failure). `duress: true` is still refused.
Every incident view now carries `mode` and each attempt `simulated` (false for a real one).

## Late SOS (1.13a)

`POST /api/v1/sos` accepts an optional `detection` object (the record of how an automatic trigger decided: signals, model and version, confidence, thresholds, whether the person was asked first; see [`../specs/DETECTION_RECORD.md`](../specs/DETECTION_RECORD.md)). It is **rebuilt from a whitelist and anything malformed is dropped, never an error**, so it can neither fail nor delay an SOS. It is returned as `detection` on `GET /api/v1/incidents/:id` to the owner's login only, never to an emergency token.

`POST /api/v1/sos` accepts `elapsedSeconds` (integer ≥ 0): how long ago the press was, measured on the device. The server derives the press
time from its own clock. If the countdown has already passed it dispatches at once. Over 6 hours: `400 { message, tooLate: true }`, nothing
sent. The incident view carries `lateBySeconds` (0 for an ordinary SOS), and any message to a contact says so from two minutes.

`POST /api/v1/sos/cancel` (header `Idempotency-Key`, login or emergency token): cancel a press by the key it was made with, for a device that
cancelled while offline. Existing and still counting: cancelled. Not yet arrived: the incident is made already cancelled under that key, so a
late arrival is a replay of a cancelled incident and sends nothing. Already gone out: **200 with the incident as it really is** (not
`CANCELLED`), not a 409, because the device has no incident id to ask for. Another user's key: 409.

## Incident history (1.15a)

`GET /api/v1/incidents` (login only): the caller's incidents, newest first. Query: `limit` (1–50, default 20), `cursor` (the `nextCursor` of the
previous page), `mode` (`real`, the default, or `practice`: rehearsals only). Each row: id, mode, state, outcome, trigger, times,
`lateBySeconds`, and counts of contacts tried/reached/failed, with **no names**. `GET /api/v1/incidents/:id/timeline` (login only): the
incident and every state change and attempt event in order, with contact names and **no coordinate or phone number**; viewing is not audited, and `?format=` is
refused (400). `POST /api/v1/incidents/:id/export` with `{ format: 'csv' | 'json', password }` downloads it: the account password is re-checked by
the server (403 if wrong, which is not a 401 and does not end the session), the export is written to `AuditLog` as `incident.timeline_exported`
and a refusal as `incident.timeline_export_refused` (the password is never stored), and it is limited to 5 a minute. An emergency token is refused (401) on both. See `docs/specs/INCIDENT_HISTORY.md`.

## Evidence (PRO-2, PRO-4) — built, off by default

All signed-in routes. Storage is an S3-compatible bucket (`EVIDENCE_S3_*`) and a separate `EVIDENCE_KEK`; with either missing every route answers `503` and nothing is recorded. `EVIDENCE_CAPTURE_ENABLED` must be `true` to open an item (`403` otherwise). **There is no delete route.**

`POST /api/v1/evidence` `{ startedAt, incidentId? }` — open an item (refused during a duress incident, KI-28). Returns `{ id, status, kind }`; `kind` is `video` only.
`PUT /api/v1/evidence/:id/chunks/:seq` `{ dataBase64, sha256 }` — one chunk (1 byte to 512 KiB). `422` if the hash does not match; `409` if a different chunk already holds that position or the item is sealed; `503` if the stored object could not be read back and verified. `verified: true` is returned only after the server read the stored object back, decrypted it and the hash matched.
`POST /api/v1/evidence/:id/seal` `{ chunkCount }` — close the item. Returns `missing` (every position below `chunkCount` that is not verified) and `complete`.
`GET /api/v1/evidence/:id/chunks/:seq` — the owner reads a verified chunk back. Logged.
`GET /api/v1/evidence/:id/access-log` — `{ action, outcome, at }` for every read and every refused attempt by anyone else. Another account's item is always `404`, and the attempt is logged.

`GET /api/v1/evidence/:id/integrity-report` — the Evidence Integrity Report (PRO-3): per-chunk hashes and times, `upload.missing` and `upload.storedButNotVerified`, `complete` (true only for a sealed item with every position verified), a manifest hash, the access history including refusals, and a fixed notice that a hash shows a chunk is unchanged since verification and says nothing about authorship, authenticity in law or admissibility. Reading it is logged.
`POST /api/v1/evidence/:id/export` `{ confirmed: true }` — PRO-8/REC-1. `400` unless `confirmed` is `true`: an export is a copy outside Lumo's access control and retention, so the person confirms at that moment. Returns the report with the confirmation stamped in; chunks are read one by one through `GET .../chunks/:seq`. Logged as `export`.
`POST /api/v1/evidence` also takes an optional `country` (ISO, from the device's current location); it fixes the keeping window from the market profile (`privacy.retention.videoDays`, else 90 days as a placeholder, KI-137).

Retention (PRO-5) is not an endpoint: `pnpm --filter api evidence:purge [--dry-run]` deletes evidence past its window unless flagged, objects first then rows. It does nothing unless `EVIDENCE_RETENTION_ENABLED=true`.

## Entitlements (PLAT-10)

`GET /api/v1/entitlements` (signed in) — `{ plan, planLabel, enforced, limits: { trustedContacts }, features, notIncluded, billing: { provider, canPurchase }, alwaysFree }`. Read-only: nothing buys or changes a plan. With `ENTITLEMENTS_ENFORCE=true`, `PUT /api/v1/settings` answers `403 { code: 'PLAN_LIMIT' }` when a Free account would grow its trusted contacts past 3 (a list already larger is kept and only refused for growing). Plans are granted by hand: `pnpm --filter api plan:grant <email> <free|plus|family|business> [--days N] --reason "..."`. See [`../product/MONETIZATION.md`](../product/MONETIZATION.md).

## Safety places (PREV-4)

`GET /api/v1/safety-places/nearby?lat&lng[&radiusM][&kind][&tier][&limit]` (signed in) — places near a point, **nearest first (never ordered by tier)**, each with `tier`, `tierLabel`, `verifiedAt`, `source`, `kindLabel`, `distanceM`, and a list-level `disclaimer`. Read-only: no route adds, changes or removes a place; entries arrive through `pnpm --filter api places:import <file.json> [--dry-run]`. See [`../specs/SAFETY_PLACES.md`](../specs/SAFETY_PLACES.md).

Hazard review digest: `pnpm --filter api hazards:review --digest [--max-age-hours 24]` prints counts only and exits 3 when a hidden report has waited longer than the limit, so a scheduler or monitor can alert on it.

## Operator console (PLAT-13)

A separate operator-authenticated surface under `/api/v1/admin/*`, behind `OperatorAuthGuard`. Operator tokens are signed with a key derived from but different to `JWT_SECRET`, so a user token is refused here and an operator token is refused at user routes. Operators are `OperatorAccount` rows made by `pnpm --filter api operator:add <email> <viewer|reviewer|operator|owner>` (never over HTTP); sign-in needs password **and** a TOTP code.

- `POST /api/v1/admin/auth/login` `{ email, password, totp }` (public) → `{ token, role, email }`.
- `GET /api/v1/admin/me` → the signed-in operator.
- `POST /api/v1/admin/operators`, `POST /api/v1/admin/operators/:id/disable` (owner) — manage operators, audited.
- `GET /api/v1/admin/hazard-review/queue` (reviewer), `GET .../digest` (viewer), `POST .../:id/restore`, `POST .../:id/remove` (reviewer) — thin transport over the built `hazard-reports/review.ts`; the operator is the named reviewer and every decision is in the `AuditLog`. The queue never carries the reporter, and no admin route can disable the SOS or read a user's live location, medical data or evidence.
