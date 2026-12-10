/**
 * Review hidden hazard reports (KI-158).
 *
 *   pnpm --filter api hazards:review --queue
 *   pnpm --filter api hazards:review --digest [--max-age-hours 24]     counts only; exit 3 if anything has waited longer
 *   pnpm --filter api hazards:review --restore <reportId> --reviewer "Name" [--note "why"]
 *   pnpm --filter api hazards:review --remove  <reportId> --reviewer "Name" [--note "why"]
 *
 * A script, not an endpoint, on purpose: there is no admin sign-in, so nothing reachable over the network may restore or delete a report. It prints no reporter identity. Needs DATABASE_URL.
 */
import { PrismaClient } from '@prisma/client';
import { buildQueue, decide, digest } from '../src/hazard-reports/review';

async function main() {
  const args = process.argv.slice(2);
  const opt = (n: string) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
  const prisma = new PrismaClient();
  try {
    if (args.includes('--digest')) {
      const hours = Number(opt('--max-age-hours') ?? 24);
      if (!Number.isFinite(hours) || hours <= 0) { console.error('--max-age-hours must be a positive number'); process.exitCode = 2; return; }
      const d = await digest(prisma, new Date(), hours);
      console.log(JSON.stringify(d));
      // Exit 3 when a hidden report has waited longer than the limit: a scheduler or monitor can alert on it.
      if (d.status === 'overdue') process.exitCode = 3;
      return;
    }
    if (args.includes('--queue')) { console.log(JSON.stringify(await buildQueue(prisma, new Date()), null, 2)); return; }
    const restore = opt('--restore'), remove = opt('--remove');
    if ((!restore && !remove) || (restore && remove)) { console.error('Usage: hazards:review --queue | --restore <id> | --remove <id>   --reviewer "Name" [--note "..."]'); process.exitCode = 2; return; }
    const r = await decide(prisma, { reportId: (restore ?? remove) as string, decision: restore ? 'restore' : 'remove', reviewer: opt('--reviewer') ?? '', note: opt('--note') });
    console.log(JSON.stringify(r));
  } finally { await prisma.$disconnect(); }
}
main().catch((e) => { console.error(e instanceof Error ? e.message : 'error'); process.exit(1); });
