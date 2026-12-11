/**
 * Create a Lumo operator (PLAT-13, docs/specs/OPERATOR_CONSOLE.md).
 *
 *   pnpm --filter api operator:add <email> <viewer|reviewer|operator|owner> [--password "..."]
 *
 * Out-of-band on purpose: operators are never created over HTTP or by self-signup, so the first `owner` is made by whoever holds the database. Prints the password (if generated) and the otpauth:// URI ONCE — enrol an
 * authenticator app from it, then this output is gone. Writes an AuditLog entry (actor null: this is the database holder, not another operator). Needs DATABASE_URL.
 */
import { randomBytes } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { buildNewOperator } from '../src/operators/operator-provisioning';
import { isOperatorRole, OPERATOR_ROLES } from '../src/operators/operator-roles';

async function main() {
  const args = process.argv.slice(2);
  const opt = (n: string) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
  const [email, role] = args;
  if (!email || !email.includes('@') || !isOperatorRole(role)) {
    console.error(`Usage: operator:add <email> <${OPERATOR_ROLES.join('|')}> [--password "..."]`);
    process.exitCode = 2;
    return;
  }
  const password = opt('--password') ?? randomBytes(18).toString('base64url');
  const prisma = new PrismaClient();
  try {
    if (await prisma.operatorAccount.findUnique({ where: { email: email.trim().toLowerCase() } })) {
      console.error('An operator with that email already exists.');
      process.exitCode = 1;
      return;
    }
    const { data, otpauth } = await buildNewOperator(email, role, password);
    const op = await prisma.$transaction(async (tx) => {
      const created = await tx.operatorAccount.create({ data });
      await tx.auditLog.create({ data: { actorId: null, action: 'operator.created', subjectType: 'OperatorAccount', subjectId: created.id, metadata: { email: created.email, role, via: 'cli' } } });
      return created;
    });
    console.log(JSON.stringify({ id: op.id, email: op.email, role, password: opt('--password') ? '(as given)' : password, otpauth }, null, 2));
    console.error('\nShown once. Enrol an authenticator app from the otpauth URI, and store the password now.');
  } finally { await prisma.$disconnect(); }
}
main().catch((e) => { console.error(e instanceof Error ? e.message : 'error'); process.exit(1); });
