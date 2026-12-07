import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { usePreventScreenCapture } from 'expo-screen-capture';
import { ApiError } from '@lumo/api-client';
import ProfileSharingScreen from '../components/ProfileSharingScreen';
import ContactAlertScreen from '../components/ContactAlert';
import ProfileSettingsScreen from '../components/settings/ProfileSettings';
import SettingsScreen from '../components/settings/SettingsModal';
import * as apiService from '../services/apiService';

jest.mock('../services/apiService');
const api = apiService as jest.Mocked<typeof apiService>;
let mockParams: any = {};
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => ({ navigate: jest.fn(), goBack: jest.fn() }),
  useRoute: () => ({ params: mockParams }),
}));

const settings: any = {
  personalInfo: { fullName: 'Sam', bloodType: 'O+', allergies: '' },
  security: {},
  trustedContacts: [
    { id: 'c1', name: 'Maya', phone: '+1', consentStatus: 'agreed' },
    { id: 'c2', name: 'Dad', phone: '+2', consentStatus: 'waiting' },
  ],
};
let tree: renderer.ReactTestRenderer;
const text = () => JSON.stringify(tree.toJSON());
const control = (label: RegExp) => tree.root.findAll(n => typeof n.props.onPress === 'function' && label.test(String(n.props.accessibilityLabel)))[0];
const flush = async () => { await act(async () => { for (let i = 0; i < 8; i += 1) await Promise.resolve(); }); };
const show = async (el: React.ReactElement, params: any = {}) => { mockParams = params; await act(async () => { tree = renderer.create(el); }); await flush(); };
beforeEach(() => { jest.clearAllMocks(); Object.values(api).forEach(f => { if (typeof (f as jest.Mock)?.mockReset === 'function') (f as jest.Mock).mockReset(); }); });
afterEach(() => { act(() => tree?.unmount()); });

