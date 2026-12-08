# Kill switch and staged rollout (PLAT-6)

> **Status: built (milestone 2.0), server and app; never run against a real bad release. Not yet applied to the Railway test environment.**
> Why it exists: EDGE_CASES E7, "a release regresses SOS". A bad release of a safety app is a safety incident, and a shipped build cannot be
> recalled. This is how a feature is stopped, or rolled out to a few, without waiting for a store.

## What it can switch, and what it never can

| Can be switched (keys in `apps/api/src/flags/registry.ts`)                                                                                                            | Can NEVER be switched                                                                                       |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `shake_trigger`, `voice_trigger`, `crash_trigger` (on by default, read by the app); `battery_watchdog` and `route_deviation` (**off** by default, read by the server) | the manual SOS control, the emergency screen, the phone dialler, the escalation ladder, the delivery ledger |

The **automatic** triggers are what a kill switch is for: a false-positive storm (a firmware update that makes every phone "crash") is the
realistic emergency, and it ends with a person switching a trigger off. The manual path is the one control a person in danger can rely on, so
no key names it, a test pins that, and the script refuses anything not in the registry. A key is added to the registry **only when the app
honours it**: a switch the app ignores is a kill switch that does not kill.

## How it works

- **Server:** table `FeatureFlag` holds only overrides; no row means the registry default (all on). `GET /api/v1/config?installId=` (public, so it
  works signed out) returns `{ flags, fetchedAt }`, `no-store`. It stores nothing about the caller.
- **Staged rollout:** a flag has `rolloutPercent` (0-100). An install's place is `sha256(installId:key) mod 100`: stable (no flicker), different per
  flag, and **widening a rollout never switches anyone off who had it**. No install id is the last to get a partial rollout.
- **Changing a flag:** `pnpm --filter api flag:set <key> <on|off> [--percent N] [--reason "..."]`. A script, not an endpoint, **on purpose**: there is
  no network surface that can switch a feature. Every change writes `AuditLog` (`flag.changed`).
- **App:** `useFeatureFlags` loads the last answer kept on the device first, then asks the server at launch and when the app returns (at most every
  five minutes). A trigger runs only if the person's own setting **and** the server's switch are on.

## Failure behaviour (the four-part contract)

| When                                      | What happens                                                                                                             |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| The server cannot read its flags          | **503**, not the defaults: a default could switch a killed feature back on. The app keeps its last answer.               |
| The phone is offline or the request fails | The last saved answer stays in force. A killed trigger **stays killed offline**.                                         |
| A phone that has never reached the server | Runs the defaults (all on). A kill switch cannot reach a phone it has never met; said here so nobody assumes it can.     |
| A trigger is paused                       | The setting says "Paused by Lumo for now. The SOS button still works." Nobody is left believing shaking the phone works. |
| The answer has junk in it                 | Only known keys with real booleans count; nothing else switches anything.                                                |

## Runbook: a bad release

1. `pnpm --filter api flag:set crash_trigger off --reason "false-positive storm"` against the production database (see DEPLOYMENT.md for the
   database address). Phones pick it up the next time they open or return, within about five minutes; a phone with no signal keeps its last state.
2. Say so to users where they will look (status page; the in-app note appears by itself).
3. Fix, ship, then `flag:set crash_trigger on --percent 10 --reason "first stage"`, and widen.

## Not covered

Features outside the three triggers (journey links, the AI assistant, practice mode) are not switchable yet. A phone on an old build that does not
ask for config cannot be stopped this way: halting the store rollout (DEPLOYMENT.md) is the only lever there. There is no dashboard and no
alert when a flag is changed beyond the audit row.

## Tests

`evaluate.spec.ts` (registry never names SOS; off is off; 0% and 100%; stable and proportional rollout; widening never switches anyone off; unknown
install last; clamping) · `test/flags.e2e-spec.ts` (public, complete, `no-store`; off for every install at once; stable staged rollout; stores
nothing and refuses unknown parameters; 503 when it cannot read) · `featureFlags.test.tsx` (junk ignored; a killed trigger stays killed when the
network fails; defaults only when never heard; the paused note).
