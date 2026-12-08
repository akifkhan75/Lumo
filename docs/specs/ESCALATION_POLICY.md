# Escalation Policy

> Implements RES-4. Evaluated by the deterministic engine in `packages/safety-domain`
> — never by a model ([ADR-0013](../adr/0013-ai-never-decides.md)).

## What it is

A user-owned, ordered plan describing **who is contacted, in what order, over which
channels, with what timeouts** — and when to stop. It is the difference between "we
texted someone" and a response that actually reaches a human.

The policy is **visible to the user before it runs** (RES-4). A user who cannot
predict what their app will do cannot trust it.

## Shape

```ts
interface EscalationPolicy {
  id: string;
  userId: string;
  name: string; // "Walk home", "Hiking"
  isDefault: boolean;

  graceSeconds: number; // default 300 · min 60 · see below
  steps: EscalationStep[]; // ordered, 1..n
  maxRecipientsPerIncident: number; // default 5
  stopOnAcknowledgement: boolean; // default true
  resumeOnUnacknowledge: boolean; // default true
  promptEmergencyNumberOnFailure: boolean; // default true
  deviationGraceSeconds: number; // default 180 — route deviation, not check-in
}

interface EscalationStep {
  order: number;
  recipients: RecipientRef[]; // contact ids, or a circle reference
  channels: Channel[]; // preference order; fallback runs within a step
  timeoutSeconds: number; // default 120 — before advancing to the next step
  requireAck: boolean; // default true
}
```

## Defaults, and why

| Value                      | Default                 | Reasoning                                                                                                                                                                                                  |
| -------------------------- | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `graceSeconds`             | **300** (5 min), min 60 | An ordinary delay is not evidence of an attack. A zero or near-zero grace is how a safety app turns traffic into an emergency and gets uninstalled. The minimum is enforced — a user cannot set it to zero |
| `timeoutSeconds` per step  | **120**                 | Long enough for someone to notice a phone; short enough that a four-step ladder completes in ~8 minutes                                                                                                    |
| `maxRecipientsPerIncident` | **5**                   | Bounds fan-out cost and alert fatigue. Also bounded independently by the PLAT-5 spend cap                                                                                                                  |
| `stopOnAcknowledgement`    | **true**                | Once a human is responding, further alerts add noise, cost and fatigue                                                                                                                                     |
| `resumeOnUnacknowledge`    | **true**                | A contact who says "I can't help after all" must not leave the user stranded                                                                                                                               |
| `deviationGraceSeconds`    | **180**                 | A single off-route fix is GPS drift or a shop. Three minutes distinguishes a detour from a diversion                                                                                                       |

All six are tunable per policy and overridable per region profile. They are config, not
architecture.

## Per-template defaults

From [`SAFETY_CHECK.md`](SAFETY_CHECK.md) — tolerance must match the activity, or the
policy is wrong in one direction or the other:

| Template         | Grace | Step timeout | Steps                                          |
| ---------------- | ----- | ------------ | ---------------------------------------------- |
| Walk Home        | 180s  | 90s          | contact 1 → contact 2 → prompt dial            |
| Date Check-In    | 300s  | 120s         | contact 1 (discreet) → contact 2 → prompt dial |
| Ride Check-In    | 180s  | 90s          | contact 1 → contact 2 → prompt dial            |
| Travel Check-In  | 1800s | 300s         | contact 1 → contact 2                          |
| Outdoor Activity | 3600s | 600s         | contact 1 → contact 2                          |
| Custom           | user  | user         | user                                           |

A hiking session tolerating hours without signal and a walk home tolerating three
minutes are both correct; one policy for both is not.

## Evaluation

```
GRACE_EXPIRED
  → step = 1
  → for each recipient in step.recipients (parallel):
        run the channel fallback chain (DELIVERY_LEDGER.md §5)
  → wait step.timeoutSeconds
  → if acknowledged and stopOnAcknowledgement → HALT
  → if more steps remain → step += 1, repeat
  → else if promptEmergencyNumberOnFailure → surface the region-correct dial action
  → incident settles to NOTIFIED / PARTIALLY_NOTIFIED / ALL_CHANNELS_FAILED
```

