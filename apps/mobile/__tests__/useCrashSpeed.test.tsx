import React from 'react';
import renderer, { act } from 'react-test-renderer';
import * as Location from 'expo-location';
import { useCrashSpeed } from '../hooks/useCrashSpeed';
import CrashLocationStrip from '../components/CrashLocationStrip';

let latest: ReturnType<typeof useCrashSpeed>;
function Probe({ enabled }: { enabled: boolean }) { latest = useCrashSpeed(enabled); return null; }

describe('useCrashSpeed', () => {
  let cb: (l: { coords: { speed: number | null } }) => void;
  const remove = jest.fn();
  let now = 5_000_000;
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    (Location.getForegroundPermissionsAsync as jest.Mock).mockResolvedValue({ status: 'granted', granted: true, canAskAgain: true });
    (Location.watchPositionAsync as jest.Mock).mockImplementation(async (_o, c) => { cb = c; return { remove }; });
  });
  afterEach(() => jest.restoreAllMocks());
  const mount = async (enabled: boolean) => { let r!: renderer.ReactTestRenderer; await act(async () => { r = renderer.create(<Probe enabled={enabled} />); await Promise.resolve(); await Promise.resolve(); }); return r; };

  it('does nothing when crash detection is off', async () => {
    await mount(false);
    expect(Location.getForegroundPermissionsAsync).not.toHaveBeenCalled();
    expect(Location.watchPositionAsync).not.toHaveBeenCalled();
    expect(latest.watching).toBe(false);
  });
  it('never ASKS for permission, and does not watch without it', async () => {
    (Location.getForegroundPermissionsAsync as jest.Mock).mockResolvedValue({ status: 'denied', granted: false, canAskAgain: true });
    await mount(true);
    expect(Location.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
    expect(Location.watchPositionAsync).not.toHaveBeenCalled();
    expect(latest.watching).toBe(false);
  });
  it('watches when allowed, says so, and reports the speed from before a peak', async () => {
    const r = await mount(true);
    expect(latest.watching).toBe(true);
    act(() => { cb({ coords: { speed: 15 } }); });
    now += 4000;
    act(() => { cb({ coords: { speed: 0 } }); });
    expect(latest.contextAt(now - 1000)).toEqual({ speedMps: 15 });
    act(() => { r.unmount(); });
    expect(remove).toHaveBeenCalled();
  });
  it('an unknown speed (-1 or null) is no speed, not zero', async () => {
    await mount(true);
    act(() => { cb({ coords: { speed: -1 } }); cb({ coords: { speed: null } }); });
    expect(latest.contextAt(now)).toEqual({});
  });
  it('a watch that fails leaves no speed and no indicator', async () => {
    (Location.watchPositionAsync as jest.Mock).mockRejectedValue(new Error('x'));
    await mount(true);
    expect(latest.watching).toBe(false);
    expect(latest.contextAt(now)).toEqual({});
  });
});

describe('CrashLocationStrip', () => {
  it('renders nothing when location is not in use', () => {
    expect(renderer.create(<CrashLocationStrip watching={false} onTurnOff={() => undefined} />).toJSON()).toBeNull();
  });
  it('says location is on for crash detection, that it stays on the phone, and one tap turns it off', () => {
    const off = jest.fn();
    let t!: renderer.ReactTestRenderer;
    act(() => { t = renderer.create(<CrashLocationStrip watching onTurnOff={off} />); });
    const btn = t.root.findByProps({ accessibilityRole: 'button' });
    expect(btn.props.accessibilityLabel).toMatch(/location is being used for crash detection/i);
    expect(btn.props.accessibilityLabel).toMatch(/stays on this phone/i);
    act(() => btn.props.onPress());
    expect(off).toHaveBeenCalledTimes(1);
  });
});
