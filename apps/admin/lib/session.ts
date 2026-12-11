import 'server-only';
import { cookies } from 'next/headers';

/** The operator token: httpOnly so no script can read it, strict same-site, secure in production, for the whole console. */
export const OP_COOKIE = 'lumo_op';
const opts = { httpOnly: true, sameSite: 'strict' as const, secure: process.env.NODE_ENV === 'production', path: '/' };

export async function setOperatorToken(token: string) {
  (await cookies()).set(OP_COOKIE, token, opts);
}
export async function clearOperatorToken() {
  (await cookies()).delete(OP_COOKIE);
}
export async function operatorToken(): Promise<string | undefined> {
  return (await cookies()).get(OP_COOKIE)?.value;
}
