# Moving away from the destination (RES-14)

> **Status: built (milestone RES-14), server and app, behind the `route_deviation` switch which is OFF by default. Never run on a device**, and not to be switched on until push to
> the person's own phone is verified end to end (EXTERNAL_SETUP), for the same reason as the battery watchdog (BATTERY_WATCHDOG.md).
> The requirement: _a meaningful deviation accounts for GPS accuracy and normal detours; it notifies the user discreetly first and only escalates per policy_ (PRD RES-14).

## What "deviation" means here, and why not "off the route"

A journey has a **destination** (optional) and **no planned route**: Lumo does not route. So "off the route" has no meaning. What can be seen is **progress**: how close to the
destination the person has got, and whether they are now clearly further away than their best, and staying so. Walking round a block, a diversion or a shop moves the distance up
and down. A person being taken somewhere else moves it up and keeps it up. So the rule (`detectDeviation`, `@lumo/safety-domain`, pure, 100% branch covered) is:

1. Use only fixes precise enough to mean something (accuracy 100 m or better).
2. The **best progress** is the nearest such fix so far.
3. A fix is a **retreat** when it is further than the best by more than the **retreat margin**: the kind's margin, or three times the fixes' own error, whichever is larger.
4. A **deviation** is a run of the **latest** fixes that are all retreats: at least 3 of them, spanning at least the **persistence time**. One fix back inside the margin ends the run.
5. The latest fix must be recent (10 minutes, by the server's clock at upload), so an old upload is not mistaken for where the person is now.

A single off-route fix never counts, and neither does GPS drift (JOURNEY_GUARDIAN.md: "must not cry wolf").

| Kind                          | Retreat margin | Persistence  | Why                                                                                |
| ----------------------------- | -------------- | ------------ | ---------------------------------------------------------------------------------- |
| `walk_home`                   | 400 m          | 8 min        | a walker's detours are short                                                       |
| `date`                        | 400 m          | 10 min       | a meeting place is a place a person can be taken away from; a little more patience |
| `ride`                        | 1000 m         | 8 min        | a taxi goes round traffic and one-way streets                                      |
| `outdoor`, `travel`, `custom` | none           | never judged | a loop, a long trip or a bare timer legitimately goes away from where it ends      |

**These numbers are judgement, not measurement** (KI-148). They are constants in `deviation.ts`, tested at their edges.

## What it does, and does not do

- It does **not** alert a contact. When a deviation is found the machine's own `DEVIATION_DETECTED` transition fires and the journey's check-in is **brought forward to now**. That asks
  the **person**, "Your position has been moving away from where you said you were going. Are you OK?", through the ordinary deadline step. If they answer, nothing else happens and
  nobody is told. If they do not, the ordinary grace period runs and then the ordinary missed-check-in alert goes to their contacts.
- A contact in that case gets the usual message plus one factual sentence: _"The positions Lumo has for Sam's journey had been moving away from where they were going for about 12
  minutes."_ It reports what the positions showed and for how long. It never says why, never "taken", "lost" or "wrong way", and carries no coordinate. Lumo does not know.
- **One early question per journey, whatever raised it:** the watchdog and this share the allowance (`quietAdvancedAt` / `deviationAdvancedAt`). It is **inert for a person with no push
  address** (nobody could be asked), and **off unless `route_deviation` is on** (a staged rollout is bucketed by person).
- It is checked when positions are uploaded, so it only sees what the app uploads **while it is open** (foreground only, by design).

## The destination

Until now the app could not set one (the API accepted it; nothing sent it). A journey now has an optional **"Where are you going"**: the person types an address, the **phone's own
geocoder** finds it, and the screen shows it back with how far it is from them, so a wrong match is seen before it is used. Lumo never guesses a destination and does not look one up
on a server. With a destination, and positions saved, the existing arrival rule also works (a fix within 75 m and no less precise than 75 m marks the person arrived; they can always end it
themselves). Without positions saved, the screen says Lumo cannot tell when they arrive or whether they are moving away.

## What the person is told

When the switch is on and the kind is one it judges: _"If your position keeps moving away from Home for about 8 minutes, Lumo will ask if you're OK a little early. If you don't answer, your
contacts may be told, as for any missed check-in. Lumo only checks while the app is open."_ on the setup screen and while the journey runs.

## The limits

- **Foreground only.** A phone in a pocket uploads nothing, so this sees a journey only while the app is open. It is a nudge, not a guard.
- **It needs a destination the person chose, and a good lookup.** A wrong match gives a wrong baseline. Offline there is no lookup.
- **Straight-line distance.** A real route that curves away (a river crossing, a one-way system) looks like a retreat. That is why the margins are generous and why it asks the person first.
- **It cannot tell being taken from changing your mind.** Someone who walks to a shop first and then on will be asked once; one tap answers it.
- **Asking needs push to work**, which it does not yet (no FCM, no APNs). Until then it stays off.
- **Once per journey**, and not at all for a journey that had already been asked.

## Tests

`deviation.spec.ts` (every reason and edge: wrong way flagged, kinds without a rule, no destination, one stray fix, a detour that comes back, too short, too few fixes, imprecise fixes
ignored both ways, the margin growing with error, a stale upload, any order, starting the wrong way) · `sessions.e2e-spec.ts` (off by default; asks the person through the machine's own
transition and tells no contact; an answer ends it and it cannot ask twice; nothing without the evidence; shares the allowance with the watchdog; inert with no push address; the contact's
sentence and no guess at why; an ordinary missed check-in has none) · mobile (the destination helpers, the lookup found, not found, offline, a stale match dropped, the note only when on).
