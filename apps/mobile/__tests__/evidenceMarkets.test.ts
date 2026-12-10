import { CAPTURE_CLEARED_MARKETS, marketCleared } from '../services/evidenceMarkets';
describe('evidence markets', () => {
  it('no market is cleared until counsel answers: the list is empty, PK and US included', () => {
    expect(CAPTURE_CLEARED_MARKETS).toEqual([]);
    for (const c of ['PK', 'US', 'pk', null, undefined, '']) expect(marketCleared(c)).toBe(false);
  });
});
