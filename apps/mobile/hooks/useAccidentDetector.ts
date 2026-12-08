import { useEffect, useRef } from 'react';
import { Accelerometer } from 'expo-sensors';
import {
  IMPACT_FLOOR_G,
  POST_MS,
  PRE_MS,
  PROVISIONAL_MOTION_THRESHOLDS,
  decideSignals,
  detectMotion,
  motionSignal,
  type MotionSample,
  type SignalContext,
  type SignalKind,
  type SignalDecision,
} from '@lumo/safety-domain';

type AccelerometerSubscription = ReturnType<typeof Accelerometer.addListener>;

/** 50 Hz: the sequence detector needs to see a free fall (about 100 to 400 ms), which a 10 Hz stream cannot. Foreground only; the battery cost is unmeasured (KI-151). */
const SAMPLE_INTERVAL_MS = 20;
const KEEP_MS = PRE_MS + POST_MS + 1000;
/** After a candidate is raised, ignore further ones for this long: the person is being asked, and a second prompt would be an alert storm. */
const COOLDOWN_MS = 15_000;

const REGION_PLACEHOLDER = 'any';

/**
 * Crash and fall detection (DET-4, docs/specs/MOTION_DETECTION.md). It used to be ONE reading above 6 G, which fired on a dropped phone and a roller coaster.
 * Now: a loud reading starts a window; once POST_MS has passed, the whole window (free fall, impact, stillness afterwards) is judged by the pure sequence detector,
 * and its candidate by the deterministic decision engine. `onDecision` is called ONLY when the engine says to ask or count down. Nothing here escalates by itself.
 *
 * Foreground only. Thresholds are provisional, not measured (KI-151). The decision arrives about POST_MS after the impact, by design: it needs to see the stillness.
 */
export const useAccidentDetector = (
  onDecision: (decision: SignalDecision) => void,
  enabled: boolean = true,
  /** What is known about the person right now. With no speed an impact can ask but can never count down. */
  getContext?: (peakAt: number) => Partial<SignalContext>,
  /** How many times in the last day the person has said "I'm OK" to each trigger; two lower that trigger's sensitivity. */
  getCancellations?: () => Partial<Record<SignalKind, number>>,
) => {
  // KI-20: held in refs so a change of callback identity does not tear the subscription down. See useShakeDetector.
  const onDecisionRef = useRef(onDecision);
  onDecisionRef.current = onDecision;
  const getContextRef = useRef(getContext);
  getContextRef.current = getContext;
  const getCancellationsRef = useRef(getCancellations);
  getCancellationsRef.current = getCancellations;

  useEffect(() => {
    if (!enabled) return undefined;
    let isMounted = true;
    let subscription: AccelerometerSubscription | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let buffer: MotionSample[] = [];
    let quietUntil = 0;

    const evaluate = (peakAt: number) => {
      timer = null;
      const window = buffer.filter(s => s.t >= peakAt - PRE_MS && s.t <= peakAt + POST_MS);
      const result = detectMotion(window);
      if (!result.candidate) return;
      const now = Date.now();
      const context: SignalContext = { sessionActive: false, isNight: false, ...getContextRef.current?.(peakAt) };
      const decision = decideSignals({
        signals: [motionSignal(result.candidate, now, context)],
        thresholds: PROVISIONAL_MOTION_THRESHOLDS,
        regionId: REGION_PLACEHOLDER,
        enabled: { impact: true, fall: true },
        cancellationsLastDay: getCancellationsRef.current?.(),
        now,
      });
      if (decision.action !== 'CONFIRM' && decision.action !== 'COUNTDOWN' && decision.action !== 'ESCALATE_NOW') return;
      quietUntil = now + COOLDOWN_MS;
      onDecisionRef.current(decision);
    };

    const start = async () => {
      try {
        const available = await Accelerometer.isAvailableAsync();
        if (!available || !isMounted) return;
        Accelerometer.setUpdateInterval(SAMPLE_INTERVAL_MS);
        subscription = Accelerometer.addListener(({ x, y, z }) => {
          const t = Date.now();
          buffer.push({ t, x, y, z });
          if (buffer.length > 1 && buffer[0].t < t - KEEP_MS) buffer = buffer.filter(s => s.t >= t - KEEP_MS);
          if (timer === null && t >= quietUntil && Math.sqrt(x * x + y * y + z * z) >= IMPACT_FLOOR_G) {
            timer = setTimeout(() => evaluate(t), POST_MS);
          }
        });
      } catch (err) {
        console.warn('Accident detector sensor error:', err);
      }
    };

    start();

    return () => {
      isMounted = false;
      if (timer !== null) clearTimeout(timer);
      if (subscription) subscription.remove();
    };
  }, [enabled]);
};
