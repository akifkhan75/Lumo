import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { useBatteryLevel, useBatteryState } from 'expo-battery';
import { batteryReading } from '../services/batteryReading';
import { WATCHDOG_NOTE } from '../services/journeyCopy';
import { useJourneyLocation } from '../hooks/useJourneyLocation';
import * as apiService from '../services/apiService';

jest.mock('../services/apiService');
const api = apiService as jest.Mocked<typeof apiService>;

describe('the battery reading that goes up with a position', () => {
  it('is a whole percent when running on the battery', () => {
    expect(batteryReading(0.08, 1)).toBe(8);
    expect(batteryReading(0.075, 0)).toBe(8);
    expect(batteryReading(1, 1)).toBe(100);
    expect(batteryReading(0, 1)).toBe(0);
  });
  it('is NO reading while charging or full: a low number on a plugged-in phone proves nothing', () => {
    expect(batteryReading(0.04, 2)).toBeNull();
    expect(batteryReading(1, 3)).toBeNull();
  });
  it('is no reading when the platform does not know (-1) or reports nonsense', () => {
    expect(batteryReading(-1, 1)).toBeNull();
    expect(batteryReading(Number.NaN, 1)).toBeNull();
    expect(batteryReading(1.5, 1)).toBeNull();
  });
});

describe('what the person is told', () => {
  it('says what will happen and the limit that matters: Lumo only hears while the app is open', () => {
    expect(WATCHDOG_NOTE).toContain("ask if you're OK a little early");
    expect(WATCHDOG_NOTE).toContain('Lumo only hears from your phone while the app is open');
    expect(WATCHDOG_NOTE).not.toMatch(/died|dead|offline|help is coming|notified/i);
  });
});

describe('uploading positions with the battery', () => {
  let tree: renderer.ReactTestRenderer;
  const fix = (capturedAt: number) => ({ latitude: 1, longitude: 2, accuracyM: 10, capturedAt } as any);
  function Probe({ f }: { f: any }) { useJourneyLocation('s1', f, true); return null; }
  beforeEach(() => { jest.clearAllMocks(); api.postJourneyLocation.mockResolvedValue({ stored: 1, duplicates: 0, atDestination: false, arrived: false } as never); });
  afterEach(() => act(() => tree?.unmount()));

  it('each uploaded fix carries the battery at the time, and null while charging', async () => {
    (useBatteryLevel as jest.Mock).mockReturnValue(0.06); (useBatteryState as jest.Mock).mockReturnValue(1);
    await act(async () => { tree = renderer.create(<Probe f={fix(1000)} />); });
    (useBatteryState as jest.Mock).mockReturnValue(2); // plugged in
    await act(async () => { tree.update(<Probe f={fix(2000)} />); });
    for (let i = 3; i <= 6; i++) await act(async () => { tree.update(<Probe f={fix(i * 1000)} />); }); // reaches the batch size, which flushes
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    const sent = api.postJourneyLocation.mock.calls.flatMap(c => c[1] as any[]);
    expect(sent.find(s => s.capturedAt === 1000).batteryPct).toBe(6);
    expect(sent.find(s => s.capturedAt === 2000).batteryPct).toBeNull();
  });
});