describe('sharing medical details (owner)', () => {
  it('is off for everyone until turned on, offers only contacts who agreed, and says what it is', async () => {
    api.getProfileSharing.mockResolvedValue({ sharing: [] }); api.getProfileAccessLog.mockResolvedValue({ reads: [] });
    await show(<ProfileSharingScreen />, { settings });
    expect(text()).toContain('Off for everyone until you turn it on');
    expect(text()).toContain('Maya');
    expect(text()).not.toContain('Dad'); // has not agreed
    expect(text()).toContain('Lumo has not checked what you entered');
    expect(text()).toContain('(not entered yet)'); // allergies are empty
    expect(text()).toContain('Nobody has.');
  });

  it('says it is unavailable, and shares nothing, when the server says the feature is off', async () => {
    api.getProfileSharing.mockRejectedValue(new ApiError('Not Found', 'http', 404)); api.getProfileAccessLog.mockRejectedValue(new ApiError('Not Found', 'http', 404));
    await show(<ProfileSharingScreen />, { settings });
    expect(text()).toContain("This isn't available where you are yet");
    expect(text()).not.toContain('Maya');
  });

  it('a toggle sends the whole new set, moves only after the server accepts, and says the contact was not told when it is turned off', async () => {
    api.getProfileSharing.mockResolvedValue({ sharing: [{ contactId: 'c1', fields: ['bloodType'] }] }); api.getProfileAccessLog.mockResolvedValue({ reads: [] });
    api.setProfileSharing.mockResolvedValue({ sharing: [{ contactId: 'c1', fields: ['bloodType', 'allergies'] }] });
    await show(<ProfileSharingScreen />, { settings });
    await act(async () => { control(/^Share allergies with Maya/).props.onPress(); });
    await flush();
    expect(api.setProfileSharing).toHaveBeenCalledWith('c1', ['bloodType', 'allergies']);
    expect(control(/^Share allergies with Maya/).props.accessibilityState.checked).toBe(true);
    api.setProfileSharing.mockResolvedValue({ sharing: [{ contactId: 'c1', fields: ['allergies'] }] });
    await act(async () => { control(/^Share blood type with Maya/).props.onPress(); });
    await flush();
    expect(api.setProfileSharing).toHaveBeenLastCalledWith('c1', ['allergies']);
    expect(text()).toContain('They were not told');
  });

  it('a failed save leaves the toggle where it was and says nothing changed', async () => {
    api.getProfileSharing.mockResolvedValue({ sharing: [] }); api.getProfileAccessLog.mockResolvedValue({ reads: [] });
    api.setProfileSharing.mockRejectedValue(new ApiError('x', 'network'));
    await show(<ProfileSharingScreen />, { settings });
    await act(async () => { control(/^Share blood type with Maya/).props.onPress(); });
    await flush();
    expect(control(/^Share blood type with Maya/).props.accessibilityState.checked).toBe(false);
    expect(text()).toContain('Nothing changed');
  });

  it('a contact with no account of their own is explained, not silently refused', async () => {
    api.getProfileSharing.mockResolvedValue({ sharing: [] }); api.getProfileAccessLog.mockResolvedValue({ reads: [] });
    api.setProfileSharing.mockRejectedValue(new ApiError('Not Found', 'http', 404));
    await show(<ProfileSharingScreen />, { settings });
    await act(async () => { control(/^Share blood type with Maya/).props.onPress(); });
    await flush();
    expect(text()).toContain('opened your invite link while signed in to Lumo');
  });

  it('"stop sharing with everyone" clears the toggles only after the server did, and says nobody was told', async () => {
    api.getProfileSharing.mockResolvedValue({ sharing: [{ contactId: 'c1', fields: ['bloodType'] }] }); api.getProfileAccessLog.mockResolvedValue({ reads: [] });
    api.revokeAllProfileSharing.mockResolvedValue(undefined);
    await show(<ProfileSharingScreen />, { settings });
    await act(async () => { control(/^Stop sharing with everyone/).props.onPress(); });
    await flush();
    expect(api.revokeAllProfileSharing).toHaveBeenCalled();
    expect(control(/^Share blood type with Maya/).props.accessibilityState.checked).toBe(false);
    expect(text()).toContain('nobody was told');
    api.getProfileSharing.mockResolvedValue({ sharing: [{ contactId: 'c1', fields: ['bloodType'] }] });
  });

  it('if stopping fails it says sharing is STILL ON', async () => {
    api.getProfileSharing.mockResolvedValue({ sharing: [{ contactId: 'c1', fields: ['bloodType'] }] }); api.getProfileAccessLog.mockResolvedValue({ reads: [] });
    api.revokeAllProfileSharing.mockRejectedValue(new ApiError('x', 'timeout'));
    await show(<ProfileSharingScreen />, { settings });
    await act(async () => { control(/^Stop sharing with everyone/).props.onPress(); });
    await flush();
    expect(text()).toContain('It is still on');
    expect(control(/^Share blood type with Maya/).props.accessibilityState.checked).toBe(true);
  });

  it('shows who has seen it, by field name, and never a value', async () => {
    api.getProfileSharing.mockResolvedValue({ sharing: [] });
    api.getProfileAccessLog.mockResolvedValue({ reads: [{ viewer: 'Maya', incidentId: 'i1', fields: ['bloodType', 'allergies'], at: '2026-01-01T10:00:00Z' }] });
    await show(<ProfileSharingScreen />, { settings });
    expect(text()).toContain('Maya saw blood type and allergies');
    expect(text()).not.toContain('O+');
  });
});

