import React from 'react';
import { Linking } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import * as Location from 'expo-location';
import { ApiError } from '@lumo/api-client';
import type { Incident } from '@lumo/types';
import EmergencyScreen from '../components/EmergencyModal';
import CancelPinScreen from '../components/CancelPinScreen';
import * as apiService from '../services/apiService';
import * as cancelPin from '../services/cancelPin';
import { countdownFor } from '../services/sosCountdown';

jest.mock('../services/apiService');
const api = apiService as jest.Mocked<typeof apiService>;
const mockGoBack = jest.fn();
let mockParams: any = {};
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => ({ navigate: jest.fn(), goBack: mockGoBack }),
  useRoute: () => ({ params: mockParams }),
}));

const FIRST = '2468';
const SECOND = '1357';
const inc = (state: Incident['state'], over: Partial<Incident> = {}): Incident => ({
  id: 'inc-1', state, triggerType: 'manual', countdownEndsAt: null, locationAvailable: false, outcome: state, reached: [], acknowledged: [], failed: [], pending: [], capped: [], attempts: [], ...over,
});

let tree: renderer.ReactTestRenderer;
const text = () => JSON.stringify(tree.toJSON());
const control = (label: RegExp | string) => tree.root.findAll(n => typeof n.props.onPress === 'function' && (typeof label === 'string' ? n.props.accessibilityLabel === label : label.test(String(n.props.accessibilityLabel))))[0];
const flush = async () => { await act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); }); };
const open = async (params: any) => { mockParams = params; await act(async () => { tree = renderer.create(<EmergencyScreen />); }); await flush(); };
const enter = async (pin: string) => { for (const d of pin) await act(async () => { control(`Digit ${d}`).props.onPress(); }); };
const submit = async () => { await act(async () => { control(/^Cancel the alert with this PIN/).props.onPress(); }); await flush(); await flush(); };

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  jest.spyOn(Linking, 'openURL').mockResolvedValue(true as never);
  api.getSelfDefenseTips.mockResolvedValue([]);
  api.saveActiveSos.mockResolvedValue(undefined as never);
  api.clearActiveSos.mockResolvedValue(undefined as never);
  api.loadActiveSos.mockResolvedValue(null as never);
  (Location.getForegroundPermissionsAsync as jest.Mock).mockResolvedValue({ status: 'undetermined', granted: false, canAskAgain: true });
});
afterEach(() => { act(() => tree?.unmount()); jest.useRealTimers(); jest.restoreAllMocks(); });

describe('the PINs', () => {
  it('tell the first from the second from a wrong one, and never store a PIN itself', () => {
    const v = cancelPin.makeVerifier(FIRST, SECOND);
    expect(cancelPin.checkPin(FIRST, v)).toBe('first');
    expect(cancelPin.checkPin(SECOND, v)).toBe('second');
    expect(cancelPin.checkPin('0000', v)).toBe('wrong');
    expect(cancelPin.checkPin('24680', v)).toBe('wrong'); // a PIN with an extra digit is not the PIN
    expect(JSON.stringify(v)).not.toContain(FIRST);
    expect(JSON.stringify(v)).not.toContain(SECOND);
  });
  it('must be 4 to 8 digits, and must differ: two equal PINs would make the second one cancel for real', () => {
    expect(cancelPin.setupProblem('123', '4567')).toBe('FORMAT');
    expect(cancelPin.setupProblem('12345678', '12ab')).toBe('FORMAT');
    expect(cancelPin.setupProblem('1234', '1234')).toBe('SAME');
    expect(cancelPin.setupProblem('1234', '12345')).toBeNull();
  });
  it('a PIN set means a 10 s manual countdown, none means 3, and an automatic trigger is 10 either way', () => {
    expect(countdownFor('manual', false)).toBe(3);
    expect(countdownFor('manual', true)).toBe(10);
    expect(countdownFor('shake', false)).toBe(10);
    expect(countdownFor('shake', true)).toBe(10);
  });
});

