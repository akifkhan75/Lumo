# Report a condition: the form (PREV-1)

> **Status: built 2026-12-09 (milestone 4.3), not run on a phone.** Screen: `apps/mobile/components/ReportHazardModal.tsx`; pure rules: `apps/mobile/services/hazardReportForm.ts`. The server rules it sits on are in [`HAZARD_MODERATION.md`](HAZARD_MODERATION.md); where reports are read is [`HAZARD_NEARBY.md`](HAZARD_NEARBY.md). Research: [`PHASE4_RESEARCH.md`](PHASE4_RESEARCH.md).

## The four-part contract

1. **Owner:** the mobile screen and `hazardReportForm.ts`; the server decides everything that matters (the screen only asks).
2. **Supported platform:** Android and iOS, foreground, with location permission. It **reads** the position and never asks on its own: permission is requested only on the "Use my position" button.
3. **Failure path:** no permission, blocked, no fix, an old fix, or a rough fix each stop Send and say why in words. No connection, a timeout, being signed out, or a response with no report in it each say **"Nothing was reported"**. A refusal (an account too new, too many reports) shows the **server's own words**. None of these is ever shown as a success.
4. **Testable completion:** below.

## The behaviour

- **It asks about the place, never a person.** Five conditions only: lighting out, path blocked, broken pavement or steps, unsafe crossing, other. **There is no text field.** What people did (theft, harassment, aggression) is not offered.
- **A report is made from where you are standing.** It uses the device's own position, which must be **at most 2 minutes old and accurate to 100 m or better**; there is **no map to pick a point on**, because a report about a place you are not at is the easiest thing to fake. The screen shows the accuracy it will use.
- **Send is off until a condition is chosen and the position is good**, and its label says so to a screen reader. The position is re-checked every 5 seconds, so one that goes stale while the form is open stops being usable.
- **Before sending it says what will happen:** the report shows for N days (the type's lifetime) unless someone nearby confirms it again; **Lumo keeps your account with the report so it can limit abuse; other people never see who reported it; Lumo does not tell the police or anyone else.**
- **"Reported" appears only after the server answered with the report it made** (it has an id). It says the report is **one person's observation, shown with its age and how many people confirm it**, and that **Lumo has not told anyone**. It never says anyone was notified or alerted.
- **A duplicate is not created twice.** If a live report of the same type is within 50 m, the server returns it and the screen shows "Already reported here" with **Confirm it** (the confirmation sends the person's position, which the server accepts only from within 200 m and does not keep). If it is **the person's own**, there is no confirm button (you cannot confirm your own).
- **A failed confirmation says "Not confirmed"** with the server's words (for example "You need to be near this place"), never "recorded".

## The limits (the important part)

- **It cannot be used by an account under 3 days old, or more than 3 times an hour or 10 times a day**: the server refuses and the screen shows its words ([`HAZARD_MODERATION.md`](HAZARD_MODERATION.md)).
- **The position is the device's own claim.** A modified app can send any position; the form's accuracy and freshness checks are for honesty and ease of use, not security. The server's limits and duplicate rule are the real controls.
- **"Keeps your account with the report" is true and is a privacy cost:** the server stores the reporter's account beside the exact coordinates and expiry, and an expired report is kept (for audit). **That is the re-identification risk in the research and it is not fixed** (KI-157): separating the reporter from the position, or blurring, is still to do. The screen says it plainly rather than hiding it.
- **There is no photo, no note and no "tell the council"** by design. A condition that needs words cannot be reported here.
- **No reviewer exists** for a report others flag ([`HAZARD_MODERATION.md`](HAZARD_MODERATION.md), KI-158).
- **Not checked on a device:** a screen reader walkthrough, 200% text, right-to-left layout, a one-handed reach, and the real feel of the position gate (a phone indoors may rarely reach 100 m, which would make the form feel broken).
- A report goes live **immediately** (before any review) for a place-condition type; the only brake is flags and limits.

## Required tests (present)

Pure: a fresh precise position is ready; none, old and rough are not, with the reason and the figure; the limits' edges are inside; only the five place types, each with a lifetime; a duplicate returns the existing report and whether it is the person's own; a 409 without a usable report is just a refusal; a refusal shows the server's words; signed out, no connection, a timeout or anything unexpected is "not sent". Screen: no text input and no people types; Send is disabled until a condition and a good position, with the reason; a rough or old position blocks it; permission is asked only on a tap; the request carries the type and the device's own position and accuracy; "Reported" only after a report came back, with no claim anyone was told; a response with no report is not a success; no connection says nothing was reported and a refusal shows the server's words; a duplicate offers Confirm from where the person stands, and an own duplicate offers none; a failed confirmation says "Not confirmed"; the account note is shown. Client: the refusal body reaches the app.
