# Phase 3 research spike: what is buildable, with what, and what must be measured first

> **Status: a spike (2026-12-08). Nothing here is built, and nothing here is a measurement.** It exists so the Phase 3 decisions are made on purpose, with the facts found and
> the unknowns named. Governing rules are in [`AI_SAFETY_SPEC.md`](AI_SAFETY_SPEC.md) and are not repeated: **AI emits signals; a deterministic engine decides; no accuracy claim
> until it is measured on a held-out, independently reviewed set; a language with no measurement has the feature disabled** (EDGE_CASES A6).
> Requirements: DET-4 (crash and fall), DET-5 (wake word), DET-6 (distress phrases and safeword), DET-7 (audio events).

## 1. What exists today (read from the code, not from the docs)

| Piece                                    | What it really is                                                                                                                                                                                    | The gap                                                                                                                                                                                 |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Wake word (`useVoiceActivation`)         | The **platform's speech recogniser** run in a loop, and a **text match**: any of five spellings of "Lumo" plus any of "emergency", "help", "sos" in one utterance, over every recogniser alternative | No model, no measurement, English only. `UNVALIDATED` in the file's own comment. It restarts the recogniser every half second, which is battery and (on some platforms) an audible beep |
| Crash (`useAccidentDetector`)            | **One reading of the accelerometer over 6 G** (100 ms sampling, 1 s debounce), which raises an SOS with the 10 s countdown                                                                           | Fires on a dropped phone and a roller coaster (A1, A2). No sequence, no context, no confirmation step beyond the countdown. Foreground only                                             |
| Shake (`useShakeDetector`)               | A threshold and a debounce                                                                                                                                                                           | Out of Phase 3 (DET-3 is done)                                                                                                                                                          |
| `SafetySignal`, the decision engine      | **Do not exist.** The spec describes them; `packages/safety-domain` has no signal type and no engine                                                                                                 | Every detector today calls "raise an SOS" directly. The layered design (signal, then rules, then confirmation, then escalation) is not built                                            |
| Distress phrases, safeword, audio events | **Not built**                                                                                                                                                                                        | all of DET-6 and DET-7                                                                                                                                                                  |

So Phase 3's first real task is not a model. It is the missing middle layer: signals in, decisions out, with the rules of AI_SAFETY_SPEC §2 as tests.

## 2. Platform limits that bound every option (verified where marked)

- **Android 14 and later** (verified, Android Developers: _Foreground service types required_, _Restrictions on starting foreground services from the background_): a foreground service must
  declare a type, and a **microphone** one needs `FOREGROUND_SERVICE_MICROPHONE` and the `RECORD_AUDIO` permission **at the moment it is created**. The permission only counts while the app is
  visible, so a microphone service **cannot be started from the background**: it must be started while the app has a visible activity, and it shows a persistent notification. So "always listening"
  on Android means: the person turns it on in the app, a notification stays up, and it stops if the service is killed.
- **iOS** (from the platform matrix; not re-verified in this spike): no continuous microphone in the background for a general app; the platform's own "Hey Siri" is not available to us. **Voice
  monitoring on iOS is foreground only, and the screen must say so** (AI_SAFETY_SPEC §6).
- **Doze and Low Power Mode** throttle background work; duty-cycling is mandatory (spec §6), and the PRD battery guardrail is **under 3% an hour** in monitoring mode.
- Sensors in the background are Android-leaning, and are restricted on iOS (matrix).

Consequence for the product copy: voice and automatic crash detection are **foreground features on iOS** and **opt-in, notification-backed services on Android**. Neither is a guard that is always on.

## 3. Options per capability

### 3.1 The decision engine and `SafetySignal` (no model): build first

