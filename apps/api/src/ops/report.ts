import { Prisma, PrismaClient } from '@prisma/client';

/**
 * The operations report (PLAT-8, docs/engineering/OBSERVABILITY.md): delivery, acknowledgement, false activation and cost, as AGGREGATES from the ledger.
 *
 * Built from the database rows, not from in-process counters (those reset on every restart). Real incidents only: a rehearsal is excluded everywhere.
 * Counts and percentiles, by channel and by trigger type. There is no per-person and no per-incident row in it, no position, name, number or body, and it is
 * a script (`pnpm --filter api ops:report`), not an endpoint: there is no admin sign-in to protect one with.
 *
 * DURESS. A duress incident is real and dispatched, and is counted that way here: an operator must know alerts are going out. The shape of this report is the
 * reason it is aggregate-only: there is, and must never be, an operator view of one incident that could be read back to its owner (docs/specs/DURESS.md).
 */
export interface OpsReport {
  window: { since: string; until: string };
  incidents: {
    real: number;
    byTrigger: Record<string, number>;
    /** Went out to at least one contact (an alert with nobody to reach is `allChannelsFailed`, not this). */
    dispatched: number;
    /** Cancelled inside the countdown: the false-activation measure. */
    cancelledWithinCountdown: number;
    allChannelsFailed: number;
    acknowledged: number;
    /** acknowledged / dispatched, or null when nothing was dispatched. */
    acknowledgementRate: number | null;
    /** Alerts raised under duress. Counted so an operator knows they went out; there is no way to list them. */
    duress: number;
  };
  attempts: {
    /** channel -> state -> count */
    byChannelState: Record<string, Record<string, number>>;
    /** reason -> count, for attempts that did not go (NO_ADDRESS, SPEND_CAP, REGION...). */
    notSentReasons: Record<string, number>;
    spendCapHits: number;
    /** channel -> seconds from queued to sent / to delivered, p50 and p95. */
    latencySeconds: Record<string, { toSent: Percentiles; toDelivered: Percentiles }>;
  };
  sessions: { watchdogFires: number };
  evidence: { uploadFailures: null };
  notes: string[];
}
interface Percentiles { p50: number | null; p95: number | null; n: number }

export interface ReportOptions {
  since: Date;
  until: Date;
  /** Restrict to these people. For tests; a deployment reports on everyone. */
  userIds?: readonly string[];
}

const num = (v: unknown): number => (typeof v === 'bigint' ? Number(v) : Number(v ?? 0));
const round = (v: unknown): number | null => (v === null || v === undefined ? null : Math.round(Number(v) * 10) / 10);

