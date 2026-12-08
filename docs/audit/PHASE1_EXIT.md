# Phase 1 exit: the device test plan

> **Status: NOT RUN.** This is the script for the exit in [`../product/ROADMAP.md`](../product/ROADMAP.md), written so that someone
> with two phones and the provider accounts can run it and record a result. Until a run is recorded in the table at the bottom, Phase 1 is
> **built, not exited**, and no Phase 1 row in the [feature catalog](../product/FEATURE_CATALOG.md) may become ✅.

The exit, in the roadmap's words: _on real Android **and** iOS, with connectivity interrupted, permissions denied and duplicate requests
replayed — a trigger produces a delivered message with a working link on a second device, the ledger reports per-channel truth **including
failures**, and no duplicate incident is created. A contact with no app follows a journey in a browser._

Ledger states are the ones in [`../specs/DELIVERY_LEDGER.md`](../specs/DELIVERY_LEDGER.md): **attempted**, **delivered**, **acknowledged**,
**failed**. A step passes only when the state named is the state observed; a step that "worked" with a different state **fails**, because a
wrong state is exactly what this exit exists to catch.

Deferred setup (Apple, Firebase, APNs, Twilio, counsel) is tracked in [`../engineering/EXTERNAL_SETUP.md`](../engineering/EXTERNAL_SETUP.md).

## What the person running it must supply

| Needed                                                       | Why                                                                                | Today                                                                                                                                                                               |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Two physical phones, one Android and one iOS, as primary     | the exit names both platforms; run the whole plan once per platform as the primary | owner                                                                                                                                                                               |
| A second device (any) as the contact                         | "a working link on a second device"                                                | owner                                                                                                                                                                               |
| A Twilio account (SMS, voice) and `TWILIO_*` env             | without it SMS can only be `attempted`, never `delivered` (KI-124)                 | **does not exist**                                                                                                                                                                  |
| An Expo account and `EXPO_PUSH_ENABLED`, `EXPO_ACCESS_TOKEN` | same, for push                                                                     | account and project exist (`@akifkhan0375/lumo`); still needed: an access token in `EXPO_ACCESS_TOKEN`, Android FCM credentials, an iOS APNs key (needs an Apple developer account) |
| `apps/web` served on a public HTTPS origin                   | a link in an SMS must open on a phone that is not on the developer's network       | deployed to Vercel (`lumo-web-three.vercel.app`) but **behind Vercel's login until Deployment Protection is switched off**                                                          |
| A dev build with `expo-sms`, `expo-location` and push        | native modules; Expo Go cannot run this (KI-124)                                   | needs a rebuild                                                                                                                                                                     |
| A region profile set to PK or US with the gate satisfied     | SOS is region-gated; an incomplete profile refuses by design                       | PK + US exist                                                                                                                                                                       |

Set `API_PORT`, `EXPO_PUBLIC_API_URL`, `LUMO_API_URL` (for `apps/web`) and the API's public link origin so that every URL a contact receives
resolves from the second device. If a link contains `localhost` or a LAN address, stop: the step cannot pass.

## Building the dev client

The Expo project is `@akifkhan0375/lumo` (its id is in `apps/mobile/app.json`, which is what makes `readPushStatus()` stop saying
`not_configured`). `apps/mobile/eas.json` has `development`, `preview` and `production` profiles. Set `EXPO_PUBLIC_API_URL` to an address the
phones can reach, then from `apps/mobile`: `eas build --profile development --platform android` (and `ios`, which needs the Apple account).
Push also needs, in the Expo dashboard: **Android** an FCM v1 service-account key (`eas credentials`), **iOS** an APNs key; and an access token
(Account settings → Access tokens) set as `EXPO_ACCESS_TOKEN` on the API. None of those can be created from the repo.

## How to read the truth

Do not trust the screen alone. After each step read the record:

- `GET /api/v1/incidents/:id` for the incident and the per-channel rollup.
- `GET /api/v1/incidents/:id/timeline` for the ordered events, including failures.
- Postgres: `NotificationAttempt` rows (state, channel, provider receipt) and `EmergencyIncident` rows for the user.
  A duplicate incident is two `EmergencyIncident` rows for one press.

## The script

Run each step on Android, then again on iOS. Record observed state next to expected.

### A. Baseline: a trigger produces a delivered message with a working link

