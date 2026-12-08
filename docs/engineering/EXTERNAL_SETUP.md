# External accounts and credentials still to set up

> Decided 2026-12-08 (owner): these are **deferred**, not dropped. Work continues without them, and each item below says what it blocks.
> Nothing here can be created from the repo: each needs a person with an account. Secrets live in the host's variables, never in git.

| Item                                           | Who                            | Blocks                                                                                                                                                                                          | State                                                                                                                                                                                |
| ---------------------------------------------- | ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Apple Developer account** ($99/yr)           | owner                          | any iOS device build, TestFlight, the iOS push key (APNs), the iOS half of the Phase 1 exit                                                                                                     | **not set up**                                                                                                                                                                       |
| **Firebase project** (Cloud Messaging, FCM v1) | owner                          | Android push: without a service-account key uploaded to Expo, Android devices register but receive nothing                                                                                      | **not set up**. Then: `eas credentials` → Android → FCM V1 key                                                                                                                       |
| **APNs key**                                   | owner, after the Apple account | iOS push                                                                                                                                                                                        | **not set up**. `eas credentials` → iOS                                                                                                                                              |
| **Twilio account** (SMS, voice)                | owner                          | any SMS or voice leg becoming `delivered`; channel fallback to SMS (RES-5) can only be tested to `attempted`                                                                                    | **not set up**. Then set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_MESSAGING_SERVICE_SID` or `TWILIO_FROM`, `TWILIO_VOICE_FROM` on the API. `PUBLIC_API_URL` is already set |
| US messaging registration (A2P 10DLC)          | owner, after Twilio            | SMS in the US: the profile gates US SMS and voice until `registrationComplete`                                                                                                                  | **not started**                                                                                                                                                                      |
| Legal review of each market                    | counsel                        | `legalReviewStatus: approved` for PK and US, so `NODE_ENV=production`; health-data sharing (`PROFILE_SHARING_REGIONS`); the US all-party recording-consent question that gates Phase 2 evidence | **not started**                                                                                                                                                                      |
| **Recording consent answer** (milestone 2.4)   | counsel                        | all evidence capture, milestones 2.6 to 2.11                                                                                                                                                    | **brief written**: [`../specs/RECORDING_CONSENT.md`](../specs/RECORDING_CONSENT.md); no answer yet                                                                                   |
| `EXPO_ACCESS_TOKEN` rotation                   | owner                          | nothing now; the token was pasted into a chat on 2026-12-07, so rotate it if that transcript is shared                                                                                          | set on Railway                                                                                                                                                                       |
| `DATA_ENCRYPTION_KEY` backup                   | owner                          | everything: losing it makes stored phone numbers, blood types and allergies unreadable                                                                                                          | on Railway only; **copy it somewhere safe**                                                                                                                                          |

## Gates that depend on those accounts

- `battery_watchdog` (RES-15) must stay **off** until push to the person's own phone is verified on both platforms: it asks the person first, and an
  unseen question followed by an alert to their contacts is a false alarm.

## Already in place

- Expo account `akifkhan0375`, project `@akifkhan0375/lumo` (id in `apps/mobile/app.json`), `eas.json` profiles, Android signing key held by EAS.
- Railway project `lumo` (API and Postgres) and Vercel project `lumo-web`: see [`DEPLOYMENT.md`](DEPLOYMENT.md).
- An Android development build, queued on EAS.

## Until they exist, say so

No screen, message or doc may describe push on iOS, push on Android, or SMS as working. The ledger will keep reporting those legs honestly as
`attempted` or `failed`; that is the product doing its job, not a bug to hide.