describe('the contact\'s alert screen', () => {
  const open = (p: any = {}) => show(<ContactAlertScreen />, { attemptId: 'a1', title: 't', body: 'b', responded: false, ...p });

  it('shows what was shared only after THIS person pressed it, on a screen marked secure, with the not-checked wording', async () => {
    api.postNotificationReceipt.mockResolvedValue({ recorded: true, incidentId: 'i1' } as never);
    api.getSharedProfile.mockResolvedValue({ from: 'Sam', fields: [{ field: 'bloodType', value: 'O+', enteredAt: null }], notVerified: true });
    await open();
    expect(api.getSharedProfile).not.toHaveBeenCalled(); // before pressing, nothing is even asked
    expect(text()).not.toContain('O+');
    expect(usePreventScreenCapture).not.toHaveBeenCalled();
    await act(async () => { control(/I'm responding/).props.onPress(); });
    await flush();
    expect(api.getSharedProfile).toHaveBeenCalledWith('i1');
    expect(text()).toContain('What Sam chose to share with you');
    expect(text()).toContain('Blood type: O+');
    expect(text()).toContain('Lumo has not checked it');
    expect(text()).toContain('Date entered not known'); // never looks fresh
    expect(usePreventScreenCapture).toHaveBeenCalled();
  });

  it('when nothing is shared (or the feature is off, or the window is over) the screen is exactly as before: no message, no gap', async () => {
    api.postNotificationReceipt.mockResolvedValue({ recorded: true, incidentId: 'i1' } as never);
    api.getSharedProfile.mockRejectedValue(new ApiError('Not Found', 'http', 404));
    await open();
    await act(async () => { control(/I'm responding/).props.onPress(); });
    await flush();
    expect(text()).toContain('Your answer was sent');
    expect(text()).not.toMatch(/chose to share|medical/i);
    expect(usePreventScreenCapture).not.toHaveBeenCalled();
  });

  it('answered from the notification button: asks again (harmless) to learn the incident, then shows it', async () => {
    api.postNotificationReceipt.mockResolvedValue({ recorded: false, incidentId: 'i9' } as never);
    api.getSharedProfile.mockResolvedValue({ from: 'Sam', fields: [{ field: 'allergies', value: 'nuts', enteredAt: '2020-01-01T00:00:00Z' }], notVerified: true });
    await open({ responded: true });
    expect(api.postNotificationReceipt).toHaveBeenCalledWith('a1', 'acknowledged');
    expect(api.getSharedProfile).toHaveBeenCalledWith('i9');
    expect(text()).toContain('Allergies: nuts');
    expect(text()).toContain('may be out of date'); // entered in 2020
  });
});

describe('the settings entry', () => {
  const params = { onLogout: jest.fn(), currentSettings: { ...settings, security: { locationSharingEnabled: true } }, onSave: jest.fn() };
  it('exists only where the server says the feature does', async () => {
    api.getProfileSharing.mockResolvedValue({ sharing: [] });
    await show(<SettingsScreen />, params);
    expect(text()).toContain('Share medical details');
  });
  it('is absent, not a promise, when the server says no (a 404) or does not answer', async () => {
    api.getProfileSharing.mockRejectedValue(new ApiError('Not Found', 'http', 404));
    await show(<SettingsScreen />, params);
    expect(text()).not.toContain('Share medical details');
    api.getProfileSharing.mockRejectedValue(new ApiError('x', 'network'));
    await act(async () => { tree.unmount(); });
    await show(<SettingsScreen />, params);
    expect(text()).not.toContain('Share medical details');
  });
});

describe('the owner\'s re-check prompt', () => {
  const info = { fullName: 'Sam', bloodType: 'O+', allergies: 'nuts' };
  const cs = (medicalEnteredAt: any) => ({ currentSettings: { ...settings, personalInfo: info, medicalEnteredAt }, onSave: jest.fn() });
  const recent = new Date().toISOString();
  const old = new Date(Date.now() - 400 * 86_400_000).toISOString();

  it('asks about an old or unknown-date value, and says what happens', async () => {
    await show(<ProfileSettingsScreen />, cs({ bloodType: old, allergies: null }));
    expect(text()).toContain('Blood type: you last checked this');
    expect(text()).toContain("Allergies: we don't know when you last checked this");
    expect(text()).toContain("It's still right");
  });

  it('is silent when both are recent', async () => {
    await show(<ProfileSettingsScreen />, cs({ bloodType: recent, allergies: recent }));
    expect(text()).not.toContain("It's still right");
  });

  it('goes away only after the server has moved the dates, and stays when it could not', async () => {
    api.confirmMedical.mockRejectedValueOnce(new ApiError('x', 'network'));
    await show(<ProfileSettingsScreen />, cs({ bloodType: old, allergies: old }));
    await act(async () => { control(/^It is still right/).props.onPress(); });
    await flush();
    expect(text()).toContain("Couldn't save that");
    expect(text()).toContain('you last checked this');
    api.confirmMedical.mockResolvedValueOnce({ ...settings, medicalEnteredAt: { bloodType: recent, allergies: recent } });
    await act(async () => { control(/^It is still right/).props.onPress(); });
    await flush();
    expect(text()).toContain('Marked as checked today');
    expect(text()).not.toContain('you last checked this');
  });
});
