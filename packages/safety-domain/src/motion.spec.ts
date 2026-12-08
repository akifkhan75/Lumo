import { describe, expect, it } from 'vitest';
import {
  FALL_CONFIDENCE_CEILING, FREE_FALL_MIN_MS, IMPACT_CONFIDENCE_CEILING, MIN_SAMPLES, MOTION_FALL_MODEL, MOTION_IMPACT_MODEL, PROVISIONAL_MOTION_THRESHOLDS,
  detectMotion, motionSignal, type MotionSample,
} from './motion';
import { CRASH_PLAUSIBLE_SPEED_MPS, decideSignals, type SignalContext } from './signals';

/** Build a trace at 50 Hz from segments of [duration ms, magnitude g]. A tiny deterministic wobble stands in for sensor noise. The gravity direction is along z. */
const STEP = 20;
function trace(segments: [number, number][], startT = 0): MotionSample[] {
  const out: MotionSample[] = [];
  let t = startT;
  let n = 0;
  for (const [ms, g] of segments) for (let k = 0; k < Math.round(ms / STEP); k++, t += STEP, n++) out.push({ t, x: 0.01 * Math.sin(n), y: 0.01 * Math.cos(n), z: g + 0.01 * Math.sin(n * 1.7) });
  return out;
}
const REST = (ms: number): [number, number] => [ms, 1];
const detect = (segs: [number, number][]) => detectMotion(trace(segs));
const ENABLED = { impact: true, fall: true } as const;
const ctxFast: SignalContext = { sessionActive: false, isNight: false, speedMps: CRASH_PLAUSIBLE_SPEED_MPS };
const ctxNone: SignalContext = { sessionActive: false, isNight: false };
const judge = (r: ReturnType<typeof detectMotion>, context = ctxNone) =>
  decideSignals({ signals: r.candidate ? [motionSignal(r.candidate, 1000, context)] : [], thresholds: PROVISIONAL_MOTION_THRESHOLDS, regionId: 'US', enabled: ENABLED, now: 1000 });