export async function buildOpsReport(prisma: PrismaClient, o: ReportOptions): Promise<OpsReport> {
  const who = o.userIds ? Prisma.sql`AND i."userId" IN (${Prisma.join([...o.userIds])})` : Prisma.empty;
  const whoSession = o.userIds ? Prisma.sql`AND s."userId" IN (${Prisma.join([...o.userIds])})` : Prisma.empty;
  const created = Prisma.sql`i."mode" = 'real' AND i."createdAt" >= ${o.since} AND i."createdAt" < ${o.until} ${who}`;

  const inc = (await prisma.$queryRaw<Record<string, unknown>[]>`
    SELECT
      count(*) AS real,
      count(*) FILTER (WHERE i."dispatchedAt" IS NOT NULL AND EXISTS (SELECT 1 FROM "NotificationAttempt" a WHERE a."incidentId" = i."id" AND a."purpose" = 'ALERT')) AS dispatched,
      count(*) FILTER (WHERE i."state" = 'CANCELLED' AND NOT i."isDuress") AS cancelled,
      count(*) FILTER (WHERE i."acknowledgedAt" IS NOT NULL) AS acknowledged,
      count(*) FILTER (WHERE i."isDuress") AS duress,
      count(*) FILTER (WHERE EXISTS (SELECT 1 FROM "IncidentEvent" e WHERE e."incidentId" = i."id" AND e."toState" = 'ALL_CHANNELS_FAILED')) AS failed
    FROM "EmergencyIncident" i WHERE ${created}`)[0] ?? {};
  const byTrigger = await prisma.$queryRaw<{ trigger: string; n: bigint }[]>`
    SELECT i."triggerType"::text AS trigger, count(*) AS n FROM "EmergencyIncident" i WHERE ${created} GROUP BY 1`;

  const attemptScope = Prisma.sql`a."purpose" = 'ALERT' AND i."mode" = 'real' AND i."createdAt" >= ${o.since} AND i."createdAt" < ${o.until} ${who}`;
  const states = await prisma.$queryRaw<{ channel: string; state: string; n: bigint }[]>`
    SELECT a."channel"::text AS channel, a."state"::text AS state, count(*) AS n
    FROM "NotificationAttempt" a JOIN "EmergencyIncident" i ON i."id" = a."incidentId" WHERE ${attemptScope} GROUP BY 1, 2`;
  const reasons = await prisma.$queryRaw<{ reason: string; n: bigint }[]>`
    SELECT a."stateReason" AS reason, count(*) AS n
    FROM "NotificationAttempt" a JOIN "EmergencyIncident" i ON i."id" = a."incidentId"
    WHERE ${attemptScope} AND a."stateReason" IS NOT NULL AND a."state" IN ('FAILED', 'EXPIRED') GROUP BY 1`;
  const cap = (await prisma.$queryRaw<{ n: bigint }[]>`
    SELECT count(*) AS n FROM "NotificationAttempt" a JOIN "EmergencyIncident" i ON i."id" = a."incidentId" WHERE ${attemptScope} AND a."stateReason" = 'SPEND_CAP'`)[0];
  const lat = await prisma.$queryRaw<Record<string, unknown>[]>`
    SELECT a."channel"::text AS channel,
      percentile_cont(0.5)  WITHIN GROUP (ORDER BY extract(epoch FROM (a."sentAt" - a."queuedAt")))      FILTER (WHERE a."sentAt" IS NOT NULL)      AS sent50,
      percentile_cont(0.95) WITHIN GROUP (ORDER BY extract(epoch FROM (a."sentAt" - a."queuedAt")))      FILTER (WHERE a."sentAt" IS NOT NULL)      AS sent95,
      count(*) FILTER (WHERE a."sentAt" IS NOT NULL) AS nsent,
      percentile_cont(0.5)  WITHIN GROUP (ORDER BY extract(epoch FROM (a."deliveredAt" - a."queuedAt"))) FILTER (WHERE a."deliveredAt" IS NOT NULL) AS del50,
      percentile_cont(0.95) WITHIN GROUP (ORDER BY extract(epoch FROM (a."deliveredAt" - a."queuedAt"))) FILTER (WHERE a."deliveredAt" IS NOT NULL) AS del95,
      count(*) FILTER (WHERE a."deliveredAt" IS NOT NULL) AS ndel
    FROM "NotificationAttempt" a JOIN "EmergencyIncident" i ON i."id" = a."incidentId" WHERE ${attemptScope} GROUP BY 1`;
  const quiet = (await prisma.$queryRaw<{ n: bigint }[]>`
    SELECT count(*) AS n FROM "SessionEvent" e JOIN "SafetySession" s ON s."id" = e."sessionId"
    WHERE e."event" = 'WENT_QUIET' AND e."occurredAt" >= ${o.since} AND e."occurredAt" < ${o.until} ${whoSession}`)[0];

  const byChannelState: Record<string, Record<string, number>> = {};
  for (const r of states) (byChannelState[r.channel] ??= {})[r.state] = num(r.n);
  const latencySeconds: OpsReport['attempts']['latencySeconds'] = {};
  for (const r of lat) latencySeconds[String(r.channel)] = {
    toSent: { p50: round(r.sent50), p95: round(r.sent95), n: num(r.nsent) },
    toDelivered: { p50: round(r.del50), p95: round(r.del95), n: num(r.ndel) },
  };
  const dispatched = num(inc.dispatched);
  return {
    window: { since: o.since.toISOString(), until: o.until.toISOString() },
    incidents: {
      real: num(inc.real), byTrigger: Object.fromEntries(byTrigger.map(r => [r.trigger, num(r.n)])), dispatched,
      cancelledWithinCountdown: num(inc.cancelled), allChannelsFailed: num(inc.failed), acknowledged: num(inc.acknowledged),
      acknowledgementRate: dispatched > 0 ? Math.round((num(inc.acknowledged) / dispatched) * 1000) / 1000 : null,
      duress: num(inc.duress),
    },
    attempts: { byChannelState, notSentReasons: Object.fromEntries(reasons.map(r => [r.reason, num(r.n)])), spendCapHits: num(cap?.n), latencySeconds },
    sessions: { watchdogFires: num(quiet?.n) },
    evidence: { uploadFailures: null },
    notes: [
      'Real incidents only; rehearsals are excluded everywhere.',
      'Aggregates only: no per-person or per-incident rows, positions, names, numbers or message bodies.',
      'evidence.uploadFailures is null because uploads are not built (milestone 2.7): it is not zero.',
      'Delivered is what a channel could report: an SMS has no receipt path until Twilio, and a silent push stays unconfirmed (see the delivery ledger spec).',
    ],
  };
}
