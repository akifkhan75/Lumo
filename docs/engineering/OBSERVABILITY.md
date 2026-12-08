# Observability

> Implements PLAT-8. **An observability pipeline that leaks location is itself a
> safety incident.**

## The privacy constraint comes first

**Never** in logs, metrics labels, traces or error reports: coordinates · phone
numbers · contact names · message bodies · evidence URLs · medical data.

Use `userId`/`incidentId` references instead. Aggregate counts only. Enforced by a
log-scrubbing layer plus review, not by good intentions.

## Dashboards

| Dashboard              | Signals                                                                                                  |
| ---------------------- | -------------------------------------------------------------------------------------------------------- |
| **Emergency delivery** | Attempts by channel/state/region · delivery and ack rates · p95 queue→sent · `ALL_CHANNELS_FAILED` count |
| **Trigger health**     | Activations by type · cancellation rate (false-positive proxy) · per-trigger armed-vs-configured gap     |
| **Session health**     | Started/completed/expired · missed check-ins · escalations raised                                        |
| **Platform**           | Trigger availability by OS version/OEM · permission-denied rates · background-kill rates                 |
| **Evidence**           | Upload success · resume rate · verification failures · storage                                           |
| **Cost**               | Spend per user/day · cap hits · cost per incident                                                        |
| **Client**             | Crash-free sessions · battery drain in monitoring mode · app start time                                  |

## Alerts

| Condition                                           | Severity                                |
| --------------------------------------------------- | --------------------------------------- |
| Any `ALL_CHANNELS_FAILED`                           | **Page on-call**                        |
| Delivery success < 95% / 15 min, any channel+region | Page                                    |
| p95 queue→sent > 2s                                 | Page                                    |
| `/sos` error rate > 0.1%                            | Page                                    |
| Terminal `UNKNOWN` rate rising in a region          | Warn — a receipt-capability regression  |
| Spend approaching cap                               | Warn                                    |
| Cancellation rate rising for a trigger              | Warn — threshold drift                  |
| Trigger availability drops after an OS update       | **Page — a platform safety regression** |

## Incident response

`ALL_CHANNELS_FAILED` and `/sos` failures are **Sev-1**: a named on-call owner,
documented runbook, and a post-incident review. The kill switch (PLAT-6) is the first
mitigation lever for a regressed feature.

## What is built (PLAT-8, 2026-12-08), and what is not

**Built**

- **The log invariant, tested.** `test/log-privacy.e2e-spec.ts` captures every logger line, console call and byte to stdout and stderr while the real app runs an SOS with a
  position, a duress cancel and its dispatch, a journey that goes quiet and misses its check-in, a link view, validation failures carrying a phone number and a position, an
  unexpected failure whose message quotes personal data, and an unparseable model reply, with distinctive seeded values (a coordinate, a number, an email, a name, an
  allergy, a PIN, a password). None may appear. It found two leaks, now fixed: the exception filter wrote the **full stack including the message** (Prisma-style messages quote
  the arguments of the failed call), and the AI service wrote the model's **raw reply** plus a parser error that quotes it. `common/safe-error.ts` is what a log may now say
  about an error: its kind, a short code, the model and field **names**, and the stack's frames; never the message. The reference id on the line is how a person finds it.
- **The operations report**, `pnpm --filter api ops:report [--days N]`: JSON of delivery outcomes by channel and state, why attempts did not go, queue-to-sent and queue-to-delivered
  p50/p95 by channel, acknowledgement rate, `ALL_CHANNELS_FAILED`, cancelled-within-countdown (the false-activation measure), spend-cap hits, and watchdog fires. It is read from the
  ledger rows (not from in-process counters, which reset on restart), excludes rehearsals, and holds **no per-person or per-incident row, and not even an opaque id**. A **script, not an
  endpoint**, because there is no admin sign-in to protect one with.
- **A page line.** A real incident that reaches nobody logs exactly `LUMO_PAGE ALL_CHANNELS_FAILED incident=<id>` (`PAGE_ALL_CHANNELS_FAILED`, pinned by a test: changing it silently turns the
  alert off). A rehearsal never emits it. The id is opaque; the line has nothing else.

**Duress and the report.** A duress incident is real and dispatched, and the report counts it so: an operator must know alerts are going out, and it counts as dispatched, not as cancelled.
The report is aggregate-only on purpose: there is no operator view of one incident that could be read back to its owner (specs/DURESS.md). Do not add one.

**Not built**

- **Nobody is paged.** Nothing here sends a page: a log alert on the line above has to be wired up on the host (Railway log alerts, or a drain to a service), and someone has to be on call.
  Until then `ALL_CHANNELS_FAILED` is a log line nobody reads. (EXTERNAL_SETUP.)
- **No dashboards, no scheduled report, no alert on delivery success, queue latency or `/sos` error rate** (those thresholds above are the target, not the state). The report can be run by hand
  or on a schedule, and a 5xx on `POST /api/v1/sos` is already logged with its route.
- **Client signals** (trigger availability by OS version, permission-denied, background-kill, battery drain, crash-free sessions) need a client reporting pipeline that does not exist, and one
  designed so it carries no position. **Upload failure** is `null` in the report: uploads are not built (milestone 2.7), so it is not zero.
- **`ledger.counters`** is still in memory and resets on restart; nothing depends on it for the report.