**Invariants**

1. Recipients are only ever contacted if **consented** (RES-7). A non-consented
   contact is skipped, and the skip is ledgered with its reason — never hidden.
2. The ladder halts **immediately** on acknowledgement; in-flight attempts are not
   cancelled but no new step begins.
3. `UNACK` resumes from the step that was in flight, not from the beginning.
4. Total attempts are bounded by `maxRecipientsPerIncident` **and** the spend cap.
   Whichever binds first is ledgered as the reason.
5. The policy is evaluated in `safety-domain` — pure, deterministic, time injected —
   so a given (policy × event sequence × clock) always yields the same decisions.
6. **Escalation never decides whether something is an emergency.** It executes what the
   session or trigger already determined ([ADR-0014](../adr/0014-modular-monolith.md)).

## Required tests

Grace below the minimum is rejected · ack at step 2 prevents step 3 · unack resumes at
step 2, not step 1 · non-consented recipient skipped and ledgered · spend cap truncates
the ladder and tells the user · all steps exhausted → `ALL_CHANNELS_FAILED` + dial
prompt · per-template defaults applied · policy visible to the user before it runs ·
identical input sequence yields identical output (determinism).

## As built — `stepLadder` in `packages/safety-domain`

The evaluator is a pure function of `(state, event, input)`, where `input` carries the
policy, a `Directory` (who exists, who has consented, what each circle contains), the
injected clock `now`, and `spendCapRecipientsRemaining`. It returns **decisions** —
`DISPATCH`, `SKIP`, `SCHEDULE_TIMEOUT`, `NOTIFY_USER_CAP`, `HALT`, `RESUME`,
`PROMPT_EMERGENCY_NUMBER`, `EXHAUSTED` — and the notifications module executes them.

Where this document was silent, it does the following. Each is a decision to review:

- **A step whose recipients are all skipped does not wait out its timeout.** There is nobody
  to wait for, so the ladder moves straight on. If that was the last step, it exhausts.
- **A step whose every attempt failed does not wait out its timeout either** (`STEP_ALL_FAILED`, 1.9). If every
  attempt of the step in flight is `FAILED` or `EXPIRED`, nobody was reached and nobody will answer, so the ladder moves
  on at once. A message that was **sent and is unconfirmed** is not failed — it may yet arrive — so that step waits.
- **A person already contacted is not contacted again** by a later step (`ALREADY_CONTACTED`),
  and a person named twice, directly or through a circle, is contacted once.
- **A cap hit is told to the user once per advance** (`NOTIFY_USER_CAP`), not once per skipped
  person. Whichever of the policy maximum and the spend cap has less room is the recorded
  reason; a tie is attributed to the policy maximum.
- **A stale or early timer changes nothing.** `STEP_TIMEOUT` carries the step it belongs to;
  a timer for another step, or one firing before the deadline, is a no-op. A timer after a
  halt is refused (`NOT_RUNNING`).
- **`UNACK` re-arms the in-flight step's timeout and does not re-dispatch.** Its recipients
  were already contacted. After the resumed step times out, the ladder moves on.
- **`requireAck` is carried through to the dispatch unchanged.** This document defines the
  field and its default but no behaviour, so the evaluator does not interpret it.
- **Policy validation refuses a step that can only email.** Email is supplementary and never
  an emergency channel; a step with no emergency-grade channel is not an alert.
- **`describePolicy` shows the plan before it runs** (RES-4), and says "will try to" — nothing
  in it claims a message arrives.
- **"Date Check-In: contact 1 (discreet)"** is not representable: the policy shape has no
  discreet flag. The template uses the same shape as the others.

## As executed — `apps/api/src/escalation` (milestone 1.9)

The evaluator decides; `EscalationService` executes, in the incident's transaction under its lock (incident → user cap →
attempt). Each decision-to-action choice below was made where this document was silent; each is a decision to review.

- **The incident's policy is a SNAPSHOT** taken when it starts, stored with the ladder's state on the incident. Editing the
  policy mid-incident changes nothing about a running one (tested).
