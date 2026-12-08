# The detection record: every automatic escalation reconstructible

> **Status: built 2026-12-08 (milestone 3.7a); the person and the contacts are told how it started in 3.7b.** Implements the Phase 3 exit item "every escalation reconstructible to signal + model + version + threshold" and the groundwork for explainable notifications (DET-7 area). Pure record and explanation: `packages/safety-domain/src/detection.ts`. Server sanitiser: `apps/api/src/incidents/detection.ts`. Column: `EmergencyIncident.detection`.

## Why

An alert that came from a fall detector or a voice match must be explainable afterwards: which signal, which model and **which version**, how sure it was, what the thresholds were, whether the person was asked first. Without it, nobody can answer
"why did this fire?" or audit a false alarm, and a threshold change cannot be tied to what it caused.

## The behaviour

1. The decision engine's `SignalDecision` is turned into a **`DetectionRecord`** on the phone: `v`, `action`, `askedFirst`, `promoted`, and for each signal the engine **counted**: `kind`, `label`, `modelId` (which carries the version), `confidence` (2 dp), `band`, `usedBand`, and the thresholds `medium` and `high`. A signal the engine ignored (unmeasured, disabled, stale) decided nothing and is not recorded.
2. It travels with **every attempt** of the SOS request (so a retry carries it). A **press** (manual, shake) has none.
3. **If the person was asked "Are you OK?" and did not say they were OK** (no answer, or "I need help"), `askedFirst` is true.
4. The **server rebuilds it from a whitelist**: fixed keys, kinds, bands and actions from lists, numbers in 0 to 1 with medium at most high, at most four signals, labels and model ids a plain id (`[a-z0-9._-]`, 64 characters). **Anything that does not fit is dropped, never an error:** an SOS must not fail or be delayed over its own explanation. A retry with the same key does not rewrite it.
5. It is returned as `detection` on `GET /api/v1/incidents/:id` **to the owner's login only**, never to an emergency token. It is **not** in the shareable timeline or its export, and **no model, number or detail is in any message to a contact**.
   5a. **The person is told** on the emergency screen, in plain words: "Started automatically because a fall was detected. This may be a mistake. You were asked first." (`plainDetection`: no model id, no number).
   5b. **Contacts are told what kind of trigger it was**, from the incident's trigger type (not from the record, so it cannot be spoofed by it): a **fall** or **crash** that nobody cancelled reads "Sam's phone detected what may be a fall, and the alert was not cancelled. It may be a false alarm, or they may be unable to respond." in SMS, push and voice (one `baseLine`, so the channels cannot drift). A press, a safeword, a shake and a voice trigger are still worded as the person asking. **A duress incident is worded exactly as before.** A missed check-in is unchanged.
6. `explainDetection` gives one sentence for the person or a reviewer: "A fall was detected (motion-rules-fall-v0, confidence 0.81, high; thresholds 0.50 and 0.80). You were asked first."

## What it never contains

No audio, no transcript, no safeword, no position, no sensor samples, no free text. Tested: unknown fields (a transcript, coordinates, audio) are dropped, and the stored shape is exactly the whitelist.

## The limits

- **The device is untrusted.** The server checks the shape, **not that the numbers are true**: a modified app could claim any confidence. The record is an audit aid, not proof, and **nothing reads it to decide anything**: dispatch, countdown and escalation ignore it.
- **The wording for contacts is a judgement** and needs counsel and a trial with real contacts: "may be a false alarm" is honest but could reduce urgency, and the SMS is longer. A voice or shake trigger is not distinguished from a press for contacts (the person did act on those, deliberately or by a gesture); only fall and crash are.
- A **resumed** SOS (the app was killed mid-countdown and reopened) does not send a new record, because the reopened screen has none. If the first request reached the server, the incident already holds it; if that first request never arrived (the phone was offline), the incident is raised later without one.
- Thresholds in the record are the **provisional** ones (KI-151); recording them does not make them measured.
- Only motion and speech triggers produce one today. Audio events are not built.

## Required tests (present)

Pure (100% branch): the fields, 2 dp, only counted signals, lowered and promoted bands, no extra keys, the sentence. Server unit: parity with the real device-side record; whitelist rebuild drops extra fields; every malformed shape returns null. Server e2e (Postgres): stored for an automatic trigger and returned to the owner; none for a press; a malformed record never fails the SOS and nothing from it is stored; a retry does not rewrite it. Mobile: the record is sent with every attempt and a press sends none; a safeword asks for 3 s and a fall for 10 s.