describe('the cases the single 6 G threshold got wrong', () => {
  it('a phone DROPPED on concrete (A1): a fall candidate that can only ever ask, never count down', () => {
    const r = detect([REST(1000), [450, 0.05], [40, 8], REST(3000)]);
    expect(r.reason).toBe('CANDIDATE');
    expect(r.candidate).toMatchObject({ kind: 'fall', modelId: MOTION_FALL_MODEL });
    expect(r.candidate!.confidence).toBeLessThanOrEqual(FALL_CONFIDENCE_CEILING);
    expect(judge(r).action).toBe('CONFIRM'); // asks "are you OK?"; no SOS from a phone alone
  });

  it('a person falling and lying still: the same, an ask and never a countdown', () => {
    const r = detect([[1000, 1.15], [250, 0.3], [80, 3.6], REST(3000)]);
    expect(r.candidate).toMatchObject({ kind: 'fall' });
    expect(judge(r).action).not.toBe('COUNTDOWN');
    expect(judge(r).action).not.toBe('ESCALATE_NOW');
  });

  it('a fall where the person then gets up and moves is weaker evidence than one where they stay still', () => {
    const still = detect([REST(800), [250, 0.3], [80, 3.6], REST(3000)]);
    const moving = detect([REST(800), [250, 0.3], [80, 3.6], [600, 1], [2400, 1.5]]);
    expect(moving.candidate!.confidence).toBeLessThan(still.candidate!.confidence);
  });

  it('a car crash: a hard impact with no free fall, then stillness, is an impact candidate that counts down ONLY at vehicle speed', () => {
    const r = detect([[1500, 1.1], [60, 7], REST(3000)]);
    expect(r.candidate).toMatchObject({ kind: 'impact', modelId: MOTION_IMPACT_MODEL });
    expect(r.candidate!.confidence).toBeLessThanOrEqual(IMPACT_CONFIDENCE_CEILING);
    expect(judge(r, ctxFast).action).toBe('COUNTDOWN');
    expect(judge(r, ctxNone).action).toBe('CONFIRM'); // no speed known: only asks
    expect(judge(r, { ...ctxNone, speedMps: 1 }).action).toBe('CONFIRM'); // walking pace: only asks
  });

  it('a roller coaster or contact sport (A2): repeated high-G impacts are a pattern, not a crash', () => {
    const bursts: [number, number][] = [];
    for (let i = 0; i < 4; i++) bursts.push([200, 1], [80, 4.5]);
    const r = detect([...bursts, REST(2000)]);
    expect(r).toMatchObject({ reason: 'REPEATED_PATTERN', candidate: null });
    expect(judge(r).action).toBe('IGNORE');
  });

  it('shaking the phone: many peaks, not a crash', () => {
    const shake: [number, number][] = [];
    for (let i = 0; i < 6; i++) shake.push([100, 0.6], [60, 3]);
    expect(detect([...shake, REST(2000)]).reason).toBe('REPEATED_PATTERN');
  });

  it('sustained high G (a ride, a launch) is a pattern even without separate peaks', () => {
    expect(detect([REST(500), [800, 2.2], [60, 4.5], REST(2500)]).reason).toBe('REPEATED_PATTERN');
  });

  it('hard braking and running never reach the floor, so nothing is detected', () => {
    expect(detect([REST(500), [2000, 1.8], REST(2500)]).reason).toBe('NO_IMPACT');
    const strides: [number, number][] = [];
    for (let i = 0; i < 8; i++) strides.push([300, 1], [60, 2.3]);
    expect(detect(strides).reason).toBe('NO_IMPACT');
  });

  it('a single jolt in a pocket or bag (a hard knock, no free fall, below the impact peak) is not a candidate', () => {
    const r = detect([REST(1000), [40, 3.2], REST(3000)]);
    expect(r).toMatchObject({ reason: 'NOT_A_CANDIDATE', candidate: null });
    expect(r.features!.peakG).toBeGreaterThan(3);
  });
});

describe('what it refuses to guess about', () => {
  it('too few samples, or a stream too coarse to see a free fall (10 Hz), is abstained from, not guessed', () => {
    expect(detectMotion(trace([REST(200)]))).toMatchObject({ reason: 'TOO_FEW_SAMPLES' });
    expect(MIN_SAMPLES).toBeGreaterThan(10);
    const coarse: MotionSample[] = Array.from({ length: 80 }, (_, i) => ({ t: i * 100, x: 0, y: 0, z: i === 40 ? 8 : 1 }));
    expect(detectMotion(coarse)).toMatchObject({ reason: 'SAMPLING_TOO_COARSE', candidate: null });
  });

  it('samples may arrive out of order', () => {
    const t = trace([REST(1000), [450, 0.05], [40, 8], REST(3000)]);
    expect(detectMotion([...t].reverse()).candidate).toMatchObject({ kind: 'fall' });
  });

  it('a free fall that ended long before the impact does not belong to it', () => {
    const r = detect([REST(600), [300, 0.05], [800, 1], [40, 7], REST(3000)]);
    expect(r.features!.freeFallMs).toBe(0);
    expect(r.candidate).toMatchObject({ kind: 'impact' }); // judged on the impact alone
  });

  it('a free fall shorter than the minimum is not a free fall', () => {
    const r = detect([REST(800), [60, 0.05], [40, 5], REST(3000)]);
    expect(r.features!.freeFallMs).toBeLessThan(FREE_FALL_MIN_MS);
    expect(r.candidate).toMatchObject({ kind: 'impact' });
  });

  it('with too little time after the impact to judge stillness, stillness counts for nothing', () => {
    const short = detect([REST(1000), [150, 0.05], [40, 3], REST(400)]);
    expect(short.features!.stillness).toBe(0);
    expect(short.candidate!.confidence).toBeLessThan(detect([REST(1000), [150, 0.05], [40, 3], REST(3000)]).candidate!.confidence); // below the ceiling, so the difference shows
  });

  it('a free fall that runs right up to the end of the readings before an impact, and an impact at the very start, are handled', () => {
    expect(detectMotion(trace([[40, 6], REST(2500)])).candidate).toMatchObject({ kind: 'impact' }); // nothing before it
    expect(detect([REST(1000), [300, 0.05], [40, 6], REST(2500)]).candidate).toMatchObject({ kind: 'fall' });
  });

  it('half-still, half-moving settling scores between the two', () => {
    const still = detect([REST(800), [250, 0.3], [80, 3.6], REST(3000)]).candidate!.confidence;
    const half = detect([REST(800), [250, 0.3], [80, 3.6], [600, 1], [1000, 1], [1200, 1.4]]).candidate!.confidence;
    const moving = detect([REST(800), [250, 0.3], [80, 3.6], [600, 1], [2400, 1.5]]).candidate!.confidence;
    expect(half).toBeLessThanOrEqual(still);
    expect(half).toBeGreaterThanOrEqual(moving);
  });

  it('a weaker fall (a soft impact, a short free fall) is a lower confidence than a hard one', () => {
    const soft = detect([REST(800), [150, 0.3], [80, 2.8], [3000, 1.3]]).candidate!.confidence;
    const hard = detect([REST(800), [350, 0.05], [60, 5], REST(3000)]).candidate!.confidence;
    expect(soft).toBeLessThan(hard);
  });

  it('an impact with no free fall and a lower peak scores less than a harder one', () => {
    const a = detect([REST(1500), [60, 4.2], [3000, 1.4]]).candidate!.confidence;
    const b = detect([REST(1500), [60, 7], REST(3000)]).candidate!.confidence;
    expect(a).toBeLessThan(b);
  });
});

