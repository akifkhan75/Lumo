import React from 'react';
import renderer, { act } from 'react-test-renderer';
import * as apiService from '../services/apiService';
import * as tokenStorage from '../services/tokenStorage';
import { FLAG_DEFAULTS, loadCachedFlags, PAUSED_NOTE, readFlags, refreshFlags } from '../services/featureFlags';
import AlertSettingsScreen from '../components/settings/AlertSettings';

let mockRouteParams: any = {};
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => ({ navigate: jest.fn(), goBack: jest.fn() }),
  useRoute: () => ({ params: mockRouteParams }),
}));
jest.mock('../services/apiService');
jest.mock('../services/tokenStorage');
const api = apiService as jest.Mocked<typeof apiService>;
const store = tokenStorage as jest.Mocked<typeof tokenStorage>;

beforeEach(() => { jest.clearAllMocks(); store.saveFlagCache.mockResolvedValue(undefined as never); store.loadFlagCache.mockResolvedValue(null); });

describe('reading flags', () => {
  it('the inferred checks are OFF until the server says otherwise, even on a phone that never heard from it', () => {
    expect(FLAG_DEFAULTS.battery_watchdog).toBe(false);
    expect(FLAG_DEFAULTS.route_deviation).toBe(false);
    expect(readFlags({ battery_watchdog: true }).battery_watchdog).toBe(true);
  });

  it('keeps only known flags that are real booleans, so junk switches nothing', () => {
    expect(readFlags({ shake_trigger: false, voice_trigger: 'no', crash_trigger: null, manual_sos: false, extra: 1 })).toEqual({ shake_trigger: false, voice_trigger: true, crash_trigger: true, battery_watchdog: false, route_deviation: false, evidence_capture: false });
    expect(readFlags(undefined)).toEqual(FLAG_DEFAULTS);
    expect(readFlags('x')).toEqual(FLAG_DEFAULTS);
  });
});

describe('the phone and the kill switch', () => {
  it('a switched-off trigger is saved and used', async () => {
    api.getFeatureConfig.mockResolvedValue({ flags: { shake_trigger: false, voice_trigger: true, crash_trigger: true }, fetchedAt: 'x' } as never);
    const f = await refreshFlags();
    expect(f?.shake_trigger).toBe(false);
    expect(store.saveFlagCache).toHaveBeenCalledWith(expect.objectContaining({ shake_trigger: false }));
  });

  it('a killed trigger STAYS killed when the network fails: the last answer is kept, not the default', async () => {
    api.getFeatureConfig.mockRejectedValue(new Error('offline'));
    expect(await refreshFlags()).toBeNull(); // nothing new; the caller keeps what it has
    store.loadFlagCache.mockResolvedValue({ shake_trigger: false, voice_trigger: true, crash_trigger: true });
    expect((await loadCachedFlags()).shake_trigger).toBe(false);
  });

  it('a phone that has never reached the server runs the defaults, and a broken cache does too', async () => {
    expect(await loadCachedFlags()).toEqual(FLAG_DEFAULTS);
    store.loadFlagCache.mockRejectedValue(new Error('keystore'));
    expect(await loadCachedFlags()).toEqual(FLAG_DEFAULTS);
  });
});

describe('the person is told', () => {
  const settings: any = { personalInfo: { fullName: 'S', bloodType: '', allergies: '' }, security: { shakeToSosEnabled: true, voiceActivationEnabled: true, accidentDetectionEnabled: true, locationSharingEnabled: true, shareLocationOnSos: true, sendSmsOnSos: false }, trustedContacts: [] };
  it('a paused trigger says so where its setting is, and the others do not', async () => {
    store.loadFlagCache.mockResolvedValue({ shake_trigger: false, voice_trigger: true, crash_trigger: true });
    mockRouteParams = { currentSettings: settings, onSave: jest.fn() };
    let tree!: renderer.ReactTestRenderer;
    await act(async () => { tree = renderer.create(<AlertSettingsScreen />); });
    await act(async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); });
    const text = JSON.stringify(tree.toJSON());
    expect(text).toContain(PAUSED_NOTE);
    expect(text.split(PAUSED_NOTE).length - 1).toBe(2); // the visible line and the screen-reader label of ONE switch
    expect(text).toContain("Say 'Hey Lumo, emergency!'");
    act(() => tree.unmount());
  });
});
