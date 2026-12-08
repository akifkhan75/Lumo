# Feature Catalog

> Every feature, by pillar, with its requirement ID, phase, tier and today's status.
> Requirements and acceptance criteria: [`PRD.md`](PRD.md).
> Current reality: [`../audit/FEATURES.md`](../audit/FEATURES.md).

✅ real · 🟨 partial · ⛔ mock · ❌ absent · **F** free · **P** Plus · **B** Business

## Prevent

| Feature                          | ID     | Ph  | Tier | Now                                                       |
| -------------------------------- | ------ | --- | ---- | --------------------------------------------------------- |
| Hazard reports (condition-based) | PREV-1 | 4   | F    | 🟨 feed real, real coordinates; submission unavailable    |
| Hazard map + nearby query        | PREV-2 | 4   | F    | 🟨 feed real; map draws only your own fix, no hazard pins |
| Proximity awareness              | PREV-3 | 4   | P    | ❌                                                        |
| Verified Safety Places           | PREV-4 | 4   | F    | ❌                                                        |
| Route awareness                  | PREV-5 | 4   | P    | ❌                                                        |
| Moderation + anti-abuse          | PREV-6 | 4   | F    | ❌                                                        |

## Detect

| Feature                      | ID    | Ph  | Tier | Now                                                                                                                                        |
| ---------------------------- | ----- | --- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Manual SOS                   | DET-1 | 1   | F    | 🟨 real incident, server-owned countdown, ledger; no live SMS/push account, never run on a device (KI-124)                                 |
| Cancellable countdown        | DET-2 | 1   | F    | 🟨 server-owned, cancellable (1.8b); never run on a device                                                                                 |
| Shake trigger                | DET-3 | 1   | F    | ✅                                                                                                                                         |
| Crash / fall detection       | DET-4 | 3   | F    | 🟨 single 6 G threshold                                                                                                                    |
| Wake word                    | DET-5 | 3   | F    | ✅ variant matching                                                                                                                        |
| Distress phrases / safeword  | DET-6 | 3   | F    | ❌                                                                                                                                         |
| Audio event classification   | DET-7 | 3   | P    | ❌                                                                                                                                         |
| Duress code                  | DET-8 | 2   | F    | 🟨 a second PIN looks like cancelling and still alerts; equal on every readable surface by test; never run on a device (`specs/DURESS.md`) |
| Manual path always reachable | DET-9 | 1   | F    | 🟨 emergency screen needs no auth or params (KI-27); dialler offered first on failure; `tel:` unverified (KI-34)                           |

## Respond

| Feature                        | ID     | Ph  | Tier | Now                                                                                                                                                                                  |
| ------------------------------ | ------ | --- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Incident creation (idempotent) | RES-1  | 1   | F    | 🟨 idempotent create; an offline press is saved and retried with the same key (1.8a, 1.13b); never run on a device                                                                   |
| Trusted contact alerts         | RES-2  | 1   | F    | 🟨 push + SMS paths built and tested; no Expo/Twilio account, so never delivered to a real person                                                                                    |
| **Verified Delivery Ledger**   | RES-3  | 1   | F    | 🟨 attempted / delivered / acknowledged kept apart per channel (ADR-0012); real receipts unproven                                                                                    |
| Escalation ladder              | RES-4  | 1   | F    | 🟨 ladder executed server-side (1.9); never run against a real channel                                                                                                               |
| Channel fallback               | RES-5  | 2   | F    | 🟨 push then SMS as a ledgered chain for a missed check-in (an SOS still fires every channel at once, by decision); never run against a real provider (`specs/ESCALATION_POLICY.md`) |
| Contact acknowledgement        | RES-6  | 1   | F    | 🟨 acknowledge from the app (1.8c) or the link (1.11); real push untested                                                                                                            |
| Contact onboarding + consent   | RES-7  | 1   | F    | 🟨 consent, claim and withdrawal by link; not yet used with a real contact                                                                                                           |
| Contact guidance               | RES-8  | 1   | F    | 🟨 message templates carry what-to-do text; per-region wording not verified                                                                                                          |
| Emergency calling              | RES-9  | 1   | F    | 🟨 Lumo opens the dialler, never places the call; `tel:` unverified on a device (KI-34)                                                                                              |
| Live location sharing          | RES-10 | 1   | F    | 🟨 foreground position with age and accuracy, shared on a live journey link; no background tracking by design                                                                        |
| Install-free journey link      | RES-11 | 1   | F    | 🟨 `apps/web` page with PIN, revoke, stale-position labelling (1.11); not deployed, never opened on a second device                                                                  |
| Journey Guardian               | RES-12 | 1   | F    | 🟨 server-side journeys and deadlines (1.10); never run on a device                                                                                                                  |
| Safety Check templates         | RES-13 | 1   | F    | 🟨 server-side timers; kinds walk_home, date, ride, travel, outdoor, custom                                                                                                          |
| Route deviation                | RES-14 | 1   | P    | ❌ a grace-period policy field exists; nothing detects a deviation                                                                                                                   |
| Battery-death alert            | RES-15 | 2   | F    | 🟨 a nearly-empty last reading plus long silence brings the check-in forward to ask the PERSON first; off by default, never run on a device (`specs/BATTERY_WATCHDOG.md`)            |
| Offline behaviour              | RES-16 | 1   | F    | 🟨 SOS queued offline and resumed (1.13b); only while Lumo is open (KI-123); never run on a device                                                                                   |
| Fake call                      | RES-17 | 1   | F    | ✅                                                                                                                                                                                   |
| **Practice Mode**              | RES-18 | 1   | F    | 🟨 whole path with invented contacts, no dialler (1.12); never run on a device                                                                                                       |
| Siren + strobe                 | RES-19 | 2   | F    | 🟨 loud looping siren and an optional, rate-limited flashing screen, offline and signed out; never run on a device (`specs/ALARM.md`)                                                |
| Nearby assistance              | RES-20 | 4   | P    | ⛔                                                                                                                                                                                   |

