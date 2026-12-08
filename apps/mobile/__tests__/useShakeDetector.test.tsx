import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Accelerometer } from 'expo-sensors';
import { accelerometerBus } from '../services/accelerometerBus';
import { useShakeDetector } from '../hooks/useShakeDetector';

function HookWrapper({
  onShake,
  enabled = true,
  options,
}: {
  onShake: () => void;
  enabled?: boolean;
  options?: { threshold?: number; timeout?: number };
}) {
  useShakeDetector(onShake, enabled, options);
  return null;
}

/** The shared accelerometer bus starts the sensor a few async steps after mount (it checks availability first). */
const flushTicks = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };

describe('useShakeDetector', () => {
  let listenerCallback: (data: { x: number; y: number; z: number }) => void;
  const mockRemove = jest.fn();

  beforeEach(() => {
    accelerometerBus.__resetForTests();
    jest.clearAllMocks();
    (Accelerometer.isAvailableAsync as jest.Mock).mockResolvedValue(true);
    (Accelerometer.getPermissionsAsync as jest.Mock).mockResolvedValue({ status: 'granted' });
    (Accelerometer.addListener as jest.Mock).mockImplementation((cb) => {
      listenerCallback = cb;
      return { remove: mockRemove };
    });
  });

  it('subscribes to Accelerometer and handles shake event above threshold', async () => {
    const onShake = jest.fn();
    let root: any;

    await act(async () => {
      root = renderer.create(
        <HookWrapper onShake={onShake} enabled={true} options={{ threshold: 2.0, timeout: 500 }} />
      );
      await flushTicks();
    });

    expect(Accelerometer.setUpdateInterval).toHaveBeenCalledWith(100);
    expect(Accelerometer.addListener).toHaveBeenCalled();

    // A real sensor delivers one sample per interval; the shared bus thins anything faster.
    let clock = 1_000_000;
    jest.spyOn(Date, 'now').mockImplementation(() => clock);
    // Trigger below threshold: magnitude = sqrt(1^2 + 0 + 0) = 1.0 < 2.0
    act(() => {
      listenerCallback({ x: 1.0, y: 0, z: 0 });
    });
    expect(onShake).not.toHaveBeenCalled();

    clock += 100;
    // Trigger above threshold: magnitude = sqrt(2^2 + 2^2 + 0) = 2.82 > 2.0
    act(() => {
      listenerCallback({ x: 2.0, y: 2.0, z: 0 });
    });
    expect(onShake).toHaveBeenCalledTimes(1);

    clock += 100;
    // Trigger within timeout period (500ms): should be debounced
    act(() => {
      listenerCallback({ x: 2.0, y: 2.0, z: 0 });
    });
    expect(onShake).toHaveBeenCalledTimes(1);

    act(() => {
      root.unmount();
    });
    expect(mockRemove).toHaveBeenCalled();
    jest.restoreAllMocks();
  });

  it('does not subscribe when enabled is false', async () => {
    const onShake = jest.fn();
    await act(async () => {
      renderer.create(<HookWrapper onShake={onShake} enabled={false} />);
      await flushTicks();
    });

    expect(Accelerometer.addListener).not.toHaveBeenCalled();
  });

  it('handles sensor unavailable gracefully', async () => {
    (Accelerometer.isAvailableAsync as jest.Mock).mockResolvedValue(false);
    const onShake = jest.fn();
    await act(async () => {
      renderer.create(<HookWrapper onShake={onShake} enabled={true} />);
      await flushTicks();
    });

    expect(Accelerometer.addListener).not.toHaveBeenCalled();
  });

  it('requests permission if not granted', async () => {
    (Accelerometer.getPermissionsAsync as jest.Mock).mockResolvedValue({ status: 'undetermined' });
    (Accelerometer.requestPermissionsAsync as jest.Mock).mockResolvedValue({ status: 'granted' });
    const onShake = jest.fn();
    await act(async () => {
      renderer.create(<HookWrapper onShake={onShake} enabled={true} />);
      await flushTicks();
    });

    expect(Accelerometer.requestPermissionsAsync).toHaveBeenCalled();
    expect(Accelerometer.addListener).toHaveBeenCalled();
  });

  // Regression: KI-20. handleActivateEmergency is rebuilt on every settings
  // save. If the subscription is keyed on its identity, a detector that is
  // meant to be always on gets torn down and restarted by unrelated state.
  it('keeps one subscription when only the callback identity changes', async () => {
    let root: any;

    await act(async () => {
      root = renderer.create(<HookWrapper onShake={() => {}} enabled={true} />);
      await flushTicks();
    });

    expect(Accelerometer.addListener).toHaveBeenCalledTimes(1);

    await act(async () => {
      root.update(<HookWrapper onShake={() => {}} enabled={true} />);
      await flushTicks();
    });

    expect(Accelerometer.addListener).toHaveBeenCalledTimes(1);
    expect(mockRemove).not.toHaveBeenCalled();

    // The newest callback is still the one that fires.
    const latest = jest.fn();
    await act(async () => {
      root.update(<HookWrapper onShake={latest} enabled={true} />);
      await flushTicks();
    });
    act(() => {
      listenerCallback({ x: 3.0, y: 3.0, z: 0 });
    });
    expect(latest).toHaveBeenCalledTimes(1);
  });
});
