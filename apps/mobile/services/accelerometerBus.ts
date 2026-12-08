import { Accelerometer } from 'expo-sensors';

/**
 * ONE accelerometer subscription for the whole app, shared by every detector.
 *
 * Why: the platform's update interval is a single GLOBAL setting, not per listener. Shake wanted 100 ms and crash detection needs 20 ms (a free fall is 100 to 400 ms long); each hook set its own
 * interval when it started, so whichever started LAST won, and with both on the crash detector could silently end up at 10 Hz, where it abstains (SAMPLING_TOO_COARSE). The bus owns the interval:
 * it is the FASTEST any current consumer asked for, recomputed when one joins or leaves. A consumer that asked for a slower rate is given only the samples it asked for, so shake still sees
 * what it always saw (a faster feed would make it fire on a dropped phone).
 *
 * The sensor runs only while at least one consumer is subscribed, and is released when the last one leaves. Foreground only (the platform stops it otherwise). There is NO duty cycling: free-fall
 * detection needs continuous sampling, so the battery cost while crash detection is on is the cost of 50 Hz, unmeasured (KI-151).
 */
export interface AccelerometerConsumer {
  /** The slowest this consumer needs, in ms. The bus runs at the smallest of all consumers and thins the feed for the others. */
  readonly intervalMs: number;
  readonly onSample: (sample: { x: number; y: number; z: number }, at: number) => void;
}

interface Entry { consumer: AccelerometerConsumer; lastAt: number }

const entries = new Set<Entry>();
let subscription: { remove: () => void } | null = null;
let starting = false;
let appliedInterval = 0;

const wanted = (): number => Math.min(...[...entries].map(e => e.consumer.intervalMs));

function deliver(sample: { x: number; y: number; z: number }): void {
  const at = Date.now();
  for (const e of [...entries]) {
    // Allow a little jitter: a 20 ms sensor tick can arrive at 19 ms, and must not be thinned to every other sample for a consumer that asked for 20.
    if (at - e.lastAt >= e.consumer.intervalMs * 0.9 || e.lastAt === 0) {
      e.lastAt = at;
      try { e.consumer.onSample(sample, at); } catch { /* one detector's fault must not stop the others */ }
    }
  }
}

function applyInterval(): void {
  const w = wanted();
  if (w !== appliedInterval) { appliedInterval = w; Accelerometer.setUpdateInterval(w); }
}

async function start(): Promise<void> {
  if (subscription || starting) return;
  starting = true;
  try {
    if (!(await Accelerometer.isAvailableAsync()) || entries.size === 0) return;
    applyInterval();
    subscription = Accelerometer.addListener(deliver);
  } catch (err) {
    console.warn('Accelerometer could not start:', err);
  } finally {
    starting = false;
    // Everyone left while it was starting: do not leave a sensor running for nobody.
    if (entries.size === 0 && subscription) stop();
  }
}

function stop(): void {
  subscription?.remove();
  subscription = null;
  appliedInterval = 0;
}

export const accelerometerBus = {
  /** Start receiving samples. Returns the function that stops (idempotent). */
  subscribe(consumer: AccelerometerConsumer): () => void {
    const entry: Entry = { consumer, lastAt: 0 };
    entries.add(entry);
    if (subscription) applyInterval(); else start().catch(() => undefined);
    return () => {
      if (!entries.delete(entry)) return;
      if (entries.size === 0) stop(); else applyInterval();
    };
  },
  /** Tests only: drop every consumer and release the sensor, so one test's leftovers cannot leak into the next. */
  __resetForTests(): void { entries.clear(); starting = false; stop(); },
  /** For tests and diagnostics. */
  state: () => ({ consumers: entries.size, running: subscription !== null, intervalMs: appliedInterval }),
};
