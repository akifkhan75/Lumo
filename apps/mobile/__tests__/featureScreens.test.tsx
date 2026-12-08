import React from 'react';
import { Linking } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import EmergencyScreen from '../components/EmergencyModal';
import FakeCallScreen from '../components/FakeCallScreen';
import CommunitySafetyScreen from '../components/CommunitySafetyModal';
import ReportHazardScreen from '../components/ReportHazardModal';
import SafetyAssistantScreen from '../components/SafetyAssistantModal';
import * as apiService from '../services/apiService';

const mockNavigate = jest.fn();
const mockGoBack = jest.fn();
let mockRouteParams: any = {};

jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({
      navigate: mockNavigate,
      goBack: mockGoBack,
    }),
    useRoute: () => ({
      params: mockRouteParams,
    }),
  };
});

jest.mock('../services/apiService');

describe('Feature and Modal Screens', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
  });

  afterEach(() => {
    act(() => {
      jest.runOnlyPendingTimers();
    });
    jest.useRealTimers();
  });

  const getPressableButtons = (root: any) => {
    const seen = new Set();
    const result: any[] = [];
    root.findAll((node: any) => {
      if (typeof node.props.onPress === 'function' && !seen.has(node.props.onPress)) {
        seen.add(node.props.onPress);
        result.push(node);
      }
    });
    return result;
  };

  const getInputs = (root: any) => {
    const seen = new Set();
    const result: any[] = [];
    root.findAll((node: any) => {
      if (typeof node.props.onChangeText === 'function' && !seen.has(node.props.onChangeText)) {
        seen.add(node.props.onChangeText);
        result.push(node);
      }
    });
    return result;
  };

  describe('EmergencyScreen', () => {
    it('renders emergency calling screen and triggers defense guide', async () => {
      (apiService.getSelfDefenseTips as jest.Mock).mockResolvedValueOnce([
        'Yell loudly for assistance',
      ]);
      mockRouteParams = {
        settings: {
          personalInfo: { bloodType: 'B+' },
          emergencyContacts: [],
        },
      };

      let testRenderer: any;
      await act(async () => {
        testRenderer = renderer.create(<EmergencyScreen />);
        await Promise.resolve();
      });

      const buttons = getPressableButtons(testRenderer.root);
      // Back button
      act(() => {
        buttons[0].props.onPress();
      });
      expect(mockGoBack).toHaveBeenCalled();

      act(() => {
        testRenderer.unmount();
      });
    });

    // The emergency screen is reachable signed out and before settings load, so
    // it must open with nothing at all in its route params.
    describe.each([
      ['no params at all', undefined],
      ['params without settings', {}],
      ['settings with no personal info', { settings: {} }],
    ])('opens with %s', (_name, params) => {
      it('renders instead of throwing', async () => {
        mockRouteParams = params;
        let testRenderer: any;
        await act(async () => {
          testRenderer = renderer.create(<EmergencyScreen />);
          await Promise.resolve();
        });

        expect(JSON.stringify(testRenderer.toJSON())).toContain('Nothing has been sent');
        expect(JSON.stringify(testRenderer.toJSON())).not.toContain('blood type');
        act(() => { testRenderer.unmount(); });
      });
    });

    describe('the phone dialler', () => {
      const dialler = (root: any) =>
        root.findAll(
          (n: any) =>
            n.props.accessibilityLabel === 'Open the phone dialler to call 112' &&
            typeof n.props.onPress === 'function',
        )[0];

      it('opens the dialler, and shows no error when it works', async () => {
        const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(true as never);
        mockRouteParams = {};
        let testRenderer: any;
        await act(async () => { testRenderer = renderer.create(<EmergencyScreen />); });

        await act(async () => { dialler(testRenderer.root).props.onPress(); });

        expect(openURL).toHaveBeenCalledWith('tel:112');
        expect(JSON.stringify(testRenderer.toJSON())).not.toContain('Could not open the phone dialler');
        openURL.mockRestore();
        act(() => { testRenderer.unmount(); });
      });

      // Someone who taps this and sees nothing happen will assume help was
      // reached. A refused dialler has to say so, in words.
      it('tells the user when the dialler cannot be opened', async () => {
        const openURL = jest.spyOn(Linking, 'openURL').mockRejectedValue(new Error('no telephony'));
        mockRouteParams = {};
        let testRenderer: any;
        await act(async () => { testRenderer = renderer.create(<EmergencyScreen />); });

        await act(async () => { dialler(testRenderer.root).props.onPress(); });

        const out = JSON.stringify(testRenderer.toJSON());
        expect(out).toContain('Could not open the phone dialler');
        expect(out).toContain('dial your');
        openURL.mockRestore();
        act(() => { testRenderer.unmount(); });
      });

      it('clears the error on the next attempt', async () => {
        const openURL = jest
          .spyOn(Linking, 'openURL')
          .mockRejectedValueOnce(new Error('no telephony'))
          .mockResolvedValueOnce(true as never);
        mockRouteParams = {};
        let testRenderer: any;
        await act(async () => { testRenderer = renderer.create(<EmergencyScreen />); });

        await act(async () => { dialler(testRenderer.root).props.onPress(); });
        expect(JSON.stringify(testRenderer.toJSON())).toContain('Could not open the phone dialler');
        await act(async () => { dialler(testRenderer.root).props.onPress(); });
        expect(JSON.stringify(testRenderer.toJSON())).not.toContain('Could not open the phone dialler');

        openURL.mockRestore();
        act(() => { testRenderer.unmount(); });
      });
    });
  });

  describe('FakeCallScreen', () => {
    it('loads fake call script and accepts call', async () => {
      (apiService.getFakeCallScript as jest.Mock).mockResolvedValueOnce({
        callerName: 'Alex',
        script: ['Hello', 'Where are you?'],
      });

      let testRenderer: any;
      await act(async () => {
        testRenderer = renderer.create(<FakeCallScreen />);
        await Promise.resolve();
      });

      let buttons = getPressableButtons(testRenderer.root);
      // Answer button is index 1
      if (buttons[1]) {
        act(() => {
          buttons[1].props.onPress();
        });
      }

      // Decline button
      buttons = getPressableButtons(testRenderer.root);
      if (buttons[0]) {
        act(() => {
          buttons[0].props.onPress();
        });
      }
      expect(mockGoBack).toHaveBeenCalled();

      act(() => {
        testRenderer.unmount();
      });
    });

    it('handles script fetch error and uses fallback', async () => {
      (apiService.getFakeCallScript as jest.Mock).mockRejectedValueOnce(new Error('Network error'));

      let testRenderer: any;
      await act(async () => {
        testRenderer = renderer.create(<FakeCallScreen />);
        await Promise.resolve();
      });

      expect(testRenderer.toJSON()).toBeTruthy();

      act(() => {
        testRenderer.unmount();
      });
    });
  });

  describe('CommunitySafetyScreen', () => {
    it('renders community features and safety tips', () => {
      let testRenderer: any;
      act(() => {
        testRenderer = renderer.create(<CommunitySafetyScreen />);
      });

      const buttons = getPressableButtons(testRenderer.root);
      // Back button
      act(() => {
        buttons[0].props.onPress();
      });
      expect(mockGoBack).toHaveBeenCalled();

      act(() => {
        testRenderer.unmount();
      });
    });
  });

  describe('CommunitySafetyScreen hazard reports', () => {
    const openHazardReports = async () => {
      let testRenderer: any;
      await act(async () => {
        testRenderer = renderer.create(<CommunitySafetyScreen />);
      });
      // "View reports" on the hazard-reports feature card. The label renders
      // as ['View reports', ' \u2192'], so match either shape and walk up to
      // the nearest pressable ancestor.
      const [label] = testRenderer.root.findAll((node: any) => {
        const children = node.props.children;
        return Array.isArray(children)
          ? children.includes('View reports')
          : children === 'View reports';
      });
      let pressable = label;
      while (pressable && typeof pressable.props.onPress !== 'function') {
        pressable = pressable.parent;
      }
      await act(async () => {
        pressable.props.onPress();
        await Promise.resolve();
      });
      return testRenderer;
    };

    // The view READS the position and never asks on its own: a granted permission and a fix make it load; anything else must show NOTHING from the server.
    const withPosition = (granted = true) => {
      const Location = require('expo-location');
      Location.getForegroundPermissionsAsync.mockResolvedValue(granted ? { status: 'granted', granted: true, canAskAgain: true } : { status: 'undetermined', granted: false, canAskAgain: true });
      Location.watchPositionAsync.mockImplementation(async (_o: unknown, cb: (l: unknown) => void) => {
        cb({ coords: { latitude: 33.6844, longitude: 73.0479, accuracy: 12 }, timestamp: Date.now() });
        return { remove: jest.fn() };
      });
    };
    const empty = { radiusM: 2000, truncated: false, nextCursor: null, reports: [] };
    const nearbyReport = (over: Record<string, unknown> = {}) => ({
      id: 'report-1', type: 'POOR_LIGHTING', source: 'COMMUNITY', description: 'Streetlight out on the footbridge',
      coordinates: { latitude: 51.5074, longitude: -0.1278, accuracyMetres: 12 },
      reportedAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString(), expiresAt: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString(),
      confirmationCount: 1, influencesRouting: false, distanceM: 450, ageMinutes: 2880, confidence: 'unconfirmed', ...over,
    });
    const page = (...reports: unknown[]) => ({ ...empty, reports });
    const unmount = (r: any) => act(() => { r.unmount(); });

    it('asks the server about the person\'s own position, not the whole world', async () => {
      withPosition();
      (apiService.getNearbyHazardReports as jest.Mock).mockResolvedValue(empty);
      const r = await openHazardReports();
      expect(apiService.getNearbyHazardReports).toHaveBeenCalledWith({ latitude: 33.6844, longitude: 73.0479 });
      expect(apiService.getHazardReports).not.toHaveBeenCalled();
      unmount(r);
    });

    it('says there are no reports rather than inventing examples, and that nobody having reported is not the same as nothing being wrong', async () => {
      withPosition();
      (apiService.getNearbyHazardReports as jest.Mock).mockResolvedValue(empty);
      const r = await openHazardReports();
      const text = JSON.stringify(r.toJSON());
      expect(text).toContain('No reports.');
      expect(text).toContain('it means nobody has reported it here');
      expect(text).not.toContain('Elm Street Park');
      expect(text).not.toContain('Downtown Station');
      unmount(r);
    });

    it('renders a report with its distance, age and a confidence label, and no severity', async () => {
      withPosition();
      (apiService.getNearbyHazardReports as jest.Mock).mockResolvedValue(page(nearbyReport()));
      const r = await openHazardReports();
      const text = JSON.stringify(r.toJSON());
      expect(text).toContain('Lighting out');
      expect(text).toContain('450 m away');
      expect(text).toContain('reported 2 days ago');
      expect(text).toContain('1 confirmation, not enough to act on');
      expect(text).toContain('Unconfirmed');
      expect(text.toLowerCase()).not.toMatch(/severity|risk|dangerous|unsafe/);
      unmount(r);
    });

    const press = (r: any, label: RegExp) => act(async () => {
      r.root.findAll((n: any) => typeof n.props.accessibilityLabel === 'string' && label.test(n.props.accessibilityLabel) && typeof n.props.onPress === 'function')[0].props.onPress();
      await Promise.resolve();
    });

    it('a report can be flagged with a reason from a fixed list, and says only that it was sent', async () => {
      withPosition();
      (apiService.getNearbyHazardReports as jest.Mock).mockResolvedValue(page(nearbyReport()));
      (apiService.flagHazardReport as jest.Mock).mockResolvedValue({ flagged: true });
      const r = await openHazardReports();
      expect(JSON.stringify(r.toJSON())).not.toContain('Streetlight out'); // no free text is shown
      await press(r, /Flag this report as a problem/);
      const text = JSON.stringify(r.toJSON());
      for (const label of ['It is wrong or out of date', 'It is not a condition of a place', 'It points at a person', 'It is abusive or false', 'Something else']) expect(text).toContain(label);
      await press(r, /Flag: It points at a person/);
      expect(apiService.flagHazardReport).toHaveBeenCalledWith('report-1', 'names_a_person');
      expect(JSON.stringify(r.toJSON())).toContain('Your flag was sent');
      unmount(r);
    });

    it('a refused flag shows the server\'s reason, never a success', async () => {
      withPosition();
      (apiService.getNearbyHazardReports as jest.Mock).mockResolvedValue(page(nearbyReport()));
      (apiService.flagHazardReport as jest.Mock).mockRejectedValue(new Error('Your account is too new to take part yet. Try again in 2 days.'));
      const r = await openHazardReports();
      await press(r, /Flag this report as a problem/);
      await press(r, /Flag: Something else/);
      const text = JSON.stringify(r.toJSON());
      expect(text).toContain('too new to take part yet');
      expect(text).not.toContain('Your flag was sent');
      unmount(r);
    });

    it('a report nobody else has confirmed is one person\'s observation, said as such', async () => {
      withPosition();
      (apiService.getNearbyHazardReports as jest.Mock).mockResolvedValue(page(nearbyReport({ confirmationCount: 0 })));
      const r = await openHazardReports();
      expect(JSON.stringify(r.toJSON())).toContain("One person's observation, not confirmed");
      unmount(r);
    });

    it('labels a confirmed report and a verified one differently, and shows distance in km when far', async () => {
      withPosition();
      (apiService.getNearbyHazardReports as jest.Mock).mockResolvedValue(page(
        nearbyReport({ id: 'a', confirmationCount: 5, influencesRouting: true, confidence: 'confirmed', distanceM: 1500 }),
        nearbyReport({ id: 'b', source: 'OFFICIAL_FEED', confirmationCount: 0, influencesRouting: true, confidence: 'verified', distanceM: 90 }),
      ));
      const r = await openHazardReports();
      const text = JSON.stringify(r.toJSON());
      expect(text).toContain('Confirmed by 5 people');
      expect(text).toContain('1.5 km away');
      expect(text).toContain('From a verified source');
      expect(text).toContain('90 m away');
      expect(text).not.toContain('Unconfirmed');
      unmount(r);
    });

    it('says when there are more reports than it can show, instead of implying it showed everything', async () => {
      withPosition();
      (apiService.getNearbyHazardReports as jest.Mock).mockResolvedValue({ ...page(nearbyReport()), truncated: true, nextCursor: 'x' });
      const r = await openHazardReports();
      const text = JSON.stringify(r.toJSON());
      expect(text).toContain('more reports in this area than Lumo can show at once');
      expect(text).toContain('Only the newest reports are shown');
      unmount(r);
    });

    it('with no permission it asks only on a tap, and shows NOTHING from the server', async () => {
      withPosition(false);
      const r = await openHazardReports();
      const text = JSON.stringify(r.toJSON());
      expect(text).toContain('needs your position');
      expect(apiService.getNearbyHazardReports).not.toHaveBeenCalled();
      expect(apiService.getHazardReports).not.toHaveBeenCalled();
      const Location = require('expo-location');
      expect(Location.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
      const ask = r.root.findAll((n: any) => n.props.accessibilityLabel && /Allow Lumo to read your position/.test(n.props.accessibilityLabel) && typeof n.props.onPress === 'function')[0];
      await act(async () => { ask.props.onPress(); await Promise.resolve(); });
      expect(Location.requestForegroundPermissionsAsync).toHaveBeenCalledTimes(1);
      unmount(r);
    });

    it('surfaces a load failure instead of an empty list', async () => {
      withPosition();
      (apiService.getNearbyHazardReports as jest.Mock).mockRejectedValue(new Error('offline'));
      const r = await openHazardReports();
      const text = JSON.stringify(r.toJSON());
      expect(text).toContain('Could not load reports.');
      expect(text).not.toContain('No reports.');
      unmount(r);
    });

    it('a malformed response is "no reports", never a crash', async () => {
      withPosition();
      (apiService.getNearbyHazardReports as jest.Mock).mockResolvedValue({ nonsense: true });
      const r = await openHazardReports();
      expect(JSON.stringify(r.toJSON())).toContain('No reports.');
      unmount(r);
    });
  });

  describe('ReportHazardScreen (report a condition)', () => {
    const withPosition = (o: { granted?: boolean; accuracy?: number; ageMs?: number } = {}) => {
      const Location = require('expo-location');
      const granted = o.granted ?? true;
      Location.getForegroundPermissionsAsync.mockResolvedValue(granted ? { status: 'granted', granted: true, canAskAgain: true } : { status: 'undetermined', granted: false, canAskAgain: true });
      Location.watchPositionAsync.mockImplementation(async (_o: unknown, cb: (l: unknown) => void) => {
        cb({ coords: { latitude: 33.6844, longitude: 73.0479, accuracy: o.accuracy ?? 15 }, timestamp: Date.now() - (o.ageMs ?? 0) });
        return { remove: jest.fn() };
      });
    };
    const open = async () => {
      mockRouteParams = {};
      let r: any;
      await act(async () => { r = renderer.create(<ReportHazardScreen />); });
      await act(async () => { await Promise.resolve(); await Promise.resolve(); });
      return r;
    };
    const control = (r: any, label: RegExp) => r.root.findAll((n: any) => typeof n.props.accessibilityLabel === 'string' && label.test(n.props.accessibilityLabel) && typeof n.props.onPress === 'function')[0];
    const press = (r: any, label: RegExp) => act(async () => { control(r, label).props.onPress(); await Promise.resolve(); await Promise.resolve(); });
    const text = (r: any) => JSON.stringify(r.toJSON());
    const unmount = (r: any) => act(() => { r.unmount(); });
    const sent = (over: Record<string, unknown> = {}) => ({ id: 'rep-1', type: 'POOR_LIGHTING', source: 'COMMUNITY', coordinates: { latitude: 1, longitude: 2, accuracyMetres: 15 }, reportedAt: new Date().toISOString(), expiresAt: new Date().toISOString(), confirmationCount: 0, influencesRouting: false, ...over });

    it('has NO text entry and offers only conditions of a place: nothing to accuse anyone with', async () => {
      withPosition();
      const r = await open();
      expect(getInputs(r.root)).toHaveLength(0);
      const t = text(r);
      for (const label of ['Lighting out', 'Path blocked', 'Broken pavement or steps', 'Unsafe crossing', 'Other condition']) expect(t).toContain(label);
      for (const people of ['Theft', 'Harassment', 'Aggressive']) expect(t).not.toContain(people);
      expect(t).toContain('Describe the place, not a person');
      unmount(r);
    });

    it('Send is not available until a condition is chosen AND the position is good, and says why', async () => {
      withPosition();
      const r = await open();
      expect(control(r, /Send this report/).props.disabled).toBe(true);
      expect(control(r, /Send this report/).props.accessibilityLabel).toContain('Not ready');
      await press(r, /^Lighting out$/);
      expect(control(r, /Send this report/).props.disabled).toBe(false);
      unmount(r);
    });

    it('a rough or old position cannot place a report, and the screen says what to do', async () => {
      withPosition({ accuracy: 400 });
      let r = await open();
      await press(r, /^Lighting out$/);
      expect(control(r, /Send this report/).props.disabled).toBe(true);
      expect(text(r)).toContain('too rough to pin a condition');
      unmount(r);
      withPosition({ ageMs: 10 * 60 * 1000 });
      r = await open();
      await press(r, /^Lighting out$/);
      expect(control(r, /Send this report/).props.disabled).toBe(true);
      expect(text(r)).toContain('out of date');
      unmount(r);
    });

    it('with no permission it asks only on a tap, and nothing can be sent', async () => {
      withPosition({ granted: false });
      const Location = require('expo-location');
      const r = await open();
      expect(text(r)).toContain('needs your position');
      expect(Location.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
      await press(r, /^Lighting out$/);
      expect(control(r, /Send this report/).props.disabled).toBe(true);
      await press(r, /Allow Lumo to read your position/);
      expect(Location.requestForegroundPermissionsAsync).toHaveBeenCalledTimes(1);
      unmount(r);
    });

    it('sends the type and the device\'s own position and accuracy, and says Reported only after the server made it, without claiming anyone was told', async () => {
      withPosition();
      (apiService.reportHazard as jest.Mock).mockResolvedValue(sent());
      const r = await open();
      await press(r, /^Lighting out$/);
      await press(r, /^Send this report$/);
      expect(apiService.reportHazard).toHaveBeenCalledWith({ type: 'POOR_LIGHTING', latitude: 33.6844, longitude: 73.0479, accuracyMetres: 15 });
      const t = text(r);
      expect(t).toContain('Reported');
      expect(t).toContain('about 30 days');
      expect(t).toContain('Lumo has not told the police or anyone else');
      expect(t).not.toMatch(/notified|alerted|help is/i);
      unmount(r);
    });

    it('a response with no report in it is NOT a success', async () => {
      withPosition();
      (apiService.reportHazard as jest.Mock).mockResolvedValue({});
      const r = await open();
      await press(r, /^Lighting out$/);
      await press(r, /^Send this report$/);
      expect(text(r)).toContain('Nothing was reported');
      expect(text(r)).not.toContain('"Reported"');
      unmount(r);
    });

    it('no connection says nothing was reported; a refusal shows the server\'s own words', async () => {
      withPosition();
      const { ApiError } = require('@lumo/api-client');
      (apiService.reportHazard as jest.Mock).mockRejectedValueOnce(new ApiError('x', 'network'));
      let r = await open();
      await press(r, /^Lighting out$/);
      await press(r, /^Send this report$/);
      expect(text(r)).toContain('Nothing was reported');
      expect(text(r)).not.toContain('"Reported"');
      unmount(r);
      (apiService.reportHazard as jest.Mock).mockRejectedValueOnce(new ApiError('Your account is too new to take part yet. Try again in 2 days.', 'http', 403));
      r = await open();
      await press(r, /^Lighting out$/);
      await press(r, /^Send this report$/);
      expect(text(r)).toContain('Lumo did not take this report');
      expect(text(r)).toContain('too new to take part yet');
      unmount(r);
    });

    it('a duplicate shows the existing report and offers to confirm it, from where the person stands', async () => {
      withPosition();
      const { ApiError } = require('@lumo/api-client');
      (apiService.reportHazard as jest.Mock).mockRejectedValue(new ApiError('This has already been reported here. You can confirm it instead.', 'http', 409, false, { existing: sent({ id: 'other' }), mine: false }));
      (apiService.confirmHazardReport as jest.Mock).mockResolvedValue(sent({ id: 'other', confirmationCount: 2 }));
      const r = await open();
      await press(r, /^Lighting out$/);
      await press(r, /^Send this report$/);
      expect(text(r)).toContain('Already reported here');
      await press(r, /Confirm the existing report/);
      expect(apiService.confirmHazardReport).toHaveBeenCalledWith('other', { latitude: 33.6844, longitude: 73.0479 });
      expect(text(r)).toContain('2 people have');
      unmount(r);
    });

    it('your own duplicate offers no confirm button (you cannot confirm your own), and a failed confirmation says so', async () => {
      withPosition();
      const { ApiError } = require('@lumo/api-client');
      (apiService.reportHazard as jest.Mock).mockRejectedValueOnce(new ApiError('You have already reported this here.', 'http', 409, false, { existing: sent(), mine: true }));
      let r = await open();
      await press(r, /^Lighting out$/);
      await press(r, /^Send this report$/);
      expect(text(r)).toContain('You already reported this');
      expect(control(r, /Confirm the existing report/)).toBeUndefined();
      unmount(r);
      (apiService.reportHazard as jest.Mock).mockRejectedValueOnce(new ApiError('This has already been reported here.', 'http', 409, false, { existing: sent({ id: 'o2' }), mine: false }));
      (apiService.confirmHazardReport as jest.Mock).mockRejectedValueOnce(new ApiError('You need to be near this place to confirm it.', 'http', 403));
      r = await open();
      await press(r, /^Lighting out$/);
      await press(r, /^Send this report$/);
      await press(r, /Confirm the existing report/);
      expect(text(r)).toContain('Not confirmed');
      expect(text(r)).toContain('near this place');
      expect(text(r)).not.toContain('Your confirmation was recorded');
      unmount(r);
    });

    it('is honest about the account: kept to limit abuse, never shown to others', async () => {
      withPosition();
      const r = await open();
      await press(r, /^Lighting out$/);
      expect(text(r)).toContain('keeps your account with the report so it can limit abuse');
      expect(text(r)).toContain('other people never see who reported it');
      unmount(r);
    });
  });

  describe('SafetyAssistantScreen', () => {
    it('sends safety chat message and renders assistant reply', async () => {
      (apiService.safetyChat as jest.Mock).mockResolvedValueOnce({
        response: 'Head towards the supermarket on the corner.',
      });

      let testRenderer: any;
      await act(async () => {
        testRenderer = renderer.create(<SafetyAssistantScreen />);
      });

      const inputs = getInputs(testRenderer.root);
      act(() => {
        inputs[0].props.onChangeText('Where should I walk?');
      });

      let buttons = getPressableButtons(testRenderer.root);
      // Send button is last
      const sendBtn = buttons[buttons.length - 1];
      await act(async () => {
        await sendBtn.props.onPress();
        await Promise.resolve();
      });

      expect(apiService.safetyChat).toHaveBeenCalledWith(
        'Where should I walk?',
        expect.any(Array)
      );

      act(() => {
        testRenderer.unmount();
      });
    });
  });
});
