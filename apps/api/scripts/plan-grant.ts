/**
 * Grant or revoke a plan by hand (PLAT-10). There is no billing provider, so this is the only way a person holds a paid plan.
 *
 *   pnpm --filter api plan:grant <email> <free|plus|family|business> [--days 30] --reason "internal tester"
 *   pnpm --filter api plan:grant <email> free --reason "ended"        (same as revoking)
 *
 * A script, not an endpoint: nothing reachable over the network can give anyone a plan. Writes the AuditLog. Without --days the grant has no end date. Needs DATABASE_URL.
 */
import { PrismaClient } from '@prisma/client';
import { isPlanId, PLAN_IDS } from '../src/entitlements/plans';

async function main() {
  const args = process.argv.slice(2);
  const opt = (n: string) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
  const [email, plan] = args;
  const reason = opt('--reason');
  if (!email || !isPlanId(plan) || !reason || reason.trim().length < 3) {
    console.error(`Usage: plan:grant <email> <${PLAN_IDS.join('|')}> [--days N] --reason "why"`);
    process.exitCode = 2;
    return;
  }
  const days = opt('--days') === undefined ? null : Number(opt('--days'));
  if (days !== null && (!Number.isInteger(days) || days < 1 || days > 3650)) { console.error('--days must be a whole number from 1 to 3650'); process.exitCode = 2; return; }
  const prisma = new PrismaClient();
  try {
    const user = await prisma.user.findFirst({ where: { email: email.trim().toLowerCase() }, select: { id: true } });
    if (!user) { console.error('No such account.'); process.exitCode = 1; return; }
    const end = days === null ? null : new Date(Date.now() + days * 86_400_000);
    await prisma.$transaction(async (tx) => {
      await tx.subscription.upsert({ where: { userId: user.id }, create: { userId: user.id, plan, status: 'active', provider: 'manual', currentPeriodEnd: end }, update: { plan, status: 'active', provider: 'manual', providerRef: null, currentPeriodEnd: end } });
      await tx.auditLog.create({ data: { actorId: null, action: 'plan.granted', subjectType: 'User', subjectId: user.id, metadata: { plan, days, reason: reason.slice(0, 200) } } });
    });
    console.log(JSON.stringify({ granted: plan, until: end ? end.toISOString() : null }));
  } finally { await prisma.$disconnect(); }
}
main().catch((e) => { console.error(e instanceof Error ? e.message : 'error'); process.exit(1); });
