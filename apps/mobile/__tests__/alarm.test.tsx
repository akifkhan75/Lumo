import React from 'react';
import { AccessibilityInfo } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import AlarmScreen from '../components/AlarmScreen';
import { ALARM_WORDS, SOUND_START_GRACE_MS, STROBE_HALF_PERIOD_MS, STROBE_HZ, STROBE_MAX_HZ, soundState, strobeAvailable } from '../services/alarm';

// The alarm must work with no network and no account (RES-19): importing either service would make these throw.
jest.mock('../services/apiService', () => { throw new Error('the alarm must not touch the network'); });
jest.mock('../services/tokenStorage', () => { throw new Error('the alarm must not touch the account'); });
jest.mock('@react-navigation/native', () => ({ ...jest.requireActual('@react-navigation/native'), useNavigation: () => ({ goBack: mockGoBack }) }));
const mockGoBack = jest.fn();

describe('the pure rules', () => {
  it('flashes at a rate that is safe: never above 3 a second', () => {
    expect(STROBE_HZ).toBeLessThanOrEqual(STROBE_MAX_HZ);
    expect(1000 / (STROBE_HALF_PERIOD_MS * 2)).toBeLessThanOrEqual(STROBE_MAX_HZ);
  });
  it('claims "sounding" only when it is playing, and says "failed" when it never started', () => {
    expect(soundState(false, false, 0)).toBe('off');
    expect(soundState(true, false, 100)).toBe('starting');
    expect(soundState(true, true, 100)).toBe('sounding');
    expect(soundState(true, false, SOUND_START_GRACE_MS)).toBe('failed');
    expect(soundState(true, true, 99999)).toBe('sounding');
  });
  it('reduce motion removes the strobe', () => {
    expect(strobeAvailable(true)).toBe(false);
    expect(strobeAvailable(false)).toBe(true);
  });
});

describe('the alarm screen', () => {
  let tree: renderer.ReactTestRenderer;
  let player: { play: jest.Mock; pause: jest.Mock; seekTo: jest.Mock; loop: boolean; volume: number };
  const text = () => JSON.stringify(tree.toJSON());
  const control = (label: RegExp) => tree.root.findAll(n => typeof n.props.onPress === 'function' && label.test(String(n.props.accessibilityLabel)))[0];
  const flush = async () => { await act(async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); }); };
  const open = async () => { await act(async () => { tree = renderer.create(<AlarmScreen />); }); await flush(); };
  const rootBg = () => { const st = (tree.toJSON() as any).props.style; return (Array.isArray(st) ? Object.assign({}, ...st.flat()) : st).backgroundColor; };

  beforeEach(() => {
    jest.useFakeTimers();
    mockGoBack.mockClear();
    player = { play: jest.fn(), pause: jest.fn(), seekTo: jest.fn(), loop: false, volume: 0.2 };
    (useAudioPlayer as jest.Mock).mockReturnValue(player);
    (useAudioPlayerStatus as jest.Mock).mockReturnValue({ playing: false });
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
  });
  afterEach(() => { act(() => tree?.unmount()); jest.useRealTimers(); jest.restoreAllMocks(); });

  it('says what it is, and that it calls and tells nobody', async () => {
    await open();
    expect(text()).toContain('It does not call anyone or tell anyone');
    expect(text()).toContain('The alarm is off.');
    expect(player.play).not.toHaveBeenCalled(); // opening it makes no noise
  });

  it('start plays on a loop at full volume, and says "sounding" only once the player is playing', async () => {
    await open();
    await act(async () => { control(/^Start the alarm/).props.onPress(); });
    expect(player.play).toHaveBeenCalled();
    expect(player.loop).toBe(true);
    expect(player.volume).toBe(1);
    expect(text()).toContain('Starting…');
    expect(text()).not.toContain('The alarm is sounding.');
    (useAudioPlayerStatus as jest.Mock).mockReturnValue({ playing: true });
    await act(async () => { tree.update(<AlarmScreen />); });
    expect(text()).toContain('The alarm is sounding.');
  });

  it('says plainly when the sound did not start, instead of looking like it is on', async () => {
    await open();
    await act(async () => { control(/^Start the alarm/).props.onPress(); });
    await act(async () => { jest.advanceTimersByTime(SOUND_START_GRACE_MS + 600); });
    expect(text()).toContain(ALARM_WORDS.failed);
    expect(text()).not.toContain('The alarm is sounding.');
  });

  it('stop silences it, and leaving the screen silences it too', async () => {
    await open();
    await act(async () => { control(/^Start the alarm/).props.onPress(); });
    await act(async () => { control(/^Stop the alarm/).props.onPress(); });
    expect(player.pause).toHaveBeenCalledTimes(1);
    expect(text()).toContain('The alarm is off.');
    player.pause.mockClear();
    act(() => tree.unmount());
    expect(player.pause).toHaveBeenCalled();
    await open();
  });

  it('the flashing screen is OFF until turned on, warns about seizures, and flashes only within the safe rate', async () => {
    await open();
    expect(control(/^Flashing screen/).props.accessibilityState.checked).toBe(false);
    expect(text()).toContain('Flashing light can trigger seizures');
    expect(rootBg()).toBe('#ffffff');
    await act(async () => { control(/^Flashing screen/).props.onPress(); });
    const seen: string[] = [rootBg()];
    for (let i = 0; i < 8; i++) { await act(async () => { jest.advanceTimersByTime(STROBE_HALF_PERIOD_MS); }); seen.push(rootBg()); }
    expect(new Set(seen)).toEqual(new Set(['#ffffff', '#000000'])); // it alternates...
    const flips = seen.filter((c, i) => i > 0 && c !== seen[i - 1]).length;
    expect(flips).toBe(8); // ...once per half period, which is 2 flashes a second
    await act(async () => { control(/^Flashing screen/).props.onPress(); });
    expect(rootBg()).toBe('#ffffff'); // off means steady again
  });

  it('with reduce motion on, the flashing screen is unavailable and says why', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    await open();
    expect(control(/^Flashing screen/).props.accessibilityState.disabled).toBe(true);
    expect(text()).toContain(ALARM_WORDS.reduceMotion);
    await act(async () => { control(/^Flashing screen/).props.onPress(); });
    expect(rootBg()).toBe('#ffffff');
  });

  it('close goes back', async () => {
    await open();
    await act(async () => { control(/^Close/).props.onPress(); });
    expect(mockGoBack).toHaveBeenCalled();
  });
});
