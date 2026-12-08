import React from 'react';
import { Share } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { Accelerometer } from 'expo-sensors';
import { accelerometerBus } from '../services/accelerometerBus';
import TraceRecorderScreen from '../components/TraceRecorderScreen';

jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ goBack: jest.fn() }) }));

/** The shared accelerometer bus starts the sensor a few async steps after mount (it checks availability first). */
const flushTicks = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };

describe('TraceRecorderScreen (dev tool)', () => {
  let listener: (s: { x: number; y: number; z: number }) => void;
  let now = 1_000_000;
  beforeEach(() => {
    accelerometerBus.__resetForTests();
    jest.useFakeTimers();
    now = 1_000_000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    (Accelerometer.isAvailableAsync as jest.Mock).mockResolvedValue(true);
    (Accelerometer.addListener as jest.Mock).mockImplementation((cb) => { listener = cb; return { remove: jest.fn() }; });
  });
  afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

  const text = (t: renderer.ReactTestRenderer) => JSON.stringify(t.toJSON());
  const press = (t: renderer.ReactTestRenderer, label: RegExp) => act(() => t.root.findAll(n => typeof n.props.accessibilityLabel === 'string' && label.test(n.props.accessibilityLabel) && typeof n.props.onPress === 'function')[0].props.onPress());
  const mount = () => { let t!: renderer.ReactTestRenderer; act(() => { t = renderer.create(<TraceRecorderScreen />); }); return t; };

  it('shows the consent text first and records nothing until it is agreed to', () => {
    const t = mount();
    expect(text(t)).toMatch(/records your phone's motion sensors/);
    expect(text(t)).toMatch(/no sound, no photos and no name, and no location/);
    expect(Accelerometer.addListener).not.toHaveBeenCalled();
  });

  it('requires a device name before any scenario can start', () => {
    const t = mount();
    press(t, /I agree/);
    expect(text(t)).toMatch(/A name is required/);
    const row = t.root.findAll(n => typeof n.props.accessibilityLabel === 'string' && /Phone dropped on a hard floor/.test(n.props.accessibilityLabel) && typeof n.props.onPress === 'function')[0];
    expect(row.props.disabled).toBe(true);
  });

  it('counts down, records 10 s at the asked rate, and offers to share a file it built', async () => {
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' } as never);
    const t = mount();
    press(t, /I agree/);
    act(() => { t.root.findByProps({ accessibilityLabel: 'Name of this phone' }).props.onChangeText('iPhone X'); });
    press(t, /Phone dropped on a hard floor/);
    expect(text(t)).toMatch(/Recording starts at 0/);
    for (let i = 0; i < 5; i++) { now += 1000; await act(async () => { jest.advanceTimersByTime(1000); await flushTicks(); }); }
    expect(Accelerometer.setUpdateInterval).toHaveBeenCalledWith(20);
    for (let i = 0; i < 500; i++) { now += 20; act(() => { listener({ x: 0, y: 0, z: 1 }); }); }
    await act(async () => { jest.advanceTimersByTime(10_000); await flushTicks(); });
    expect(text(t)).toMatch(/Recorded/);
    expect(text(t)).toMatch(/501 samples|500 samples/);
    await act(async () => { press(t, /Share this file/); await flushTicks(); });
    const arg = share.mock.calls[0][0] as { message: string; title: string };
    const file = JSON.parse(arg.message);
    expect(file).toMatchObject({ label: 'phone_drop_floor', expect: 'fall', device: 'iphone-x' });
    expect(arg.title).toMatch(/^phone_drop_floor__iphone-x__/);
  });

  it('a recording that is too slow is refused, said plainly, and not offered for sharing', async () => {
    const t = mount();
    press(t, /I agree/);
    act(() => { t.root.findByProps({ accessibilityLabel: 'Name of this phone' }).props.onChangeText('slow'); });
    press(t, /Walking/);
    for (let i = 0; i < 5; i++) { now += 1000; await act(async () => { jest.advanceTimersByTime(1000); await flushTicks(); }); }
    for (let i = 0; i < 5; i++) { now += 500; act(() => { listener({ x: 0, y: 0, z: 1 }); }); }
    await act(async () => { jest.advanceTimersByTime(10_000); await flushTicks(); });
    expect(text(t)).toMatch(/Not recorded/);
    expect(text(t)).toMatch(/too short or too slow/);
    expect(text(t)).not.toMatch(/Share this file/);
  });

  it('a phone with no motion sensor says so', async () => {
    (Accelerometer.isAvailableAsync as jest.Mock).mockResolvedValue(false);
    const t = mount();
    press(t, /I agree/);
    act(() => { t.root.findByProps({ accessibilityLabel: 'Name of this phone' }).props.onChangeText('x'); });
    press(t, /Walking/);
    for (let i = 0; i < 5; i++) { now += 1000; await act(async () => { jest.advanceTimersByTime(1000); await flushTicks(); }); }
    expect(text(t)).toMatch(/no usable motion sensor/);
  });

  it('leaving the screen mid-recording removes the sensor subscription', async () => {
    const remove = jest.fn();
    (Accelerometer.addListener as jest.Mock).mockImplementation((cb) => { listener = cb; return { remove }; });
    const t = mount();
    press(t, /I agree/);
    act(() => { t.root.findByProps({ accessibilityLabel: 'Name of this phone' }).props.onChangeText('x'); });
    press(t, /Walking/);
    for (let i = 0; i < 5; i++) { now += 1000; await act(async () => { jest.advanceTimersByTime(1000); await flushTicks(); }); }
    act(() => { t.unmount(); });
    expect(remove).toHaveBeenCalled();
  });
});
