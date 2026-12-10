import React from 'react';
import renderer, { act } from 'react-test-renderer';
import type { Incident } from '@lumo/types';
import EmergencyScreen from '../components/EmergencyModal';
import * as apiService from '../services/apiService';
import { FLAG_DEFAULTS } from '../services/featureFlags';

jest.mock('../services/apiService');
const api = apiService as jest.Mocked<typeof apiService>;
let mockFlags = { ...FLAG_DEFAULTS };
jest.mock('../hooks/useFeatureFlags', () => ({ useFeatureFlags: () => mockFlags }));
let mockCleared = false;
jest.mock('../services/evidenceMarkets', () => ({ marketCleared: () => mockCleared }));
let mockCamera = false;
jest.mock('expo-camera', () => {
  const R = require('react');
  const CameraView = R.forwardRef((_p: unknown, ref: unknown) => {
    R.useImperativeHandle(ref, () => ({ recordAsync: () => new Promise(() => {}), stopRecording: () => undefined }));
    return R.createElement('CameraView', { testID: 'camera-view' });
  });
  return { CameraView, useCameraPermissions: () => [{ granted: mockCamera }, jest.fn(), jest.fn()] };
});
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => ({ navigate: jest.fn(), goBack: jest.fn() }),
  useRoute: () => ({ params: { trigger: 'manual' } }),
}));

const live = (): Incident => ({ id: 'inc-1', state: 'NOTIFIED', triggerType: 'manual', countdownEndsAt: null, locationAvailable: false, outcome: 'NOTIFIED', reached: [], acknowledged: [], failed: [], pending: [], capped: [], attempts: [] }) as Incident;
let tree: renderer.ReactTestRenderer;
const text = () => JSON.stringify(tree.toJSON());
const cameras = () => tree.root.findAll((n) => n.props.testID === 'camera-view');
const flush = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve(); }); };
const open = async () => { await act(async () => { tree = renderer.create(<EmergencyScreen />); }); await flush(); await flush(); };

describe('the SOS screen with evidence capture', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockFlags = { ...FLAG_DEFAULTS }; mockCleared = false; mockCamera = false;
    api.getSelfDefenseTips.mockResolvedValue([]);
    api.saveActiveSos.mockResolvedValue(undefined as never);
    api.clearActiveSos.mockResolvedValue(undefined as never);
    api.loadActiveSos.mockResolvedValue(null as never);
    api.raiseSos.mockResolvedValue(live());
    api.createEvidence.mockReturnValue(new Promise(() => {}) as never); // a stalled upload: never answers
  });
  afterEach(() => { act(() => tree?.unmount()); });

  it('SOS is raised and shown live while evidence upload is STALLED, and the person sees they are being recorded', async () => {
    mockFlags = { ...FLAG_DEFAULTS, evidence_capture: true }; mockCleared = true; mockCamera = true;
    await open();
    expect(api.raiseSos).toHaveBeenCalledTimes(1);
    expect(api.createEvidence).toHaveBeenCalled(); // capture did start, and is hanging
    expect(cameras().length).toBeGreaterThan(0);
    expect(text()).toContain('Recording video. No sound is recorded.');
    expect(text()).not.toMatch(/unavailable|error/i);
  });
  it('it records when nobody could be reached too (ALL_CHANNELS_FAILED is not an ended incident)', async () => {
    mockFlags = { ...FLAG_DEFAULTS, evidence_capture: true }; mockCleared = true; mockCamera = true;
    api.raiseSos.mockResolvedValue({ ...live(), state: 'ALL_CHANNELS_FAILED' } as Incident);
    await open();
    expect(api.createEvidence).toHaveBeenCalled();
    expect(cameras().length).toBeGreaterThan(0);
  });
  it('it does not record for a cancelled incident', async () => {
    mockFlags = { ...FLAG_DEFAULTS, evidence_capture: true }; mockCleared = true; mockCamera = true;
    api.raiseSos.mockResolvedValue({ ...live(), state: 'CANCELLED' } as Incident);
    await open();
    expect(api.createEvidence).not.toHaveBeenCalled();
    expect(cameras()).toHaveLength(0);
  });
  it('with the flag off (the default) nothing records, nothing is said, and no evidence call is made', async () => {
    mockCleared = true; mockCamera = true;
    await open();
    expect(api.raiseSos).toHaveBeenCalledTimes(1);
    expect(api.createEvidence).not.toHaveBeenCalled();
    expect(cameras()).toHaveLength(0);
    expect(text()).not.toMatch(/Recording|record/);
  });
  it('with the market not cleared it is silent too, even with the flag on', async () => {
    mockFlags = { ...FLAG_DEFAULTS, evidence_capture: true }; mockCamera = true;
    await open();
    expect(api.createEvidence).not.toHaveBeenCalled();
    expect(cameras()).toHaveLength(0);
    expect(text()).not.toMatch(/Recording video|not available where/);
  });
});
