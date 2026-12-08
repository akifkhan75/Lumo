# The phone went quiet (RES-15)

> **Status: built (milestone 2.2), server and app, behind the `battery_watchdog` switch which is OFF by default. Never run on a device, and it must
> not be switched on until push to the person's own phone has been verified end to end** (EXTERNAL_SETUP: Firebase, APNs).
> The requirement: _if the device dies with a session active, contacts are notified that the phone went offline; silence must not read as safety._

## The shape of the answer, and why it is not "notify contacts"

Lumo hears from a phone only while the app is open in front of the person (no background location, by design). A locked phone in a pocket is
silent for long stretches, all the time. So **silence is the normal state, and "went quiet" cannot by itself mean anything.** A watchdog that told
contacts every time would be wrong constantly, and a contact who is wrong-footed daily stops believing it.

So the watchdog does not tell contacts. It does one thing: when the last thing heard from the phone was a **nearly empty battery** and nothing
has been heard since for a long time, it **brings the journey's check-in forward to now**. That asks the **person**, "Are you OK?", sooner. From
there the existing, tested path runs unchanged: the person answers (and nothing else happens, nobody is told), or they do not, the grace period
elapses (at least 3 minutes for a walk home, longer for others), and the ordinary missed-check-in alert goes to their contacts. **Silence alone never
reaches a contact. Silence plus a nearly empty last reading plus no answer from the person does**, and that is the evidence that the phone died.

This still catches the case the requirement is about, earlier than the journey's own ETA would. It does not catch a phone that died while the app was
closed after a healthy last reading; for that, the ETA deadline is the backstop, as it already was.

## The four-part contract

| Part         | What                                                                                                                                                                                                                                                                                                                                |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Owner**    | `SessionService.watchdog` (apps/api) for the action; `quietAfterLowBattery` (`@lumo/safety-domain`, pure, 100% branch covered) for the decision.                                                                                                                                                                                    |
| **Platform** | The battery goes up with each uploaded position (`expo-battery`; a new native module, rebuild the dev client). Positions upload only while the app is open (foreground). Asking the person needs push to their own phone: **not working yet** (no FCM, no APNs).                                                                    |
| **Failure**  | Offline, location denied or sharing off: nothing is uploaded, the watchdog is inert, and the journey screen says so. No push address: inert (nobody could be asked). Push fails silently: **the person is not asked and their contacts are told after grace; this is why it is off by default.** Switch off or percentage 0: inert. |
| **Test**     | Given a running journey whose last reading was 6% and which has been quiet for 30 minutes with the switch on, when the sweep runs, then the check-in is due now, the person is asked, and no incident exists and no message went to any contact. (`sessions.e2e-spec.ts`)                                                           |

## Thresholds (constants in `packages/safety-domain/src/watchdog.ts`, tested at the edges)

| Constant             | Value  | Why                                                                                                          |
| -------------------- | ------ | ------------------------------------------------------------------------------------------------------------ |
| `LOW_BATTERY_PCT`    | 10 %   | At or below, the last reading counts as nearly empty.                                                        |
| `QUIET_AFTER_MS`     | 20 min | Must outlast an ordinary locked pocket. Shorter would ask people who are simply walking with the phone away. |
| `NOTHING_TO_GAIN_MS` | 10 min | If the real check-in is due within this, leave the ordinary path alone.                                      |

It fires only for a journey in `ACTIVE`, **at most once per journey** (`quietAdvancedAt`), and never from a reading taken while charging (the
app sends no reading then, and "no reading" does nothing).

## What a contact is told

The ordinary missed-check-in words, plus one verified sentence only when the watchdog brought the check-in forward: _"Lumo last heard from Sam's phone
at 15:02 UTC, when its battery was 8%."_ The time is when the **server** last heard (a phone that reconnects and uploads old positions is heard now),
the battery is that of the newest position. It never says the phone died, is off or is offline, because Lumo does not know; it knows only that it
stopped hearing. A test pins that.

## What the person is told, on their own screen

While a journey runs and the switch is on: _"If your battery gets very low and Lumo stops hearing from your phone, it will ask if you're OK a little
early. If you don't answer, your contacts may be told, as for any missed check-in. Lumo only hears from your phone while the app is open."_ If their
position is not being saved, the screen says the early check is **off**. Nobody should be surprised by an alert they were not told could happen.

## Switchable

`battery_watchdog` is in the kill-switch registry (`specs/KILL_SWITCH.md`), **default off**, read by the server's sweep. A staged rollout buckets by
person, so one person is always in or always out. `pnpm --filter api flag:set battery_watchdog on --percent 10 --reason "first stage"`.

## The limits

- **Foreground only.** The detection is as fresh as the last time the app was open. A phone that dies in a pocket after the app was last open at 40%
  is not seen by this; the ETA backstop is.
- **Needs push to work.** Not yet true on either platform. Until it is, leave it off.
- **Once per journey.** A second low-battery episode in the same journey is not covered.
- **A written session event, not a machine transition.** `WENT_QUIET` is recorded on the session, like `CHECKED_IN`; the deadline then moves through the
  ordinary `deadline`, `prompt` and `grace` steps. `SUSPENDED` is still not driven by the server (JOURNEYS.md).
- **Battery is a coarse signal.** Some phones report a stale or jumpy level; some power off at 3% and some at 0%.

## Tests

`watchdog.spec.ts` (every reason, the edges of each threshold) · `sessions.e2e-spec.ts`: off by default; fires, asks the person, tells no contact and
raises no incident; an answer ends it and it cannot fire twice; no evidence means nothing happens (battery fine, no reading, too little silence,
deadline close); a late batch of old positions cannot flip the battery, and reconnecting counts as heard now; inert with no push address; when unanswered
the contact gets one verified sentence and never "died" or "offline"; an ordinary missed check-in has no such sentence; a partial rollout is per person ·
mobile: the reading (charging and unknown are no reading), each uploaded position carries it, the person is told, the screen says when it is off.
