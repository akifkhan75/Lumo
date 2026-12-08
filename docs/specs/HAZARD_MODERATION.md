# Hazard report anti-abuse (PREV-6)

> **Status: built 2026-12-08 (milestone 4.1).** Server: `HazardReportsService` (create, confirm, flag), `CreateHazardReportDto`, `FlagHazardDto`, `ConfirmHazardDto`; policy constants in `packages/safety-domain/src/hazard.ts`; migration `hazard_moderation`.
> Research and the evidence behind each rule: [`PHASE4_RESEARCH.md`](PHASE4_RESEARCH.md). Where it is read: [`HAZARD_NEARBY.md`](HAZARD_NEARBY.md).
> **Three owner decisions were open when this was built. I took the conservative option for each and it is reversible: (1) the three people-behaviour types are removed from what can be reported and what is served; (2) no free text; (3) no human reviewer exists, so hiding is automatic and review is not built.** Please confirm or change them.

## Why

A community safety map fails in known ways ([`PHASE4_RESEARCH.md`](PHASE4_RESEARCH.md) §2): it becomes a place to accuse people, a few accounts can fake a crowd, and the reporter's own location is exposed. PREV-6 asks for rate limits, duplicate clustering, no free-text naming of individuals or businesses, and no demographic fields. This is the smallest set of rules that does that without a moderator, and each is a **provisional judgement, not a measurement**.

## The rules

1. **Only conditions of a place can be reported.** The creatable types are lighting out, path blocked, broken pavement or steps, unsafe crossing, other (`HAZARD_PUBLIC_TYPES`). **Theft, harassment and aggression (`HAZARD_PEOPLE_TYPES`) are refused (400) and never served**: they describe what people did, not a place (PREV-1), and are the shape that turns a safety map into profiling. Old rows of those types stay in the database, unserved, and cannot be confirmed.
2. **No free text.** A report is a type and a position (and an optional accuracy). `description` is **refused with a 400**, not ignored; the column holds an empty string for new reports and **old rows' free text is never served** (it stays in the database; nothing was deleted). This closes KI-29.
3. **A new account cannot take part.** Reporting, confirming and flagging need an account at least **3 days old**; the refusal says how long to wait. Accounts are free, so a fresh one is the cheapest way to fake a crowd.
4. **Limits per account:** **3 reports an hour and 10 a day**, **10 confirmations a day**, **10 flags a day** (429, "try again later"), plus a per-route request limit.
5. **The same observation is not created twice.** A live, visible report of the **same type within 50 m** is returned in a 409 (`existing`, `mine`), so the person can confirm it instead (or is told it is their own).
6. **A confirmation must come from near the place.** The confirmer sends a position, the server checks it is **within 200 m** and **does not keep it** (the stored confirmation is a report id, a user id and a time). The reporter cannot confirm their own report; a hidden report or one about what people did is "not found". **The position is the device's own claim**: this raises the cost of faking a crowd, it does not prove presence.
7. **Flagging.** A flag carries a reason from a **fixed list** (`inaccurate`, `not_a_condition`, `names_a_person`, `abusive`, `other`) and nothing else. One per person per report; not your own; the same account-age and daily limits. **Three different people hide a report** (`moderation: HIDDEN`): it is **never served, never deleted**, and a hidden report cannot be confirmed. **The flagger is not told** whether it hid the report (so nobody can probe how many flags it has).
8. **No demographic fields exist** in the schema (unchanged), and **the reporter's id is never returned**.

## The limits (the important part)

- **There is no human reviewer and no review tool** (KI-158). A hidden report stays hidden until someone writes the tool. If nobody reviews, a wrongly hidden report is lost to the map. **Hiding is deliberately cheap and restoring is not**: the cost of a wrongly hidden report was judged lower than the cost of a harmful one staying up.
- **Flags can be brigaded.** Three accounts that are each three days old can hide a true report, and hiding it is silent. The age gate and the daily limits make it cost more, not impossible, and **nothing detects a coordinated flag campaign**. Likewise three such accounts that are each near a place can still make a false report look `confirmed` (KI-157).
- **"Independent" is still not enforced.** Accounts are free and unverified and there is no device model, so one person with several old-enough accounts defeats the confirmation floor. This milestone makes that slower and more visible; it does not make a community report a fact. **A report is an observation with an age and a count, never a score, and influences nothing automatically** (the PRD's rule stands).
- **A confirmer's position is the device's word.** A modified app can send any position.
- **The numbers are guesses:** 3 days, 3 an hour, 10 a day, 50 m, 200 m, three flags. They need a real pilot to tune.
- **Rejecting free text does not stop abuse through the types**: "other condition" at a business's door is still a message. Only a human or a partner can judge that.
- **Nothing here is legal advice.** Defamation, reporter data and platform liability still need counsel (PHASE4_RESEARCH §5).

## Required tests (present)

Pure (100% branch): the types partition; only places are public; the wait for a new account rounds up. DTO: public types accepted, each people type refused, the real pipeline refuses a description with a 400, flag reasons fixed, a confirmation needs a real position. Service unit: no free text stored or served, a new account refused with the wait, hourly and daily limits, duplicates (existing returned, mine, just beyond 50 m is not one, only live visible same-type), confirm (unknown, hidden and people-type as not found, own, new account, daily cap, near versus far, no position stored, duplicate, expiry never shortened), flag (own, new account, cap, the threshold hides and nothing before it, duplicate, no re-hide), and that every list and nearby query asks only for visible public reports. **End to end (real Postgres):** new account 403; description and each people type 400; the hourly limit 429; duplicates (409 with existing, mine, different type and 200 m away allowed); confirm (own 409, new 403, far 403, no position 400, near 201, once only, no position stored); flag (own 409, once each, three hide, same answer whether or not it hid, kept not deleted, hidden not confirmable, fixed reasons, new account 403); and an old people-behaviour row and old free text are never served. Mobile: the card shows no free text, flags with a fixed reason, and shows the server's refusal instead of a success.
