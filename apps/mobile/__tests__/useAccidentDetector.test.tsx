import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Accelerometer } from 'expo-sensors';
import { accelerometerBus } from '../services/accelerometerBus';
import { useAccidentDetector } from '../hooks/useAccidentDetector';

type Sample = { x: number; y: number; z: number };

function Wrapper({ onDecision, enabled = true, ctx, cancels }: { onDecision: (d: unknown) => void; enabled?: boolean; ctx?: (peakAt: number) => object; cancels?: () => object }) {
  useAccidentDetector(onDecision as never, enabled, ctx as never, cancels as never);
  return null;
}

/** The shared accelerometer bus starts the sensor a few async steps after mount (it checks availability first). */
const flushTicks = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };

describe('useAccidentDetector (sequence detector, DET-4)', () => {
  let listener: (s: Sample) => void;
  const mockRemove = jest.fn();
  let now = 1_000_000;

  /** Feed [duration ms, magnitude g] segments at 50 Hz, advancing the clock. */
  const feed = (segments: [number, number][]) => {
    for (const [ms, g] of segments) {
      for (let k = 0; k < Math.round(ms / 20); k++) {
        now += 20;
        act(() => { listener({ x: 0.01 * Math.sin(now), y: 0, z: g }); });
      }
    }
  };

  beforeEach(() => {
    accelerometerBus.__resetForTests();
    jest.clearAllMocks();
    jest.useFakeTimers();
    now = 1_000_000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    (Accelerometer.isAvailableAsync as jest.Mock).mockResolvedValue(true);
    (Accelerometer.addListener as jest.Mock).mockImplementation((cb) => {
      listener = cb;
      return { remove: mockRemove };
    });
  });
  afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

  const mount = async (onDecision: jest.Mock, extra: Partial<React.ComponentProps<typeof Wrapper>> = {}) => {
    let root: renderer.ReactTestRenderer | undefined;
    await act(async () => {
      root = renderer.create(<Wrapper onDecision={onDecision} {...extra} />);
      await flushTicks();
    });
    return root!;
  };
  /** Let the post-impact window elapse, in the fake clock and the fake timers. */
  const settle = (ms: number) => { now += ms; act(() => { jest.advanceTimersByTime(ms); }); };

  it('samples at 50 Hz, so a free fall can be seen', async () => {
    await mount(jest.fn());
    expect(Accelerometer.setUpdateInterval).toHaveBeenCalledWith(20);
  });

  it('a single reading above 6 G (the old trigger) no longer raises anything on its own', async () => {
    const onDecision = jest.fn();
    await mount(onDecision);
    feed([[1000, 1], [20, 7], [3200, 1.4]]); // a jolt, then the person keeps moving
    settle(3200);
    expect(onDecision).not.toHaveBeenCalled();
  });

  it('a phone dropped (free fall, impact, still) asks, and is reported once', async () => {
    const onDecision = jest.fn();
    await mount(onDecision);
    feed([[1000, 1], [400, 0.05], [40, 8], [3200, 1]]);
    settle(3200);
    expect(onDecision).toHaveBeenCalledTimes(1);
    expect(onDecision.mock.calls[0][0]).toMatchObject({ action: 'CONFIRM' });
  });

  it('asks for the context at the time of the PEAK, so the speed before the impact is what counts', async () => {
    const ctx = jest.fn((_peakAt: number) => ({ speedMps: 15 }));
    await mount(jest.fn(), { ctx });
    feed([[1500, 1], [60, 7], [3200, 1]]);
    settle(3200);
    const peakAt = ctx.mock.calls[0][0];
    expect(peakAt).toBeGreaterThan(1_000_000 + 1400);
    expect(peakAt).toBeLessThan(1_000_000 + 1700);
  });

  it('a crash at vehicle speed counts down; the same crash with no speed only asks', async () => {
    const fast = jest.fn();
    const r1 = await mount(fast, { ctx: () => ({ speedMps: 15 }) });
    feed([[1500, 1], [60, 7], [3200, 1]]);
    settle(3200);
    expect(fast.mock.calls[0][0]).toMatchObject({ action: 'COUNTDOWN', countdownSeconds: 10 });
    act(() => { r1.unmount(); });

    const unknown = jest.fn();
    await mount(unknown);
    feed([[1500, 1], [60, 7], [3200, 1]]);
    settle(3200);
    expect(unknown.mock.calls[0][0]).toMatchObject({ action: 'CONFIRM' });
  });

  it('after two cancellations today, a high-confidence crash at speed asks instead of counting down, and the decision says so', async () => {
    const onDecision = jest.fn();
    await mount(onDecision, { ctx: () => ({ speedMps: 15 }), cancels: () => ({ impact: 2 }) });
    feed([[1500, 1], [60, 7], [3200, 1]]);
    settle(3200);
    expect(onDecision.mock.calls[0][0]).toMatchObject({ action: 'CONFIRM', sensitivityLowered: ['impact'] });
  });

  it('a repeated pattern (a ride) raises nothing', async () => {
    const onDecision = jest.fn();
    await mount(onDecision);
    const bursts: [number, number][] = [];
    for (let i = 0; i < 4; i++) bursts.push([200, 1], [80, 4.5]);
    feed([...bursts, [3200, 1]]);
    settle(3200);
    expect(onDecision).not.toHaveBeenCalled();
  });

  it('a second candidate inside the cooldown is not raised (no alert storm)', async () => {
    const onDecision = jest.fn();
    await mount(onDecision);
    feed([[1000, 1], [400, 0.05], [40, 8], [3200, 1]]);
    settle(3200);
    feed([[1000, 1], [400, 0.05], [40, 8], [3200, 1]]);
    settle(3200);
    expect(onDecision).toHaveBeenCalledTimes(1);
  });

  it('does not listen when disabled or when the sensor is unavailable', async () => {
    await mount(jest.fn(), { enabled: false });
    expect(Accelerometer.addListener).not.toHaveBeenCalled();
    (Accelerometer.isAvailableAsync as jest.Mock).mockResolvedValue(false);
    await mount(jest.fn());
    expect(Accelerometer.addListener).not.toHaveBeenCalled();
  });

  it('unmounting removes the subscription and cancels a pending judgement', async () => {
    const onDecision = jest.fn();
    const root = await mount(onDecision);
    feed([[1000, 1], [400, 0.05], [40, 8]]); // window still open
    act(() => { root.unmount(); });
    expect(mockRemove).toHaveBeenCalled();
    settle(4000);
    expect(onDecision).not.toHaveBeenCalled();
  });

  // Regression: KI-20.
  it('keeps one subscription when only the callback identity changes', async () => {
    const root = await mount(jest.fn());
    expect(Accelerometer.addListener).toHaveBeenCalledTimes(1);
    const latest = jest.fn();
    await act(async () => { root.update(<Wrapper onDecision={latest} />); await flushTicks(); });
    expect(Accelerometer.addListener).toHaveBeenCalledTimes(1);
    expect(mockRemove).not.toHaveBeenCalled();
    feed([[1000, 1], [400, 0.05], [40, 8], [3200, 1]]);
    settle(3200);
    expect(latest).toHaveBeenCalledTimes(1);
  });
});
