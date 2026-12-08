import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { NativeModules } from 'react-native';
import { useVoiceActivation } from '../hooks/useVoiceActivation';

function VoiceHookWrapper({
  onActivate,
  enabled,
  safeword,
  onState,
}: {
  onActivate: (d: any) => void;
  enabled: boolean;
  safeword?: string | null;
  onState?: (state: {
    isListening: boolean;
    error: string | null;
    clearError: () => void;
  }) => void;
}) {
  const result = useVoiceActivation(onActivate, enabled, safeword);
  if (onState) onState(result);
  return null;
}

describe('useVoiceActivation', () => {
  let mockVoice: any;

  beforeEach(() => {
    jest.clearAllMocks();
    const imported = require('@react-native-voice/voice');
    mockVoice = imported.default || imported;
    NativeModules.Voice = {};
  });

  afterEach(() => {
    delete NativeModules.Voice;
  });

  it('handles fallback when NativeModules.Voice is not available', async () => {
    delete NativeModules.Voice;
    const onActivate = jest.fn();
    let state: any;

    await act(async () => {
      renderer.create(
        <VoiceHookWrapper onActivate={onActivate} enabled={true} onState={(s) => (state = s)} />
      );
      await Promise.resolve();
    });

    expect(state.isListening).toBe(false);
  });

  it('starts listening and triggers on wake phrase', async () => {
    const onActivate = jest.fn();
    let root: any;

    await act(async () => {
      root = renderer.create(<VoiceHookWrapper onActivate={onActivate} enabled={true} />);
      await Promise.resolve();
    });

    expect(mockVoice.start).toHaveBeenCalledWith('en-US');

    // Trigger onSpeechResults with non-matching phrase
    act(() => {
      mockVoice.onSpeechResults({ value: ['hello there world'] });
    });
    expect(onActivate).not.toHaveBeenCalled();

    // Trigger onSpeechResults with wake phrase
    act(() => {
      mockVoice.onSpeechResults({ value: ['hey lumo emergency'] });
    });
    expect(onActivate).toHaveBeenCalledTimes(1);
    expect(onActivate.mock.calls[0][0]).toMatchObject({ action: 'COUNTDOWN' });

    // Trigger onSpeechError
    act(() => {
      mockVoice.onSpeechError({ error: { message: 'Microphone busy' } });
    });

    // Unmount
    act(() => {
      root.unmount();
    });
    expect(mockVoice.destroy).toHaveBeenCalled();
  });

  it('stops listening when enabled is false', async () => {
    const onActivate = jest.fn();
    await act(async () => {
      renderer.create(<VoiceHookWrapper onActivate={onActivate} enabled={false} />);
      await Promise.resolve();
    });

    expect(mockVoice.stop).toHaveBeenCalled();
  });

  // Regression: KI-16. The caller rebuilds onActivate whenever user settings
  // change. If that identity is a dependency of the hook's effect, every
  // settings save tears the recognizer down and brings it back up, leaving a
  // window with no hands-free trigger at all.
  it('does not restart the recognizer when only the onActivate identity changes', async () => {
    let root: any;

    await act(async () => {
      root = renderer.create(<VoiceHookWrapper onActivate={() => {}} enabled={true} />);
      await Promise.resolve();
    });

    expect(mockVoice.start).toHaveBeenCalledTimes(1);
    const destroysAfterStart = mockVoice.destroy.mock.calls.length;

    await act(async () => {
      root.update(<VoiceHookWrapper onActivate={() => {}} enabled={true} />);
      await Promise.resolve();
    });

    expect(mockVoice.start).toHaveBeenCalledTimes(1);
    expect(mockVoice.destroy).toHaveBeenCalledTimes(destroysAfterStart);

    // The latest callback is still the one that fires.
    const latest = jest.fn();
    await act(async () => {
      root.update(<VoiceHookWrapper onActivate={latest} enabled={true} />);
      await Promise.resolve();
    });
    act(() => {
      mockVoice.onSpeechResults({ value: ['hey lumo emergency'] });
    });
    expect(latest).toHaveBeenCalledTimes(1);
  });

  // Regression: KI-16. A sticky error outlived the feature, so the screen that
  // reacts to it alerted and re-disabled voice on every single render.
  it('clears the error when the feature is turned off', async () => {
    let root: any;
    let state: any;

    await act(async () => {
      root = renderer.create(
        <VoiceHookWrapper onActivate={() => {}} enabled={true} onState={s => (state = s)} />
      );
      await Promise.resolve();
    });

    act(() => {
      mockVoice.onSpeechError({ error: { message: 'Microphone busy' } });
    });
    expect(state.error).toBe('Microphone busy');

    await act(async () => {
      root.update(
        <VoiceHookWrapper onActivate={() => {}} enabled={false} onState={s => (state = s)} />
      );
      await Promise.resolve();
    });

    expect(state.error).toBeNull();
  });

  it('exposes clearError so a handled failure is not re-reported', async () => {
    let state: any;

    await act(async () => {
      renderer.create(
        <VoiceHookWrapper onActivate={() => {}} enabled={true} onState={s => (state = s)} />
      );
      await Promise.resolve();
    });

    act(() => {
      mockVoice.onSpeechError({ error: { message: 'Microphone busy' } });
    });
    expect(state.error).toBe('Microphone busy');

    act(() => {
      state.clearError();
    });
    expect(state.error).toBeNull();
  });

  describe('through the decision engine', () => {
    let now = 5_000_000;
    const mount = async (onActivate: jest.Mock, safeword?: string | null) => {
      await act(async () => {
        renderer.create(<VoiceHookWrapper onActivate={onActivate} enabled={true} safeword={safeword} />);
        await Promise.resolve();
      });
    };
    const say = (...value: string[]) => act(() => { mockVoice.onSpeechResults({ value }); });
    beforeEach(() => { now = 5_000_000; jest.spyOn(Date, 'now').mockImplementation(() => now); });
    afterEach(() => jest.restoreAllMocks());

    it('a weak match (a spelling variant) asks first instead of counting down', async () => {
      const f = jest.fn();
      await mount(f);
      say('loomo help');
      expect(f.mock.calls[0][0]).toMatchObject({ action: 'CONFIRM' });
    });

    it('a distress phrase alone asks', async () => {
      const f = jest.fn();
      await mount(f);
      say('leave me alone');
      expect(f.mock.calls[0][0]).toMatchObject({ action: 'CONFIRM' });
    });

    it('the safeword, when set, escalates at once; with none set the same words do nothing', async () => {
      const f = jest.fn();
      await mount(f, 'purple walrus');
      say('purple walrus');
      expect(f.mock.calls[0][0]).toMatchObject({ action: 'ESCALATE_NOW', countdownSeconds: 0 });
      const g = jest.fn();
      await mount(g, null);
      say('purple walrus');
      expect(g).not.toHaveBeenCalled();
    });

    it('while the safeword test is open the hook decides NOTHING, but still hands the transcript over', async () => {
      const { voiceBus } = require('../services/voiceBus');
      const f = jest.fn();
      const heard = jest.fn();
      const off = voiceBus.subscribe(heard);
      const release = voiceBus.suspend();
      await mount(f, 'purple walrus');
      say('purple walrus');
      say('lumo help');
      expect(f).not.toHaveBeenCalled();
      expect(heard).toHaveBeenCalledTimes(2);
      release(); off();
      say('lumo help');
      expect(f).toHaveBeenCalledTimes(1);
    });

    it('speaks once, not once per recogniser result: a 15 s cooldown, then it can fire again', async () => {
      const f = jest.fn();
      await mount(f);
      say('lumo help');
      now += 2000;
      say('lumo help');
      expect(f).toHaveBeenCalledTimes(1);
      now += 14_000;
      say('lumo help');
      expect(f).toHaveBeenCalledTimes(2);
    });

    it('junk results (no value, not strings, empty) raise nothing and do not throw', async () => {
      const f = jest.fn();
      await mount(f);
      act(() => { mockVoice.onSpeechResults({}); mockVoice.onSpeechResults({ value: [1, null] }); mockVoice.onSpeechResults({ value: [] }); mockVoice.onSpeechResults(undefined); });
      expect(f).not.toHaveBeenCalled();
    });
  });
});
