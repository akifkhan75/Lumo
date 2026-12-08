/**
 * A tiny in-memory bridge between the one live speech recogniser (useVoiceActivation) and the safeword test screen. The native recogniser is a singleton, so the test screen must not
 * start its own: it LISTENS to what the live hook hears, and while it does, the live hook is SUSPENDED so that saying the safeword to test it cannot raise a real emergency.
 * Transcripts are passed through in memory only: never stored, logged or sent.
 */
type Listener = (alternatives: readonly string[]) => void;

const listeners = new Set<Listener>();
let suspensions = 0;
let listening = false;

export const voiceBus = {
  /** Called by the live hook with every result. */
  publish(alternatives: readonly string[]): void { listeners.forEach(l => l(alternatives)); },
  subscribe(l: Listener): () => void { listeners.add(l); return () => { listeners.delete(l); }; },
  /** While at least one holder exists, the live hook decides nothing. Returns the release function (idempotent). */
  suspend(): () => void {
    suspensions += 1;
    let released = false;
    return () => { if (!released) { released = true; suspensions = Math.max(0, suspensions - 1); } };
  },
  isSuspended: (): boolean => suspensions > 0,
  /** Whether the live recogniser is running, so the test can say "turn voice on first" instead of waiting for nothing. */
  setListening(v: boolean): void { listening = v; },
  isListening: (): boolean => listening,
};
