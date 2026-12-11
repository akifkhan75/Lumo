# Known Issues, Gaps & Technical Debt

**Verified against the code on 2026-10-26.** Every entry below was confirmed by
reading the file named, not inferred. This file supersedes any conflicting claim
in [`archive/PRODUCTION_AUDIT.md`](../archive/PRODUCTION_AUDIT.md).

Agents: read this before planning a feature. It is the difference between
building on something real and building on a prototype.

---

## Severity key

|                | Meaning                                                           |
| -------------- | ----------------------------------------------------------------- |
| 🔴 **Blocker** | A user could be harmed, or the feature is fake while looking real |
| 🟠 **High**    | Blocks a release or a whole feature area                          |
| 🟡 **Medium**  | Real debt; costs time on every change                             |
| ⚪ **Low**     | Cleanup                                                           |

---

## 🔴 KI-3 — SOS notifies nobody

> **Partially addressed — 2026-10-27.** Not fixed. The screen no longer claims otherwise — it says "Nothing has been sent" in those words and offers the phone dialler. `scripts/check-no-fake-success.mjs` fails the build if the old copy returns.

**`apps/mobile/components/EmergencyModal.tsx`**

The emergency screen renders "Emergency Calling…", "Notifying your contacts,
emergency services, and sharing your location", a ring of six contacts and
"Notifying Nearby Volunteers…". None of it happens. There is no phone call, no
SMS, no push, no server call, and no location upload. The contacts in the ring
are a hardcoded array (`Police`, `EMS`, `Mom`, `Security`, `Dad`, `Guard`) — not
the user's `trustedContacts`.

`shareLocationOnSos` and `sendSmsOnSos` are stored in Postgres and read by
`SettingsService`, then **never used by anything**.

This is the highest-stakes item in the repo: a user in danger could believe help
is coming. Until it is implemented, the screen should say it is a demo.

**To fix:** a `POST /api/v1/sos` endpoint that records an incident and fans out to
trusted contacts (SMS via a provider, push, and a shareable live-location link),
plus `expo-location` on the client. The geo model it needed is done (KI-2); the
location provider is not.

---

## 🟡 KI-2 — Real coordinates, still no map and no device location

> **Largely resolved — 2026-10-27.** The data model is fixed; two capabilities it
> depends on are not built, and both are now stated in the UI instead of faked.

**`apps/api/prisma/schema.prisma`, `hazard-reports.service.ts`, `App.tsx`**

`DangerZone` is gone, replaced by `HazardReport`
([ADR-0010](../adr/0010-hazard-reports-replace-danger-zones.md)). It stores
`latitude Float` / `longitude Float` with a nullable `accuracyMetres`, a `source`,
an `expiresAt` from a per-type TTL, and confirmations as one uniquely-constrained
row per person — so `confirmationCount` is derived and cannot drift, and a report
below `HAZARD_CONFIRMATION_FLOOR` is marked as influencing nothing. **`severity` is
removed and must not return.** The migration drops the old table and every row in
it, because a CSS percentage the server generated with `Math.random()` carries no
location and cannot be backfilled.

`DangerZonesController.create` used to fabricate the position of every report:

```ts
const top = `${48 + Math.random() * 4}%`;
const left = `${48 + Math.random() * 4}%`;
```

Coordinates are now required, validated and taken from the request.

**What is still missing, and how it reads in the app:**

- **No map SDK.** _Resolved in 1.5:_ the dashboard has a real map. Reports are still
  **listed** in the Community Hub rather than pinned; pins are Phase 4.
- **No device location**, so submitting a report is **unavailable**: the screen
  says Lumo cannot read the user's position and offers no submit control. Needs
  `expo-location`, which is Phase 1 and also unblocks KI-3.
- **No proximity query.** `GET` is bounded (`take` ≤ 200) but returns reports
  globally, because filtering by distance needs the device's own position too.
- **No moderation.** A report is visible as soon as it is written.

---

## 🔴 KI-1 — The API address is a hardcoded LAN IP

> **Resolved — 2026-10-27.** The base URL comes from `EXPO_PUBLIC_API_URL`, falling back in development to the host serving the JS bundle. The API default port is 3005, matching `.env.example`.

**`apps/mobile/services/apiService.ts:5-6`**

```ts
const LAN_IP = "192.168.100.81";
export const API_BASE_URL = `http://${LAN_IP}:3005`;
```

`EXPO_PUBLIC_API_URL` is defined in `.env.example` and read by nothing. Any new
machine, network or build needs a source edit, and a shipped build points at
someone's home router over plain HTTP.

Compounding it: `apps/api/src/main.ts` defaults `API_PORT` to **3001** while the
client assumes **3005**.

**To fix:** `process.env.EXPO_PUBLIC_API_URL ?? <dev default>`, align the port
default to 3005, and require HTTPS for any non-dev build.

---

## 🟠 KI-4 — Auth state is in memory only

**`apps/mobile/services/apiService.ts`, `apps/mobile/App.tsx`**

The JWT lives in a module-level `let currentToken` and `isAuthenticated` is
`useState(false)` in `App.tsx`. Consequences:

- Every app restart logs the user out — unacceptable for an app you open mid-crisis.
- `handleLogout` flips the boolean but **never calls `setAuthToken(null)`**, so the
  token stays in memory and in the `ApiClient` instance.
- Tokens expire after 7 days (`auth.module.ts`) with no refresh flow and no 401
  handling, so expiry surfaces as a generic "Failed to load application data".
- `AuthScreen.tsx` ships prefilled credentials: `josim@example.com` / `password`.

**To fix:** `expo-secure-store` for the token, a real auth context or restored
session on boot, clear-on-logout, a refresh token, and a 401 interceptor in
`ApiClient`.

> **Partially resolved — 2026-11-12 (Phase 1, milestone 1.0).** The token is kept in
> `expo-secure-store` and restored on launch; logout clears both the in-memory and the
> stored copy; `ApiClient` throws a typed `ApiError` carrying the HTTP status, and only
> a real `401` ends a session — a timeout, a dropped connection or a 5xx does not.
> **Still open:** no refresh token (a 7-day token still expires into a login screen), and
> the prefilled `josim@example.com` / `password` in `AuthScreen.tsx`.
>
> **Resolved — 2026-12-08:** a 1-hour access token with a rotating refresh token that renews it silently, ends with sign-out, and revokes a login whose token is replayed ([`SESSIONS.md`](../specs/SESSIONS.md)); the prefilled credentials are gone from both login screens. Not run on a device; see the limits there.

---

## 🟠 KI-5 — No Prisma migrations exist

> **Resolved — 2026-10-27.** Baseline migration at `apps/api/prisma/migrations/20261027000000_baseline`, verified against a clean postgres:15 with no drift. CI fails if `schema.prisma` and the migration history disagree.

`apps/api/prisma/` contains only `schema.prisma` and `seed.ts`. There is **no
`migrations/` directory**. The schema has only ever been applied with `db push`,
which means no reviewable history and no safe production deploy path.

`archive/PRODUCTION_AUDIT.md` claims "Database migrations are tracked". It is
wrong.

**To fix:** `prisma migrate dev --name init` against a clean database to baseline,
then migrations only.

---

## 🟠 KI-7 — Settings updates are unvalidated

> **Resolved — 2026-10-27.** `UpdateSettingsDto` validates the body; the contact set is replaced inside one transaction. Omitting `trustedContacts` leaves them alone, `[]` clears them.

**`apps/api/src/settings/settings.controller.ts`**

```ts
async updateSettings(@Request() req: any, @Body() body: any)
```

`body: any` opts out of the global `ValidationPipe` — its own source comment admits
"In a real app we'd validate this with DTOs". Every other endpoint has a DTO.

The service also replaces trusted contacts by **deleting all of them and
recreating** (`deleteMany` then `createMany`), which churns primary keys on every
save and is not transactional — a failure between the two leaves the user with
**zero emergency contacts**. For a safety app that is a real hazard.

**To fix:** `UpdateSettingsDto` with nested validation, and an upsert-by-id inside
`prisma.$transaction`.

---

## 🟠 KI-8 — Three features are UI-only mocks

> **Partially addressed — 2026-10-27.** Not fixed. All three carry a `DemoBanner` saying what does not work.

| Feature               | File                       | What is fake                                                                                                                                                                  |
| --------------------- | -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Follow Me             | `FollowMeModal.tsx`        | `shareLink` is the constant `https://lumo.example/follow/jS8fD9kL`. No session is created, no location streamed. "Start Sharing" sets local state.                            |
| Community / Safe Walk | `CommunitySafetyModal.tsx` | `requestStatus` is `useState<'idle'\|'pending'\|'accepted'>`; no backend, no other users.                                                                                     |
| Check-In              | `CheckInModal.tsx`         | The countdown is real and _does_ call `onEmergency()` at zero — but that lands on the mock SOS screen (KI-3), and the timer dies with the screen since it is in-process only. |

Fake Call (`FakeCallScreen.tsx`) and the AI assistant are genuinely wired to the
API and are **not** in this list.

---

## 🟡 KI-6 — `packages/types` is duplicated in the mobile app

> **Resolved — 2026-10-27.** `apps/mobile/types.ts` re-exports `@lumo/types` and declares only the navigation parameter lists.

`apps/mobile/types.ts` is a byte-for-byte copy of `packages/types/src/index.ts`
plus `RootStackParamList` / `SettingsStackParamList`. Both are imported across the
app — `apiService.ts` imports from `@lumo/types`, `EmergencyModal.tsx` from
`../types`. They will drift silently.

**To fix:** re-export from the package and keep only the navigation param lists
locally:

```ts
export * from "@lumo/types";
export type RootStackParamList = {/* … */};
```

---

## 🟡 KI-9 — Insecure secret fallbacks

> **Resolved — 2026-10-27.** `getJwtSecret()` is the only accessor and throws when the variable is missing, under 32 characters, or still an example value. `bootstrap()` calls it before the server binds. Verified against the built container.

`JWT_SECRET` falls back to `'super-secret-default-key'` in **two** places
(`auth.module.ts`, `jwt.strategy.ts`). A deploy that forgets the env var ships a
publicly known signing key and every token is forgeable.

`.env.example` also commits a real-looking placeholder,
`"lumo-super-secret-jwt-key-change-in-production"`.

**To fix:** fail fast at boot via `@nestjs/config` with a validated schema; no
fallback.

---

## 🟡 KI-10 — `login`/`signup` bypass the shared client

`apiService.login` and `.signup` use raw `fetch` and duplicate logic that already
exists in `ApiClient.login` / `.signup`. The duplicate also throws a bare
`new Error('HTTP error')`, discarding the server's message (so "User with this
email already exists" never reaches the user), and leaves a
`console.log('resp', response)` in the hot path.

**To fix:** delete both and call `apiClient.login` / `.signup`.

---

## 🟡 KI-11 — No CI, no API container

> **Resolved — 2026-10-27.** Three CI jobs (verify · no-fake-success · migrations) and `apps/api/Dockerfile`, built and smoke-tested.

No `.github/` directory. `docker/` is an empty directory and there is no
`Dockerfile` for the API, despite a `.dockerignore` at the root.
`docs/archive/PROJECT_AUDIT.md` lists "DevOps: Docker, Docker Compose, GitHub
Actions" as delivered; only `docker-compose.yml` (Postgres only) exists.

**To fix:** a GitHub Actions workflow running `pnpm lint typecheck test` on PRs,
and a multi-stage `Dockerfile` for `apps/api`.

---

## 🟡 KI-12 — Dated Gemini model string

`ai.service.ts` pins `gemini-1.5-flash` in three calls. Worth moving to a current
model and lifting the string into config rather than repeating it.

---

## ⚪ KI-13 — Dead files and directories

> **Resolved — 2026-10-27.** `packages/config`, `packages/validation` and `packages/eslint-config` deleted.

