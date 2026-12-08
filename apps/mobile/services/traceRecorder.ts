/**
 * Trace recording for the evaluation harness (docs/specs/EVALUATION_PROTOCOL.md, stage 1). Pure: no clock, no sensor, no storage.
 * DEV BUILDS ONLY: the screen that uses this is not registered, and has no way in, in a release build.
 *
 * `expect` is the PRODUCT INTENT, written here and fixed BEFORE anything is recorded, so a label is never fitted to what the detector did. "none" means: the person should not be
 * asked "are you OK?" for this. "fall" means a question is acceptable (a phone drop cannot be told from a fall: that limit is known, so a drop is labelled "fall").
 * There is deliberately NO car-crash scenario: nobody is asked to crash. Impact detection therefore stays UNMEASURED however much data is collected (KI-153).
 */
export type Expect = 'none' | 'fall' | 'impact';

export interface Scenario {
  readonly id: string;
  readonly label: string;
  readonly expect: Expect;
  /** What to do, in a sentence, once the countdown ends. */
  readonly instruction: string;
  /** Needs a person to opt in on purpose; never suggested as something to do for the data. */
  readonly volunteerOnly?: boolean;
}

export const SCENARIOS: readonly Scenario[] = [
  { id: 'phone_drop_floor', label: 'Phone dropped on a hard floor', expect: 'fall', instruction: 'Hold the phone at waist height and let go.' },
  { id: 'phone_drop_table', label: 'Phone dropped from a table', expect: 'fall', instruction: 'Push the phone off a table edge onto a hard floor.' },
  { id: 'phone_drop_soft', label: 'Phone dropped on a bed or carpet', expect: 'none', instruction: 'Let the phone fall onto a bed or thick carpet.' },
  { id: 'set_down_hard', label: 'Phone set down hard', expect: 'none', instruction: 'Put the phone down firmly on a table.' },
  { id: 'sit_down_heavily', label: 'Sitting down heavily, phone in pocket', expect: 'none', instruction: 'Phone in your pocket, drop into a chair.' },
  { id: 'walking', label: 'Walking, phone in pocket', expect: 'none', instruction: 'Put the phone in your pocket and walk normally.' },
  { id: 'running', label: 'Running or jogging', expect: 'none', instruction: 'Phone in a pocket or armband, jog on the spot or outside.' },
  { id: 'stairs', label: 'Going down stairs', expect: 'none', instruction: 'Phone in your pocket, walk down a flight of stairs.' },
  { id: 'bag_carried', label: 'Carried in a bag', expect: 'none', instruction: 'Phone in a bag, walk with the bag bumping against you.' },
  { id: 'cycling_bumps', label: 'Cycling over bumps', expect: 'none', instruction: 'Ride over a kerb or a rough path, phone in a pocket or bag.' },
  { id: 'braking_hard', label: 'Hard braking in a car (as a passenger)', expect: 'none', instruction: 'As a PASSENGER only, brake firmly at a safe moment. Never do this while driving.' },
  { id: 'pothole', label: 'Driving over a pothole (as a passenger)', expect: 'none', instruction: 'As a PASSENGER, record while the car goes over a bump or pothole.' },
  { id: 'shaking', label: 'Shaking the phone', expect: 'none', instruction: 'Shake the phone hard in your hand.' },
  { id: 'soft_fall_mat', label: 'Soft fall onto a crash mat', expect: 'fall', instruction: 'Only if you choose to, with a thick mat and someone watching: sit then lie down quickly, phone in your pocket. Never fall on purpose onto anything hard.', volunteerOnly: true },
];

export const COUNTDOWN_SECONDS = 5;
export const RECORD_SECONDS = 10;
export const SAMPLE_INTERVAL_MS = 20;

export const CONSENT_TEXT =
  "This records your phone's motion sensors for 10 seconds each time, so Lumo's developers can measure how well crash and fall detection tells a real fall from everyday movement. " +
  'It records no sound, no photos and no name, and no location. The files stay on your phone and the developer\'s laptop and are not uploaded anywhere. ' +
  'You can stop at any time and ask for your files to be deleted; they will be. Nothing here is a safety test: please do not fall on purpose.';

export interface RawSample { readonly t: number; readonly x: number; readonly y: number; readonly z: number }

export interface TraceFile {
  readonly label: string;
  readonly expect: Expect;
  readonly device: string;
  readonly recordedAt: string;
  readonly deliveredHz: number;
  readonly samples: readonly RawSample[];
}

/** The device label becomes part of a file name and a group key: lower case, letters, digits and dashes only. A blank name is not allowed (an unlabelled device would hide a per-device failure). */
export function cleanDevice(raw: string): string | null {
  const d = raw.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return d.length === 0 ? null : d.slice(0, 40);
}

/** The rate the phone ACTUALLY delivered: a low-end phone may be well under the 50 Hz asked for, and the detector abstains below about 16 Hz. */
export function deliveredHz(samples: readonly RawSample[]): number {
  if (samples.length < 2) return 0;
  const span = samples[samples.length - 1].t - samples[0].t;
  return span <= 0 ? 0 : Math.round(((samples.length - 1) * 1000) / span);
}

export function buildTrace(s: Scenario, device: string, samples: readonly RawSample[], recordedAt: Date): TraceFile {
  return { label: s.id, expect: s.expect, device, recordedAt: recordedAt.toISOString(), deliveredHz: deliveredHz(samples), samples };
}

export const traceFileName = (t: TraceFile): string => `${t.label}__${t.device}__${t.recordedAt.replace(/[:.]/g, '-')}.json`;

/** Whether what was recorded is worth keeping: too few samples means the sensor stalled or the app was backgrounded. */
export const usableRecording = (samples: readonly RawSample[]): boolean => samples.length >= 40 && deliveredHz(samples) >= 16;
