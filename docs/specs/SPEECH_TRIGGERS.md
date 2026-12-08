# Speech triggers by text match: wake word with intent, distress phrases, safeword (DET-5 interim, DET-6)

> **Status: matcher and routing built 2026-12-08 (3.4a); safeword setup, test and removal built the same day (3.4b). Nothing here is measured (KI-154).** Pure matcher: `packages/safety-domain/src/speech.ts`.
> Judged by the decision engine ([`AI_SAFETY_SPEC.md`](AI_SAFETY_SPEC.md) §2). Hook: `apps/mobile/hooks/useVoiceActivation.ts`. Decisions: [ADR-0015](../adr/0015-phase-3-owner-decisions.md). Research: [`PHASE3_RESEARCH.md`](PHASE3_RESEARCH.md).

## What this is, and is not

It is **string matching over the transcript the phone's own speech recogniser produced.** It is **not a wake-word model**: it listens through the OS recogniser, so it has that recogniser's accuracy, accents and
language, and none of it is measured. The open-source wake-word model of ADR-0015 is a separate, later milestone (it needs our own trained model and a licence read). This interim path exists so voice already goes through the
same deterministic engine as crash detection, and so the safeword and distress phrases can be built and tested before any model exists.

## The four-part contract

1. **Owner:** `@lumo/safety-domain` `speechSignals` and `validateSafeword` (pure); `useVoiceActivation` runs the recogniser and routes the result through `decideSignals`.
2. **Supported platform:** Android and iOS, **foreground only**. Needs a development or native build (the recogniser is a native module; not in Expo Go). No continuous background listening on iOS; on Android 14 a microphone service cannot be started from the background ([`PHASE3_RESEARCH.md`](PHASE3_RESEARCH.md) §2). **English only** (`en-US`); another language is never matched, so the feature is off for it.
3. **Failure path:** recogniser unavailable, permission denied, or an error: the hook reports it and the app turns hands-free voice off with a message, as before; the SOS button and the other triggers are unaffected. A transcript that does not match raises nothing. A model with no thresholds is `UNMEASURED` and ignored.
4. **Testable completion:** the tests listed below.

## The behaviour

- The recogniser returns alternatives, best first. The matcher turns them into **at most one signal per kind** (a repeated phrase across alternatives is one witness). Matching is whole-word, case- and punctuation-insensitive.
- **Wake word with intent:** the exact brand "lumo" plus an intent word ("help", "emergency", "sos") scores 0.85 (a countdown). A spelling variant ("loomo", "luma", "lou mo", "loom o") scores 0.65 (asks first). The brand alone, or an intent word alone, does nothing. "limo" and "lumen" are excluded.
- **Distress phrases** ("help me", "leave me alone", "get away from me", "let go of me", "stop it", "somebody help", "call the police", "call 911"): 0.6 (0.55 if not the recogniser's top alternative). **Always only asks**, because a TV, a quarrel or a joke says these too. A distress phrase **together with** the wake word is two independent signals, so promoted to a countdown.
- **Safeword:** a word or phrase the person chose, kept **on the phone only**, never sent to the server. Said as the top alternative: 0.9, **escalates at once** (zero countdown in the engine); only in a lower alternative: 0.75, asks. It must pass `validateSafeword`: at most five words; not a common word, not an existing trigger, not the wake word, not a distress phrase; a single word needs eight letters. A stored word that no longer passes is ignored.
- The engine applies its usual rules: a person's two cancellations lower a trigger (never the safeword); a 15 s cooldown stops a repeated result firing twice.
- **A weak match asks** with "We heard something that may be a call for help" and the same 15 s answer window, then the existing cancellable countdown.

## The limits (the important part)

- **Unmeasured.** The confidence numbers are a judgement about how strict the match was; `@react-native-voice/voice` gives no per-alternative confidence. No false-negative or false-alarm rate may be quoted. The evaluation set is [`EVALUATION_PROTOCOL.md`](EVALUATION_PROTOCOL.md) stage 2, which waits on counsel.
- **A coined word is transcribed unpredictably**, so the wake word may simply not be heard. A person with an accent, a speech impairment or a quiet voice may not trigger it; a person with a hearing or speech disability cannot use it at all. **Every voice trigger has a manual equivalent** (the SOS button).
- **Over-firing:** a TV or a conversation containing "lumo" and "help" would start a countdown. The countdown is cancellable and nobody is alerted until it runs out.
- **The safeword gets a 3-second cancellable window, not zero.** The engine says zero, the server allows 0 to 10, and the app asks for **3 seconds** (`SAFEWORD_COUNTDOWN_SECONDS`, the same short window as a manual press) because the recogniser can mishear an unusual word and nothing is measured. **Owner decision:** 0 is allowed by the server and the spec; set it lower only with data. The incident is recorded with trigger `safeword`.
- **Setting it (Settings → Safeword):** the word is validated (reasons shown), stored on the phone's keychain/keystore only (never sent), **hidden on screen until the person chooses to show it** (someone holding the phone must not read it), and removable; a removal the phone cannot perform says **it is still set**.
- **Testing it:** the screen listens through the live recogniser and **suspends the live triggers while it is open**, so saying the word to try it cannot start a real alert. It shows what the phone heard (on screen only), says whether the word was the best guess or only a lower one (which in real use would only ask first), times out after 15 s, and says a pass is **one try, not a guarantee**. It needs voice activation to be on and running (a development or native build): otherwise it says there is nothing to test with.
- The recogniser restarts every half second (a battery cost and, on some Android versions, an audible beep): unchanged and unmeasured.
- The transcript is held in memory long enough to match and is **never stored, logged or sent**.

## Required tests (present)

Matcher (100% branch): normalisation; exact versus variant brand; brand or intent alone; whole-word only; strongest of several alternatives as one signal; each distress phrase asks and never counts down; distress plus wake word promotes; safeword top versus lower alternative, none set, not said, invalid stored word; every validation refusal and its reason.
Hook: the wake phrase counts down; a variant asks; a distress phrase asks; the safeword escalates only when set; one fire per cooldown; junk results do nothing. Prompt: the wording for voice versus motion.
