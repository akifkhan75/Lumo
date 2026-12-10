import type { PrismaClient } from '@prisma/client';

/**
 * Human review of hidden hazard reports (KI-158, docs/specs/HAZARD_MODERATION.md). Three flags hide a report automatically; this is where a person looks at it and either restores it or removes it.
 * It is a script's engine, not an endpoint: Lumo has no admin sign-in, so nothing reachable over the network can restore or remove a report (the same reason flags and the ops report are scripts).
 *
 * What a reviewer is shown is deliberately thin: the type, a position rounded to ~110 m, the age, the flags by reason, the confirmations, and how alike the flaggers look. NEVER the reporter's id, email or
 * name. Every decision is written to the AuditLog with who decided and the counts, so a decision can be checked later.
 */
export interface FlaggerSample { accountCreatedAt: Date; flaggedAt: Date }

/**
 * A crude, honest brigading signal: how many of the flaggers' accounts were created within 24 hours of each other, and how many flagged within an hour of each other. It SUGGESTS a campaign for a
 * human to weigh; it proves nothing, and a real campaign with spread-out accounts will not show.
 */
export function flagPattern(flaggers: FlaggerSample[]) {
  const DAY = 86_400_000, HOUR = 3_600_000;
  const largestWithin = (times: number[], window: number) => {
    const t = [...times].sort((a, b) => a - b);
    let best = t.length ? 1 : 0;
    for (let i = 0, j = 0; i < t.length; i++) { while (t[i] - t[j] > window) j++; best = Math.max(best, i - j + 1); }
    return best;
  };
  const n = flaggers.length;
  const accountsTogether = largestWithin(flaggers.map((f) => f.accountCreatedAt.getTime()), DAY);
  const flagsTogether = largestWithin(flaggers.map((f) => f.flaggedAt.getTime()), HOUR);
  return { flaggers: n, accountsCreatedWithin24h: accountsTogether, flaggedWithin1h: flagsTogether, looksCoordinated: n >= 3 && (accountsTogether === n || flagsTogether === n) };
}

const round3 = (x: number) => Math.round(x * 1000) / 1000;

export async function buildQueue(prisma: PrismaClient, now: Date) {
  const hidden = await prisma.hazardReport.findMany({
    where: { moderation: 'HIDDEN', reviewedAt: null },
    orderBy: { updatedAt: 'asc' },
    include: { flags: { include: { user: { select: { createdAt: true } } } }, _count: { select: { confirmations: true } } },
  });
  return hidden.map((r) => {
    const reasons: Record<string, number> = {};
    for (const f of r.flags) reasons[f.reason] = (reasons[f.reason] ?? 0) + 1;
    return {
      id: r.id, type: r.type, near: { latitude: round3(r.latitude), longitude: round3(r.longitude) },
      reportedDaysAgo: Math.floor((now.getTime() - r.reportedAt.getTime()) / 86_400_000),
      confirmations: r._count.confirmations, flagsByReason: reasons,
      flaggers: flagPattern(r.flags.map((f) => ({ accountCreatedAt: f.user.createdAt, flaggedAt: f.createdAt }))),
    };
  });
}

export type Decision = 'restore' | 'remove';

export async function decide(prisma: PrismaClient, input: { reportId: string; decision: Decision; reviewer: string; note?: string; now?: Date }) {
  const reviewer = input.reviewer.trim();
  if (reviewer.length < 2) throw new Error('A reviewer name is required, so the decision can be traced.');
  const now = input.now ?? new Date();
  const report = await prisma.hazardReport.findUnique({ where: { id: input.reportId }, include: { flags: { select: { reason: true } }, _count: { select: { confirmations: true } } } });
  if (!report) throw new Error('No such report.');
  if (report.moderation !== 'HIDDEN') throw new Error('Only a hidden report is reviewed here.');
  const metadata = { decision: input.decision, reviewer, note: input.note?.slice(0, 500) ?? null, type: report.type, flags: report.flags.length, confirmations: report._count.confirmations };
  return prisma.$transaction(async (tx) => {
    await tx.auditLog.create({ data: { actorId: null, action: `hazard.review.${input.decision}`, subjectType: 'HazardReport', subjectId: report.id, metadata } });
    if (input.decision === 'restore') {
      await tx.hazardReport.update({ where: { id: report.id }, data: { moderation: 'VISIBLE', reviewedAt: now, reviewDecision: 'restored' } });
    } else {
      await tx.hazardReport.delete({ where: { id: report.id } });
    }
    return { reportId: report.id, decision: input.decision };
  });
}