| Path                                                               | Status                                                                   |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------ |
| `packages/config`, `packages/validation`, `packages/eslint-config` | Empty directories. `ARCHITECTURE.md` claimed `packages/config` was real. |
| `docker/`                                                          | Empty                                                                    |
| `/android/` (repo root)                                            | Stray Gradle output; the real project is `apps/mobile/android/`          |
| `metadata.json`                                                    | Leftover AI Studio scaffold, unreferenced                                |
| `apps/mobile/components/settings/SettingsModal.tsx` et al.         | Named `*Modal` but registered as navigator screens — misleading names    |

---

## ⚪ KI-14 — Unreachable AI chat history

`ApiClient.safetyChat(message, history)` and `AiService.safetyChat` both accept a
`history` array, but the service never puts it into the Gemini `contents` — the
prompt is built from `message` alone. Multi-turn context is silently dropped.

---

## ⚪ KI-15 — No accessibility pass

_Update: partly built in 1.14a. A mechanical floor now covers the emergency path, Journey, the dashboard, a contact's alert, Settings and the signed-out screens (role, action label, 44 pt target, contrast, RTL-safe layout), and found and fixed real failures. What a machine cannot judge is KI-131 to KI-135._

No `accessibilityLabel` / `accessibilityRole` anywhere in `apps/mobile`. For an
app used under stress — and sometimes one-handed, in the dark, or by users with
impairments — this matters more than average. Add labels to the SOS button, the
bottom nav and every icon-only control.

---

## New findings — 2026-10-27

Found while writing the specification suite. Full detail and severity rationale in
[`TECHNICAL_AUDIT.md`](TECHNICAL_AUDIT.md).

### 🔴 KI-16 — Unbounded alert and request loop

> **Resolved — 2026-10-27.** The hook clears its error when the feature is turned off and exposes `clearError`; the screen handles each distinct failure once, reading settings through a ref so the effect no longer depends on what it writes.

**`apps/mobile/App.tsx:140-151`.** The effect depends on `userSettings`, and its body
calls `handleSaveSettings`, which calls `setUserSettings(...)` — a new object identity,
so the effect re-runs. `voiceError` never clears (`useVoiceActivation` sets it on error
and only resets inside `startListening`, which is now disabled). Result: an **infinite
`Alert.alert` queue and infinite `PUT /settings`**, triggered by any voice-recognition
error — i.e. in the hands-free safety path.

**Fix:** clear the error after handling it, or gate on a ref. Enable
`react-hooks/exhaustive-deps` as an error so this class is lint-visible (KI-19).

### 🟠 KI-17 — `pnpm typecheck` is a silent no-op

> **Resolved — 2026-10-27.** Every package defines `tsc --noEmit`, both test suites are inside the checked set, and it is a CI gate.

`turbo run typecheck --dry=json` resolves **all 8 tasks to `<NONEXISTENT>`** — no
package defines the script. It exits 0 having checked nothing, while the repo's own
docs instructed using it as a quality gate.

**Fix:** add `"typecheck": "tsc --noEmit"` to every package; make it a CI gate.

### 🟠 KI-18 — `pnpm lint` fails, so it cannot gate CI

> **Resolved — 2026-10-27.** 0 errors. Generated output is no longer linted, and a warning ratchet at 46 stops the count growing.

27 pre-existing errors: unused imports plus 20 × `jest is not defined` in
`jest-setup.js` (missing ESLint jest env). Must be green before CI can enforce it.

### 🟡 KI-19 — `exhaustive-deps` not enforced

> **Resolved — 2026-10-27.** The one `exhaustive-deps` error is fixed. The rule is already an error under `@react-native`; what hid KI-16 was that lint never ran clean enough to read.

Which is why KI-16 was invisible. Enable as an error on the mobile app.

### 🟠 KI-20 — Sensor re-subscription churn

> **Resolved — 2026-10-27.** All three hooks hold their callback in a ref and key their subscription on `enabled` alone. Regression tests assert one subscription across a callback identity change.

`handleActivateEmergency` is keyed on `userSettings` and passed to all three hooks, so
**every settings save** tears down the accelerometer listeners and destroys/restarts
speech recognition — a continuous-listening feature restarted by unrelated state.

### 🟡 KI-21 — Two independent accelerometer subscriptions

`useShakeDetector` and `useAccidentDetector` each sample at 100 Hz and compute the same
magnitude. Battery doubled for no benefit; merge into one subscription, two thresholds.

### 🟠 KI-22 — No API hardening

> **Resolved — 2026-10-27.** helmet, an explicit CORS allowlist (empty by default) and a throttler at 10/s and 120/min. Verified against the running container.

No `helmet`, no `compression`, no `@nestjs/throttler`. `/auth/login` is openly
brute-forceable; `/ai/*` is an uncapped cost vector.

### 🟠 KI-23 — No global exception filter

> **Resolved — 2026-10-27.** `AllExceptionsFilter` returns one shape with a reference id, keeps validation detail, and never returns internals.

Validation returns `message` as an **array**, plain exceptions as a **string**, so
arrays reach the UI stringified. Stack traces may leak.

### ✅ KI-24 — No pagination, no indexes

> **Resolved — 2026-10-27.** Indexes on `TrustedContact(userId)`,
> `HazardReport(userId)`, `HazardReport(expiresAt)`, `HazardReport(reportedAt)`,
> `HazardConfirmation(userId)` and a unique `(reportId, userId)`.
> `GET /hazard-reports` takes `take`, defaulting to 50 and **capped at 200**, so
> the endpoint can no longer return the whole table.

`GET /danger-zones` was an unbounded `findMany` over every row ever created, and the
schema had **no explicit indexes at all** — not even on `reportedAt`, its sole sort key.

### 🟡 KI-25 — No observability

No request logging, no correlation ID, no real health endpoint (`GET /` returns a hello
string), no dashboards. A delivery regression would be invisible.

### 🟡 KI-26 — PII stored in plaintext

Email, full name, blood type, allergies and contact phone numbers. No field-level
encryption.