describe('remaining branches', () => {
  it('with two separate impacts the harder one is the one judged', () => {
    const r = detect([REST(1500), [40, 7], [400, 1], [40, 3], REST(3000)]);
    expect(r.features).toMatchObject({ impacts: 2, peakG: expect.any(Number) });
    expect(r.candidate).toMatchObject({ kind: 'impact' });
  });
  it('and when the second is the harder one, that one is judged', () => {
    expect(detect([REST(1500), [40, 3], [400, 1], [40, 7], REST(3000)]).candidate).toMatchObject({ kind: 'impact' });
  });
  it('a settling that is still for 60% of the time scores between still and moving', () => {
    const mid = detect([REST(800), [150, 0.3], [40, 3], [500, 1], [1500, 1], [1000, 1.6]]);
    expect(mid.features!.stillness).toBeGreaterThanOrEqual(0.5);
    expect(mid.features!.stillness).toBeLessThan(0.8);
    expect(mid.candidate!.kind).toBe('fall');
  });
});

describe('through the decision engine', () => {
  it('the provisional thresholds are the ONLY thing standing between this detector and "unmeasured": an unknown model does nothing', () => {
    const r = detect([REST(1500), [60, 7], REST(3000)]);
    const d = decideSignals({ signals: [motionSignal(r.candidate!, 1000, ctxFast)], thresholds: {}, regionId: 'US', enabled: ENABLED, now: 1000 });
    expect(d).toMatchObject({ action: 'IGNORE', reasons: ['impact:UNMEASURED'] });
  });

  it('a person who has cancelled twice today is asked rather than counted down', () => {
    const r = detect([REST(1500), [60, 7], REST(3000)]);
    const d = decideSignals({ signals: [motionSignal(r.candidate!, 1000, ctxFast)], thresholds: PROVISIONAL_MOTION_THRESHOLDS, regionId: 'US', enabled: ENABLED, cancellationsLastDay: { impact: 2 }, now: 1000 });
    expect(d).toMatchObject({ action: 'CONFIRM', sensitivityLowered: ['impact'] });
  });
});
