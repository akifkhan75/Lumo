import React from 'react';
import renderer, { act } from 'react-test-renderer';
import SafewordScreen, { TEST_SECONDS } from '../components/SafewordScreen';
import { safewordStore } from '../services/safeword';
import { voiceBus } from '../services/voiceBus';

jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ goBack: jest.fn() }) }));

describe('SafewordScreen', () => {
  beforeEach(async () => { jest.useFakeTimers(); await safewordStore.clear(); voiceBus.setListening(false); });
  afterEach(() => { jest.useRealTimers(); });

  const text = (t: renderer.ReactTestRenderer) => JSON.stringify(t.toJSON());
  const byLabel = (t: renderer.ReactTestRenderer, re: RegExp) => t.root.findAll(n => typeof n.props.accessibilityLabel === 'string' && re.test(n.props.accessibilityLabel) && typeof n.props.onPress === 'function')[0];
  const press = (t: renderer.ReactTestRenderer, re: RegExp) => act(() => { byLabel(t, re).props.onPress(); });
  const mount = async () => { let t!: renderer.ReactTestRenderer; await act(async () => { t = renderer.create(<SafewordScreen />); await Promise.resolve(); }); return t; };
  const type = (t: renderer.ReactTestRenderer, v: string) => act(() => { t.root.findByProps({ accessibilityLabel: 'Your safeword' }).props.onChangeText(v); });
  const save = async (t: renderer.ReactTestRenderer) => { await act(async () => { byLabel(t, /Save your safeword/).props.onPress(); await Promise.resolve(); }); };

  it('says the phone may not hear it, that it stays on the phone, and that the SOS button always works', async () => {
    const t = await mount();
    expect(text(t)).toMatch(/never sent anywhere/);
    expect(text(t)).toMatch(/Your phone may not hear it/);
    expect(text(t)).toMatch(/The SOS button always works/);
  });

  it('refuses a weak word with the reason, and saves a good one hidden by default', async () => {
    const t = await mount();
    type(t, 'help'); await save(t);
    expect(text(t)).toMatch(/too common/);
    expect(safewordStore.get()).toBeNull();
    type(t, 'Purple Walrus'); await save(t);
    expect(safewordStore.get()).toBe('purple walrus');
    expect(text(t)).toMatch(/Saved\. Test it before you rely on it/);
    expect(text(t)).toContain('••••••••');
    expect(text(t)).not.toContain('purple walrus');
    press(t, /Show your safeword/);
    expect(text(t)).toContain('purple walrus');
    press(t, /Hide your safeword/);
    expect(text(t)).not.toContain('purple walrus');
  });

  it('removing it says so, and a removal the phone cannot do says it is still set', async () => {
    const t = await mount();
    type(t, 'purple walrus'); await save(t);
    await act(async () => { byLabel(t, /Remove your safeword/).props.onPress(); await Promise.resolve(); });
    expect(text(t)).toMatch(/Removed\. Saying it no longer does anything/);
    expect(safewordStore.get()).toBeNull();
  });

  it('the test says there is nothing to test with when voice is not running', async () => {
    const t = await mount();
    type(t, 'purple walrus'); await save(t);
    press(t, /Test your safeword/);
    expect(text(t)).toMatch(/Voice activation is not running/);
    expect(voiceBus.isSuspended()).toBe(false);
  });

  it('the test SUSPENDS the live triggers while listening, reports what was heard, and releases them', async () => {
    voiceBus.setListening(true);
    const t = await mount();
    type(t, 'purple walrus'); await save(t);
    press(t, /Test your safeword/);
    expect(voiceBus.isSuspended()).toBe(true);
    expect(text(t)).toMatch(/Nothing will be raised|Listening for/);

    act(() => { voiceBus.publish(['hello there']); });
    expect(text(t)).toMatch(/not your safeword/);
    expect(voiceBus.isSuspended()).toBe(true); // still listening

    act(() => { voiceBus.publish(['purple walrus']); });
    expect(text(t)).toMatch(/heard your safeword clearly/);
    expect(text(t)).toMatch(/one try/);
    expect(voiceBus.isSuspended()).toBe(false);
  });

  it('a lower-ranked match is reported as weak, and says what real use would do', async () => {
    voiceBus.setListening(true);
    const t = await mount();
    type(t, 'purple walrus'); await save(t);
    press(t, /Test your safeword/);
    act(() => { voiceBus.publish(['purple wall rest', 'purple walrus']); });
    expect(text(t)).toMatch(/only a lower guess/);
    expect(text(t)).toMatch(/Are you OK/);
  });

  it('times out honestly and releases the suspension', async () => {
    voiceBus.setListening(true);
    const t = await mount();
    type(t, 'purple walrus'); await save(t);
    press(t, /Test your safeword/);
    act(() => { jest.advanceTimersByTime(TEST_SECONDS * 1000); });
    expect(text(t)).toMatch(/Nothing matched in 15 seconds/);
    expect(voiceBus.isSuspended()).toBe(false);
  });

  it('stopping the test, or leaving the screen mid-test, releases the live triggers', async () => {
    voiceBus.setListening(true);
    const t = await mount();
    type(t, 'purple walrus'); await save(t);
    press(t, /Test your safeword/);
    press(t, /Stop the test/);
    expect(voiceBus.isSuspended()).toBe(false);
    press(t, /Test your safeword/);
    expect(voiceBus.isSuspended()).toBe(true);
    act(() => { t.unmount(); });
    expect(voiceBus.isSuspended()).toBe(false);
  });
});
