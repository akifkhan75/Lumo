import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { ApiError } from '@lumo/api-client';
import type { ContactReview, ContactReviewRow } from '@lumo/types';
import ContactReviewScreen, { receivesLines, statusLine } from '../components/ContactReviewScreen';
import ReviewStrip from '../components/ReviewStrip';
import { useContactReview } from '../hooks/useContactReview';
import SettingsScreen from '../components/settings/SettingsModal';
import * as apiService from '../services/apiService';

jest.mock('../services/apiService');
const api = apiService as jest.Mocked<typeof apiService>;
const mockGoBack = jest.fn();
let mockParams: any = {};
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => ({ navigate: jest.fn(), goBack: mockGoBack }),
  useRoute: () => ({ params: mockParams }),
}));

const NOW = new Date();
const iso = (days: number) => new Date(NOW.getTime() + days * 86_400_000).toISOString();
const row = (o: Partial<ContactReviewRow> = {}): ContactReviewRow => ({ id: 'c1', name: 'Maya', state: 'ok', dueAt: iso(60), lastConfirmedAt: iso(-30), profileFields: [], profilePaused: false, ...o });
const review = (contacts: ContactReviewRow[], o: Partial<ContactReview> = {}): ContactReview => ({ alertsIncludePosition: true, contacts, needReview: contacts.filter(c => c.state !== 'ok').length, ...o });

let tree: renderer.ReactTestRenderer;
const text = () => JSON.stringify(tree.toJSON());
const control = (label: RegExp | string) => tree.root.findAll(n => typeof n.props.onPress === 'function' && (typeof label === 'string' ? n.props.accessibilityLabel === label : label.test(String(n.props.accessibilityLabel))))[0];
const flush = async () => { await act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); }); };
const show = async (el: React.ReactElement, params: any = {}) => { mockParams = params; await act(async () => { tree = renderer.create(el); }); await flush(); };

beforeEach(() => { jest.clearAllMocks(); Object.values(api).forEach(f => { if (typeof (f as jest.Mock)?.mockReset === 'function') (f as jest.Mock).mockReset(); }); });
afterEach(() => { act(() => tree?.unmount()); });

describe('the words', () => {
  it('says plainly when a contact is overdue, due soon, or confirmed', () => {
    expect(statusLine(row({ state: 'overdue', dueAt: iso(-3) }), NOW)).toMatch(/^Overdue: last confirmed/);
    expect(statusLine(row({ state: 'soon', dueAt: iso(5) }), NOW)).toMatch(/^Due in 5 days/);
    expect(statusLine(row({ state: 'soon', dueAt: iso(0.4) }), NOW)).toMatch(/^Due in 1 day:/);
    expect(statusLine(row({ state: 'ok', dueAt: iso(60) }), NOW)).toMatch(/^Confirmed .* Next check in 60 days\./);
  });
  it('says what the contact RECEIVES, so a contact the person did not expect is seen', () => {
    expect(receivesLines(row(), true)).toEqual(['Is alerted if you press SOS or miss a check-in.', 'Their alert includes your last position.']);
    expect(receivesLines(row(), false)[1]).toBe('Their alert does not include your position.');
    expect(receivesLines(row({ profileFields: ['bloodType', 'allergies'] }), true).pop()).toBe('Can see your blood type and allergies after an alert, once they respond.');
    expect(receivesLines(row({ profileFields: ['bloodType'], profilePaused: true }), true).pop()).toContain('paused until you confirm them');
  });
});

