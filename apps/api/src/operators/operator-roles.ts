/**
 * Operator roles, least privilege (docs/specs/OPERATOR_CONSOLE.md). A strict ladder: each role may do everything the role below it may, and more. Pure, so the boundary is tested without a database.
 */
export const OPERATOR_ROLES = ['viewer', 'reviewer', 'operator', 'owner'] as const;
export type OperatorRole = (typeof OPERATOR_ROLES)[number];

export const isOperatorRole = (r: unknown): r is OperatorRole => typeof r === 'string' && (OPERATOR_ROLES as readonly string[]).includes(r);

const RANK: Record<OperatorRole, number> = { viewer: 0, reviewer: 1, operator: 2, owner: 3 };

/** May an operator with `role` perform an action that needs at least `minimum`? */
export const roleAtLeast = (role: OperatorRole, minimum: OperatorRole): boolean => RANK[role] >= RANK[minimum];

export const ROLE_LABELS: Record<OperatorRole, string> = {
  viewer: 'Viewer (read-only dashboards)',
  reviewer: 'Reviewer (hazard restore and remove)',
  operator: 'Operator (flags, plan grants, imports)',
  owner: 'Owner (everything, plus managing operators)',
};
