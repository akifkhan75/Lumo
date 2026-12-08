# Recording consent: the question for counsel (milestone 2.4)

> **Status: WAITING ON COUNSEL. This is a brief, not a decision.** Lumo may not capture audio or video in any market until the questions below are
> answered in writing for that market. This blocks milestone 2.6 (evidence capture) and everything after it (2.7 to 2.11). Engineering cannot resolve it,
> and nothing here is legal advice.

## Why this is the gate

Evidence capture starts at the worst moment of someone's day, on a trigger that may be automatic or coerced. In a US state that requires **every party's**
consent to record a conversation, recording without it can be a **criminal offence committed by the user**, because our app started the recording.
Lumo's own profiles already say so: the US profile is `audioConsent: varies-subnational` and resolves unknown states to all-party; the Pakistan profile says
"confirm with counsel" and, with no known subdivisions, resolves every subdivision to the most restrictive rule. Both set `requiresOnScreenNotice: true`.
Audio **never starts silently** (EVIDENCE_PIPELINE.md). The rule applies by where the **device is**, not where the account was opened.

## The questions

1. **All-party jurisdictions (US, roughly twelve states; our list names nine and is known to be incomplete).** May Lumo capture **audio** at all, and if so
   under which of these conditions?
   - (a) **Never**: video only, no audio track, in any all-party or unknown state.
   - (b) **Only with a one-time consent from the user** shown before the first capture, plus a visible on-screen indicator while recording.
   - (c) **Only with a notice to the other parties** (an audible announcement). Is a spoken or on-screen notice by the phone enough, and does it have to be
     audible to the person recorded?
2. **Is the user's consent, given in advance in settings, enough** to cover a later automatic trigger (shake, crash, a missed check-in)? Or is consent
   needed at the moment of recording?
3. **Video without audio.** Is it unrestricted in the same states? (It avoids the wiretap statutes but may raise separate privacy law, such as a reasonable
   expectation of privacy in the place filmed.)
4. **Duress (KI-28).** The duress design shows nothing on the device, and a recording notice is a visible indicator. Both cannot hold. May Lumo record at
   all while a duress incident is running? **Standing rule until answered: no capture during a duress incident, in any market.**
5. **Pakistan.** What is the rule for recording a conversation, and does it vary by province? Until answered the profile treats every subdivision as the most
   restrictive.
6. **Minors, and recording a third party who did not install Lumo.** Any extra limits, such as where the person recorded is a minor?
7. **Evidence value.** Lumo promises **integrity** (a hash, a chain of custody), never admissibility. Is there wording we must avoid or must add?
8. **Cross-border.** A person travelling from a one-party state into an all-party state, or abroad: the device's current location decides. Is that the right
   test, and how stale may the location be before we assume the strictest rule?

## The options, and what each unblocks

| Option                                                               | What 2.6 onward could do                                                                                           | Cost                                                                           |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| **A. Video only, no audio, everywhere** (the engineering default)    | Capture, encrypted upload, Integrity Report, access audit and export can all ship. No wiretap exposure from audio. | Less useful evidence. Counsel must still clear video.                          |
| **B. Audio only where one-party is confirmed; video-only elsewhere** | Audio in confirmed one-party markets, with the on-screen indicator. Everything else as A.                          | Needs a confirmed, maintained list per market, and a correct location.         |
| **C. Audio everywhere with a one-time consent plus indicator**       | The richest evidence.                                                                                              | Only if counsel says consent in advance covers an automatic trigger. Riskiest. |

**Engineering recommendation:** build for **A**, structured so B is a profile change rather than new code (the capture path reads the incident's region
profile and refuses audio unless the profile says it may). Ask counsel to approve A and then answer B.

## What is already enforced, whatever the answer

- **Audio never starts silently**, and a recording is never started by a rehearsal.
- **No capture during a duress incident** (KI-28), in every market, until answered.
- **A market is not enabled for capture** until its profile has `recordingConsentConfirmed: true` and `legalReviewApproved: true`. Both are `false` for PK and US today.
- Capture needs an **authorised trigger** and a **visible indicator** on the person's own device (invariant 4); there is no hidden mode.

## What we need back

A written answer per market, naming the states or provinces, the wording the on-screen notice must carry, and whether (and how) consent must be refreshed.
Record it in the market's profile (`recording`) and set `recordingConsentConfirmed`. Until then 2.6 does not start.
