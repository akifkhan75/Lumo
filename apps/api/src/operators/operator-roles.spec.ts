import { describe, expect, it } from 'vitest';
import { isOperatorRole, OPERATOR_ROLES, roleAtLeast } from './operator-roles';

describe('operator roles', () => {
  it('is a strict ladder', () => {
    expect(roleAtLeast('owner', 'operator')).toBe(true);
    expect(roleAtLeast('reviewer', 'reviewer')).toBe(true);
    expect(roleAtLeast('viewer', 'reviewer')).toBe(false);
    expect(roleAtLeast('operator', 'owner')).toBe(false);
  });
  it('owner may do everything; viewer may do only viewer things', () => {
    for (const r of OPERATOR_ROLES) expect(roleAtLeast('owner', r)).toBe(true);
    for (const r of OPERATOR_ROLES) expect(roleAtLeast('viewer', r)).toBe(r === 'viewer');
  });
  it('rejects unknown roles', () => {
    expect(isOperatorRole('admin')).toBe(false);
    expect(isOperatorRole('owner')).toBe(true);
    expect(isOperatorRole(null)).toBe(false);
  });
});
