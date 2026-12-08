# Loud alarm and flashing screen (RES-19)

> **Status: built (milestone 2.1); never run on a device.** Two new native modules (`expo-audio`, `expo-keep-awake`) mean the dev client must be rebuilt (KI-124).
> The requirement: _functions with no network and no account._

## What it is, and what it is not

A loud, looping siren, and an optional flashing screen, started by a person who wants to be noticed or to put someone off. **It is not an alert.**
It calls nobody, tells nobody, and uploads nothing, and the screen says so in its first paragraph. Pressing it starts no incident and spends no
SMS. (It sits next to the dialler on the emergency screen precisely because they are different things.)

## The four-part contract

| Part        | What                                                                                                                                                                                          |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Trigger** | A person's tap on **Loud alarm** on the emergency screen (which is reachable signed out and offline: KI-27), then **START ALARM**. Opening the screen makes no noise.                         |
| **Effect**  | A looping siren at full player volume, audible with the silent switch on (`playsInSilentMode`). Optionally the screen alternates white and black. The screen is kept awake while either runs. |
| **Failure** | The screen says "sounding" **only when the player reports it is playing**, "Starting…" for up to 2.5 s, then says the sound did not start and what to check. A silent alarm never looks loud. |
| **Stop**    | One large **STOP**; **Close** stops it too; leaving the screen in any way pauses the player. Nothing keeps a siren running behind the person's back.                                          |

## Why it needs nothing

`AlarmScreen` imports no network service and no account storage, and a test makes the module throw if either is imported. It reads no setting. The
sound is a file in the app (`assets/audio/siren.wav`, generated, no third-party audio). The `Alarm` route is registered outside the auth
conditional, like `Emergency`.

## The strobe is a photosensitivity risk, so it is fenced

- **Never more than 3 flashes a second** (WCAG 2.3.1). It runs at 2. The constants are in `services/alarm.ts` and a test pins the rate.
- **Off until the person turns it on**, with "Flashing light can trigger seizures in some people" beside the switch.
- **Unavailable when the phone is set to reduce motion**, and it says why. That setting is the person saying "no flashing", and it wins.
- The STOP and Close buttons keep a fixed high-contrast look on both the white and the black phase.

## Honest limits

- **The app cannot set the phone's volume.** It says "Turn your volume up". It does not claim the alarm is loud, only that it is sounding.
- **No LED torch.** It would need the camera permission and a native module for a small gain; the strobe is the screen only.
- **The alarm stops if the app is put in the background or the phone locks** (no background audio mode is configured on purpose: no always-on
  media session, no lock-screen controls that could show the alarm to someone else). The screen is kept awake instead.
- A siren draws attention to the person as well as away from an attacker. Whether to use it is theirs; the screen does not push it.

## Tests

`services/alarm.ts` rules (safe rate; "sounding" only when playing, "failed" after the grace; reduce motion removes the strobe) · screen (says what it
is and makes no noise on open; start loops at full volume and waits for the player; reports failure plainly; stop and leaving both silence it; strobe
off by default, warns, flips once per half period, off means steady; reduce motion disables it; imports no network or account) · the emergency screen
offers it after the dialler and starting it sends no alert · the accessibility floor covers it.
