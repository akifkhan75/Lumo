# Evaluation protocol: how Lumo earns the right to say a detector works

> Implements the gates in [`AI_SAFETY_SPEC.md`](AI_SAFETY_SPEC.md) §4 for milestone 3.3. Decisions behind it: [ADR-0015](../adr/0015-phase-3-owner-decisions.md). **Until a number here is measured on the sets below, no
> document, screen or store listing may quote an accuracy, detection or false-alarm figure, and every threshold stays labelled provisional (KI-151).**

## Rules that never relax

1. **Numbers come with their n.** `scripts/eval-motion.mjs` marks any group under 30 traces **NO CLAIM**. A rate on 6 recordings is an anecdote.
2. **Held-out.** Thresholds are tuned on one set and judged on another the tuning never saw.
3. **Per group, never pooled.** Per device, per scenario, and for voice per accent. An average across groups hides the group it fails.
4. **A miss is reported before a catch.** The headline is the false-negative and false-alarm counts, not "accuracy".
5. **Abstentions are counted.** A trace the detector refused (too few or too coarse samples) is shown, not dropped.
6. **Nothing leaves the phones and the laptop.** Data is not uploaded to any service, not committed (`eval-data/` is gitignored), and not shared outside the people who consented.

## Stage 1: motion traces (build and run now; low risk)

Accelerometer samples and, where there is one, GPS speed. **No audio, no names, no precise position** (speed only). The collectors are the owner and volunteers who read and agree to the consent text below.

- **Scenarios (each with a label and what is expected):** phone dropped (soft floor, hard floor, from pocket height), phone dropped from a table; set down hard; a person sitting down heavily; walking; running; cycling over bumps; phone in a bag being carried; stairs; hard braking in a car; a drive over a pothole; a **staged soft fall onto a mattress or crash mat** (volunteers only, with a mat, and only if they choose to: **nobody is asked to fall for the data**); a ride or shaking test (a drill or a fairground ride only if the volunteer is already going).
- **Expect labels:** `fall`, `impact`, or `none`. A phone drop is recorded as `fall` or `none` according to what the rules should say, decided **before** running, in a written label sheet (so the label is not fitted to the result).
- **Devices:** iPhone X, a low-end Android; both, same scenario, so a device difference is visible. Record the sampling rate the phone actually delivered.
- **Target size:** 30 or more per scenario per device before any rate is quoted (about 25 scenarios x 2 devices is a few hundred traces). Until then the harness says **NO CLAIM**.
- **The recorder (milestone 3.3b, built in PR #53):** in a **development build, or an internal test build** (the `preview` EAS profile sets `EXPO_PUBLIC_TRACE_RECORDER=1`, so a tester can record without a laptop; the `production` profile never does, so it is not in a release), Settings shows "Record a motion trace (developer)". The person agrees to the consent text, names the phone, picks a scenario, gets a 5 s countdown, and the app records 10 s of accelerometer at 50 Hz and reports the rate the phone **actually delivered**. A recording under 40 samples or 16 Hz is refused. "Share this file" opens the system share sheet with the JSON (AirDrop, mail, a drive): **the app stores and uploads nothing**. Save each under the file name shown, in `eval-data/motion/`. Scenario labels and expectations are fixed in `apps/mobile/services/traceRecorder.ts` **before** recording. **There is deliberately no car-crash scenario**, so **impact detection stays unmeasured however much is collected** (KI-153); only fall-like and everyday-movement behaviour can be measured. Car scenarios are passenger-only. It needs no new native module: the existing dev client runs it from Metro.

## Stage 2: voice (not started; needs counsel and a decision first)

Voice is biometric-adjacent personal data in several regions. **Do not record anyone but the owner until counsel has reviewed**: what is kept, for how long, who may hear it, how a person withdraws. The first voice set is therefore **the owner's own voice plus synthetic speech**, labelled as exactly that, and any result is "on a synthetic and single-speaker set", never "works". Real accent coverage (several consenting speakers, recorded distances and noise bands per the spec) waits for the counsel review in `EXTERNAL_SETUP.md`.

- **Positives:** "Hey Lumo" (and the safeword and distress phrases, DET-6) at several distances, rooms and speeds. **Negatives matter more:** similar words ("hey Lumi", "hello", "hey Luna"), TV, music, other speakers, arguments, a child's shout. A wake word is judged mostly on **false activations per hour of negatives**, not only on catches.
- **Training audio for our own model:** synthetic speech from a text-to-speech whose terms permit this use (to be read and recorded here before use), plus consented recordings. Pre-trained openWakeWord phrase models are **not** used (ADR-0015).

## Consent text (stage 1, shown before the first recording)

> This records your phone's motion sensors for 10 seconds each time, so Lumo's developers can measure how well crash and fall detection tells a real fall from everyday movement. It records no sound, no photos and no name, and only your speed, never where you are. The files stay on your phone and the developer's laptop and are not uploaded anywhere. You can stop at any time and ask for your files to be deleted; they will be. Nothing here is a safety test: please do not fall on purpose.

## Retention and withdrawal

Raw traces are kept for **the length of the evaluation (until the thresholds are fixed and written up), then deleted**. The write-up keeps only counts and rates with their n. A volunteer's files are deleted on request, by file name, at any time. Not a legal opinion: counsel reviews this before anyone outside the owner takes part.

## What the harness prints

`node scripts/eval-motion.mjs eval-data/motion` runs the real detector over every trace and prints detection of what it should catch, false alarms on what it should ignore, per label and per device, abstentions, and **NO CLAIM** under 30. Tested in `scripts/eval-motion.test.mjs`.

## Exit criteria (proposals, owner to confirm; not claims)

Do not enable crash detection by default, and do not remove the "advisory only" wording, until: n of 30 or more in every scenario on both devices; the false-alarm count on ignore-scenarios is reported per scenario and the owner has read each nonzero one; and the battery cost of 50 Hz sampling plus GPS is measured on the low-end Android over an hour. The numbers for "good enough" are the owner's to set after seeing the data, not before.
