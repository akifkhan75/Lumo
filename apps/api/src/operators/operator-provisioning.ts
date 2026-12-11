import * as argon2 from 'argon2';
import { newTotpSecret, otpauthUri } from './totp';
import type { OperatorRole } from './operator-roles';

/** Build the row for a new operator plus the one-time secrets to show the person. Shared by the CLI and the owner-only create route so they cannot drift. */
export async function buildNewOperator(email: string, role: OperatorRole, password: string): Promise<{ data: { email: string; passwordHash: string; totpSecret: string; role: OperatorRole }; otpauth: string }> {
  const totpSecret = newTotpSecret();
  const normalised = email.trim().toLowerCase();
  return {
    data: { email: normalised, passwordHash: await argon2.hash(password), totpSecret, role },
    otpauth: otpauthUri(totpSecret, normalised),
  };
}
