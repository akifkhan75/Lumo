import { describe, expect, it } from 'vitest';
import { HAZARD_TYPE_LABELS, labelForType } from './labels';

describe('hazard type labels', () => {
  it('covers each public type and falls back for an unknown one', () => {
    for (const t of ['POOR_LIGHTING', 'OBSTRUCTED_PATH', 'BROKEN_INFRASTRUCTURE', 'UNSAFE_CROSSING', 'OTHER']) {
      expect(labelForType(t)).toBe(HAZARD_TYPE_LABELS[t]);
      expect(labelForType(t).length).toBeGreaterThan(3);
    }
    expect(labelForType('THEFT_REPORTED')).toBe('Reported condition');
  });
});
