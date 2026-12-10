/**
 * Evidence retention (PRO-5, milestone 2.11): delete evidence past its keeping window, unless flagged.
 *
 *   EVIDENCE_RETENTION_ENABLED=true pnpm --filter api evidence:purge            do it
 *   pnpm --filter api evidence:purge --dry-run                                  only count
 *
 * OFF unless EVIDENCE_RETENTION_ENABLED=true: the windows are placeholders until counsel sets them (KI-137), and deleting someone's evidence early cannot be undone. A script, not an endpoint, and not scheduled
 * by the app: someone runs it on purpose. It prints counts only.
 */
import { PrismaClient } from '@prisma/client';
import { getRegionRegistry } from '../src/config/env';
import { EvidenceService } from '../src/evidence/evidence.service';

async function main() {
  const dry = process.argv.includes('--dry-run');
  if (!dry && process.env.EVIDENCE_RETENTION_ENABLED !== 'true') {
    console.error('Retention is off. Set EVIDENCE_RETENTION_ENABLED=true to delete, or pass --dry-run to count.');
    process.exitCode = 2;
    return;
  }
  const prisma = new PrismaClient();
  try {
    const svc = new EvidenceService(prisma as never, getRegionRegistry());
    if (dry) {
      const items = await prisma.evidenceItem.findMany({ where: { flagged: false, retentionDays: { not: null } }, select: { startedAt: true, sealedAt: true, retentionDays: true } });
      const now = Date.now();
      console.log(JSON.stringify({ dryRun: true, wouldDelete: items.filter((i) => (i.sealedAt ?? i.startedAt).getTime() + (i.retentionDays as number) * 86_400_000 < now).length }));
    } else {
      console.log(JSON.stringify(await svc.purgeExpired(new Date())));
    }
  } finally { await prisma.$disconnect(); }
}
main().catch((e) => { console.error(e instanceof Error ? e.message : 'error'); process.exit(1); });