> **Mostly resolved — 2026-11-13 (Phase 1, milestone 1.2).** Contact **phone and email**, and
> users' **blood type and allergies**, are AES-256-GCM ciphertext bound to model, column and row id
> (`DATA_ENCRYPTION_KEY`, required at boot; versioned format with key ids for rotation). Verified by
> reading the raw columns after the HTTP flow, and by refusing a ciphertext copied into another row.
> **Still plaintext:** the account `email` and `fullName` (not in the spec's list). Legacy plaintext
> is read tolerantly and counted until `db:encrypt-pii` converts it — see KI-47.

---

## 🔴 KI-27 — SOS is unavailable whenever the settings fetch fails

**`apps/mobile/App.tsx`**

`DashboardScreen` fetches settings on mount and then gates the entire screen on the
result:

```ts
if (error || !userSettings) {
  return (
    <ErrorContainer>
      <ErrorText>{error || "An unexpected error occurred."}</ErrorText>
    </ErrorContainer>
  );
}
```

So if the device is offline, the API is down, or the request simply fails, the user
gets an error screen with **no SOS button**. `handleActivateEmergency` also opens
with `if (!userSettings) return;`, so shake and voice triggers do nothing either —
the detectors fire into a no-op.

This inverts the requirement: the emergency path must be _most_ available when the
network is worst. Being offline is a reason to need help, not a reason to be denied
the button.

Found by the `emergency-review` gate (check 3: the SOS path must never block on a
network round-trip) while replacing `DangerZone`. **Pre-existing** — not introduced
by that change, which removed one of the two blocking requests.

**To fix:** render the dashboard and the SOS control from a locally cached
`UserSettings`, treat the fetch as a refresh rather than a precondition, and show a
non-blocking staleness notice instead of an error screen. Settings should never be
on the critical path for a trigger. Pairs with PLAT-4 (the pre-authorised emergency
token) and the Phase 1 local safety engine.

> **Resolved for reachability — 2026-11-12 (Phase 1, milestone 1.0).** The dashboard,
> the SOS control and the phone dialler render from the first frame and no longer
> depend on the settings fetch; a failed or hung fetch shows a non-blocking strip with
> a user-initiated retry, and `ApiClient` now has a 10 s timeout so a hung request ends.
> The emergency screen is also reachable **signed out** (an "Emergency help" control on
> the login screens and the boot screen) and opens with no route params at all.
> **What was deliberately not done:** the cached-settings approach above. It would store
> PII (blood type, contacts' numbers) on the device, which is its own decision. See KI-33
> for the consequence.

---

## Phase 0 status — 2026-10-27

**Resolved:** KI-1, KI-5, KI-6, KI-7, KI-9, KI-11, KI-13, KI-16, KI-17, KI-18,
KI-19, KI-20, KI-22, KI-23, KI-24.

**Partially addressed:** KI-2 (geo model done; no map SDK, no device location) ·
KI-3, KI-8 (labelled in-app as demos, not implemented).

**Still open:** KI-4 (in-memory auth state), KI-10 (login/signup bypass the
shared client), KI-12 (dated Gemini model string), KI-14 (unreachable AI chat
history), KI-15 (no accessibility pass), KI-21 (two accelerometer
subscriptions), KI-25 (no observability), KI-26 (PII in plaintext),
**KI-27 (SOS unavailable when the settings fetch fails — found after Phase 0)**.

KI-21 is deliberately left: DET-4 replaces single-threshold impact detection
with sequence analysis in Phase 3, and merging the two subscriptions now would
be rewritten then. KI-15 is a Phase 1 gate, not a cleanup.

## Hazard reports — 2026-10-27

The `DangerZone` → `HazardReport` replacement landed as its own change after
Phase 0: real coordinates, mandatory decay, per-person confirmations, no
`severity`, one enum spelling everywhere, and a bounded list query (closing the
pagination half of **KI-24**).

Two defects found while doing it, both fixed:

- The **e2e suite built its own looser `ValidationPipe`** — no
  `forbidNonWhitelisted` — so an unknown property was accepted in tests and
  rejected in production. The pipeline is now `configureApp` in
  `src/app.setup.ts`, shared by `main.ts` and the e2e harness.
- **`POST /api/v1/ai/safety-chat` had no DTO.** Its body was an inline object
  type, which `class-validator` cannot see, so the global pipe skipped the
  endpoint entirely and an unbounded `message` went straight into a metered
  Gemini call. It now has `SafetyChatDto` with length and history-depth limits.

### Next

Phase 1 of [`../product/ROADMAP.md`](../product/ROADMAP.md): **device location**
(`expo-location`) and a real map surface, which together finish KI-2 and unblock
**KI-3** (a real SOS, behind the Verified Delivery Ledger) — the product's reason
to exist. Note the split: the map _surface_ is Phase 1, but hazard pins on it
(`PREV-1`, `PREV-2`) are Phase 4, so the map initially shows the user's own position
only.

## Spec gaps found while planning — 2026-11-12

Found while turning the specification suite into an implementation plan. None is a code
defect; each is a place where a spec contradicts another spec, the code, or itself, and
something will later be built on it.

### 🔴 KI-28 — Duress cancel and the recording notice cannot both hold

`PRO-1` and both region profiles set `requiresOnScreenNotice: true`, so a recording must
announce itself. [`EMERGENCY_WORKFLOWS.md`](../specs/EMERGENCY_WORKFLOWS.md) §3 forbids
any recording indicator on the device under duress. Either capture happens without the
legally required notice, or there is no capture during a duress incident. **Needs
counsel.** Default until answered: **no capture during a duress incident.** Gates Phase 2.

### 🟠 KI-29 — `HazardReport.description` is required free text (**closed 2026-12-08, 4.1:** no free text is accepted or served; old rows keep theirs in the database, unserved)

`PREV-6` prohibits free-text naming of individuals and businesses. The DTO rejects contact
details but not a business name, and the column is a required `String`. Constrain to
structured fields plus a bounded note, with a backfill. Phase 4.

### 🟠 KI-30 — `EscalationPolicy` has no Prisma model

`SafetySession.escalationPolicyId` references it and
[`ESCALATION_POLICY.md`](../specs/ESCALATION_POLICY.md) defines the shape, but
[`DATA_MODEL.md`](../specs/DATA_MODEL.md) never declares the model. Add both together in
the Phase 1 schema milestone.

### 🟠 KI-31 — Background push cannot prove device arrival

The ledger, ADR-0012's context, the `delivery-ledger` skill and the platform matrix all
claimed a provider receipt reaches `DELIVERED`. It does not: a receipt means FCM or APNs
_accepted_ the message. **Corrected 2026-11-12** — provider-side ceiling is `SENT`;
`DELIVERED` needs a device-side receipt. The code does not exist yet, so nothing was
ever recorded wrongly, but the spec would have led to it.

### 🟡 KI-32 — Requirement IDs missing, and orphaned from any spec

ROADMAP items carry no requirement ID (circles; discreet triggers; explainable
notifications; accelerometer consolidation; organisation portals; referral loop;
professional monitoring; dispatch under agreement; public-alert feeds; biometric lock and
stealth mode). **The admin console now has PLAT-13 and the trust page has PLAT-14**
(assigned 2026-12-11; specs: [`OPERATOR_CONSOLE.md`](../specs/OPERATOR_CONSOLE.md),
[`WEBSITE.md`](../specs/WEBSITE.md)). Separately, `RES-10` (live location) has no owning
spec, and 25 further IDs appear in no spec's `Implements` header. IDs are assigned in the
PRD and never minted elsewhere ([`lumo-docs`](../../.claude/skills/lumo-docs/SKILL.md)).

## Found while building milestone 1.0 — 2026-11-12

### 🟠 KI-33 — Hands-free triggers are inert until settings load

With the SOS control no longer gated on the settings fetch (KI-27), the _automatic_
triggers still are: shake, voice and crash detection read `shakeToSosEnabled`,
`voiceActivationEnabled` and `accidentDetectionEnabled` from the fetched settings and
default to off until they arrive. A user who relies on shake-to-SOS and launches the app
with no connection has no hands-free trigger until the fetch succeeds. The dashboard
says so ("Shake, voice and crash triggers are off until your settings load"), so it is
honest, but it is a gap. **To fix:** persist the three trigger flags — not the whole
profile — in the keystore, so the triggers arm from the last known preference. Pairs
with the Phase 1 local safety engine.

### 🟡 KI-34 — `tel:` opening the dialler is unverified on a device

The emergency screen opens the dialler with `Linking.openURL('tel:')`. A bare `tel:`
with no number is assumed to open the dialler on both platforms; that has not been
confirmed on real hardware, and iOS may require a number. The failure is now visible
(a message tells the user to dial their local emergency number) rather than silent, but
whether the success path works is untested. The region-correct number belongs to
Phase 1 milestone 1.8. **To verify:** one Android and one iOS device.

### 🟡 KI-35 — A failed token delete restores an ended session

`tokenStorage.clearToken` reports whether the stored token was removed, and logout does
not act on a `false`. If the keystore refuses the delete, the next launch restores the
session the user just ended. Rare, but it is a logout that silently did not log out.

## Found while building milestone 1.1 — 2026-11-12

Encoding the §6a tables line by line surfaced places where the spec was ambiguous or
contradicted itself. Each was resolved toward never blocking help; none was resolved silently.

### 🔴 KI-36 — The idempotency key cannot merge two separate activations

§7 requires "two triggers within 60 s → one incident". The key is
`sha256(… · floor(triggerAtMs / 60000) · …)`, and a bucket has a boundary: two triggers two
seconds apart that straddle it get **different keys**. The key collapses _retries of one
activation_ (same `triggerAtMs` → same key, whatever the clock skew); it cannot merge distinct
ones. **To fix:** a server-side rule — an open incident absorbs a new trigger from the same user
— in milestone 1.8. Until then the §7 scenario is not met, and the test says so explicitly
rather than passing by a lucky timestamp. The fields were also joined with `+`, which is
ambiguous; they now use U+001F.

### 🟠 KI-37 — `ALL_SETTLED` had no "ladder complete" guard

As written, "none succeeded" fired as soon as the first step's attempts all failed — declaring
`ALL_CHANNELS_FAILED` (a full-screen alarm, on-call paged) while the next step had not been
dispatched. Fixed in code and in §6a: settling needs nothing in flight **and** no step remaining.

### 🟠 KI-38 — Multiple acknowledgers are not modelled

There is no `ACKNOWLEDGED + ACK_RECEIVED` row, so a second contact responding is an
`ILLEGAL_TRANSITION` the caller must treat as benign. Worse, `UNACK_RECEIVED` returns the incident
to its prior state **even if another contact is still responding** — resuming the ladder under
someone who is on their way. **To fix:** the caller must emit `UNACK_RECEIVED` only when no
acknowledgement remains; better, track acknowledgers in the machine. Milestone 1.8.

### 🟠 KI-39 — Session table gaps

`SOS_RAISED` exists only from `ACTIVE`, not from `CHECK_IN_DUE`, `GRACE` or `ESCALATING`; and
`CHECK_IN_DEADLINE_REACHED` has no row from `SUSPENDED`, so a deadline passing offline replays as
a `RECONCILIATION_CONFLICT`. No rows were added. **Creating an incident must never depend on the
session transition succeeding** — an SOS from a graced session still has to dispatch.

### 🟡 KI-40 — `requireAck` has no defined behaviour

`EscalationStep.requireAck` has a default (true) and no semantics. The evaluator carries it
through unchanged. Decide what it means before the notifications module reads it.

### 🟡 KI-41 — A lapsed TTL on an unreceipted push or SMS is `EXPIRED`, which counts as failed

By §6a, `SENT` + TTL on a channel that _could_ have reported is `EXPIRED`; the rollup counts
`EXPIRED` as not reached and the attempt asks for a fallback. For SMS (receipts are
provider-dependent) the message may well have arrived, so the incident can read "couldn't reach
Mum" for someone who was reached, and the fallback sends again. This errs toward more alerts,
bounded by the spend cap. Whether it should be `UNKNOWN` is a product decision.

### 🟡 KI-42 — The rollup is per recipient; the spec says per attempt

§3 reads as per-attempt. With fallbacks that misreports ("push failed, SMS sent" is a recipient
who was reached). The code rolls up per recipient and §3 should say so.

### 🟡 KI-43 — `LOCATION_TIMEOUT` "≤5s elapsed"

Read literally it is a guard that could refuse an early timeout. It has no guard: a skewed clock
must not be able to stall dispatch. The 5 s time box is exported as `LOCATING_TIMEBOX_MS`.

### 🟡 KI-44 — The confirmation floor is still declared twice

`@lumo/safety-domain` now owns `HAZARD_CONFIRMATION_FLOOR` and the API uses it. `@lumo/types`
still exports its own copy, which `apps/mobile` imports. It was left until the mobile milestone-1.0
work (#9) landed, to avoid a lockfile conflict; that has now happened, so it can be done.
**To fix:** point mobile at the shared constant and delete the copy in `@lumo/types`.

## Found while building milestone 1.2 — 2026-11-13

### 🟠 KI-45 — A removed contact's personal data is never purged

Contacts are soft-deleted so the delivery ledger's ids always resolve, but the row keeps its
(encrypted) phone and email indefinitely. Erasing a person's number after removal belongs to the
retention job (milestone 2.11); until it exists, "remove" hides a contact without destroying them.

### 🟠 KI-46 — The erasure flag is a convention, not a privilege boundary

Append-only history refuses `DELETE` unless the transaction ran `SET LOCAL lumo.erasure = 'on'`.
Anything that can open a transaction can set it, so this stops a bug and a careless statement, not a
determined or compromised caller. **To fix:** run the erasure procedure under a separate database
role that alone may delete from those tables, and the app role without it.

### 🟡 KI-47 — Unencrypted legacy values are tolerated on read

A value without the `enc:v1:` prefix is returned as it is and counted
(`PiiCipher.legacyPlaintextReads`), because refusing to read a contact's phone number is worse than
reading it. Nothing writes plaintext. Run `pnpm --filter api db:encrypt-pii --check` (exit 1 if any
remains) on every environment after deploying; CI runs it on a seeded database.

### 🟡 KI-48 — `ConsentRecord.grantedById` is ambiguous for contact consent

Contact consent is granted by the **contact**, who may not be a Lumo user, so `grantedById` cannot be
a user id. The 1.2 tests and the schema comments treat it as the contact's id. The invite flow
(milestone 1.6) must fix what it means before it writes real rows.

### 🟡 KI-49 — No key-loss recovery

`DATA_ENCRYPTION_KEY` loss makes the encrypted columns unrecoverable by design. It must be backed up
separately from the database. Rotation is supported (key ids, `DATA_ENCRYPTION_KEYS_PREVIOUS`) but
no job re-encrypts under a new key yet beyond re-running `db:encrypt-pii` on plaintext only.

## Found while building milestone 1.3 — 2026-11-13

### 🟠 KI-50 — Country and subdivision rely on the platform geocoder (partly fixed in 1.4)

_Update, milestone 1.4:_ the device now reverse-geocodes each fix and `placeFromGeocode` maps it to a country and subdivision; see KI-56. The original problem follows.

#### Original

`@lumo/region-profiles` resolves from a country and subdivision that something else has already
worked out. That something does not exist: the app cannot yet read its position (milestone 1.4),
and even then needs a reverse-geocoder or boundary data. Until it does, the resolver only ever sees
the SIM or account country, so emergency numbers are shown as _unconfirmed_ and regional numbers
(PK 1122) as _possible_. It deliberately does not approximate with bounding boxes: a wrong number
near a boundary is the failure the package exists to prevent. **To fix:** milestone 1.4, with a
source whose accuracy near borders is understood.

### 🔴 KI-51 — The fallback emergency number is unverified

The spec's step 5 ("global safe default") defines nothing. `GLOBAL_DEFAULT` holds `112`, flagged
`verified: false` and labelled unverified. It is a number in code, chosen by the implementation, and
the package makes no claim about where it works. **Needs operations and counsel** to confirm or
replace it before anyone relies on it.

### 🟠 KI-52 — Every emergency number and subdivision mapping is a hypothesis

Both profiles are drafts: `numbersVerified` is false, and the spec itself says counsel and
operations must confirm them. Specifically unverified: that `1122` is **Punjab-only** (and that the
spec's "Punjab" is code `PB`), and that PK has no other regional numbers. A wrong claim here sends
someone to a number that does not answer.

### 🟠 KI-53 — Recording consent is the strictest rule almost everywhere

The US override list has nine states against the spec's own "roughly a dozen", and Pakistan has none,
so any unlisted subdivision resolves to `all-party`. That is deliberate and safe, but it means audio
capture will prompt for consent in places where it may not be required, until counsel supplies the
real per-state rules. No emergency exception is assumed.

### 🟡 KI-54 — "Current fix" is five minutes, and accuracy is ignored

`CURRENT_FIX_MAX_AGE_MS` is five minutes because the spec does not define one. A fix's `accuracyM`
is carried but not used: a fix with a very large error radius near a border could be resolved to the
wrong country by the caller, and nothing here would notice. Decide an accuracy ceiling when the
geocoder exists (KI-50).

### 🟡 KI-55 — Resolution notes are English strings

The uncertainty notes ("Showing Pakistan emergency numbers; we couldn't confirm your location.") are
returned as English text. They need translating — Urdu for PK — under the localisation work
(milestones 1.14 / 6.1), and a native-speaker review like every other safety string.

## Found while building milestone 1.4 — 2026-11-13

### 🟠 KI-56 — The place of a fix depends on an undocumented geocoder

`reverseGeocodeAsync` is documented to return `isoCountryCode` and `region`, but not the _format_ of
`region` (name, abbreviation or code), and it needs the network (assumed, undocumented). Subdivisions
come from an exact-match table for US states and PK provinces; anything else is unknown, which
costs only a "possible" label on a regional number. Unverified on real devices in either country,
and a geocode is reused for a newer fix only within 100 m and 2 minutes (arbitrary, see
`placeTracking.ts`). The region resolver is **not yet wired to the dashboard**, so emergency numbers
still do not use this (milestone 1.8).

### 🔴 KI-57 — A position reaches nobody

Capture and display only. Uploading, the sharing control and the sharing indicator ship together with
sessions (1.10), incidents (1.8) and the recipient page (1.11), so a share can never exist without its
indicator (invariant 4). Until then nothing is stored across a restart either; the durable queue is
1.13. The plan's 1.4 exit ("two devices, one sharing") moved to 1.10/1.11.

### 🟠 KI-58 — The fix is the device's claim

Mock-location settings, indoor or urban-canyon error, and an Android "approximate" grant can all give
a wrong position. Lumo shows the accuracy the device reports and treats a fix with unknown accuracy as
none, but it cannot detect a lying but plausible reading. The "approximate" grant is not distinguished
from a precise one except through the larger accuracy radius.

### 🟡 KI-59 — Permission and watch behaviour is verified in Jest only

Foreground permission flows, `watchPositionAsync` stop-on-blur/background, and the settings deep link
were tested against a mock. Not run on iOS or Android hardware; `expo prebuild` was checked for the
absence of background permissions on Android only. The native project must be rebuilt for the new
plugin.

## Found while building milestone 1.5 — 2026-11-13

### 🟢 KI-60 — The Google map crashed the Android app without an API key (resolved 2026-12-10 by replacing it)

`react-native-maps` uses Google Maps on Android, and creating that map without an API key throws `IllegalStateException: API key not found` in native code, which kills the whole app (uncatchable from JavaScript); with the session saved it then crashed on **every** launch.
Found on a real phone on 2026-12-09 (this entry had wrongly said the map "renders blank"). **Resolved:** the Android map is now MapLibre drawing OpenFreeMap tiles (`components/MapLibreSurface.tsx`), which needs no key and no account. `MapSurface` never creates the Google map on Android (tested), and
iOS keeps Apple Maps, which needs nothing. If the tiles cannot be loaded the map says so in words and the app is unaffected. The earlier interim guard (a "Map not available" panel when no key was configured) was removed because Android no longer touches Google's map. Lesson kept: a release
build must be exercised past sign-in on a device or emulator before it is handed over.

### 🟡 KI-61 — The map shows a third-party view of where the user is

The map's tile requests reveal the viewed area to the tile provider: **on Android that is OpenFreeMap (`tiles.openfreemap.org`), a donation-funded public service**; on iOS it is Apple. Lumo sends them no coordinates itself, only requests for map tiles of the area on screen, which is usually where the person is.
`showsUserLocation` is off so the OS's blue dot is not a second claim. The store privacy declarations (Data Safety / privacy manifest) must mention map tiles before release, and the privacy notice should name the Android provider. **Two more things before launch:** read OpenFreeMap's licence and terms directly (the commercial-use
terms in this spike came from secondary sources), and decide whether to **self-host the tiles** (no third party sees the viewed area, but it costs storage and upkeep) or keep a donation-funded service as a dependency of a safety app. The attribution ("© OpenStreetMap contributors · OpenMapTiles · OpenFreeMap") is on the map and must stay.

## Found while building milestone 1.6 — 2026-11-17

### 🔴 KI-62 — Consent is a shared link, not verified identity

The server cannot tell the contact from the account holder when both can open the same link. A user
who wants to can open their own link and "agree" for someone who never did. The link proves possession,
not identity. Mitigations that need infrastructure which does not exist yet: confirm through the
contact's own number (a one-time code by SMS, milestone 1.7) before consent counts. Until then, treat
"agreed" as the contact's agreement **as far as a shared link can show it**.

### 🟠 KI-63 — Nothing delivers the link

Lumo has no SMS, email or push path until milestone 1.7, so the user must pass the link on themselves.
It can be forgotten, sent to the wrong person, or read by anyone who sees the message. The link is
valid for 7 days, replaceable, and ended by a change of number, but a forwarded link works for whoever
opens it first.

### 🟡 KI-64 — The consent page is a stopgap

A minimal server-rendered page in the API, English only, with no accessibility audit, until `apps/web`
(1.11) replaces it. Its wording is versioned (`v1`) and recorded with each consent.

### 🟡 KI-65 — Old phone numbers are not validated

Numbers saved before E.164 validation may be loose or unparseable. They are kept as stored when sent
back unchanged (so one old contact cannot block every settings save) but are not flagged to the user,
and would not be dialable by a later alert path. A review step belongs with the alert work (1.7/1.8).

### ✅ KI-66 — Safety circles are not built: decided, moved to Phase 5

_Update (2026-11-18): **decided: circles leave Phase 1 and move to Phase 5, with the Family plan.** Nothing in Phase 1 consumes them; they have no requirement ID; and the one place the product already describes them is the Family tier (`MONETIZATION.md`: "shared circles"). The ROADMAP and ARCHITECTURE now say so. What stays: the pure escalation evaluator in `@lumo/safety-domain` already understands a `circle` recipient and expands it from a directory (tested, harmless), and the policy API refuses a circle for now ("no circles yet"). Phase 5 mints the ID, the model and the scoped, expiring membership. A person's trusted CONTACTS (consent, escalation, journeys) are the whole of Phase 1's social graph._ Original text:

The plan listed circles in 1.6, but they have no requirement ID in the PRD, nothing consumes them until
the escalation engine (1.9), and the roadmap rule is not to mint IDs. Deferred to 1.9; the owner should
assign the ID.

## Found while building milestone 1.7a — 2026-11-17

### 🟠 KI-67 — At-most-once has a crash window

A worker claims an attempt before calling the provider. If the process dies after the provider accepted and
before the outcome was written, the attempt stays `QUEUED` and claimed, and at its time-to-live becomes
`EXPIRED` with reason `SEND_OUTCOME_UNKNOWN`. The message may have gone; the ledger says exactly that and the
fallback proceeds. A Twilio callback carrying the attempt id can repair it (it records the acceptance it
implies). Chosen over at-least-once because a duplicate alert is recoverable and a silent lie is not, but it is
not free.

### 🔴 KI-68 — Never run against real Twilio

No account exists. The adapter follows Twilio's documented API and is tested against a stub client and a
signed fake callback only. Unverified against the real service: the exact callback fields, error codes, and
whether a destination without receipts ever reports `delivered`. The plan's exit for 1.7 stays open.

### 🟠 KI-69 — Contacts have no push address

`Device` belongs to a user and a contact is not linked to one. The link must never be inferred from a matching
email or number (it would deliver one person's alerts to whoever registers that address). It can exist only when
a contact claims their invite while signed in, which is not built. Until then push to a contact is ledgered
`NO_ADDRESS`. 1.7b must decide how a contact ever gets an app.

### 🟡 KI-70 — Node 22 is now required

pg-boss 12 needs Node ≥ 22.12 (Node 20 reached end of life in April 2026). CI and the Dockerfile moved to 22.
The image has still not been built (no Docker daemon was available), so the Node bump is unverified there.

### 🟡 KI-71 — The queue shares the database, and has no spend cap yet

A database outage stops sending and recording together. The pg-boss schema is created on boot and needs CREATE
on the database. Fan-out is unbounded until the spend cap (1.7b), though nothing can raise an incident yet.
Counters are in-memory only; real metrics are milestone 1.15.

## Found while building milestone 1.7b (part 1) — 2026-11-17

### 🔴 KI-72 — A worker that claimed first and then failed a lookup would have recorded "outcome unknown" for a message never sent

_Fixed in this milestone and kept here as the reason the order is what it is._ The claim is now taken
immediately before the provider call; lookups, the consent re-check and the configuration check come first.

### 🔴 KI-73 — The daily caps are hypotheses, and a cap too low blocks someone asking for help

PK: 30 SMS and 100 push/web per day; US: 30 SMS, 10 voice, 100 push/web. Nobody has measured how many
messages a real incident needs (contacts × channels × retries × several incidents in a day). They are
generous on purpose, but a user with many contacts and a bad day can reach them. A hit is ledgered, returned
to the caller and must be shown to the user; nothing in the UI shows it yet (1.8).

### 🟠 KI-74 — No per-tenant ceiling

PLAT-5 names per-user **and** per-tenant ceilings. There are no tenants until organisations exist (Phase 4);
only the per-user cap is built.

### 🟠 KI-75 — A queued attempt that is then skipped keeps its reservation

Consent withdrawn between planning and sending leaves the attempt counted against the cap. Conservative (it
slightly over-counts), but it can eat budget during a flurry of withdrawals. Left unreleased on purpose, to
keep the reservation append-only.

### 🟡 KI-76 — With no region profile for the incident, nothing is gated

An `UNRESOLVED` incident region sends on any channel the caller lists (with the strictest known cap). Blocking
everything because the country is unknown was judged worse in an emergency, but it means US SMS rules cannot be
applied to an incident whose region could not be worked out.

### 🟡 KI-77 — Voice has never been placed

No Twilio account. The call parameters and statuses follow Twilio's documentation (fetched, not recalled), but
nothing has been run against the real service, and voice to a US number also needs the registration the
profile marks incomplete.

## Found while building milestone 1.7b (part 2) — 2026-11-17

### 🟠 KI-78 — The app's half of push (built in 1.8c, unproven)

_Update: built — see KI-97 – KI-100._ Original text:

#### The app does not do its half of push

Nothing in `apps/mobile` registers a push token, offers "claim this invite", or posts device receipts and
acknowledgements. So no contact can have a push address, and nothing can reach `DELIVERED` or be acknowledged by
push, until it does (needs `expo-notifications`, a native rebuild, and a deep link into the app). On iOS a
backgrounded app cannot post a receipt until the Notification Service Extension (1.16), so many pushes will settle
"sent, not confirmed" there regardless.

### 🟠 KI-79 — Claiming a link is possession, not identity

Whoever holds an unclaimed link, signed in, can claim it, and the first claim wins. A forwarded link can therefore be
claimed by the wrong person; the contact can withdraw (which clears the link), and the owner sees "agreed" either
way. The same limit as KI-62, now with a push address attached. A one-time code to the contact's own number (SMS,
now possible) would close it.

### 🟠 KI-80 — A push the service accepted for some devices is "sent" for all

One attempt covers every live device of the linked account; accepted-for-one is `SENT`, and a device-side receipt
from any one device is `DELIVERED`. The ledger cannot say which device, or whether the others got it.

### 🟡 KI-81 — Expo receipts are checked once

At ~15 minutes, once (the queue retries only if the service is unreachable). A receipt that is not ready then is not
re-asked; the TTL settles the attempt. Receipt-time `DeviceNotRegistered` is not mapped back to a token (receipts
carry only the ticket id), so a token that died after acceptance is revoked at its next send, not at receipt time.

### 🟡 KI-82 — Expo push has never run

No Expo project or credentials. The API is built to Expo's documentation (fetched, not recalled) and tested against a
stub only.

## Found while building milestone 1.8a — 2026-11-18

### 🟠 KI-83 — With SMS off, an SOS reaches nobody (default changed to ON for new accounts)

_Decided (recommended option): `sendSmsOnSos` now defaults to **on** for new accounts._ **Accounts created before this keep their stored value, and most have `false`**, because the old default was false and nothing distinguishes "never touched" from "chose off". They are not switched on silently. A one-time prompt in the app ("Turn on text alerts?") is not built. Original text:

`sendSmsOnSos` defaults to **off**, and push needs a contact who claimed their invite from a signed-in account (KI-78: the
app cannot do that yet). So a typical user's SOS ends `ALL_CHANNELS_FAILED`, honestly, and the app must then put the dialler
first. Whether SMS should be on by default (it costs money and needs the contact's consent, which we have) is a product
decision, and the answer decides whether the headline feature does anything for most users.

### 🔴 KI-84 — No app side, and nothing sent to anyone real

1.8b (countdown UI, live ledger, trigger wiring, the "all failed" screen, region-correct dialling, emergency-token minting)
is not built. No Twilio or Expo account exists. The plan's two-device exit is open. _(Update 2026-12-08: an Expo account and the project `@akifkhan0375/lumo` now exist and `app.json` carries its id, so the app can ask for a push token. Still missing for real push: `EXPO_ACCESS_TOKEN` on the API, Android FCM credentials, an iOS APNs key. No Twilio account yet. See `audit/PHASE1_EXIT.md`.)_

### 🟠 KI-85 — Without the escalation engine, one plan only

No retry, no next contact on silence, no fallback chain: after the single plan nothing more is coming, so `moreStepsRemain`
is false. A contact who never answers is simply "sent, not confirmed" forever. 1.9 flips this.

### 🟠 KI-86 — The emergency token is wider than the spec's "exactly one action"

It can create, cancel, resolve and read status (ids and states only), because a token that could start an alert but not
stop it would strand someone. A stolen phone with a live token can raise a false alert for up to 30 days unless the token is
revoked. It cannot read contacts, history or location.

### 🟠 KI-87 — A countdown killed with the phone offline is not covered

_Update: built in 1.13b (the press is saved and counted down on the device, retried with the same key, and resumed after a kill); only while Lumo is open — see KI-123._

The server owns the countdown only once the request reaches it. A device that is offline when SOS is pressed counts down
locally and sends on reconnect (1.13); until then it must say so and offer the dialler.

### 🟡 KI-88 — Message times are UTC, and the map link is Google's

A contact's timezone is unknown, so the SMS states UTC. The position is a Google Maps link, which tells Google the
location when opened. A Lumo-hosted page (1.11) replaces it.

## Found while building milestone 1.8b — 2026-11-18

### 🔴 KI-89 — The SOS screen has never run on a device or against a real server

Everything is tested in Jest with the API mocked. The countdown, polling, the dialler for a number (`tel:911` as opposed
to a bare `tel:`, KI-34 still open), the emergency-token lifecycle and resuming after a kill are unverified on iOS and
Android. A native rebuild is needed (it already was, for location, maps and secure-store).

### 🟠 KI-90 — The countdown shown is the device's clock

The server decides when the countdown ends and the screen moves on only when the server says so, so a wrong phone clock
cannot dispatch early or late; but the seconds it shows are counted locally and can disagree with the server's by the
clock's error and the request's latency.

### 🟠 KI-91 — A press while offline sends nothing, and nothing queues it

_Update: built in 1.13b (automatic retry, the offline states and the reminder) and 1.13c (the pre-filled text, which the person sends). Nothing is sent while the app is closed — see KI-123._

The screen says nothing was sent and offers the dialler and "try again" (user-initiated, same key). There is no
automatic send on reconnect, and the pre-filled device SMS fallback is not built (1.13).

### 🟡 KI-92 — Emergency numbers on screen rest on unverified profile data

`911` and `15` come from draft profiles (KI-51, KI-52); the fallback `112` is flagged unverified on screen. The regional
Punjab number is shown as "might work" until the subdivision is confirmed.

## Found while building milestone 1.9 — 2026-11-19

### 🟠 KI-93 — A manual SOS reaches contacts in steps (decided: the first two together)

_Decided (recommended option): the derived plan alerts the **first two contacts together**, then the rest one at a time._ A stored plan can say anything; the app still has no screen to set one (KI-95). A journey's missed check-in still tries one contact first, on purpose. Original text:

By the spec's own design the ladder runs contact → contact with a timeout (120 s), so the **second contact is not alerted for up to
two minutes** unless the first step's attempts all fail. Before 1.9 every contact was alerted at once. A person pressing SOS may
reasonably expect everyone to be told immediately. The safer default for a _manual_ SOS may be "the first two or three together,
then escalate", which a stored policy can already express but nobody can set from the app. Needs a product decision.

### 🟠 KI-94 — The spend cap is not part of the ladder's own accounting

The evaluator can record "the cap, not the policy maximum, stopped this", but the cap is a per-channel count and is applied at
attempt level, so the ladder sees `null` headroom and a capped contact still consumes one of the policy's recipient slots.

### 🟠 KI-95 — No screen for the plan

The plan is readable and editable over the API only. A person cannot see, before it runs, what their app will do, which is the
requirement (RES-4) — until the app shows `GET /escalation-policy`.

### 🟡 KI-96 — Timers are as accurate as the queue's poll

A step's deadline is honoured to within the queue's one-second poll plus any backlog; a long outage of the worker delays the next
contact by that long. An incident whose worker is down is not advanced at all until it returns.

## Found while building milestone 1.8c — 2026-11-19

### 🔴 KI-97 — Push has never run, and a build needs an EAS project id

There is no Expo project, so `getExpoPushTokenAsync` has nothing to use: the screen says the build can't receive alerts yet. Even with
one, nothing here has run on an iOS or Android device (a native rebuild is needed for `expo-notifications`), nor against Expo's
service. The plan's real-delivery exits stay open.

### 🟠 KI-98 — A contact cannot say "I can't help after all" from a notification

The push carries only an attempt id, by design (it crosses third parties and shows on a lock screen). `unack` needs the incident id.
Resuming the ladder after an acknowledgement therefore has no button yet; the alert screen could look the incident up through the
attempt, which needs a (contact-scoped) endpoint.

### 🟠 KI-99 — A link followed while signed out is lost

`lumo://claim/<token>` is handled only once the dashboard is mounted. A person who opens the link signed out, or while the session
is restoring, lands on the sign-in screen and the token is dropped; they paste the link again after signing in.

### 🟡 KI-100 — Receipts exist only while the app runs

A notification that arrives with the app closed or backgrounded is never reported, so those alerts will always read "sent, not
confirmed" to the sender, however well they landed. A background notification task (Android), and the service extension (iOS,
milestone 1.16), are the fix.

## Found while building milestone 1.10a — 2026-11-20

### 🟠 KI-101 — No deviation detection

RES-14's six-step algorithm needs an expected route, and a journey has only a destination. `DEVIATION_DETECTED` is in the state
machine and is never raised. A person who is taken somewhere else is caught only by missing their arrival time.

### 🟡 KI-102 — Contacts are not told a journey started (decided: not automatically; the person may send them a link, 1.11)

_Decided (recommended option): Lumo does not message contacts when a journey starts._ In 1.11 the person can **choose** to send a contact the journey link (their own message, through the share sheet, like an invitation), which is the same act with the person in control, no cost to Lumo and nothing a contact did not agree to. Original text:

The machine declares `notifyContactsSessionStarted`; it is not carried out. Nothing yet delivers a live link (1.11) and a message per
journey costs money and goes beyond what a contact agreed to. The consequence: a contact first hears of a journey when it goes wrong.

### 🟡 KI-103 — The prompt to the person is best effort

At the deadline the person is asked by a push to their own devices; if they have none registered, or push is not configured, only the
app (reading the journey's `needsAnswer`) asks. A person with the app closed and no push token is not asked at all before the grace runs.

### 🟡 KI-104 — The sweep is the only recovery from a lost job

If both a timer and the sweep were down for longer than the grace, a journey escalates late, not never. A journey whose escalation
failed repeatedly stays `ESCALATING` and is retried by the sweep every minute until it works.

## Found while building milestone 1.10b — 2026-11-20

### 🟠 KI-105 — No way to set a destination in the app

The server supports a destination and arrival by a precise fix inside 75 m; the screen has no way to choose one (a map picker or a search
is its own piece of work). So in practice every journey ends by the person's own confirmation, which is safe (never a timer) but means the
"you've arrived" automation is unused.

### 🟠 KI-106 — A due check-in reaches the person only through the app and a push

If their phone is off, silent, or the app has no push token (KI-97 means none yet), the question is never seen before the grace runs out.
The grace is the protection (their contacts are then tried), but a person who was merely busy is alerted about because they were not asked
in a way they would notice. Louder, repeated local reminders need a scheduled notification (a native module the app lacks).

### 🟡 KI-107 — Positions are saved only while the app is open

A journey with the phone in a pocket and the screen off, which is the usual walk home, saves no positions: foreground only, by decision
(docs/specs/LOCATION.md). The position an alert carries is therefore the last one saved while Lumo was open, with its age. Background
location is its own permission, review and promise (milestone 1.16 / a decision).

## Found while building milestone 1.11 — 2026-11-17

### 🟠 KI-108 — The journey page has no regional emergency guidance

`docs/engineering/WEB.md` calls for emergency guidance for the contact's region. The page says only to "contact your local emergency number",
because the link holder's region is unknown (it is not the sender's) and a wrong number is worse than none. A region choice on the page, fed
from `@lumo/region-profiles`, is the fix.

### ✅ KI-109 — A person could not mint or revoke a link from the app (built)

_Update: built in 1.11b._ The Journey screen now has **Share a link** (optional PIN; the full URL goes to the system share sheet, never the PIN)
and, for as long as any link works, an indicator listing each link's opens and expiry with **Stop sharing** and per-link **Turn off**. The same
indicator is a strip on the dashboard. It reflects the SERVER's list of live links, re-read every 10–15 s, not what the screen remembers.
Remaining gaps are KI-113 – KI-115.

### 🟡 KI-110 — The page is rendered on request, so it does not poll

A contact reloads to see a newer position; nothing refreshes it. The age shown is measured against the server's clock at the moment of the
request, so a page left open grows stale and says nothing. Auto-refresh with a visible "updated N ago" is the fix.

### 🟡 KI-111 — `PublicJourney` is declared twice

`apps/web/lib/api.ts` mirrors the API's type. The API's test pins the exact keys but nothing checks the copy. Move it to `@lumo/types`.

### 🟡 KI-112 — The web app is unverified end to end

Unit-tested (age wording) and smoke-tested (headers, unreachable API) only. Not yet run against a live API: the e2e suite needs Postgres.
No browser test of the PIN or "I'm responding" paths, no accessibility audit, not in CI's deploy path, and no hosting decision.

### 🟠 KI-113 — A build with no `EXPO_PUBLIC_WEB_URL` cannot share

The app builds the link from `EXPO_PUBLIC_WEB_URL` (https only; plain http in a dev build). Without it the Share control is replaced by a
notice saying so, because a link nobody can open is not sharing. There is no hosting decision for `apps/web` yet (KI-112), so no build has a
real address.

### 🟡 KI-114 — Opens are counted per page load, not per person

The indicator says "Opened 3 times", never by whom: a link does not say who opened it, and a reload counts. It is evidence that someone
looked, not of how many people did. A forwarded link cannot be told from the original (the reason for the PIN and one-tap revoke).

### 🟡 KI-115 — The share sheet's outcome is unknown

React Native reports whether the sheet closed, not whether anything was sent. The screen therefore says only that a link exists and that Lumo
sent nothing; the open count is the only evidence it reached anyone. Recipients cannot be named or counted.

## Found while building milestone 1.12a — 2026-11-17

### 🟡 KI-116 — A practice run with one attempt shows no failure

The simulated failure is the last of two or more attempts. With one contact on push alone there is exactly one attempt, and failing it would
invent a failure of the only path, so that run shows none. A second contact, or SMS turned on, shows one.

### 🟡 KI-117 — Practice simulates one pass, not the ladder over time

The run resolves who would be tried and over which channels and writes the ledger at once, with fixed offsets. It does not step through the
escalation timeouts, retries or an acknowledgement, so a person does not yet see what happens when the first contact stays silent.

### 🟠 KI-118 — No onboarding step and no activation record

_Update: the app entry, banner and offline run are built (1.12b)._ Onboarding step 4 ("an untested safety device") and the "completed one
practice run" activation measure (PRD §7) are not: there is no onboarding flow, and no metrics pipeline. `mode` on the incident is the hook
that keeps rehearsals out of the metrics when there is one; the app does not yet remember that a run was completed.

### 🟡 KI-119 — Practice is reachable only from Settings

There is no prompt after adding a first contact and no dashboard shortcut, so a person who never opens Settings never practises. The
bottom bar has no room for it; a one-time nudge after the first agreed contact is the likely fix.

## Found while building milestone 1.13a — 2026-11-17

_The design is `docs/specs/OFFLINE_SOS.md`. 1.13a is the server half only: until 1.13b the app still queues and retries nothing (KI-87, KI-91 stay open)._

### 🟠 KI-120 — An SOS older than 6 hours is refused

`MAX_LATE_SOS_SECONDS` is a judgment, not a law: past it a press is more likely stale than urgent and a contact woken by it cannot tell.
The server refuses it, says so, and the person is offered the dialler. If a real case shows an older press should still go, the cap moves;
it should not be removed.

### 🟡 KI-121 — The device's elapsed time is trusted, within bounds

The server believes `elapsedSeconds`. A hostile client can claim 0 to look on time, or up to 6 hours to look late; neither gets an alert to
anyone it could not already alert, and the contact is told only a stated age. The press time shown is the server's clock less the claim.

### 🟡 KI-122 — A position's age is still by the device's clock

`locationLine` words "N min before this was sent" from the fix's `capturedAt` (the phone's clock) and the server's `now`. A wrong phone
clock skews that figure. Fixing it needs the fix's own elapsed time sent with it, as the press has now.

## Found while building milestone 1.13b — 2026-11-17

_Update to KI-87 and KI-91: built (1.13b). A press with no signal is saved, counted down on the device, retried with the same key, cancellable
and finished on restart. What remains is below, and the platform limit that no slice removes: nothing is sent while the app is closed._

### 🔴 KI-123 — Nothing is sent while the app is closed, killed, or the phone is off

There is no background task: retries run only while Lumo is open, and iOS limits background work in any case. The reminder notification can
reach a person whose app was closed, and the dialler works always, but no alert is sent for them until they reopen Lumo. The screen says "as
long as Lumo stays open". A background-fetch task, and on iOS the service extension (1.16), are the partial fixes; nothing makes it complete.

### 🟠 KI-124 — The offline flow has never run on a device

Jest with the API mocked, and a real database for the server half. Not exercised: airplane mode, a SIM removed, a tunnel, the app killed
mid-countdown, the reminder arriving, or a request that hangs for the full timeout. Needs a native rebuild and a device (see KI-89).

### 🟡 KI-125 — The reminder needs notification permission

Without it there is no reminder and no sign of one. The app asks for the permission for push elsewhere; it does not ask here, at the worst
moment. Whether to ask at the first contact is a product decision.

### 🟡 KI-126 — A cancel that cannot be confirmed stays "Cancelled on this phone"

If Lumo is unreachable for a long time the screen keeps saying it will keep trying. The saved cancel survives a restart and is finished on the
next open, but a person who never reopens Lumo has an unconfirmed cancel. It cannot send (the press is marked cancelled), but a request that
reached Lumo before the cancel may still alert contacts.

## Found while building milestone 1.13c — 2026-11-17

### 🟠 KI-127 — The pre-filled text is not on the incident's ledger

The text is composed with no incident to attach it to, and nothing records it afterwards. The incident view never shows a `device_direct_sms`
attempt, so a contact list read later does not say that the person texted them. Recording it needs the result kept until Lumo is reachable, and an
endpoint that writes an attempt whose ceiling is SENT and never DELIVERED (the channel has no receipt path at all).

### 🟠 KI-128 — A withdrawal made while the phone is offline is not yet known to it

_Update: mitigated, not eliminated. The screen now shows **who the text will be addressed to before it opens**, and the dashboard re-reads settings (which refreshes this copy) every time the app returns to the foreground with a signal. What remains: a contact who withdraws while this phone has had no signal since is unknowable to it, and is still shown by name until it has._

The cached contacts follow the server whenever settings load. A contact who withdraws consent while this phone has no signal is still in the
cache, so the text can be addressed to them. The person must still press send, and the names are shown, but consent is the contact's: the mitigation above shortens the window and makes it visible.

### 🟡 KI-129 — The text's map link is Google's, and the position's age is the phone's own clock

Same as KI-88: opening the link tells Google where the person was. The age ("about 12 min ago") is the fix's age by the phone's clock, consistently
(both ends are on the device), so it is only as wrong as the phone's own sense of elapsed time. A Lumo-hosted position page would replace it.

### 🟡 KI-130 — The composer's answer is weak on some platforms

`expo-sms` can say "sent", "cancelled" or "unknown", and on some it is always "unknown". The screen reports exactly that and never more.
`expo-sms` is a native module: a dev-build rebuild is needed before this works on a device (KI-124), and it has not run on one.

## Found while building milestone 1.14a — 2026-11-18

### 🔴 KI-131 — No screen-reader, 200%-text or one-handed check has been done on a device

Everything above is Jest. Nobody has gone through the emergency path with VoiceOver or TalkBack, with text at 200%, or one-handed. The things
only that finds: reading order, whether a live region is announced and not repeated, a fixed-width label clipping (the bottom bar's labels are
64 pt wide), and whether the SOS button is in reach. The floor in `ACCESSIBILITY.md` is not met until this is done on both platforms.

### 🟠 KI-132 — No haptic confirmation

The floor asks for "haptic + visual + audible confirmation of state changes, where permitted". There is no haptics module, so a deaf or
low-vision person gets the visual and the announced state only. `expo-haptics` is a native module (a rebuild and a mock).

### 🟠 KI-133 — Screens off the emergency path are not audited

Hazard reporting, fake call, the safety assistant, profile, "being a contact", joining a contact and community safety are not in the audit.
They are not the emergency path, but they are the app.

### 🟠 KI-134 — Layout mirrors; nothing is in Urdu

The RTL work is layout only. There is no message catalogue and no Urdu string anywhere (i18n is 6.1), so "Urdu selected → RTL correct" cannot be
tested end to end, and every safety string still needs a native-speaker review (KI-48's rule). Mixed-direction text (a name in Latin script in an
Urdu sentence, a phone number) is untested.

### 🟡 KI-135 — Light theme only

`userInterfaceStyle: "light"`. Contrast is checked for the one theme. A dark theme, if added, needs the whole check again, including the emergency
screen's own slate background.

## Found while building milestone 1.15a — 2026-11-18

### ✅ KI-136 — History and export were server-only (built in 1.15b)

_Update: Settings → Past alerts and a timeline screen with a share action now exist (audited export). Untested on a device (KI-124, KI-131)._ Original text:

The routes exist and are tested; the app has no history screen, so a person cannot see their past incidents or share a timeline. That is 1.15b.

### 🟠 KI-137 — No retention for incident rows

_Decision (2026-12-08, owner): **document, do not delete.** The proposed windows stay in the region profiles (PK 2 years, US 7 years, practice runs 30 days: `practiceDays` is new, same in both), and are written into `PRIVACY_AND_CONSENT.md`. No deletion job until counsel has reviewed each market, because it cannot be undone; a person deleting their own history is PRO-5 (Phase 2). Until then every incident and timeline is kept, and no screen or message may say otherwise. Stays open until the job exists._

_Update (2026-12-07): the premise below was half wrong. `@lumo/region-profiles` already carries `privacy.retention.incidentYears` (PK 2, US 7), alongside the media windows, so the value lives where market data belongs. What is true is that **nothing reads it**: no job deletes an incident or its events, and both profiles are `legalReviewStatus: 'pending'`, so the numbers are proposals. `PRIVACY_AND_CONSENT.md` now says exactly that and no longer claims a job enforces them. Decided not to build the deletion job yet: it is irreversible and the window has not been reviewed. Still open, and the owner's/counsel's to decide: the window per market, whether a person can delete their own history sooner (PRO-5, Phase 2), and whether practice runs expire faster than real ones._ Original text:

Incidents and their events are kept indefinitely: nothing deletes them, and the region profiles define retention for positions, not for the
record that an alert was raised. PRIVACY_AND_CONSENT.md should say how long a timeline lives and how a person deletes theirs (PRO-5 is Phase 2,
but the history makes the question real now). Until it is decided the timeline is, in effect, permanent.

### ✅ KI-138 — The timeline stopped at the incident (fixed 2026-12-08)

_Update: an alert that came out of a journey now carries that journey's own steps (started, check-in due, no answer, grace, alerted) and **one** line about positions ("12 shared; the last within about 10 m"). Still no coordinate anywhere in a timeline or export. A rehearsal and an SOS with no journey have none. Still true: a contact's view of the alert is not the person's to export._ Original text:

A journey's positions and check-in history are not in an incident's timeline, and a contact's view of the alert (what they saw, when) is not
the person's to export. The timeline is what Lumo did, in order, not everything that surrounded it.

### ✅ KI-139 — An export could be shared by anyone who held the unlocked phone (fixed 2026-12-07)

_Update: the export is now `POST /api/v1/incidents/:id/export` with the account password, **checked by the server** (a confirmation tap would not have helped: the person holding the phone can tap). A wrong password is a 403 and an audited refusal; the app asks for the password before it calls the server. Not a biometric: that remains Phase 6. Untested on a device (KI-124). Remaining: the password can be typed by anyone who knows it, which is the owner's own coercion case (T1), not a thing this fixes._ Original text:

Exporting needs a login, not a re-check. A person who hands over an unlocked phone has handed over their emergency history (T1). Requiring a
fresh confirmation before an export is the likely fix; biometric lock is Phase 6.

### ✅ KI-140 — The feature catalog's status column was out of date (reconciled 2026-12-07)

_Update: every row was re-read against the code and the milestone commits; Phase 1 rows are capped at 🟨 while nothing has run on a device or against a real provider, and the summary count is recomputed (6 real · 27 partial · 3 mock · 24 absent). `audit/FEATURES.md` rows for contacts, SOS, journeys, the link, push and offline were corrected too. The device run that would lift them is [`PHASE1_EXIT.md`](PHASE1_EXIT.md)._ Original text:

`docs/product/FEATURE_CATALOG.md` still marks features that now exist as ❌ or ⛔ (the delivery ledger, Journey Guardian, Practice Mode and
others). 1.15a corrected only the two rows it touched (PRO-9, PRO-7). The rest should be reconciled against the code in one pass, by reading
each, because the honesty rule is that this file must not say something is missing that is built, any more than the reverse.

## Found while writing the PRO-6 design — 2026-11-18

### 🟠 KI-141 — PRO-6 (emergency profile sharing): server built behind a flag, no screens, no market on

_Update (2026-12-07): the owner took the six decisions as recommended (see `specs/EMERGENCY_PROFILE.md`). The API is built and tested against Postgres: default nobody, per field, only a linked agreed contact who was alerted and pressed "I'm responding" themselves, 2 h tail, silent instant revoke, an append-only access log of field names, and the value in no timeline, export, log or response beyond the one read. **Every route answers 404 until a region is listed in `PROFILE_SHARING_REGIONS`, which is empty**, and counsel has not reviewed any market. The app is built too (owner screen with the access log; the contact's read on the alert screen, secure on Android; `@lumo/api-client` methods; the Settings row is absent while the market is off). Per-field "entered on" dates are recorded when a value changes and shown to the contact, with a warning after six months (a value entered before this existed shows "date not known"). The owner is prompted in Update Profile when a value is six months old or undated. Still open: legal review per market, and a **dev-build rebuild** (`expo-screen-capture` is a new native module, KI-124). Untested on a device, so the Android screenshot block and the push-button path are unverified._ Original text:

`docs/specs/EMERGENCY_PROFILE.md` sets out the rules (default nobody; never in a link, SMS, push, timeline or log; only an agreed, linked,
alerted contact, after "I'm responding"; per field; instant and silent revoke; every read logged for the owner), the model and the threats.
It lists six decisions that are the owner's and counsel's, not engineering's: the field set, when a contact may read, the tail after an
incident ends, whether Phase 1 may ship without PRO-8, the first market, and whether to build it behind a flag that stays off until counsel has
reviewed health-data sharing for that market. Until then the profile is two encrypted fields shown to the owner alone, which is safe, and a
contact still cannot see any of it, which is the gap. PRO-6 is the one Phase 1 item that should not be rushed.

## Found while building milestone 2.0 (the kill switch), 2026-12-08

### 🟠 KI-142: the kill switch covers three triggers, and has never been used on a real incident

Only `shake_trigger`, `voice_trigger` and `crash_trigger` can be switched from a distance (`specs/KILL_SWITCH.md`). Journey links, the AI assistant and
practice mode cannot: they are added when the app honours a key. A phone that has never reached the server runs the defaults, and a build that
predates 2.0 does not ask at all, so for those only halting the store rollout helps. The change is a script run by a person with the database
address, so it is as fast as that person: there is no alert, dashboard or on-call process yet (OBSERVABILITY). It has not been applied to the Railway
test environment, and nobody has rehearsed the runbook against it.

## Found while building milestone 2.1 (the alarm), 2026-12-08

### 🟠 KI-143: the alarm has never made a sound on a device, and needs a rebuilt dev client

`expo-audio` and `expo-keep-awake` are new native modules, so the Android build queued on 2026-12-08 does **not** include them: rebuild before testing. Nothing
is verified about real loudness, the silent switch on iOS (`playsInSilentMode` is set, not proven), looping without a gap, or the screen staying awake.
The alarm stops when the app is backgrounded or the phone locks (by design, `specs/ALARM.md`), which a person being chased may not expect. There is no
torch. The strobe is the screen only, and has had no review by someone who lives with photosensitive epilepsy.

## Found while building milestone 2.2 (the phone-went-quiet watchdog), 2026-12-08

### 🟠 KI-144: the watchdog sees only what the app uploads in the foreground, and cannot ask the person yet

`battery_watchdog` is off by default and must stay off: its first step is a push to the person's own phone, which works on neither platform until FCM and APNs are
set up (EXTERNAL_SETUP). If that push is lost, their contacts are told after grace although they are fine. It hears only while the app is open, so a phone that
dies after the app was last open at a healthy level is caught only by the ETA deadline; it fires once per journey; and it has never run on a device. `expo-battery` is a
new native module (rebuild the dev client; KI-143 lists the others). The `WENT_QUIET` session event is written beside the machine, as `CHECKED_IN` is, not as a
machine transition, and `SUSPENDED` is still not driven by the server.

## Found while building milestone 2.3 (the channel chain), 2026-12-08

### 🟠 KI-145: the chain waits 60 s on a push that cannot report, and has met no real provider

A missed check-in tries push, then SMS after a failure or 60 s unconfirmed (`ESCALATION_POLICY.md`). On iOS a backgrounded app cannot post a delivery receipt, so a push
that did arrive reads "unconfirmed" and the contact also gets the SMS; on Android with no FCM key (EXTERNAL_SETUP) every push is unconfirmed. So until the real receipts exist the
chain mostly behaves like "push, then SMS a minute later", not "push, SMS only if it failed". 60 s is not a measured number. An SOS is deliberately not chained, so nothing here
slows a real alert. Nothing has been sent through Twilio or Expo, so no leg has ever reached `delivered` in this environment.

## Found while building milestone 2.5 (the duress code), 2026-12-08

### 🔴 KI-146: the duress code works only inside a 10 second countdown, hides the person's own record, and has never been used

The second PIN is useful only while the alert is still counting down (3 s without a PIN, 10 s with). After dispatch there is no duress cancel and no duress resolve, so a person
under coercion after that point cannot end or hide anything. The owner's own history shows a cancel for ever: they learn the truth from their contacts (`specs/DURESS.md`). The PIN is a UI
gate, not a secret (4 to 8 digits), and the Settings row shows the feature exists. It has no kill switch on purpose. If the queue is down the duress cancel is refused, which could be noticed.
Nothing has run on a device: the keystore, the pad under a screen reader and the offline path are unverified. A rehearsal (Practice Mode) does not exercise the second PIN.
KI-28 stands: **no capture happens during a duress incident**, so evidence (milestone 2.6) must refuse a duress incident.

## Found while building RES-14 (route deviation), 2026-12-08

### 🟠 KI-148: the deviation check rests on guessed thresholds and a destination the person typed

"Moving away from the destination" uses a 400 m or 1000 m margin and an 8 to 10 minute persistence per kind (`ROUTE_DEVIATION.md`): judgement, never measured against real journeys, so it will ask
people who are fine and could miss someone who is not. It sees only what the app uploads in the foreground, uses straight-line distance, and depends on a destination the phone's geocoder found
from typed text (offline there is none, and a wrong match is a wrong baseline). Its question reaches the person only by push, which works on neither platform yet, so `route_deviation` must stay
off. Until the app could set a destination (this change) KI-101's arrival detection was also unreachable from the app. Never run on a device.

## Found while building PLAT-8 (observability), 2026-12-08

### 🟠 KI-147: logs were leaking, and nobody is paged when no contact could be reached

The log-privacy test found two real leaks (an unexpected error's message, which Prisma-style errors fill with the failed call's arguments, and a model reply that echoes what a person typed);
both are fixed and the test now guards every path it exercises. It guards only those paths: a new log call that formats a request body or an error message into a line is not caught
unless a scenario reaches it, so a reviewer must still look. **The page line exists but nothing matches it**, so `ALL_CHANNELS_FAILED` for a real person reaches no human today (EXTERNAL_SETUP).
There are no dashboards, no latency or error-rate alerts, and no client-side signals. The report cannot show upload failure (not built) and says null, not zero.

## Found while building PRO-8 (consent re-confirmation), 2026-12-08

### 🟠 KI-149: re-confirmation shows an unwanted contact; it does not stop them, and nothing reminds a person who never opens the app

An unanswered check leaves alerts going to every contact (chosen on purpose: `specs/CONSENT_RECONFIRMATION.md`), so against the stalkerware case it works by being **seen**, and a person who is watched, coerced into
tapping "still right", or never opens the app is not helped. There is no push reminder (push does not work yet), the contact is not asked, and 90 days, 14 days and 30 days are judgement, not measurement. Never run
on a device.

## Found while building milestone 3.1 (the decision engine), 2026-12-08

### 🟠 KI-150: the decision engine is used by crash and fall only

`decideSignals` (AI_SAFETY_SPEC §2) is built and tested, but the wake word and the crash detector still raise an SOS directly, so none of its guarantees (an unmeasured model does nothing, an audio event
never escalates, a cancellation lowers sensitivity, every escalation is reconstructible) hold for the product yet. It has no threshold table and no model: until a detector is routed through it (milestone
3.2) and thresholds are supplied, it decides nothing. Its provisional numbers (6 m/s impact plausibility, two cancellations in a day) are judgement.

**Update (milestone 3.2):** the crash and fall detector now goes through it. The wake word now goes through it too (milestone 3.4a, KI-154); it is still text matching over an unmeasured transcript.

### 🟠 KI-151: the crash and fall thresholds are judgement, not measurement

Every number in `motion.ts` (peak levels, free-fall length, stillness band, confidence weights, band thresholds) is provisional and unmeasured; the tests are synthetic traces written to the rules, not recordings.
There is no data on real falls, drops, rides or braking on real devices, so no detection or false-alarm rate may be quoted. The 50 Hz sampling's battery cost is unmeasured. Below about 16 Hz the detector abstains and
crash detection silently does not happen. Foreground only. Fix: the evaluation harness and a consented data set (PHASE3_RESEARCH 3.3).

### 🟠 KI-152: no sound on the prompt (speed, the prompt and the cancellation count are wired)

**Speed is wired (2026-12-08):** `useCrashSpeed` reads the phone's own location speed while crash detection is on and permission is already granted, with a dashboard indicator and a one-tap off. Its battery cost is unmeasured, and a person who never granted location gets no speed, so an impact only asks.

**The "Are you OK?" prompt is built (2026-12-08):** a fall or an impact with no speed asks first; a crash at speed goes to the countdown. It vibrates but plays **no sound**, and was not checked with a screen reader, at 200% text or in RTL on a device.

**The cancellation count is wired (2026-12-08):** each "I'm OK" is kept on the phone (secure store, kinds and times only, a day) and two lower that trigger one band; the countdown's own Cancel is NOT counted, so a person who cancels there does not quiet the trigger. A storage fault means no history, which is full sensitivity.

Still open (older wording, now mostly done): the app had no separate "are you OK?" prompt, so both ask and countdown open the existing cancellable 10 s countdown.
The count of the person's cancellations that lowers sensitivity is not stored or passed in. Until these exist, a crash candidate behaves as the old trigger did (a countdown), but from a far narrower pattern.

## Found while starting milestone 3.3 (the evaluation harness), 2026-12-08

### 🟠 KI-153: no data exists yet; impact detection can never be measured by this plan

`scripts/eval-motion.mjs` runs the real detector over labelled traces and refuses to imply a claim under 30 per group, but **there are no traces yet**: the dev-only recorder (3.3b, PR #53) has not been run on a phone. **There is no crash scenario by design, so the `impact` path stays unmeasured**; a hard impact at vehicle speed is only ever tested by synthetic traces. The wake word has no
evaluation path at all: the open-source route needs our own trained model (the pre-trained openWakeWord phrase models are CC BY-NC-SA, so non-commercial), a native ONNX integration and a TTS whose terms permit training use, none of which exist. The Apache
status of the backbone and the TTS terms are unread (ADR-0015). Voice collection from anyone but the owner waits on counsel.

## Found while building milestone 3.4a (speech triggers through the engine), 2026-12-08

### 🟠 KI-154: voice is text matching over an unmeasured transcript (a safeword can now be set and tested)

Voice goes through the decision engine now (`speech.ts`), but it is still the OS recogniser's transcript matched against strings, English only, with confidence numbers that are a judgement (the recogniser gives none per alternative).
The wake word, the distress phrases and the safeword have no measured false-negative or false-alarm rate, and a person with an accent, quiet voice or speech difference may not be heard (the manual SOS is the equivalent). **A safeword can be set, tested and removed (3.4b), but a passing test is one try:** it does not mean the phone will hear it under stress. A safeword starts a **3-second** cancellable countdown, not zero (an owner decision to lower). The test screen needs voice running (a development or native build) and has not been run on a device, with a screen reader, at 200% text or in RTL. Voice remains foreground only on both platforms. The recogniser
restart loop's battery cost is unmeasured. Fix: 3.4b, then a measured set (EVALUATION_PROTOCOL stage 2), then the trained model (ADR-0015).

## Found while building milestone 3.7a (the detection record), 2026-12-08

### 🟠 KI-155: the record is a claim by the device; the contact wording is untested with real people

Each automatic escalation records which signals, model and version, confidence and thresholds raised it (`specs/DETECTION_RECORD.md`), the person is told on the emergency screen in plain words, and contacts are told when a fall or crash fired and was not cancelled (not "X asked Lumo to alert you"). Open: the server checks the record's shape, **not that the numbers are true**
(a modified app could claim any confidence; nothing decides on it); the contact wording ("may be a false alarm, or they may be unable to respond") is a judgement not reviewed by counsel or tried with real contacts, and shake and voice triggers still read as the person asking; a resumed SOS sends no record; the thresholds recorded are the provisional ones.

## Found while building the shared sensor feed, 2026-12-08

### 🟠 KI-156: no duty cycling, and the battery cost of crash detection is unmeasured (a silent-blindness defect fixed)

Shake and crash detection used to each set the accelerometer's GLOBAL update interval, so with both on the last to start won and shake could slow the sensor to 10 Hz, blinding the crash detector without any message (fixed: one shared bus, regression-tested, `specs/MOTION_DETECTION.md`).
**Still open:** there is no duty cycling (the sensor runs continuously at 50 Hz while crash detection is on, because a free fall needs continuous samples), the battery cost has never been measured on a device (the Phase 3 exit is under 3% an hour), and a detector that abstains for too slow a stream still says nothing to the person (KI-151).

## Found during the Phase 4 spike, 2026-12-08

### 🟠 KI-157: hazard confirmations are not independent, and three report types accuse people

Confirmations count **accounts**, accounts are free and unverified, and a confirmer need not be near the place, so one person can create a report and confirm it from two more accounts and reach the floor that lets a community report "influence routing" (nothing consumes that yet, which is the only reason it is not exploitable today). `THEFT_REPORTED`, `HARASSMENT_REPORTED` and `AGGRESSION_REPORTED` describe what **people** did, against PREV-1's "a condition, never a judgement". The nearby query is "newest 50 anywhere" (no radius), the server keeps the reporter's id beside exact coordinates, and there is no per-user create limit, duplicate clustering or flag action. See `specs/PHASE4_RESEARCH.md`. Related: KI-29.

**Update (4.2):** the nearby query now exists (radius, paging, labels), so the "anywhere" gap is closed for the Hub; the old `GET /hazard-reports` still returns the newest anywhere. Confirmations are still not independent, so the `confirmed` label means three accounts, not three people standing there.

### 🟠 KI-158: hidden reports now have a reviewer script, but no reviewers, and flags can still be brigaded (updated 2026-12-10)

Three different people still hide a hazard report automatically. What is new: `pnpm --filter api hazards:review --queue` lists hidden, unreviewed reports (type, position rounded to ~110 m, age, flags by reason, confirmations, and a crude brigading hint), and `--restore` / `--remove <id> --reviewer "Name"` decide them, each written to the AuditLog with who decided. A restored report is not hidden again by flags alone. It is a script, not an endpoint, because Lumo has no admin sign-in. **Still true:** there is no reviewer, no one is assigned to run the queue, and nothing alerts anyone that reports are waiting, so a wrongly hidden report is still lost until someone runs it. The brigading hint only compares account creation times and flag times; a campaign with spread-out accounts will not show, and the same three accounts near a place can still make a false report `confirmed` (KI-157). Restoring means a flagged-three-times report can never be hidden by flags again, so a bad restore needs a second human removing it by script. The thresholds are guesses. The three owner decisions behind 4.1 (remove the people-behaviour types, no free text, auto-hide with no reviewer) are still awaiting your confirmation.

### 🟠 KI-159: reports can now be made from the app, and the reporter is still stored beside the exact position

The "Report a condition" form (`specs/HAZARD_REPORT_FORM.md`) is live in the app. The server still stores the reporter's account id next to exact coordinates and an expiry, and keeps expired reports, so the data can say where an account has been (KI-157): the screen says "Lumo keeps your account with the report so it can limit abuse; other people never see who reported it", which is true. Separating the reporter from the position or blurring it is not built. The position gate (2 minutes old, 100 m) is for honesty, not security, and a phone indoors may rarely reach it. Not checked on a device, with a screen reader, at 200% text or in RTL.

### 🟡 KI-162: the dashboard SOS icon was green on a red button (fixed 2026-12-09)

Since the original scaffold the icon on the red SOS button was `color="green"`: poor contrast and unreadable to red-green colour blindness, on the most important control in the app. It is white now (white on the SOS red is 4.8:1), with a test. Found by looking at a real screenshot of the dashboard; no test had looked at the icon's colour.

## KI-163 — Hazard pins are Android-only and unverified on a device

Nearby community reports are pinned on the Android (MapLibre) map: a ring for a single reporter, a filled dot once confirmed, captioned "unverified". The iOS (Apple Maps) map pins them too now (amber pins with a callout, same wording); only the Jest mock has run it, never a real iPhone. Pins have been tested in Jest only, not yet seen on a phone, and tapping a pin opens a small card (type, age, confidence wording; written by the same helper as the list, but not seen on a device). Pins are fetched once per ~1 km cell; the map and SOS never depend on that fetch.

Nearby community reports are pinned on the Android (MapLibre) map: a ring for a single reporter, a filled dot once confirmed, captioned "unverified". The iOS (Apple Maps) map does not pin them yet; they are listed in the Community Hub. Pins have been tested in Jest only, not yet seen on a phone, and tapping a pin opens a small card (type, age, confidence wording; written by the same helper as the list, but not seen on a device). Pins are fetched once per ~1 km cell; the map and SOS never depend on that fetch.

### 🟡 KI-164: evidence server is built but nothing uses it yet (2026-12-10)

Milestones 2.7 and 2.9 exist on the server only: chunked upload with read-back verification, per-item encryption (key wrapped by a separate `EVIDENCE_KEK`), a sealed/gap report and an access log that records refused attempts. Not yet built: the app (2.6), the Integrity Report (2.8), export (2.10), retention (2.11). It is off (`EVIDENCE_CAPTURE_ENABLED`), has no production bucket, and the migration is not applied in production. The e2e test needs an S3-compatible store (`docker compose up -d evidence-store`) and **skips itself when none is reachable, so CI does not yet prove it** until a store is added to CI. Duress refusal is implemented but has no e2e test. Chunks travel as base64 in JSON (about 33% overhead); a streaming upload is a later optimisation.

### 🟡 KI-165: evidence report, export and retention are built, with placeholder windows (2026-12-10)

Milestones 2.8, 2.10 and 2.11 exist on the server. The keeping window falls back to 90 days where a market has no profile, and the profile windows themselves are unreviewed (KI-137), so **do not enable `EVIDENCE_RETENTION_ENABLED` anywhere real** until counsel sets them. Export returns the Integrity Report with a confirmation, not the video; there is no share link and no app screen yet. `flagged` (keep past retention) can only be set in the database: there is no route or screen for it.

### 🟠 KI-166: evidence capture works on an emulator camera only; it is gated off for everyone (2026-12-10)

Milestone 2.6 is built and mounted beside the SOS flow (`EmergencyModal`: one `EvidenceRecorder` above every layout, so it never remounts), and it **ran on an Android emulator's virtual camera** against a local API and a local S3-compatible store (a throwaway build with the gates forced open, never production): the red indicator with the live preview and a Stop button showed, 24 video chunks of one SOS were uploaded and each marked verified only after the server read it back, and Stop sealed the item with 24 of 24. That run found and fixed two real bugs that mocks could not: the three API client calls had no JSON content type (the server answered 400 to every one), and the recorder was only mounted in the "live" layout, not in "nobody was reached".

**What it is not:** it is not turned on for anyone. It needs the `evidence_capture` flag (off), a market in `CAPTURE_CLEARED_MARKETS` (empty; both legal confirmations are false for PK and US), and the app has no device-country source yet, so no market can be cleared from the app today. It has not run on a real phone's camera. The "recording stopped / backed up" text after Stop is unit-tested but was not seen on a device. Recording during a stalled upload is tested (SOS is raised and shown while the upload hangs), but only with mocks. Segments are 10 s files uploaded after each ends, so up to ~10 s is on the phone only. An item that was stopped with no chunks is sealed empty; a stopped-and-killed recording stays open and the report shows it incomplete. The camera permission is declared in the build even while the feature is off (`RECORD_AUDIO` was already there for voice). New native modules (`expo-camera`, `expo-file-system`, `expo-crypto`) mean the next EAS build must be a fresh one. The indicator is a bar at the top of the emergency screen; it has not been checked with a screen reader or at 200% text.

### 🟡 KI-169: plans exist as rules; nothing can be bought and almost nothing is gated (2026-12-10)

Plans, the effective-plan rule, the contact-growth limit (off unless `ENTITLEMENTS_ENFORCE=true`), a read-only entitlements endpoint and a billing-provider interface with no real provider are built and tested (`product/MONETIZATION.md`, "What is built"). **Nothing charges anyone**: there is no provider, no price in the code, no webhook and no app screen, and the app does not call the endpoint. Only the contact list is gated; the other paid features are named but unchecked. Plan-specific spend caps and the unit-economics model are not built. The migration `subscriptions` is not applied in production. Turning enforcement on in production is a decision for the owner and needs counsel on consumer-protection wording for the 3-contact limit.

### 🟡 KI-168: safety places exist on the server with no data and no screen (2026-12-10)

`GET /api/v1/safety-places/nearby` and the all-or-nothing `places:import` script exist (`specs/SAFETY_PLACES.md`), with tiers always labelled and the list nearest-first. The table is **empty**: Lumo ships no place data and cannot check that an "official" entry is official, only that a source and a date were named. Not built: any app screen (the app never calls it), expiry or freshness, a removal tool, opening hours, and any route for the community to add a place (deliberately, with no reviewer). The migration `safety_places` is not applied in production. Also this milestone: a review **digest** (`hazards:review --digest`, exit 3 when overdue) so the queue can be watched by a scheduler; nothing runs it automatically and nothing sends a message, so KI-158 still stands until someone owns the watch.

### 🟡 KI-167: measurement tooling exists, with no data behind it (2026-12-10)

The motion evaluation tooling is complete for stage 1 (`eval:check`, `eval:motion`, held-out split by session, per-scenario-per-device cells, misses and false alarms first with 95% intervals, refusal on unusable data; see `specs/EVALUATION_PROTOCOL.md`) and its tests run in CI against the real built detector. **No real trace has been run through it**: the only data it has seen is synthetic, so every threshold is still provisional (KI-151) and no accuracy, detection or false-alarm number may be quoted. Not built: battery measurement (Phase 3 exit: under 3%/hr), anything for voice or audio events, per-demographic reporting (the traces carry no demographic fields, by design, so "per group" can only be per device and scenario until there is a consented way to record more), and an independent reviewer of the label sheet.

### 🟡 KI-170: operator console — identity and hazard review built; later screens and deploy pending (2026-12-11)

[`specs/OPERATOR_CONSOLE.md`](../specs/OPERATOR_CONSOLE.md) (PLAT-13, [ADR-0016](../adr/0016-operator-console-separate-app-and-identity.md)) scopes an audited, least-privilege operator console in a new `apps/admin`, built identity-first with the hazard-review queue as the first screen. **Built and tested (first slice):** `OperatorAccount` (+`operator:add`), `OperatorAuthGuard` (TOTP, roles, a separate key so user and operator tokens cannot cross), `/api/v1/admin/*` and the `apps/admin` hazard-review screen, driven end to end locally. **Still CLI / not built:** the kill-switch, ops, plan-grant and places screens; `evidence:purge` is intended to stay CLI/dual-control. **Not deployed:** no `apps/admin` host and no operator exists on the live API, so the review queue there still has no runner (KI-158) until an owner is created and the console is deployed. Until then every operation stays a CLI script run by someone with the database URL (`flag:set`, `hazards:review`, `plan:grant`, `places:import`, `evidence:purge`, `ops:report`), and the hazard review queue still has no assigned runner (KI-158). The destructive `evidence:purge` is intended to stay CLI/dual-control even after the console exists.

### 🟡 KI-171: public website is spec-only; `apps/web` still serves only `/j/:token` (2026-12-11)

[`specs/WEBSITE.md`](../specs/WEBSITE.md) (PLAT-14, [ADR-0017](../adr/0017-public-website-in-apps-web-isolated-from-journey.md)) scopes a landing page, a trust & transparency page, privacy, support and a waitlist **inside `apps/web`**, isolated from the journey surface (T6). **Nothing is built:** the site root still renders only the word "Lumo" (`apps/web/app/page.tsx`); there are no marketing routes, no waitlist store, and no prohibited-claim copy check. The isolation rules (no shared cookies, no analytics on `/j`, marketing has no token or API access) and the honesty gate exist only as the spec's required tests until the pages are built.
