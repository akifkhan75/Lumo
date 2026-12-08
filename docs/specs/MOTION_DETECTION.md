# Crash and fall detection: the sequence detector (DET-4)

> **Status: built 2026-12-08, thresholds PROVISIONAL, nothing measured (KI-151).** Pure detector: `packages/safety-domain/src/motion.ts`. Judged by the decision engine
> (`signals.ts`, [`AI_SAFETY_SPEC.md`](AI_SAFETY_SPEC.md) §2). Hook: `apps/mobile/hooks/useAccidentDetector.ts`. Research and options: [`PHASE3_RESEARCH.md`](PHASE3_RESEARCH.md).

## Why

The previous trigger was one accelerometer reading over 6 G. It fired on a dropped phone and on a roller coaster (EDGE_CASES A1, A2). A single peak cannot tell those from a crash;
a **sequence** can in part: free fall before the impact, how hard and how sharp it is, whether it repeats, and whether the phone is **still afterwards**.

## The behaviour

1. **Owner:** `@lumo/safety-domain` (`detectMotion`, `decideSignals`); the mobile hook feeds it and acts on the decision.
2. The hook samples at 50 Hz. A reading of 2.5 G or more starts a window; **3 s later** the window (1.5 s before, 3 s after the peak) is judged. The decision therefore arrives about 3 s after the impact.
3. `detectMotion` returns a **candidate**, never an SOS:
   - **Repeated pattern** (three separate impacts, or 0.5 s above 2 G): not a candidate (a ride, a sport, a shake).
   - **Fall:** a near-zero-G run of at least 120 ms ending within 300 ms before an impact of 2.5 G or more. Confidence is capped at 0.75: it can **only ask**.
   - **Impact:** an impact of 4 G or more with no free fall. Confidence is capped at 0.9.
   - Stillness after the impact raises confidence; movement lowers it. Too little time after the impact to judge it counts for nothing.
   - **Too few samples, or a stream slower than about 16 Hz: it abstains** (`TOO_FEW_SAMPLES`, `SAMPLING_TOO_COARSE`), it does not guess.
4. The engine then decides. An impact counts down only with a **known speed of 6 m/s (about 22 km/h) or more**; with no speed it asks. A fall never counts down. Two cancellations in a day lower a trigger one band.
5. **Count down** (a hard impact at a known vehicle speed) opens the **existing cancellable 10 s emergency countdown** straight away. **Ask** (a fall, or an impact with no speed) shows **"Are you OK?"** (`AreYouOkPrompt`): a full-screen question that vibrates, with two large answers. **"I'm OK"** closes it and alerts no one. **"I need help"**, or **no answer in 15 s**, opens the same cancellable countdown. Nobody is alerted while the question is up, and nobody until that countdown runs out. A **15 s cooldown** stops a second prompt. Worst case a person who cannot answer waits 15 s + 10 s before contacts are alerted.
6. The existing server switch `crash_trigger` and the person's own setting still gate it.

## One shared sensor feed

The platform's accelerometer interval is a **single global setting**, not per listener. Shake asked for 100 ms and crash detection for 20 ms, each when it started, so with both on the **last to start won**: shake starting after crash detection slowed the sensor to 10 Hz, below the 16 Hz the detector needs, and the detector **silently abstained** (`SAMPLING_TOO_COARSE`). Found 2026-12-08, introduced by the 50 Hz change and fixed the same day. `apps/mobile/services/accelerometerBus.ts` now owns **one** subscription for shake, crash detection and the trace recorder: it runs at the **fastest any current consumer asked for**, recomputed as consumers come and go, hands a slower consumer only the rate it asked for (so shake still sees what it always saw, and is not made twitchier by a faster feed), isolates one consumer's fault from the others, and releases the sensor when the last one leaves. A regression test runs both hooks in both start orders and asserts 20 ms. **There is no duty cycling**: free-fall detection needs continuous samples, so the battery cost while crash detection is on is the cost of 50 Hz, **unmeasured** (the spec's under-3%-an-hour guardrail is unverified, KI-156).

## The limits (the important part)

- **Foreground only.** On iOS the sensor stops in the background; on Android 14 a background service for it is not built. The screen must not promise always-on crash detection.
- **A phone cannot reliably tell a person's fall from a phone being dropped.** That is why a fall can only ask.
- **Speed comes from the phone's own location**, read only while crash detection is on AND location permission is already granted (it never asks for it), foreground only, nothing stored or sent: the last minute of speeds lives in memory. The speed used is the **highest in the 20 s before the impact** (a crash stops the phone, so the speed at judging time is useless). **A dashboard strip says "Location is on for crash detection" and one tap turns crash detection off** (invariant 4). Without a granted permission, a fix with no speed, or iOS's -1, there is no speed and an impact **only asks** (which, in the app, opens the same countdown: KI-152). Speed is `Balanced`-accuracy GPS every 2 s: its battery cost is unmeasured, and GPS speed can be wrong in a tunnel or an urban canyon. A real crash with a hard impact and no speed is still caught; a soft one (under 4 G, no free fall) is **not** (a false negative the old 6 G threshold shared, now at a lower number but with a stricter shape).
- **Every number is a judgement**, none measured: 2.5/4 G, 120 ms, 300 ms, the stillness band, the confidence weights, the 0.5/0.8 band thresholds. No accuracy figure may be quoted.
- **Latency of about 3 s** before the countdown starts, by design (it needs to see the stillness).
- 50 Hz sampling has an **unmeasured battery cost**; the guardrail is under 3% an hour.
- Low-end phones may deliver samples at a lower rate or with jitter; below about 16 Hz the detector abstains and **no crash detection happens**, silently. KI-151.
- A person who is unconscious cannot cancel, so the countdown ends in an alert; that is intended. A person who is fine can say "I'm OK", and two of those in a day lower that trigger one band (kept on the phone only; the emergency countdown's own Cancel is not counted). The lowering is reported in the decision, but **the person is not yet told** that sensitivity was lowered (KI-152).

## The prompt's limits

It vibrates and is announced to a screen reader every 5 s, but **plays no sound** (a person with the phone out of reach, in a pocket or in a bag may not notice it; a sound needs an audio asset and a decision about volume). It is **visual and haptic only**, so a deaf-blind or screen-off case relies on the vibration. Answers are large buttons, not gestures. It appears over the dashboard only while the app is open: **foreground only**, like the detector. RTL layout and 200% text scale are not yet checked on a device.

## Failure paths

Sensor unavailable or permission missing: the hook does nothing, the manual SOS is unaffected. The app killed or backgrounded: nothing is detected. Server switch off: nothing is detected.
A candidate for an unmeasured model: the engine ignores it (`UNMEASURED`); the provisional table is what currently allows it, and it is named provisional on purpose.

## Required tests (all present)

Synthetic traces for: a dropped phone, a fall that ends still, a fall followed by movement, a car crash (with and without speed), a ride, a shake, sustained high G, braking and running, a pocket jolt, too few samples,
too coarse a stream, unordered samples, an old free fall, a short free fall, stillness with too little data. Hook: no SOS from one 6 G reading, an ask for a drop, a countdown only with speed, a pattern ignored, the cooldown, unmount cancels, one subscription across callback changes.
**These are synthetic traces written to the rules, not recordings: they prove the code does what it says, not that the rules separate real events.**