Pure TypeScript in `@lumo/safety-domain`: the signal type of spec §1, the action table of spec §2 (safeword escalates at once; wake word plus intent gets the 10 s countdown; a **single audio event
never escalates**; two independent signals promote one confidence band; a person's prior cancellations lower sensitivity), thresholds supplied as data per model, version and region and **changeable
server-side** (the kill switch already carries per-trigger switches; thresholds ride the same `/config`). Fully testable today with synthetic signals. **This is a requirement for everything else
and carries no measurement risk.** Every escalation must be reconstructible from signal, model, version and threshold: the signal record is what makes that true.

### 3.2 Crash and fall (DET-4): rule-based sequence detector first, a model only if measurement says so

What the evidence says (sources below): Apple's crash detection uses **several sensors together** (a high-range accelerometer, gyroscope, barometer, microphone, GPS) and **still** triggered on roller
coasters and on a phone thrown from a motorbike mount, with a 10-second dismissal window as the mitigation. The lesson for us is that a better threshold is not the answer; **a sequence, context
and a confirmation** are. We have an accelerometer and, in the foreground, a location, and nothing else.

Proposed shape: a sliding window over the accelerometer; features such as peak, impulse width, free-fall interval before it (low magnitude for a moment), the **quiet after it** (no movement after a fall),
and sustained high-G pattern (a ride) versus a single spike (a drop); context from speed when a fix exists (vehicle speed makes a crash plausible; walking pace makes a fall plausible; stationary and
a spike is a drop). Output a **candidate** (`impact` or `fall`, with a confidence), never an SOS. A candidate asks the person ("Are you OK?", a countdown, one tap to say yes) and escalates only on no
answer, per spec §7. Start with rules, because they are reviewable and need no model file; consider a small model only if a labelled dataset shows rules cannot separate the cases.

**Needs measurement (blocking any claim):** labelled traces for drops, pocket jostle, running, cycling, rides, car braking, real falls (staged and, where an existing public dataset allows, reused:
SisFall and MobiAct are the usual candidates; **their licences and consent terms are not checked here**), on at least the low-end Android class. Without them every threshold is a guess, and the code
must say so (like KI-148).

### 3.3 Wake word (DET-5): decide after a harness exists

| Option                                          | What it is                                                        | For                                                                       | Against / unknown                                                                                                                                                                                                                                          |
| ----------------------------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Keep platform speech recognition** (today)    | OS recogniser plus text match                                     | no account, no model file, works in any language the OS supports          | unmeasured; restart loop costs battery; iOS recogniser sessions are time-limited (to verify); a coined word is transcribed inconsistently                                                                                                                  |
| **Picovoice Porcupine**                         | commercial, on-device keyword spotting, official React Native SDK | purpose-built, small, low latency, custom phrase trained in their Console | **an account and an AccessKey are required**, the licence and pricing for a commercial app are **not verified here**, the custom phrase is trained per build (not per user), and **language support for a custom Urdu or Urdu-accented phrase is unknown** |
| **openWakeWord**                                | open source, ONNX, trained largely on synthetic speech            | no vendor, no account                                                     | **no official React Native integration (a port is ours to write and maintain)**, models are English-leaning, its licence terms were **not verified here**                                                                                                  |
| A vendor package (e.g. `react-native-wakeword`) | third-party wrapper                                               | quick to try                                                              | custom words by contacting the author, maintenance and provenance unknown                                                                                                                                                                                  |

Recommendation: **do not choose yet.** Build the evaluation harness (3.4 below) so that "platform recogniser versus Porcupine versus an openWakeWord port" is a measurement, then decide. The decision
needs from the owner: whether a commercial licence and account (Picovoice) is acceptable, and which languages ship at launch (spec: every enabled profile, English and Urdu).

### 3.4 Distress phrases and a safeword (DET-6)

A **safeword the person chooses** cannot use a keyword model trained in a console per build: it would need on-device training. The workable first version is the platform recogniser's **transcript**
matched against the person's own word (text matching; no model), with Practice Mode as the way to find out whether _their_ word is recognised before relying on it, and a warning that an unusual
word or accent may not be. "Distress phrases" ("help me", "leave me alone") are the same stack and have the same unmeasured-language gate. The spec's rule: a safeword escalates at once (countdown may
be 0), because it is a deliberate act. That is the strongest reason to make a recognition failure visible and testable by the person.

### 3.5 Audio events (DET-7): last, and only ever a nudge

A YAMNet-class classifier (521 AudioSet classes; the MediaPipe build is about 4 MB and about 12 ms an inference on a Pixel 6 CPU per its model card) is small enough for a phone. But: AudioSet's rare classes
are poorly covered (glass break and shouts have far fewer examples than speech), published figures for a scream detector are not to be assumed (**none found in this spike**), false positives on TV, music
and children are the known failure, and the spec already says **a single audio event never escalates and at most asks discreetly**. It needs a native TFLite or MediaPipe module (another dev-client rebuild),
a measured label set, and per-demographic and per-noise evaluation. **It should not be started until 3.1 to 3.4 exist.**

## 4. The evaluation harness (the gate the spec demands)

No claim, no shipped detector, without it. Proposed: an offline script and a data folder (never committed, never uploaded) that runs a detector over labelled recordings or traces and prints, **per
label and per group**, the false negative rate, the false positive rate per noise band, latency, and the model and threshold used. Its outputs are the only numbers allowed in a doc. The hard part is not
the code but the **data**: consented recordings across the languages, accents, devices, distances and noise bands of spec §4, and negatives (TV, arguments, music). Collecting people's voices is a consent,
retention and ethics question for the owner (and counsel: biometric and voice-data rules vary by region; `PRIVACY_AND_CONSENT.md`), not an engineering detail. **Until it exists, the platform recogniser
path stays as it is, labelled unvalidated, and no new wake-word claim is made.**

## 5. Proposed milestones

