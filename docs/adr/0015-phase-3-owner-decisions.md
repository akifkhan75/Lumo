# ADR-0015: Phase 3 owner decisions: open-source wake word, English first, measure before claiming

- **Status:** Accepted · **Date:** 2026-12-08 · **Deciders:** Owner (the four questions in [`PHASE3_RESEARCH.md`](../specs/PHASE3_RESEARCH.md) §6)

## Decisions

1. **Wake word: open source, not a commercial licence.** No Picovoice account or AccessKey.
2. **Language at launch: English only.** Every other language ships with the feature off (EDGE_CASES A6), and is not a gap to hide.
3. **Data collection: "do what is best", delegated.** Resolved below as a staged, consented, local-first protocol ([`EVALUATION_PROTOCOL.md`](../specs/EVALUATION_PROTOCOL.md)).
4. **Devices:** an **iPhone X** and a **low-end Android**.

## What the research found about decision 1 (checked 2026-12-08)

- openWakeWord's **code** is reported as Apache 2.0, and its feature backbone is a Google module under Apache 2.0.
- **Its pre-trained phrase models are CC BY-NC-SA 4.0** (non-commercial, share-alike), because some training data had unknown or restrictive licences. **They cannot ship in a commercial app.**
- So "open source" here means: **train our own "Hey Lumo" classification head** on the Apache-licensed backbone, with training audio whose licence we can state (synthetic speech from a TTS whose terms allow it, plus our own consented recordings). That is a training pipeline we own, not a download.
- There is **no official React Native port**. ONNX Runtime has a React Native binding, so a port is possible; it is ours to write and maintain. A third-party package (`react-native-wakeword`, Davoice) exists but custom words go through the vendor and its provenance is unchecked.
- I did **not** read the repo's LICENSE file itself or the TTS terms, and **have not** verified that the Apache backbone's terms cover our use. Counsel or a careful read must close this before any model ships.

## Consequences

- Wake word (DET-5) is now a **larger** milestone than the Porcupine route would have been: a training pipeline, a model we can evaluate, and a native ONNX integration (another dev-client rebuild). It stays behind the evaluation harness: **no wake-word claim until measured.**
- The **platform speech recogniser path stays as it is, labelled unvalidated**, until a trained model beats it on the held-out set.
- **iPhone X** is the last generation that cannot run iOS 17 or later (it tops out at iOS 16), so results from it say nothing about newer iPhones' microphone and motion hardware; and iOS keeps voice and crash detection **foreground only** regardless. The Android is the case that matters for background and battery claims.
- **English only** means English-accent coverage is the measurement that matters: the protocol asks for speakers of more than one accent, and a result on one accent is reported as one accent.
