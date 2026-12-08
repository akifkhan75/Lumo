/**
 * The loud alarm and strobe (RES-19, docs/specs/ALARM.md). Pure: no clock, no I/O, no network, no account.
 *
 * The strobe is a photosensitivity risk, so its limits are constants a test pins:
 *  - NEVER MORE THAN 3 FLASHES A SECOND (WCAG 2.3.1). It runs at 2.
 *  - OFF UNLESS THE PERSON TURNS IT ON, with the risk said in words next to the switch.
 *  - NOT AVAILABLE when the phone is set to reduce motion: that setting is the person saying "no flashing", and it wins.
 */
export const STROBE_HZ = 2;
export const STROBE_MAX_HZ = 3;
/** One flash is a lit half and a dark half. */
export const STROBE_HALF_PERIOD_MS = Math.round(1000 / (STROBE_HZ * 2));

/** How long the sound may take to start before the screen says it did not. */
export const SOUND_START_GRACE_MS = 2500;

export type SoundState = 'off' | 'starting' | 'sounding' | 'failed';

/**
 * What the screen says about the sound. It claims "sounding" only when the player says it is playing, never because the button was pressed: a
 * silent alarm that looks like a loud one is the failure this exists to avoid.
 */
export function soundState(requested: boolean, playing: boolean, msSinceRequested: number): SoundState {
  if (!requested) return 'off';
  if (playing) return 'sounding';
  return msSinceRequested >= SOUND_START_GRACE_MS ? 'failed' : 'starting';
}

export const strobeAvailable = (reduceMotion: boolean): boolean => !reduceMotion;

export const ALARM_WORDS = {
  what: 'This makes a loud noise. It does not call anyone or tell anyone. Turn your volume up.',
  strobeWarning: 'Flashing light can trigger seizures in some people. It is off unless you turn it on.',
  reduceMotion: 'The flashing light is off because your phone is set to reduce motion.',
  failed: "The sound didn't start. Check your volume and that the phone isn't on silent, then try again.",
} as const;
