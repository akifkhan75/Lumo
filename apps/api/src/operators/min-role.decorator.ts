import { SetMetadata } from '@nestjs/common';
import type { OperatorRole } from './operator-roles';

/** The minimum operator role a route needs. Read by OperatorAuthGuard. Absent means `viewer` (any signed-in operator). */
export const MIN_ROLE = 'operator:minRole';
export const MinRole = (role: OperatorRole) => SetMetadata(MIN_ROLE, role);
