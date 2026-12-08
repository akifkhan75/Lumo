import * as SecureStore from 'expo-secure-store';
import { safewordStore } from '../services/safeword';
import { voiceBus } from '../services/voiceBus';
import { countdownFor, SAFEWORD_COUNTDOWN_SECONDS, AUTOMATIC_COUNTDOWN_SECONDS } from '../services/sosCountdown';

describe('safeword store', () => {
  afterEach(async () => { jest.restoreAllMocks(); await safewordStore.clear(); });

  it('stores the NORMALISED word and returns no refusal', async () => {
    expect(await safewordStore.set('  Purple, WALRUS! ')).toBeNull();
    expect(safewordStore.get()).toBe('purple walrus');
  });
  it('refuses a word that does not validate, says why, and changes nothing', async () => {
    await safewordStore.set('purple walrus');
    expect(await safewordStore.set('help')).toMatch(/too common/);
    expect(safewordStore.get()).toBe('purple walrus');
  });
  it('a failed write says so and leaves the old value, never claiming it was saved', async () => {
    await safewordStore.set('purple walrus');
    jest.spyOn(SecureStore, 'setItemAsync').mockRejectedValueOnce(new Error('full'));
    expect(await safewordStore.set('green giraffe')).toMatch(/could not save/);
    expect(safewordStore.get()).toBe('purple walrus');
  });
  it('a failed removal says it is STILL SET and keeps listening for it', async () => {
    await safewordStore.set('purple walrus');
    jest.spyOn(SecureStore, 'deleteItemAsync').mockRejectedValueOnce(new Error('locked'));
    expect(await safewordStore.clear()).toMatch(/still set/);
    expect(safewordStore.get()).toBe('purple walrus');
  });
  it('loads a stored word; a stored word that no longer validates, or a storage fault, means none', async () => {
    jest.spyOn(SecureStore, 'getItemAsync').mockResolvedValueOnce('Purple Walrus');
    expect(await safewordStore.load()).toBe('purple walrus');
    jest.spyOn(SecureStore, 'getItemAsync').mockResolvedValueOnce('help');
    expect(await safewordStore.load()).toBeNull();
    jest.spyOn(SecureStore, 'getItemAsync').mockRejectedValueOnce(new Error('x'));
    expect(await safewordStore.load()).toBeNull();
    jest.spyOn(SecureStore, 'getItemAsync').mockResolvedValueOnce(null);
    expect(await safewordStore.load()).toBeNull();
    expect(safewordStore.isLoaded()).toBe(true);
  });
  it('tells subscribers when it changes, and stops when they leave', async () => {
    const f = jest.fn();
    const off = safewordStore.subscribe(f);
    await safewordStore.set('purple walrus');
    expect(f).toHaveBeenCalledTimes(1);
    off();
    await safewordStore.clear();
    expect(f).toHaveBeenCalledTimes(1);
  });
});

describe('voice bus', () => {
  it('suspension counts holders and each release works once', () => {
    expect(voiceBus.isSuspended()).toBe(false);
    const a = voiceBus.suspend(); const b = voiceBus.suspend();
    a(); a();
    expect(voiceBus.isSuspended()).toBe(true);
    b();
    expect(voiceBus.isSuspended()).toBe(false);
  });
  it('publishes to subscribers until they unsubscribe; tracks whether the recogniser runs', () => {
    const f = jest.fn();
    const off = voiceBus.subscribe(f);
    voiceBus.publish(['x']);
    off();
    voiceBus.publish(['y']);
    expect(f).toHaveBeenCalledTimes(1);
    voiceBus.setListening(true);
    expect(voiceBus.isListening()).toBe(true);
    voiceBus.setListening(false);
  });
});

describe('the safeword countdown', () => {
  it('is short and cancellable (a deliberate act), never zero and never the automatic 10 s', () => {
    expect(countdownFor('safeword')).toBe(SAFEWORD_COUNTDOWN_SECONDS);
    expect(SAFEWORD_COUNTDOWN_SECONDS).toBeGreaterThan(0);
    expect(SAFEWORD_COUNTDOWN_SECONDS).toBeLessThan(AUTOMATIC_COUNTDOWN_SECONDS);
    expect(countdownFor('voice')).toBe(AUTOMATIC_COUNTDOWN_SECONDS);
  });
});