## Protect

| Feature                    | ID    | Ph  | Tier | Now                                                                                                                                                                                                                                  |
| -------------------------- | ----- | --- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Authorised capture         | PRO-1 | 2   | F    | ⛔ `isRecording = false`                                                                                                                                                                                                             |
| Encrypted resumable upload | PRO-2 | 2   | P    | ❌                                                                                                                                                                                                                                   |
| Evidence Integrity Report  | PRO-3 | 2   | P    | ❌                                                                                                                                                                                                                                   |
| Evidence authorisation     | PRO-4 | 2   | F    | ❌                                                                                                                                                                                                                                   |
| Retention + deletion       | PRO-5 | 2   | F    | ❌                                                                                                                                                                                                                                   |
| Emergency profile          | PRO-6 | 1   | F    | 🟨 two encrypted fields, shown to the owner only; contact sharing is built (API and app) behind a flag that is off in every market; never run on a device (`specs/EMERGENCY_PROFILE.md`, KI-141)                                     |
| Sharing transparency       | PRO-7 | 1   | F    | 🟨 journey links only (1.11c): live links, opens, revoke, always-visible indicator; nothing else is shared yet                                                                                                                       |
| Consent re-confirmation    | PRO-8 | 2   | F    | 🟨 the person is asked every 90 days, per contact, shown what each receives; an unanswered check never stops an alert, only pauses optional medical details after a month; never run on a device (`specs/CONSENT_RECONFIRMATION.md`) |
| Incident timeline          | PRO-9 | 1   | F    | ✅ list + timeline in the app, shareable; CSV/JSON export is audited (1.15a/b). No retention rule yet (KI-137)                                                                                                                       |

## Recover

| Feature                  | ID    | Ph  | Tier | Now                  |
| ------------------------ | ----- | --- | ---- | -------------------- |
| Incident export          | REC-1 | 2   | P    | ❌                   |
| Support Navigator        | REC-2 | 4   | P    | ❌                   |
| Follow-up tracking       | REC-3 | 4   | P    | ❌                   |
| AI assistance boundaries | REC-4 | 4   | F    | 🟨 tips real, no TTS |

## Platform

| Feature                      | ID      | Ph  | Now                                                                                                                                                                          |
| ---------------------------- | ------- | --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Region profiles (PK + US)    | PLAT-1  | 1   | 🟨 PK + US as data; a gate refuses incomplete markets; legal review is a separate gate                                                                                       |
| Accessibility floor          | PLAT-2  | 1   | 🟨 floor checked by a machine (1.14a); no screen-reader, 200%-text or one-handed check on a device (KI-131)                                                                  |
| Full WCAG 2.2 AA             | PLAT-3  | 6   | ❌                                                                                                                                                                           |
| SOS never blocks on auth     | PLAT-4  | 1   | 🟨 see DET-9                                                                                                                                                                 |
| Spend cap                    | PLAT-5  | 1   | 🟨 daily spend cap (1.7b); unit economics not validated                                                                                                                      |
| Kill switch + staged rollout | PLAT-6  | 2   | 🟨 the three automatic triggers can be switched or staged from a distance (`specs/KILL_SWITCH.md`); never exercised on a real release                                        |
| Shared safety domain         | PLAT-7  | 1   | ✅ `@lumo/safety-domain`, pure, 100% branch coverage enforced                                                                                                                |
| Observability                | PLAT-8  | 1   | 🟨 a tested no-personal-data log invariant, an aggregate ops report from the ledger, and a stable page line; nobody is paged, no dashboards (`engineering/OBSERVABILITY.md`) |
| No fake success              | PLAT-9  | 0   | ✅ CI scans mobile, web, api and packages (a pattern check, not proof)                                                                                                       |
| Billing + entitlements       | PLAT-10 | 5   | ❌                                                                                                                                                                           |
| Localisation (catalogue)     | PLAT-11 | 6   | ❌                                                                                                                                                                           |
| Wearables                    | PLAT-12 | 6   | ❌                                                                                                                                                                           |

## Summary

**60 requirements · 6 real · 34 partial · 2 mock · 18 absent.**

Most Phase 1 rows are 🟨 on purpose: the code and tests exist, but no real SMS or push account is connected and nothing has run on a
device, so none may be called ✅ until the Phase 1 exit has been run ([`../audit/PHASE1_EXIT.md`](../audit/PHASE1_EXIT.md)).