| #   | Milestone                                                                                                                                                                                      | Needs                                                 | Output                                                                                                                                                                                                               |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 3.1 | `SafetySignal` and the decision engine in `@lumo/safety-domain`, thresholds as data, the spec §2 table as tests, the signal record                                                             | nothing                                               | **BUILT 2026-12-08.** The middle layer; the crash detector routes through it, the wake word does not yet                                                                                                             |
| 3.2 | Crash and fall candidate detector (rules over a sliding window, context, a confirmation step instead of a bare countdown) replacing the single 6 G, behind the existing `crash_trigger` switch | nothing to build; **data to claim anything**          | **BUILT 2026-12-08** ([`MOTION_DETECTION.md`](MOTION_DETECTION.md)): an advisory detector, thresholds provisional (KI-151)                                                                                           |
| 3.3 | The evaluation harness and a data-collection protocol                                                                                                                                          | **owner and counsel: consent, retention, ethics**     | the ability to measure                                                                                                                                                                                               |
| 3.4 | Safeword and distress phrases by transcript match, with Practice Mode to test a person's own word, per-language disabled when unmeasured                                                       | 3.1, 3.3 for any claim                                | DET-6 at the level the platform recogniser allows **3.4a BUILT 2026-12-08** ([`SPEECH_TRIGGERS.md`](SPEECH_TRIGGERS.md)): matcher and engine routing; **3.4b BUILT** the same day: safeword setup, test and removal. |
| 3.5 | Wake-word decision (platform, Porcupine or openWakeWord) from a measurement                                                                                                                    | 3.3, and **accounts and licence review if Porcupine** | DET-5 on a measured footing                                                                                                                                                                                          |
| 3.6 | Audio-event classifier as a sensitivity nudge only                                                                                                                                             | 3.1, 3.3, a native module                             | DET-7                                                                                                                                                                                                                |

> **Also built (3.7a):** the per-escalation record ([`DETECTION_RECORD.md`](DETECTION_RECORD.md)), the Phase 3 "reconstructible" exit item. The person's own explanation and the contacts' wording (3.7b) are built too.

> **Also built:** a shared accelerometer feed (`MOTION_DETECTION.md`, KI-156), which fixed a defect where shake could silently slow the sensor below what crash detection needs. Duty cycling and the battery measurement are not done.

## 6. What this spike needs from the owner

> **Answered 2026-12-08, see [ADR-0015](../adr/0015-phase-3-owner-decisions.md):** open-source wake word (and the research found the pre-trained openWakeWord models are non-commercial, so we train our own head), English only, a staged consented data protocol ([`EVALUATION_PROTOCOL.md`](EVALUATION_PROTOCOL.md)), an iPhone X and a low-end Android.

1. **A commercial wake-word licence (Porcupine): acceptable or not?** It means an account, an AccessKey in the build, and a licence review. If not, the open path is a port we maintain.
2. **Languages at launch** (English and Urdu are in the enabled profiles): each unmeasured one ships with the feature off.
3. **Data collection:** are you willing to run a consented recording and sensor-trace collection, and under what retention and ethics terms (counsel)? Without it, 3.3 onward are claims-free engineering only.
4. **Devices:** at least four device classes including a low-end Android (spec §4) for measuring battery and latency.

## 7. Sources

- Android Developers, [Foreground service types are required](https://developer.android.com/about/versions/14/changes/fgs-types-required) and [Restrictions on starting foreground services from the background](https://developer.android.com/develop/background-work/services/fgs/restrictions-bg-start): microphone type and `RECORD_AUDIO` at creation, and no while-in-use microphone access from the background (verified in this spike).
- Picovoice, [Porcupine for React Native](https://picovoice.ai/docs/quick-start/porcupine-react-native/): AccessKey and account, custom `.ppn` word trained in their Console. Licence and pricing **not verified**.
- Picovoice, [Wake word detection in React Native](https://picovoice.ai/blog/wake-word-detection-in-react-native/) (vendor material, read as such).
- openWakeWord (open source, ONNX): no official React Native support was found; licence **not verified**.
- Press on iPhone crash detection and roller coasters, as evidence of the failure mode and of a 10-second dismissal window: [Hackaday](https://hackaday.com/2022/10/12/rollercoasters-are-triggering-the-iphones-crash-detection-system), [Jalopnik](https://jalopnik.com/roller-coasters-basic-clumsiness-are-triggering-the-ip-1849637474), [TechSpot](https://www.techspot.com/news/96262-iphone-14-crash-detection-inadvertently-triggering-roller-coasters.html). Late 2022; Apple's current behaviour may differ. Nothing on Google's crash detection internals was found.
- MediaPipe, [Audio classifier (YAMNet) model card](https://huggingface.co/litert-community/MediaPipe-AudioClassifier-YAMNet) and [TensorFlow Lite audio classification overview](https://www.tensorflow.org/lite/examples/audio_classification/overview): 521 classes, about 4 MB, about 12 ms on a Pixel 6 CPU (as stated there; not measured by us).

## 8. What this spike did not do

It built nothing, measured nothing and tested no library on a device. It did not check iOS behaviour first-hand, any licence text, any Urdu support, or any public dataset's terms. Each of those is an open item
to close before the milestone that depends on it.
