/**
 * The features the server may switch off, or roll out in stages, without an app release (PLAT-6, docs/specs/KILL_SWITCH.md).
 *
 * What is NOT here is the point. The manual SOS control, the emergency screen, the phone dialler, the escalation ladder and the delivery
 * ledger can never be remotely disabled: a kill switch that could switch off SOS would be the worst bug this product could ship. A test
 * pins that no key here names them. What can be switched are the AUTOMATIC triggers (a false-positive storm is the real emergency a kill
 * switch exists for). A key is added only when the app really honours it: a switch the app ignores is a kill switch that does not kill.
 */
export const FLAG_REGISTRY = {
  shake_trigger: { defaultOn: true, label: 'Shake to SOS' },
  voice_trigger: { defaultOn: true, label: 'Voice activation' },
  crash_trigger: { defaultOn: true, label: 'Crash detection' },
  // An inferred, automatic escalation (RES-15). OFF by default: until push to the person's own phone is verified end to end it could ask "are you
  // OK?" in a way they never see, and then tell their contacts. Turn it on deliberately, per install percentage, once it is.
  // Inferred, automatic, and asks the person early (RES-14). OFF by default for the same reason as the watchdog: until push to the person's own phone is verified
  // it could ask in a way they never see and then tell their contacts. It is also only as good as a destination the person chose.
  route_deviation: { defaultOn: false, label: 'Moving-away-from-destination check-in' },
  battery_watchdog: { defaultOn: false, label: 'Phone-went-quiet check-in' },
  // Camera evidence capture (PRO-1). OFF until counsel has cleared a market AND the build has been run on a device; the app honours it (apps/mobile/services/evidenceCapture.ts).
  evidence_capture: { defaultOn: false, label: 'Evidence capture' },
} as const;

export type FlagKey = keyof typeof FLAG_REGISTRY;
export const FLAG_KEYS = Object.keys(FLAG_REGISTRY) as FlagKey[];
export const isFlagKey = (k: string): k is FlagKey => Object.prototype.hasOwnProperty.call(FLAG_REGISTRY, k);