- **No stored policy → one is derived**: every contact in priority order, 120 s per step, over push, plus SMS only if the person
  has SMS on (`sendSmsOnSos`, **default on for new accounts**, KI-83). **The first step alerts the first TWO contacts together
  (KI-93, decided)**: someone pressing SOS should not wait two minutes for the second person. The rest follow one at a time, each
  after the step before it gives way (its timeout, or every attempt in it failing). The person's own settings always bound a
  stored policy's channels too: a policy cannot turn SMS on for someone who turned it off.
- **A journey's missed check-in is deliberately NOT like this.** It is not an emergency in progress, and its template tries one
  contact first (Walk Home: contact 1 → contact 2), because a late bus is not a reason to alert two people at once.
- **Timers are queue jobs** (`incident.step`), enqueued in the same transaction that advances the ladder, so a restart or deploy
  loses none. A stale, early or repeated timer changes nothing.
- **Acknowledgement halts the ladder; resolve stops it for good** (without recording an acknowledgement). **Un-acknowledge resumes
  the step that was in flight**, re-arming its timeout without re-alerting its recipients.
- **A skip is a ledger row**: not consented (with its specific reason), removed (`CONTACT_REMOVED`), over the policy maximum
  (`MAX_RECIPIENTS`). `ALREADY_CONTACTED` is not ledgered; they already have attempts.
- **The daily cap binds per attempt** (`SPEND_CAP`), as in 1.7b; the ladder's own `spendCapRecipientsRemaining` is passed as
  `null` (unlimited) because the cap is a count per channel, not per recipient (KI-94).
- **The incident settles only when the ladder has nothing more to try**; while a later step remains it stays `NOTIFYING`.
- **API:** `GET /api/v1/escalation-policy` (the plan, in plain words, before it runs: "Try to alert…", never "will be notified")
  and `PUT` (validated: grace ≥ 60 s with its own message, no email-only step, only your own contacts, no circles yet). Login only.
- **Not built:** the app has no screen to read or edit the policy yet (KI-95); per-template defaults are in the evaluator but no
  session creates one until 1.10; channel fallback _within_ a step is parallel (every listed channel at once) for an SOS, and **sequential for a missed check-in** since milestone 2.3
  (RES-5): see the next section.

## The channel chain (RES-5, milestone 2.3)

**Decision (owner, 2026-12-08): fast for an SOS, a chain for a missed check-in.**

- **An SOS** (manual, shake, voice, crash) plans every channel of the step at once, for every contact, exactly as before. A push that is silently dead must never
  hold back the SMS to someone who may be the only person who can help. The cost is more SMS; that trade was chosen on purpose.
- **A missed check-in** (the person had a grace period and did not answer) plans the channels as a **chain**, per contact:
  1. The first channel that can really be tried is queued. A channel that is **skipped** (no app, region disallows it, daily cap) is ledgered with its reason and the
     **next is tried at once**.
  2. The next channel is planned when the first one **FAILS or EXPIRES** (immediately, before the step is judged failed), or when it is **still unconfirmed after
     60 seconds** (`FALLBACK_AFTER_SECONDS`), by a queue job, with the step's own timeout as a backstop if that job is lost.
  3. A contact who has **really been reached** (a delivered or acknowledged leg) gets no further channel. An acknowledgement halts the ladder, so no new leg starts.
  4. The chain ends when its channels are exhausted. The step is only judged failed after that, so `ALL_CHANNELS_FAILED` still means every leg failed.
- **Each leg is its own attempt and ledger row.** Fallbacks never overwrite history, the daily cap binds each leg, and a repeat of the job plans nothing twice.
- **The last leg is the person's own phone.** When nothing got through, the app offers the pre-filled text from the person's SIM (OFFLINE_SOS, 1.13c). Lumo cannot send
  it silently and does not say it does. **Voice** is not in the default chain; a policy that lists it gets it as a later leg like any other.

**Limits.** 60 seconds is a guess, not a measurement. A push is "unconfirmed" until the device receipts it, and iOS cannot receipt while backgrounded (KI-above), so an iPhone
contact will often get both. Nothing has run against a real SMS provider (EXTERNAL_SETUP).