describe('cancelling with a PIN set', () => {
  beforeEach(() => {
    jest.spyOn(cancelPin, 'cancelPinIsSet').mockReturnValue(true);
    jest.spyOn(cancelPin, 'loadVerifier').mockResolvedValue(cancelPin.makeVerifier(FIRST, SECOND));
  });

  it('Cancel opens the pad instead of cancelling, and the alert still counts down underneath', async () => {
    api.raiseSos.mockResolvedValue(inc('CREATED', { countdownEndsAt: new Date(Date.now() + 10_000).toISOString() }));
    await open({ trigger: 'manual' });
    await act(async () => { control('Cancel the alert. Nothing has been sent yet').props.onPress(); });
    expect(api.cancelIncident).not.toHaveBeenCalled();
    expect(control('Digit 5')).toBeDefined();
    expect(text()).toContain('Alerting your contacts in');
  });

  it('the first PIN cancels, and says so', async () => {
    api.raiseSos.mockResolvedValue(inc('CREATED'));
    api.cancelIncident.mockResolvedValue(inc('CANCELLED'));
    await open({ trigger: 'manual' });
    await act(async () => { control('Cancel the alert. Nothing has been sent yet').props.onPress(); });
    await enter(FIRST); await submit();
    expect(api.cancelIncident).toHaveBeenCalledWith('inc-1', false);
    expect(text()).toContain('Cancelled');
  });

  it('the second PIN gives the SAME screen, word for word, and only the request differs', async () => {
    const screens: string[] = [];
    for (const [pin, flag] of [[FIRST, false], [SECOND, true]] as const) {
      api.cancelIncident.mockClear();
      api.raiseSos.mockResolvedValue(inc('CREATED'));
      api.cancelIncident.mockResolvedValue(inc('CANCELLED'));
      await open({ trigger: 'manual' });
      await act(async () => { control('Cancel the alert. Nothing has been sent yet').props.onPress(); });
      await enter(pin); await submit();
      expect(api.cancelIncident).toHaveBeenCalledWith('inc-1', flag);
      screens.push(text());
      act(() => tree.unmount());
    }
    expect(screens[1]).toEqual(screens[0]);
    expect(screens[0]).toContain('Cancelled');
  });

  it('a wrong PIN says so, cancels nothing, asks again, and Back leaves the alert going', async () => {
    api.raiseSos.mockResolvedValue(inc('CREATED'));
    await open({ trigger: 'manual' });
    await act(async () => { control('Cancel the alert. Nothing has been sent yet').props.onPress(); });
    await enter('0000'); await submit();
    expect(text()).toContain("That PIN isn't right");
    expect(api.cancelIncident).not.toHaveBeenCalled();
    await act(async () => { control(/^Go back/).props.onPress(); });
    expect(control('Cancel the alert. Nothing has been sent yet')).toBeDefined();
    expect(api.cancelIncident).not.toHaveBeenCalled();
  });

  it('while Lumo cannot be reached, the second PIN settles by the key with the flag, and writes it down for a restart; the screen is the same as for the first', async () => {
    const screens: string[] = [];
    for (const [pin, flag] of [[FIRST, false], [SECOND, true]] as const) {
      api.saveActiveSos.mockClear(); api.cancelSosByKey.mockClear();
      api.raiseSos.mockRejectedValue(new ApiError('Network request failed', 'network'));
      api.cancelSosByKey.mockRejectedValue(new ApiError('Network request failed', 'network'));
      await open({ trigger: 'manual' });
      await act(async () => { control('Cancel the alert. Nothing has been sent').props.onPress(); });
      await enter(pin); await submit();
      expect(api.saveActiveSos.mock.calls.some(c => (c[0] as any).cancelled === true && Boolean((c[0] as any).duress) === flag)).toBe(true);
      expect(api.cancelSosByKey).toHaveBeenCalledWith(expect.stringMatching(/^sos-/), flag);
      screens.push(text().replace(/\d+ s/g, 'N s'));
      act(() => tree.unmount());
    }
    expect(screens[1]).toEqual(screens[0]);
  });

  it('nothing on the emergency screen or its pad names the second PIN or what it is for', async () => {
    api.raiseSos.mockResolvedValue(inc('CREATED'));
    await open({ trigger: 'manual' });
    await act(async () => { control('Cancel the alert. Nothing has been sent yet').props.onPress(); });
    await enter('12'); await submit();
    expect(text()).not.toMatch(/duress|forced|forcing|coerc|pressure|second pin|silent|secret|pretend/i);
  });
});

