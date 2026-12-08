import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Accelerometer } from 'expo-sensors';
import { accelerometerBus } from '../services/accelerometerBus';
import { useShakeDetector } from '../hooks/useShakeDetector';
import { useAccidentDetector } from '../hooks/useAccidentDetector';

const ticks = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };

describe('accelerometer bus', () => {
  let push: (s: { x: number; y: number; z: number }) => void;
  const remove = jest.fn();
  let now = 7_000_000;
  beforeEach(() => {
    accelerometerBus.__resetForTests();
    jest.clearAllMocks();
    now = 7_000_000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    (Accelerometer.isAvailableAsync as jest.Mock).mockResolvedValue(true);
    (Accelerometer.getPermissionsAsync as jest.Mock).mockResolvedValue({ status: 'granted' });
    (Accelerometer.addListener as jest.Mock).mockImplementation((cb) => { push = cb; return { remove }; });
  });
  afterEach(() => jest.restoreAllMocks());
  const sample = { x: 0, y: 0, z: 1 };

  it('one sensor subscription however many consumers, running at the FASTEST any of them asked for', async () => {
    const a = jest.fn(); const b = jest.fn();
    const offA = accelerometerBus.subscribe({ intervalMs: 100, onSample: a });
    await act(async () => { await ticks(); });
    expect(Accelerometer.setUpdateInterval).toHaveBeenLastCalledWith(100);
    const offB = accelerometerBus.subscribe({ intervalMs: 20, onSample: b });
    expect(Accelerometer.addListener).toHaveBeenCalledTimes(1);
    expect(Accelerometer.setUpdateInterval).toHaveBeenLastCalledWith(20);
    expect(accelerometerBus.state()).toEqual({ consumers: 2, running: true, intervalMs: 20 });
    offA(); offB();
  });

  it('a slower consumer is handed only the rate it asked for; a faster one gets every sample', async () => {
    const slow = jest.fn(); const fast = jest.fn();
    accelerometerBus.subscribe({ intervalMs: 100, onSample: slow });
    await act(async () => { await ticks(); });
    accelerometerBus.subscribe({ intervalMs: 20, onSample: fast });
    for (let i = 0; i < 10; i++) { now += 20; push(sample); }
    expect(fast).toHaveBeenCalledTimes(10);
    expect(slow.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(slow.mock.calls.length).toBeLessThanOrEqual(3);
  });

  it('tolerates a sensor tick that arrives a little early', async () => {
    const c = jest.fn();
    accelerometerBus.subscribe({ intervalMs: 20, onSample: c });
    await act(async () => { await ticks(); });
    for (let i = 0; i < 5; i++) { now += 19; push(sample); }
    expect(c).toHaveBeenCalledTimes(5);
  });

  it('when the fast consumer leaves, the interval goes back to the slow one; when the last leaves, the sensor is released', async () => {
    const offSlow = accelerometerBus.subscribe({ intervalMs: 100, onSample: jest.fn() });
    await act(async () => { await ticks(); });
    const offFast = accelerometerBus.subscribe({ intervalMs: 20, onSample: jest.fn() });
    offFast();
    expect(Accelerometer.setUpdateInterval).toHaveBeenLastCalledWith(100);
    expect(remove).not.toHaveBeenCalled();
    offSlow(); offSlow(); // idempotent
    expect(remove).toHaveBeenCalledTimes(1);
    expect(accelerometerBus.state()).toEqual({ consumers: 0, running: false, intervalMs: 0 });
  });

  it('one consumer throwing does not stop the others', async () => {
    const good = jest.fn();
    accelerometerBus.subscribe({ intervalMs: 20, onSample: () => { throw new Error('bug'); } });
    accelerometerBus.subscribe({ intervalMs: 20, onSample: good });
    await act(async () => { await ticks(); });
    now += 20; push(sample);
    expect(good).toHaveBeenCalledTimes(1);
  });

  it('does not start a sensor that is not there, and does not leave one running if everyone left while it was starting', async () => {
    (Accelerometer.isAvailableAsync as jest.Mock).mockResolvedValue(false);
    accelerometerBus.subscribe({ intervalMs: 20, onSample: jest.fn() });
    await act(async () => { await ticks(); });
    expect(Accelerometer.addListener).not.toHaveBeenCalled();
    accelerometerBus.__resetForTests();
    (Accelerometer.isAvailableAsync as jest.Mock).mockResolvedValue(true);
    const off = accelerometerBus.subscribe({ intervalMs: 20, onSample: jest.fn() });
    off(); // gone before the availability check resolved
    await act(async () => { await ticks(); });
    expect(accelerometerBus.state().running).toBe(false);
  });

  it('a sensor that fails to start leaves no subscription and does not throw', async () => {
    (Accelerometer.addListener as jest.Mock).mockImplementation(() => { throw new Error('no sensor'); });
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    accelerometerBus.subscribe({ intervalMs: 20, onSample: jest.fn() });
    await act(async () => { await ticks(); });
    expect(accelerometerBus.state().running).toBe(false);
    expect(warn).toHaveBeenCalled();
  });

  // THE DEFECT THIS EXISTS FOR: the platform interval is global, so shake (100 ms) starting after crash detection (20 ms) used to slow the sensor to 10 Hz and silently blind the crash detector.
  it('REGRESSION: shake and crash detection both on, in either order, the sensor runs at 20 ms', async () => {
    const noop = () => undefined;
    function ShakeFirst() { useShakeDetector(noop, true); useAccidentDetector(noop, true); return null; }
    function CrashFirst() { useAccidentDetector(noop, true); useShakeDetector(noop, true); return null; }
    for (const order of ['shakeFirst', 'crashFirst'] as const) {
      accelerometerBus.__resetForTests();
      (Accelerometer.setUpdateInterval as jest.Mock).mockClear();
      let t!: renderer.ReactTestRenderer;
      await act(async () => { t = renderer.create(order === 'shakeFirst' ? <ShakeFirst /> : <CrashFirst />); await ticks(); await ticks(); });
      const calls = (Accelerometer.setUpdateInterval as jest.Mock).mock.calls.map(c => c[0]);
      expect(calls[calls.length - 1]).toBe(20);
      expect(accelerometerBus.state().intervalMs).toBe(20);
      act(() => { t.unmount(); });
    }
  });
});
