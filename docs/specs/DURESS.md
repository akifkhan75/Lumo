# The duress code (DET-8)

> **Status: built (milestone 2.5), server and app; never run on a device.** `EMERGENCY_WORKFLOWS.md` §3 is the original design; this is what was built, and its limits.
> The requirement: _a second PIN that appears to cancel or unlock while silently escalating; indistinguishable from the real one on screen_ (PRD DET-8, EDGE_CASES C1).

## What it is

A person who is being forced to cancel an alert, by someone who is holding their phone and watching the screen, enters their **second PIN** instead of their first.
The phone shows exactly what a real cancel shows. The alert goes to their contacts anyway, flagged so they are told the person may be under pressure.

## It only exists if the person sets it up

Without a cancel PIN, Cancel is one tap with the 3-second countdown, **unchanged**. **Settings, Cancel PIN** (password required, so a phone left unlocked cannot quietly
change it) sets two different 4 to 8 digit PINs. With a PIN set:

- Cancelling an alert shows a PIN pad. The first PIN cancels for real. The second looks like it cancels and does not. A wrong PIN says so and asks again.
- **The manual countdown is 10 seconds** (owner's decision, 2026-12-08): nobody can type a PIN in 3. The countdown is owned by the server and **never pauses while the pad is
  open**: a pause would itself be a way to cancel. A person with a PIN reaches their contacts 7 seconds later than one without. Automatic triggers were already 10.
- Both PINs are checked **on the phone**, with no network and no account, so it works offline and signed out. Only the stored salted verifiers are kept (in the keystore); the PINs
  never leave the phone, and the server is told only _that_ a PIN exists (`User.cancelPinSet`), solely so it will accept a 10 second countdown. The flag is in no response.
- One hash is computed whatever was typed and then compared with both verifiers, so the work (and so the time) is the same for the first PIN, the second and a wrong one.

## "Indistinguishable" is an equality test, not a visual check

`test/duress.e2e-spec.ts` does a real cancel and a duress cancel on two identical setups, normalises ids and times, and requires **deep equality** of everything the owner's phone can read:
the cancel response · `GET /incidents/:id` by login **and** by emergency token · the history list · the timeline · the CSV and JSON export · cancelling it again · trying to resolve it.
A mobile test does the same for the screen: the text after the first PIN and after the second is identical, online and offline.

How: a duress incident is **stored truthfully** and **shown to its owner as a cancelled one** (state `CANCELLED`, nothing attempted, no ladder). The projection is in `IncidentService.view`,
`IncidentHistoryService.summarise` and `timeline`. Two paths would otherwise give it away, so they are made to match a real cancelled incident: cancelling it again returns the view
rather than "too late", and resolving it is refused with the same words as for a cancelled incident.

## What happens to the alert

- `DURESS_CANCEL` is a legal transition from `CREATED` **only within the countdown**, exactly like `CANCEL` (`@lumo/safety-domain`, tested). After the deadline both are refused with the
  same 409 and a duress cancel starts nothing. Otherwise the one way to tell them apart would be that a duress cancel "worked" late.
- It sets `isDuress` and moves to `LOCATING`; the **queue** dispatches it at once (never inline, so the answer takes as long as a real cancel's). The position attached at the press is used;
  no continuous location, no new journey link, no recording starts (**no capture during a duress incident** is a standing rule, KI-28).
- A press that **never reached Lumo** (cancelled offline by its key) and was cancelled with the second PIN creates the incident now, as a duress incident, and sends it, without the
  position the lost request carried. The device keeps "second PIN" with the saved press so a restart settles it the same way.
- **Contacts** are told by SMS, push and voice: _"They may be under pressure right now: do not call or text them, as it may put them at risk. If you can, contact emergency services."_
  It is guidance, not a claim: Lumo does not know what is happening, only that the person gave the signal they set up. A contact's answer is recorded, halts the ladder as usual,
  and is **shown on no screen of the owner's**. The contact's own screen says their answer is not shown on the person's phone, instead of "they'll see".
- `POST /sos` with `duress: true` is **still refused** (400): starting an SOS under duress is not this milestone.

## What the person's own phone shows, and does not

Nothing says "duress": not a label, not a log, not a notification, not the history. The pad says "Cancel the alert", "Digit 5", "That PIN isn't right". The setup screen is the only place
that says what the second PIN is for.

## The limits (read these)

- **It works only within the countdown** (3 s without a PIN, 10 s with). After dispatch there is no cancel, so no duress cancel and **no duress resolve**: the person cannot end an alert that
  is under duress, and the phone says it is cancelled. Ending it is for the contacts and, outside Lumo, the person.
- **The owner's own history permanently shows a cancel.** They cannot see from their phone that an alert went out; they learn it from their contacts. (A deniable record and an honest one
  cannot both be on the same screen; this chose deniable, for the person's safety.)
- **The Settings row reveals that the feature exists.** Someone who knows Lumo, and who looks, can find "Cancel PIN". A PIN gate also makes a real, accidental cancel slower.
- **A PIN is a UI gate, not a secret.** 4 to 8 digits cannot resist someone who can read the phone's keystore. And a person who forgets both PINs cannot cancel (they can remove the PIN with their password).
- **Not switchable.** The duress path has no kill switch: if it could be turned off, the second PIN would act as a real cancel, which is the worst outcome. (A bad release is stopped by halting the rollout.)
- **Offline, the alert goes out when Lumo is next reachable**, not at the press; a phone that stays offline sends nothing, as for any alert (OFFLINE_SOS).
- **If the queue is down** when the duress cancel arrives, the cancel is refused with an error, which a person watching could notice.
- **Nothing hides the SMS the person's contacts send back**, or a contact calling them: the guidance asks contacts not to, and cannot make them.
- **A coerced person can be made to show the Settings screen**; nothing here defends against an attacker who knows and checks for the feature.

## Tests

`incident.spec.ts` (duress only within the countdown; refused like a cancel after it) · `duress.e2e-spec.ts` (equality of everything readable, by login and token; the alert really goes out with the guidance;
an ordinary alert has none; the late and cross-account refusals; offline cancel by key, arrived or not, and a repeat plans nothing twice; the countdown with and without a PIN; the password needed for the flag;
the flag in no response; the contact's answer recorded and never shown to the owner) · `duress.test.tsx` (the PINs, the pad, the identical screens online and offline, a wrong PIN, no mention of duress on the
emergency screen, a press event never meaning the second PIN, the setup screen's password, mismatch, equal PINs, store failure rolled back, removal).