describe('cancelling with NO PIN set', () => {
  beforeEach(() => { jest.spyOn(cancelPin, 'cancelPinIsSet').mockReturnValue(false); });

  it('stays one tap, and never sends the flag, even if a press event is handed to the cancel', async () => {
    api.raiseSos.mockResolvedValue(inc('CREATED'));
    api.cancelIncident.mockResolvedValue(inc('CANCELLED'));
    await open({ trigger: 'manual' });
    await act(async () => { control('Cancel the alert. Nothing has been sent yet').props.onPress({ nativeEvent: { pageX: 1 }, persist() {} }); });
    await flush();
    expect(api.cancelIncident).toHaveBeenCalledWith('inc-1', false);
  });
});

describe('setting the PINs up', () => {
  const settle = async () => { await flush(); await flush(); };
  const type = async (label: RegExp | string, v: string) => { await act(async () => { tree.root.findAll(n => typeof n.props.onChangeText === 'function' && (typeof label === 'string' ? n.props.accessibilityLabel === label : label.test(String(n.props.accessibilityLabel))))[0].props.onChangeText(v); }); };
  const fill = async (first: string, again: string, second: string, again2: string, pw = 'pw') => {
    await type('PIN to cancel an alert', first); await type('Enter that PIN again', again);
    await type(/^Second PIN, used/, second); await type('Enter the second PIN again', again2);
    await type(/^Your Lumo password, to confirm/, pw);
  };
  let saved: any; let cleared = 0;
  beforeEach(() => {
    saved = null; cleared = 0;
    jest.spyOn(cancelPin, 'loadVerifier').mockImplementation(async () => saved);
    jest.spyOn(cancelPin, 'saveVerifier').mockImplementation(async v => { saved = v; });
    jest.spyOn(cancelPin, 'clearVerifier').mockImplementation(async () => { saved = null; cleared += 1; });
  });
  const mount = async () => { await act(async () => { tree = renderer.create(<CancelPinScreen />); }); await settle(); };

  it('says what each PIN is for, in this screen only, and needs the password', async () => {
    await mount();
    expect(text()).toContain('PIN to cancel an alert');
    expect(text()).toContain('Second PIN, for when you are being forced');
    expect(text()).toContain('Your PINs stay on this phone');
    expect(control('Save the PINs').props.accessibilityState?.disabled ?? control('Save the PINs').props.disabled).toBeTruthy();
  });

  it('refuses entries that do not match, are the wrong length, or are the same', async () => {
    await mount();
    await fill('2468', '2469', '1357', '1357'); await act(async () => { control('Save the PINs').props.onPress(); }); await settle();
    expect(text()).toContain("don't match");
    await fill('24', '24', '1357', '1357'); await act(async () => { control('Save the PINs').props.onPress(); }); await settle();
    expect(text()).toContain('4 to 8 digits');
    await fill('2468', '2468', '2468', '2468'); await act(async () => { control('Save the PINs').props.onPress(); }); await settle();
    expect(text()).toContain('must be different');
    expect(api.setCancelPinFlag).not.toHaveBeenCalled();
    expect(saved).toBeNull();
  });

  it('a wrong password changes NOTHING: nothing is stored, and it says so', async () => {
    api.setCancelPinFlag.mockRejectedValue(new ApiError('That password is not right.', 'http', 403));
    await mount();
    await fill('2468', '2468', '1357', '1357', 'nope'); await act(async () => { control('Save the PINs').props.onPress(); }); await settle();
    expect(text()).toContain("That password isn't right");
    expect(saved).toBeNull();
  });

  it('when Lumo cannot be reached nothing is stored either: the phone and the server never disagree', async () => {
    api.setCancelPinFlag.mockRejectedValue(new ApiError('Network request failed', 'network'));
    await mount();
    await fill('2468', '2468', '1357', '1357'); await act(async () => { control('Save the PINs').props.onPress(); }); await settle();
    expect(saved).toBeNull();
    expect(text()).toContain('Nothing was changed');
  });

  it('saves the flag first, then the verifiers (never the PINs), and says the countdown is now 10 seconds', async () => {
    api.setCancelPinFlag.mockResolvedValue(undefined as never);
    await mount();
    await fill('2468', '2468', '1357', '1357'); await act(async () => { control('Save the PINs').props.onPress(); }); await settle();
    expect(api.setCancelPinFlag).toHaveBeenCalledWith(true, 'pw');
    expect(cancelPin.checkPin('2468', saved)).toBe('first');
    expect(cancelPin.checkPin('1357', saved)).toBe('second');
    expect(JSON.stringify(api.setCancelPinFlag.mock.calls)).not.toMatch(/2468|1357/); // the PINs never go to the server
    expect(text()).toContain('10 seconds');
  });

  it('if it cannot be stored on the phone, the flag is put back', async () => {
    api.setCancelPinFlag.mockResolvedValue(undefined as never);
    (cancelPin.saveVerifier as jest.Mock).mockRejectedValue(new Error('keystore'));
    await mount();
    await fill('2468', '2468', '1357', '1357'); await act(async () => { control('Save the PINs').props.onPress(); }); await settle();
    expect(api.setCancelPinFlag).toHaveBeenLastCalledWith(false, 'pw');
    expect(text()).toContain('Nothing was changed');
  });

  it('removing needs the password too, and a wrong one keeps the PINs', async () => {
    saved = cancelPin.makeVerifier('2468', '1357');
    await mount();
    expect(text()).toContain('A cancel PIN is set');
    await type(/^Your Lumo password, to remove/, 'nope');
    api.setCancelPinFlag.mockRejectedValueOnce(new ApiError('x', 'http', 403));
    await act(async () => { control('Remove the cancel PIN').props.onPress(); }); await settle();
    expect(saved).not.toBeNull(); expect(cleared).toBe(0);
    api.setCancelPinFlag.mockResolvedValueOnce(undefined as never);
    await act(async () => { control('Remove the cancel PIN').props.onPress(); }); await settle();
    expect(saved).toBeNull();
    expect(api.setCancelPinFlag).toHaveBeenLastCalledWith(false, 'nope');
  });
});

describe('a contact answering an alert raised under duress', () => {
  it('is told their answer is not shown on the person\'s phone, instead of "they\'ll see"', async () => {
    const ContactAlertScreen = require('../components/ContactAlert').default;
    const pushService = require('../services/pushService');
    jest.spyOn(pushService, 'reportReceived').mockResolvedValue({ recorded: true, incidentId: 'inc-1', duress: true });
    api.getSharedProfile.mockRejectedValue(new ApiError('Not Found', 'http', 404));
    mockParams = { attemptId: 'a1', title: 't', body: 'b', responded: false };
    await act(async () => { tree = renderer.create(<ContactAlertScreen />); });
    await act(async () => { control(/I'm responding/).props.onPress(); });
    await flush();
    expect(text()).toContain('not shown on their phone');
    expect(text()).not.toContain("They'll see");
  });
});
