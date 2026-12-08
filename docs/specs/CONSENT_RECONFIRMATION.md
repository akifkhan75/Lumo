# Re-confirming who can reach you (PRO-8)

> **Status: built; never run on a device.** The primary stalkerware mitigation (PRD, EDGE_CASES C3): sharing that lasts is checked again by the person it is about, in front of what it
> actually gives, and what an unanswered check does was decided on purpose.

## The problem

Lumo can alert a contact about a person, and put that person's position in the alert. The inversion (C3) is a contact the person would not now choose: someone who set Lumo up on their
phone, or had it set up for them, or who simply stopped being someone they trust, and then stayed on the list because nobody looked. Lumo already has no persistent tracking and a
visible indicator while a link is live (PRO-7, invariant 4); what lasts for months is **who is a contact**. That is what is re-confirmed.

## What is re-confirmed, and by whom

- **Each contact who has agreed** (a live `contact_role` consent) has a date by which **the person** (the owner, on their own login) is asked "still right?". The contact is not asked: the person
  the sharing is about is.
- A confirmation lasts **90 days** and slides: confirming moves the next date out another 90. The question is called **"due soon"** for its last 14 days and **"overdue"** after.
- A contact who agreed before this existed has no stored date and counts from when they agreed. A new contact is due 90 days after they agree.

## What the person sees

**Settings, "Who can reach you"**, and a **nudge on the dashboard** whenever any contact is due soon or overdue (it names no one: a dashboard can be seen over a shoulder). The screen lists every contact
who has agreed with **what they receive**:

- "Is alerted if you press SOS or miss a check-in."
- "Their alert includes your last position" (or "does not", from the person's own setting).
- Any medical details they may see after an alert, or that those are paused.
- When the person last confirmed them and when they are next asked.

Each has **Still right** and **Remove** (asks first; it is the same removal the Contact screen does), and there is **Everyone is still right**. The point of listing what each contact gets is that a contact the person did
not expect is _seen_ with their name next to it.

## What an unanswered question does, and does not

This is the design decision (owner delegated it, 2026-12-08), and it is **not** "stop alerting them":

- **An SOS and a missed check-in always go to a contact whose confirmation is overdue.** A missed alert is the worse failure, and a person who ignores a reminder is far more likely busy than in danger. A test
  pins it: an SOS still reaches a contact whose confirmation is more than a year overdue.
- **Optional medical details** shared with that contact (PRO-6) **pause once the question has gone a month past due** unanswered, and the grant is kept: it returns the moment the person confirms. The owner is
  shown that it is paused and why.
- The dashboard nudge **stays until the question is answered.** Nothing else changes.

## Records

Every confirmation writes an `AuditLog` row (`contact.reconfirmed`, who and which contact, no content) and sets `ConsentRecord.reconfirmedAt` / `reconfirmDueAt`. Consent stays a record, never a flag.

## Endpoints (login only: an emergency token is refused)

`GET /api/v1/trusted-contacts/review` · `POST /api/v1/trusted-contacts/:id/reconfirm` (204; 404 for someone else's, a removed one, one who has not agreed, or a stranger's id) ·
`POST /api/v1/trusted-contacts/reconfirm` (`{ confirmed: n }`).

## The limits

- **The person can be made to confirm.** Someone controlling the phone, or standing over the person, can tap "still right". This makes a forgotten or unwanted contact _visible_ and puts a date on it; it does not
  defend against coercion at the moment of asking (duress has no part in it).
- **It does not stop alerts, so an unwanted contact keeps being alerted until the person removes them.** That was chosen over the opposite risk (a person silently left unprotected). The cost is that the
  stalkerware case is mitigated by being seen, not by being stopped.
- **There is no push reminder yet** (push does not work on either platform yet). The reminder is the dashboard nudge and the Settings count, so a person who never opens the app is never reminded.
- **The contact is not asked.** A contact who has changed their mind withdraws through their own link (TRUSTED_CONTACTS.md), which already works.
- **A claimed contact's account, a journey link and the emergency token are unaffected:** links expire with the journey (PRO-7), and the token is unrelated.
- **90 days and 14 and 30 are judgement**, not measured (KI-149).

## Tests

`reconfirm.spec.ts` (the dates, the states at their edges, the pause threshold) · `contact-review.e2e-spec.ts` (the list and who is left out; ok, soon and overdue; legacy consent; the person's own and login only;
confirm one and its record; the 404s; confirm all; an SOS still reaches an overdue contact; medical details readable until a month overdue, paused and shown as paused after, restored on confirm with the grant
intact) · `contactReview.test.tsx` (the words, what each receives, confirm, failure, all, remove with a prior ask, failure, load failure, the nudge naming no one, the hook, the Settings count) · the accessibility audit.