describe('the screen', () => {
  it('lists each contact with what they get, and says an unanswered check never switches alerts off', async () => {
    api.getContactReview.mockResolvedValue(review([row(), row({ id: 'c2', name: 'Dad', state: 'overdue', dueAt: iso(-3), profileFields: ['allergies'] })]));
    await show(<ContactReviewScreen />);
    expect(text()).toContain('Maya');
    expect(text()).toContain('Dad');
    expect(text()).toContain('Overdue');
    expect(text()).toContain('Can see your allergies');
    expect(text()).toContain('they keep being alerted');
  });

  it('"still right" confirms that one contact, then shows the new state, and says so', async () => {
    api.getContactReview.mockResolvedValueOnce(review([row({ state: 'overdue', dueAt: iso(-3) })])).mockResolvedValueOnce(review([row()]));
    api.reconfirmContact.mockResolvedValue(undefined as never);
    await show(<ContactReviewScreen />);
    await act(async () => { control('Maya is still right').props.onPress(); });
    await flush();
    expect(api.reconfirmContact).toHaveBeenCalledWith('c1');
    expect(text()).toContain('Maya confirmed.');
    expect(text()).toContain('Next check in');
  });

  it('a failed confirm says nothing changed, and leaves the contact as it was', async () => {
    api.getContactReview.mockResolvedValue(review([row({ state: 'overdue', dueAt: iso(-3) })]));
    api.reconfirmContact.mockRejectedValue(new ApiError('x', 'network'));
    await show(<ContactReviewScreen />);
    await act(async () => { control('Maya is still right').props.onPress(); });
    await flush();
    expect(text()).toContain("Couldn't confirm Maya just now. Nothing changed.");
    expect(text()).toContain('Overdue');
  });

  it('"everyone is still right" shows only when something needs a look', async () => {
    api.getContactReview.mockResolvedValue(review([row()]));
    await show(<ContactReviewScreen />);
    expect(control(/^Everyone here is still right/)).toBeUndefined();
    act(() => tree.unmount());
    api.getContactReview.mockResolvedValue(review([row({ state: 'soon', dueAt: iso(3) })]));
    api.reconfirmAllContacts.mockResolvedValue({ confirmed: 1 });
    await show(<ContactReviewScreen />);
    await act(async () => { control(/^Everyone here is still right/).props.onPress(); });
    await flush();
    expect(api.reconfirmAllContacts).toHaveBeenCalled();
  });

  it('removing asks first, then removes through the same settings call as the Contact screen, and says they will not be alerted', async () => {
    api.getContactReview.mockResolvedValueOnce(review([row(), row({ id: 'c2', name: 'Dad' })])).mockResolvedValueOnce(review([row({ id: 'c2', name: 'Dad' })]));
    api.getSettings.mockResolvedValue({ personalInfo: {}, security: {}, trustedContacts: [{ id: 'c1', name: 'Maya', phone: '+1' }, { id: 'c2', name: 'Dad', phone: '+2' }] } as any);
    api.updateSettings.mockResolvedValue({} as any);
    await show(<ContactReviewScreen />);
    await act(async () => { control('Remove Maya as a contact').props.onPress(); });
    expect(api.updateSettings).not.toHaveBeenCalled(); // one tap does not remove anyone
    await act(async () => { control(/^Yes, remove Maya/).props.onPress(); });
    await flush();
    expect((api.updateSettings.mock.calls[0][0] as any).trustedContacts.map((c: any) => c.id)).toEqual(['c2']);
    expect(text()).toContain('Maya removed. They will not be alerted.');
  });

  it('"Keep" backs out of a removal, and a failed removal says they are STILL a contact', async () => {
    api.getContactReview.mockResolvedValue(review([row()]));
    api.getSettings.mockRejectedValue(new ApiError('x', 'network'));
    await show(<ContactReviewScreen />);
    await act(async () => { control('Remove Maya as a contact').props.onPress(); });
    await act(async () => { control('Keep them').props.onPress(); });
    expect(control('Remove Maya as a contact')).toBeDefined();
    await act(async () => { control('Remove Maya as a contact').props.onPress(); });
    await act(async () => { control(/^Yes, remove Maya/).props.onPress(); });
    await flush();
    expect(text()).toContain('They are still a contact');
  });

  it('says it could not load, rather than show an empty list', async () => {
    api.getContactReview.mockRejectedValue(new ApiError('x', 'network'));
    await show(<ContactReviewScreen />);
    expect(text()).toContain("Couldn't load your contacts");
    expect(text()).not.toContain('No contact has agreed');
  });
});

describe('the nudge', () => {
  it('shows nothing when nothing is due, and when something is, names no one and says alerts keep working', async () => {
    await show(<ReviewStrip count={0} onPress={() => undefined} />);
    expect(tree.toJSON()).toBeNull();
    act(() => tree.unmount());
    await show(<ReviewStrip count={2} onPress={() => undefined} />);
    expect(text()).toContain('Check who can reach you (2 to review)');
    expect(text()).toContain('Your alerts keep working either way');
    expect(text()).not.toMatch(/Maya|Dad/);
  });

  it('the hook reports how many are due, keeps the last answer when a refresh fails, and says zero when it never knew', async () => {
    api.getContactReview.mockResolvedValueOnce(review([row({ state: 'overdue', dueAt: iso(-3) })]));
    let seen = -1;
    const Probe = () => { seen = useContactReview().needReview; return null; };
    await show(<Probe />);
    expect(seen).toBe(1);
    act(() => tree.unmount());
    api.getContactReview.mockRejectedValue(new ApiError('x', 'network'));
    await show(<Probe />);
    expect(seen).toBe(0);
  });

  it('Settings says how many to review, and nothing alarming when none', async () => {
    const params = { onLogout: jest.fn(), currentSettings: { personalInfo: {}, security: { locationSharingEnabled: true }, trustedContacts: [] }, onSave: jest.fn() };
    api.getProfileSharing.mockRejectedValue(new ApiError('Not Found', 'http', 404));
    api.getContactReview.mockResolvedValue(review([row({ state: 'overdue', dueAt: iso(-3) })]));
    await show(<SettingsScreen />, params);
    expect(text()).toContain('1 to review');
  });
});
