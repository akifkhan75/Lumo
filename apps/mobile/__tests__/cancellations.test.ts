import * as SecureStore from 'expo-secure-store';
import { DAY_MS, countsLastDay, loadCancellations, recordCancellation, saveCancellations } from '../services/cancellations';

describe('cancellation history', () => {
  it('counts per trigger within the last day only', () => {
    const now = 10 * DAY_MS;
    const l = [{ kind: 'fall' as const, at: now - 1000 }, { kind: 'fall' as const, at: now - DAY_MS - 1 }, { kind: 'impact' as const, at: now - 5 }, { kind: 'fall' as const, at: now + 99 }];
    expect(countsLastDay(l, now)).toEqual({ fall: 1, impact: 1 });
  });
  it('recording drops entries older than a day', () => {
    const now = 10 * DAY_MS;
    expect(recordCancellation([{ kind: 'fall', at: now - DAY_MS - 1 }, { kind: 'fall', at: now - 10 }], 'impact', now)).toEqual([{ kind: 'fall', at: now - 10 }, { kind: 'impact', at: now }]);
  });
  it('round-trips through the store', async () => {
    await saveCancellations([{ kind: 'fall', at: 5 }]);
    expect(await loadCancellations()).toEqual([{ kind: 'fall', at: 5 }]);
  });
  it('a storage fault, junk, or a non-list means no history (full sensitivity), never a throw', async () => {
    jest.spyOn(SecureStore, 'getItemAsync').mockRejectedValueOnce(new Error('locked'));
    expect(await loadCancellations()).toEqual([]);
    jest.spyOn(SecureStore, 'getItemAsync').mockResolvedValueOnce('not json');
    expect(await loadCancellations()).toEqual([]);
    jest.spyOn(SecureStore, 'getItemAsync').mockResolvedValueOnce('{"a":1}');
    expect(await loadCancellations()).toEqual([]);
    jest.spyOn(SecureStore, 'getItemAsync').mockResolvedValueOnce(JSON.stringify([{ kind: 'fall', at: 'x' }, null, { kind: 'fall', at: 7 }]));
    expect(await loadCancellations()).toEqual([{ kind: 'fall', at: 7 }]);
    jest.spyOn(SecureStore, 'setItemAsync').mockRejectedValueOnce(new Error('full'));
    await expect(saveCancellations([])).resolves.toBeUndefined();
    jest.restoreAllMocks();
  });
});