| #   | Do                                                                  | Expect                                                                                                                                                                            |
| --- | ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A1  | Two contacts: one claimed (has the app), one SMS-only. Both agreed. | Both show consent recorded. The SMS-only contact has a phone number and no app.                                                                                                   |
| A2  | Press SOS. Let the server countdown finish.                         | One incident. Push to contact 1: `attempted`, then `delivered` once the device receipt arrives. SMS to contact 2: `attempted`, then `delivered` only on a Twilio status callback. |
| A3  | On the second device, open the link from the SMS.                   | The journey page loads over HTTPS with the person's name, status and a position labelled with its age and accuracy.                                                               |
| A4  | On contact 1, press "I'm responding".                               | The ledger shows `acknowledged` for that contact. Escalation pauses. The person's screen shows the acknowledgement, not before.                                                   |
| A5  | On the web page, press "I'm responding" for contact 2.              | An `ACK_VIA_LINK` event on the timeline; the page says the response was recorded, **not** that anyone was told.                                                                   |

### B. Connectivity interrupted

| #   | Do                                                                     | Expect                                                                                                                                                            |
| --- | ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B1  | Airplane mode on the primary. Press SOS. Wait 30 seconds.              | The screen says the press is saved and **not yet sent**, and offers the dialler. No incident exists on the server. No contact is told anything.                   |
| B2  | Turn connectivity back on, with Lumo still open.                       | The saved press is retried with the same idempotency key; exactly one incident appears; the dispatch is marked late, with how late.                               |
| B3  | Repeat B1, then **kill** the app, reopen it with connectivity.         | The press is resumed or, if it cannot be, the person is told it was not sent. Record which; both are acceptable, silence is not. (Foreground only today: KI-123.) |
| B4  | Press SOS offline, then cancel before connectivity returns. Reconnect. | The cancellation is delivered by key; **no** incident is dispatched.                                                                                              |
| B5  | Contact device offline when the push is sent.                          | Push stays `attempted` or becomes `failed`, never `delivered`. The ladder moves to the next channel on its schedule.                                              |
| B6  | Stop the API mid-SOS (kill the process), restart it.                   | No lost incident and no second one; queued sends resume from the durable queue; the ledger shows each attempt once.                                               |

### C. Permissions denied

| #   | Do                                                                                    | Expect                                                                                                                                              |
| --- | ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| C1  | Deny location. Press SOS.                                                             | The alert still goes. The message says no position is available; the contact page shows "No position is being shared". No coordinates are invented. |
| C2  | Allow location while using, then revoke it mid-journey.                               | The position on the contact page ages and is labelled stale ("Last known position"), never shown as live.                                           |
| C3  | Deny notifications on the **contact's** phone.                                        | Push to that contact ends `failed` or stays `attempted`; the SMS fallback in the policy fires; the ledger shows both honestly.                      |
| C4  | Deny SMS composition (the pre-filled text, 1.13c).                                    | Nothing claims the text was sent. The screen says the person has not sent it.                                                                       |
| C5  | Fresh install, signed out, deny everything. Open the emergency screen from the login. | It opens with no auth and no params, and offers the dialler. (KI-27)                                                                                |

### D. Duplicate requests replayed

| #   | Do                                                                                     | Expect                                                                                                                             |
| --- | -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Replay the `POST /api/v1/sos` request with the same `Idempotency-Key` five times.      | Same response each time, **one** `EmergencyIncident` row. Replaying with the same key and a different body is refused, not merged. |
| D2  | Replay `/incidents/:id/ack` and the Twilio status webhook with the same payload twice. | State is applied once; the second is a no-op and is not logged as a second event.                                                  |
| D3  | Double-tap the SOS control.                                                            | One incident.                                                                                                                      |
| D4  | Press SOS on both phones for one account.                                              | Two presses produce what the spec says (record the actual result); never an unbounded number of alerts to one contact.             |

### E. A contact with no app follows a journey in a browser

| #   | Do                                                                        | Expect                                                                                                                           |
| --- | ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| E1  | Start a journey, share the link by the app's share sheet.                 | The sharing indicator is visible on the person's own phone for as long as the link is live. (T2)                                 |
| E2  | Open the link in a mobile browser on the second device. No app installed. | Page loads, no script from another origin, position aged and labelled.                                                           |
| E3  | Revoke the link from the app.                                             | The next load shows "This link is not available". The contact is **not** messaged.                                               |
| E4  | Let the journey end; reload.                                              | The page says the journey ended and shows no position.                                                                           |
| E5  | Let a check-in lapse with no response.                                    | The escalation ladder runs once, in order; the contact page shows an alert state; the ledger holds one attempt per channel step. |
| E6  | Set a PIN on the link and open it without one.                            | The PIN form appears; a wrong PIN reveals nothing; the PIN is never in the URL.                                                  |

## Recording a run

Copy a row per platform per run. A run passes only if every step passes. A failed step becomes a Known Issue the same day; do not edit the
step to make it pass.

| Date | Platform | Build | Operator | Steps failed | Known Issues opened | Result |
| ---- | -------- | ----- | -------- | ------------ | ------------------- | ------ |
| —    | Android  | —     | —        | not run      | —                   | —      |
| —    | iOS      | —     | —        | not run      | —                   | —      |
