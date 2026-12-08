# Recording sheet: collecting the first motion traces on your two phones

> For the evaluation harness ([`EVALUATION_PROTOCOL.md`](../specs/EVALUATION_PROTOCOL.md), stage 1). **Nobody is asked to fall, crash or do anything unsafe for this.** Car scenarios are as a **passenger only**, never while driving.
> The traces are motion only (no sound, no location, no name). They stay on your phone and your laptop. Delete them when the evaluation is written up.

## Before you start (10 minutes)

1. Pull `main`, then start the dev server and open the **development build** on the phone (`pnpm --filter mobile start`). The recorder is Settings → **Record a motion trace (developer)**; it only exists in development builds.
2. Read and agree to the consent text on the screen. Name the phone exactly **`iphone-x`** or **`low-end-android`** (so the two never mix).
3. **Check the rate first.** Record one `walking` trace on each phone. The screen reports the rate the phone really delivered. On the **low-end Android, if it says under about 30 Hz, stop and tell me**: below about 16 Hz the detector abstains and crash detection silently does nothing on that phone, which is the most important finding you could make.
4. Share the file to your laptop and save it in `eval-data/motion/` (this folder is gitignored; create it). Keep the name the screen shows. Then run:

   ```
   node scripts/eval-motion.mjs eval-data/motion
   ```

   It should print your one trace and **NO CLAIM**. If it does, the whole chain works.

## How many, and which

Pass 1 is about **280 recordings (roughly 3 hours across both phones)**: enough to find problems and to see which scenarios misbehave. Pass 2 is the bigger run that can support a number. **Under 30 of a scenario per phone the harness prints NO CLAIM**, and that is correct: it is not a failure.

| Scenario id        | What                                                   | The detector should say | Pass 1 (per phone) | Target total (per phone) |
| ------------------ | ------------------------------------------------------ | ----------------------- | ------------------ | ------------------------ |
| `phone_drop_floor` | Phone dropped on a hard floor                          | `fall`                  | 10                 | 30                       |
| `phone_drop_table` | Phone dropped from a table                             | `fall`                  | 10                 | 30                       |
| `phone_drop_soft`  | Phone dropped on a bed or carpet                       | `none`                  | 10                 | 30                       |
| `set_down_hard`    | Phone set down hard                                    | `none`                  | 10                 | 30                       |
| `sit_down_heavily` | Sitting down heavily, phone in pocket                  | `none`                  | 10                 | 30                       |
| `walking`          | Walking, phone in pocket                               | `none`                  | 10                 | 30                       |
| `running`          | Running or jogging                                     | `none`                  | 10                 | 30                       |
| `stairs`           | Going down stairs                                      | `none`                  | 10                 | 30                       |
| `bag_carried`      | Carried in a bag                                       | `none`                  | 10                 | 30                       |
| `cycling_bumps`    | Cycling over bumps                                     | `none`                  | 10                 | 10                       |
| `braking_hard`     | Hard braking in a car (as a passenger)                 | `none`                  | 10                 | 10                       |
| `pothole`          | Driving over a pothole (as a passenger)                | `none`                  | 10                 | 10                       |
| `shaking`          | Shaking the phone                                      | `none`                  | 10                 | 30                       |
| `soft_fall_mat`    | Soft fall onto a crash mat (optional, volunteers only) | `fall`                  | 10                 | 10                       |

The target column is the **total** per phone, not extra. Only the scenarios marked 30 can ever reach a number; the ones marked 10 are checks for gross problems and will stay **NO CLAIM**. Do the 30s first, because they are where false alarms would come from. **Vary each one** (a different floor, height, pocket side, speed, bag) so the 30 are not 30 copies of the same event.

## Rules

- **Never fall on purpose onto anything hard.** `soft_fall_mat` is optional: only if you choose to, with a thick mat and someone watching. Skip it freely.
- **Car scenarios: passenger only.** Never operate the phone while driving.
- Keep the app open for the whole 10 seconds (a backgrounded app gives a refused recording; that is fine, record again).
- One scenario per recording. If you did it wrong, record again; do not keep a bad one.
- Do not look at the harness output between recordings and change how you record to "fix" it. The point is to see what the detector does.

## What to send back

Run the harness and send me its output (it contains counts only, no traces), plus:

- the delivered rate the low-end Android reported (a number),
- anything that went wrong (a scenario you could not do, a crash of the app, a screen that confused you),
- for any scenario where it fired when it should not have: what you were doing.

I will not quote a rate from it until a group has 30 or more, and I will report misses and false alarms before catches.

## When it is done

Delete the traces from the phones' notes or messages, and from `eval-data/motion/` once the thresholds are written up. A volunteer's files are deleted on request.
