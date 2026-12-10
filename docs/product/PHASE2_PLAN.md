# Phase 2 plan: evidence and discreet safety

> Scope and exit are in [`ROADMAP.md`](ROADMAP.md); requirements in [`PRD.md`](PRD.md). This file only orders the work.
> **Nothing here ships to a real user until the Phase 1 exit has been run** ([`../audit/PHASE1_EXIT.md`](../audit/PHASE1_EXIT.md)).

## Order, and why

The first rule: **the kill switch comes first**, because every later milestone adds a trigger, a recorder or a message path, and a bad release of
any of them must be stoppable without a release (EDGE_CASES E7). Features that need no outside account and no legal answer come next. Evidence
capture waits for the one open legal question.

| #    | Milestone                                    | Requirements | Needs                                                | State                                                                                              |
| ---- | -------------------------------------------- | ------------ | ---------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| 2.0  | **Kill switch and staged rollout**           | PLAT-6       | nothing                                              | **built, not yet deployed**                                                                        |
| 2.1  | Loud alarm and strobe, offline               | RES-19       | nothing (device only)                                | **built, not run on a device**                                                                     |
| 2.2  | Battery-death alert                          | RES-15       | a device to verify; push for the real send           | **built, off by default**                                                                          |
| 2.3  | SMS fallback in the ladder                   | RES-5        | Twilio to verify `delivered` (EXTERNAL_SETUP)        | **built, not run on a provider**                                                                   |
| 2.4  | **Decision: US all-party recording consent** | gate         | counsel                                              | **brief written; waiting on counsel** (blocks 2.6+)                                                |
| 2.5  | Duress code                                  | DET-8        | nothing; device projection per SAFETY_STATE_MACHINES | **built, not run on a device**                                                                     |
| 2.6  | Authorised evidence capture                  | PRO-1        | 2.4, a device                                        | **built and mounted; ran on an emulator camera (KI-166); off everywhere, not run on a real phone** |
| 2.7  | Encrypted resumable upload with verification | PRO-2        | object storage                                       | **server built (upload, read-back verification, access log), not run in production, no app yet**   |
| 2.8  | Evidence Integrity Report                    | PRO-3        | 2.7                                                  | **built (server), not run in production, no app screen**                                           |
| 2.9  | Evidence authorisation and access audit      | PRO-4        | 2.7                                                  | **server built (upload, read-back verification, access log), not run in production, no app yet**   |
| 2.10 | Incident export, consent re-confirmation     | REC-1, PRO-8 | 2.9                                                  | **export built (server, confirmation required), not run in production, no app screen**             |
| 2.11 | Retention and deletion jobs                  | PRO-5        | counsel's windows (KI-137)                           | **purge script built, off, windows are placeholders**                                              |

Discreet triggers "where the OS permits" are folded into 2.5 and 2.1 (what a trigger may do, and what the screen shows); there is no power-button
capture (permanently out of scope).

## Phase 2 exit, as a checklist for the end

- [ ] Failures are visible and never reported as backed up before verification (2.7)
- [ ] Cross-account evidence access is impossible (2.9)
- [ ] A duress cancel escalates silently and the device reveals nothing (2.5)
- [ ] Evidence survives an attacker holding the unlocked phone (2.6, 2.9)
