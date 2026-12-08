/**
 * The operations report: delivery, acknowledgement, false activation and cost, as aggregates (PLAT-8, docs/engineering/OBSERVABILITY.md).
 *
 *   pnpm --filter api ops:report                      the last 7 days, as JSON
 *   pnpm --filter api ops:report --days 1
 *
 * A script against the database, not an endpoint: there is no admin sign-in, and a report of this kind must not be reachable from the network. Needs DATABASE_URL.
 * It prints counts and percentiles and nothing personal.
 */
import { PrismaClient } from '@prisma/client';
import { buildOpsReport } from '../src/ops/report';

async function main() {
  const i = process.argv.indexOf('--days');
  const days = i >= 0 ? Number(process.argv[i + 1]) : 7;
  if (!Number.isFinite(days) || days <= 0 || days > 366) { console.error('--days must be a number from 1 to 366'); process.exitCode = 2; return; }
  const prisma = new PrismaClient();
  try {
    const until = new Date();
    console.log(JSON.stringify(await buildOpsReport(prisma, { since: new Date(until.getTime() - days * 86_400_000), until }), null, 2));
  } finally { await prisma.$disconnect(); }
}
main().catch(e => { console.error(e instanceof Error ? e.name : 'error'); process.exit(1); });
