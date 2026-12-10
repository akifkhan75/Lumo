import { describe, expect, it } from 'vitest';
import { flagPattern } from './review';

const H = 3_600_000, D = 24 * H, T = new Date('2026-12-10T12:00:00Z').getTime();
const f = (accountAgoH: number, flagAgoMin: number) => ({ accountCreatedAt: new Date(T - accountAgoH * H), flaggedAt: new Date(T - flagAgoMin * 60_000) });

describe('flagPattern', () => {
  it('says nothing about no flaggers', () => expect(flagPattern([])).toMatchObject({ flaggers: 0, looksCoordinated: false }));
  it('three accounts made the same day AND flagging within the hour looks coordinated', () => {
    const r = flagPattern([f(100, 5), f(101, 20), f(99, 40)]);
    expect(r).toMatchObject({ flaggers: 3, accountsCreatedWithin24h: 3, flaggedWithin1h: 3, looksCoordinated: true });
  });
  it('three accounts made the same day but flagging days apart is only a hint on one axis, still flagged for a human', () => {
    const r = flagPattern([f(100, 5), f(101, 3 * 24 * 60), f(99, 6 * 24 * 60)]);
    expect(r.accountsCreatedWithin24h).toBe(3);
    expect(r.flaggedWithin1h).toBe(1);
    expect(r.looksCoordinated).toBe(true);
  });
  it('spread-out accounts and times do not look coordinated', () => {
    const r = flagPattern([f(10 * 24, 5), f(60 * 24, 3 * 24 * 60), f(200 * 24, 9 * 24 * 60)]);
    expect(r).toMatchObject({ accountsCreatedWithin24h: 1, flaggedWithin1h: 1, looksCoordinated: false });
  });
  it('fewer than three flaggers is never called coordinated', () => expect(flagPattern([f(1, 1), f(1, 2)]).looksCoordinated).toBe(false));
  it('the window is 24 hours, inclusive of its edge', () => expect(flagPattern([f(0, 1), f(24, 2), f(48.01, 3)]).accountsCreatedWithin24h).toBe(2));
  void D;
});
