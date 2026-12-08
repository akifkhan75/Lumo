import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  apply,
  atDestination,
  DEVIATION_RULES,
  detectDeviation,
  LOW_BATTERY_PCT,
  policyFromTemplate,
  QUIET_AFTER_MS,
  quietAfterLowBattery,
  sessionContext,
  SESSION_MACHINE,
  SESSION_TERMINAL,
  TEMPLATE_DEFAULTS,
  type Actor,
  type Rejection,
  type SessionContext,
  type SessionEvent,
  type SessionKind,
  type SessionState,
} from '@lumo/safety-domain';
import { evaluateFlags } from '../flags/evaluate';
import { IncidentService } from '../incidents/incident.service';
import { LocationService, type SnapshotInput } from '../location/location.service';
import { NotificationQueue } from '../notifications/queue';
import { PUSH_PROVIDER, type PushProvider } from '../notifications/push/push-provider';
import { PrismaService } from '../prisma/prisma.service';
import { resolveRecipients } from '../trusted-contacts/recipients';
import { TrustedContactsService } from '../trusted-contacts/trusted-contacts.service';
import { Inject } from '@nestjs/common';

/**
 * Journeys (docs/specs/JOURNEY_GUARDIAN.md, SAFETY_CHECK.md). `apply` is the ONLY code that changes a session's state: it locks the
 * row, runs the state machine, appends an event WITH its order, and updates the state, in one transaction.
 *
 * EVERY DEADLINE THAT MUST ESCALATE LIVES ON THE SERVER, as a queue job (SAFETY_CHECK.md): a locally scheduled timer is a convenience,
 * never the safety mechanism, because Doze, Low Power Mode and a killed app all stop it. A job carries the check-in time it was set
 * for, and does nothing if the session's check-in has since moved (the person checked in, or extended): that is how one session has
 * many timers and no stale one can act.
 *
 * The path is the spec's, and it never skips a step: deadline → the PERSON is prompted (only them) → a short prompt window → grace →
 * only then the contacts, as an incident. An overdue journey is not an emergency, and a late bus must not alert anyone in the first
 * minutes.
 */

export type Tx = Prisma.TransactionClient;
export const LIVE_STATES: SessionState[] = ['CREATED', 'ACTIVE', 'CHECK_IN_DUE', 'GRACE', 'ESCALATING', 'ALERTED', 'SUSPENDED'];
const MIN_LEAD_MS = 60_000;
/** The longest a journey of each kind may run, so an abandoned one cannot hold a live session (and its alerts) forever. */
const MAX_DURATION_MS: Record<SessionKind, number> = {
  walk_home: 12 * 3600_000, ride: 12 * 3600_000, date: 24 * 3600_000, travel: 7 * 86_400_000, outdoor: 7 * 86_400_000, custom: 7 * 86_400_000,
};
const sec = (ms: number) => Math.ceil(ms / 1000);

export interface CreateInput {
  readonly kind: SessionKind;
  readonly expectedArrivalAt: Date;
  readonly destination?: { latitude: number; longitude: number; label?: string | null } | null;
  readonly shareLocation?: boolean;
}

export interface SessionView {
  readonly id: string;
  readonly kind: SessionKind;
  readonly state: SessionState;
  readonly expectedArrivalAt: Date | null;
  readonly checkInDueAt: Date | null;
  readonly destination: { latitude: number; longitude: number; label: string | null } | null;
  readonly shareLocation: boolean;
  /** What happens if the check-in is missed, in plain words ("will try to", never a promise). */
  readonly plan: { graceSeconds: number; contacts: string[] };
  /** The person is being asked "are you OK?" right now. */
  readonly needsAnswer: boolean;
  readonly incidentId: string | null;
  readonly startedAt: Date | null;
  readonly endedAt: Date | null;
}

export type ApplyResult = { applied: true; from: SessionState; to: SessionState } | { applied: false; why: 'NOT_FOUND' | Rejection; state?: SessionState };

/** How long a link keeps answering after its journey ends. */
export const ENDED_LINK_WINDOW_MS = 30 * 60_000;

@Injectable()
export class SessionService implements OnModuleInit {
  private readonly logger = new Logger('Sessions');

  constructor(
    private readonly prisma: PrismaService,
    private readonly queue: NotificationQueue,
    private readonly contacts: TrustedContactsService,
    private readonly incidents: IncidentService,
    private readonly locations: LocationService,
    @Inject(PUSH_PROVIDER) private readonly push: PushProvider,
  ) {}

  onModuleInit() {
    this.queue.setHandlers({ session: (id, step, dueAt) => this.tick(id, step, dueAt), sweep: async () => { await this.sweep(); await this.watchdog().catch(() => undefined); } });
    this.incidents.setSessionHooks({
      sosRaised: (sessionId, incidentId, now) => this.onSos(sessionId, incidentId, now),
      incidentResolved: (sessionId, now) => this.onIncidentResolved(sessionId, now),
    });
  }

  // ------------------------------------------------------------------ the one writer

  async apply(sessionId: string, event: SessionEvent, by: Actor, reason: string | null = null, ctx: Partial<SessionContext> = {}, now: Date = new Date(), tx?: Tx): Promise<ApplyResult> {
    if (!tx) return this.prisma.$transaction(t => this.apply(sessionId, event, by, reason, ctx, now, t));
    const rows = await tx.$queryRaw<{ state: SessionState; priorState: SessionState | null }[]>`
      SELECT "state", "priorState" FROM "SafetySession" WHERE "id" = ${sessionId} FOR UPDATE`;
    if (rows.length === 0) return { applied: false, why: 'NOT_FOUND' };

    const out = apply(SESSION_MACHINE, { state: rows[0].state, priorState: rows[0].priorState }, event, { at: now.getTime(), by, reason }, sessionContext(ctx));
    if (!out.ok) return { applied: false, why: out.rejection, state: rows[0].state };

    const to = out.snapshot.state;
    await tx.sessionEvent.create({ data: { sessionId, fromState: out.record.from, toState: to, event, actor: by, reason, occurredAt: now } });
    await tx.safetySession.update({
      where: { id: sessionId },
      data: {
        state: to, priorState: out.snapshot.priorState,
        ...(to === 'ACTIVE' && rows[0].state === 'CREATED' ? { startedAt: now } : {}),
        ...(SESSION_TERMINAL.includes(to) || to === 'ARRIVED' ? { endedAt: now } : {}),
      },
    });
    // A journey that is over keeps its links for a short while, not for hours: a contact who opens one just after should read "this journey
    // has ended" (reassurance), and then the link dies. Every way a journey can end passes through here, so none can leave a link behind.
    if (SESSION_TERMINAL.includes(to) || to === 'ARRIVED') {
      const cap = new Date(now.getTime() + ENDED_LINK_WINDOW_MS);
      await tx.journeyLink.updateMany({ where: { sessionId, revokedAt: null, expiresAt: { gt: cap } }, data: { expiresAt: cap } });
    }
    return { applied: true, from: out.record.from, to };
  }

  // ---------------------------------------------------------------------- starting

  private async consentedContacts(tx: Tx, userId: string) {
    return resolveRecipients(await this.contacts.list(tx, userId)).eligible;
  }

  /**
   * Start a journey. It needs at least one contact who has AGREED (the machine's START guard): a journey no one could be told about is
   * a promise the app cannot keep. Its escalation policy is its template's (grace, timeouts, who first), stored as the journey's own
   * row so editing the person's default later changes nothing about it.
   */
  async create(userId: string, input: CreateInput, now: Date = new Date()): Promise<SessionView> {
    if (!this.queue.running) throw new ServiceUnavailableException('Journeys cannot be started right now, because their timers cannot be kept.');

    const lead = input.expectedArrivalAt.getTime() - now.getTime();
    if (!(lead >= MIN_LEAD_MS)) throw new BadRequestException('The arrival time must be at least a minute from now.');
    if (lead > MAX_DURATION_MS[input.kind]) throw new BadRequestException(`A ${TEMPLATE_DEFAULTS[input.kind].label} cannot be longer than ${Math.round(MAX_DURATION_MS[input.kind] / 3600_000)} hours.`);

    try {
      const id = await this.prisma.$transaction(async tx => {
        const consented = await this.consentedContacts(tx, userId);
        const all = await this.contacts.list(tx, userId);
        const policy = policyFromTemplate(input.kind, { id: 'session', contactIds: all.map(c => c.id) });
        const row = await tx.escalationPolicy.create({
          data: {
            userId, isDefault: false, name: policy.name, graceSeconds: policy.graceSeconds, steps: JSON.parse(JSON.stringify(policy.steps)),
            maxRecipientsPerIncident: policy.maxRecipientsPerIncident, stopOnAcknowledgement: true, resumeOnUnacknowledge: true,
            promptEmergencyNumberOnFailure: policy.promptEmergencyNumberOnFailure, deviationGraceSeconds: policy.deviationGraceSeconds,
          },
        });
        const session = await tx.safetySession.create({
          data: {
            userId, kind: input.kind, escalationPolicyId: row.id, shareLocation: input.shareLocation ?? true,
            expectedArrivalAt: input.expectedArrivalAt, checkInDueAt: input.expectedArrivalAt,
            destinationLat: input.destination?.latitude, destinationLng: input.destination?.longitude, destinationLabel: input.destination?.label ?? null,
          },
        });
        await tx.sessionEvent.create({ data: { sessionId: session.id, fromState: null, toState: 'CREATED', event: 'CREATED', actor: 'user', reason: input.kind, occurredAt: now } });
        const started = await this.apply(session.id, 'START', 'user', null, { consentedContactCount: consented.length }, now, tx);
        if (!started.applied) throw new ConflictException('None of your contacts has agreed to be alerted yet, so a journey cannot be started. Ask someone to agree first.');
        await this.queue.enqueueSessionTick(tx, session.id, 'deadline', input.expectedArrivalAt.getTime(), sec(lead));
        return session.id;
      });
      return this.view(userId, id, now);
    } catch (e) {
      // The partial unique index: one journey in progress per person.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        const live = await this.prisma.safetySession.findFirst({ where: { userId, state: { in: LIVE_STATES } }, select: { id: true } });
        throw new ConflictException({ message: 'You already have a journey in progress. Finish or cancel it first.', sessionId: live?.id });
      }
      throw e;
    }
  }

  // ----------------------------------------------------------------- the timers

  /**
   * A journey timer fired. Stale (the check-in moved), early, repeated, or for a session no longer live: nothing happens. Safe to
   * run any number of times.
   */
  async tick(sessionId: string, step: 'deadline' | 'prompt' | 'grace', dueAt: number, now: Date = new Date()): Promise<void> {
    const s = await this.prisma.safetySession.findUnique({ where: { id: sessionId } });
    if (!s || SESSION_TERMINAL.includes(s.state) || s.checkInDueAt?.getTime() !== dueAt) return; // stale: the check-in has moved
    if (now.getTime() < dueAt) return; // early

    const graceMs = (await this.graceSeconds(s.escalationPolicyId)) * 1000;
    const promptMs = Math.min(60_000, Math.floor(graceMs / 2));

    if (step === 'deadline') {
      const r = await this.apply(sessionId, 'CHECK_IN_DEADLINE_REACHED', 'system', null, {}, now);
      if (r.applied) {
        // The watchdog brought this one forward: say why, so the person is not puzzled by a check-in that is not due yet.
        const early = s.quietAdvancedAt?.getTime() === dueAt;
        const moving = s.deviationAdvancedAt?.getTime() === dueAt;
        await this.promptUser(s.userId, 'Check-in due', early
          ? 'Your battery was low and Lumo has not heard from your phone. Are you OK? Open Lumo to answer. If you do not, your contacts may be alerted.'
          : moving
          ? 'Your position has been moving away from where you said you were going. Are you OK? Open Lumo to answer. If you do not, your contacts may be alerted.'
          : 'Are you OK? Open Lumo to answer. If you do not, your contacts may be alerted.');
        await this.prisma.$transaction(async tx => {
          await this.queue.enqueueSessionTick(tx, sessionId, 'prompt', dueAt, sec(promptMs));
          await this.queue.enqueueSessionTick(tx, sessionId, 'grace', dueAt, sec(graceMs));
        });
      }
      return;
    }
    if (step === 'prompt') {
      await this.apply(sessionId, 'NO_RESPONSE', 'system', 'PROMPT_UNANSWERED', { promptUnanswered: true }, now);
      return;
    }
    // grace: nobody answered. Walk the machine through every step it requires (a lost earlier job must not skip one).
    const elapsed = now.getTime() - dueAt;
    await this.apply(sessionId, 'NO_RESPONSE', 'system', 'PROMPT_UNANSWERED', { promptUnanswered: true }, now); // a no-op unless still CHECK_IN_DUE
    const g = await this.apply(sessionId, 'GRACE_EXPIRED', 'system', 'GRACE_ELAPSED', { graceElapsedMs: elapsed, graceMs }, now);
    // Already ESCALATING means an earlier run got this far and then failed (the queue was down): carry on from there, do not stall.
    const now2 = g.applied ? 'ESCALATING' : (await this.prisma.safetySession.findUnique({ where: { id: sessionId }, select: { state: true } }))?.state;
    if (now2 === 'ESCALATING') await this.escalate(sessionId, dueAt, now);
  }

  /**
   * The backstop. Every deadline is a queue job, and a job can be lost (a purge, a restore, a bug). A journey that is overdue and was
   * never advanced would sit ACTIVE forever with nobody told, so once a minute this finds them and fires what should have fired. It does
   * nothing a timer would not have done, only later: ticks are idempotent and check their own staleness.
   */
  async sweep(now: Date = new Date()): Promise<number> {
    const live = await this.prisma.safetySession.findMany({
      where: { state: { in: ['ACTIVE', 'CHECK_IN_DUE', 'GRACE', 'ESCALATING'] }, checkInDueAt: { lte: now } },
      select: { id: true, state: true, checkInDueAt: true, escalationPolicyId: true },
    });
    let fired = 0;
    for (const s of live) {
      const dueAt = (s.checkInDueAt as Date).getTime();
      const graceMs = (await this.graceSeconds(s.escalationPolicyId)) * 1000;
      const step: 'deadline' | 'prompt' | 'grace' =
        s.state === 'ACTIVE' ? 'deadline' : now.getTime() >= dueAt + graceMs || s.state === 'ESCALATING' ? 'grace' : 'prompt';
      await this.tick(s.id, step, dueAt, now).catch(() => undefined);
      fired += 1;
    }
    return fired;
  }

  private async graceSeconds(policyId: string): Promise<number> {
    const p = await this.prisma.escalationPolicy.findUnique({ where: { id: policyId }, select: { graceSeconds: true } });
    return p?.graceSeconds ?? 300;
  }

  /** ESCALATING: raise the incident (idempotent on the session and its due time), then record that it was raised. */
  private async escalate(sessionId: string, dueAt: number, now: Date) {
    const s = await this.prisma.safetySession.findUniqueOrThrow({ where: { id: sessionId } });
    const incidentId = await this.incidents.raiseForSession(s.userId, sessionId, `session:${sessionId}:${dueAt}`, now);
    await this.apply(sessionId, 'INCIDENT_RAISED', 'system', null, {}, now);
    return incidentId;
  }

  /** Ask the PERSON, on their own devices, and nobody else. Best effort: the app also shows it from the session's state. */
  private async promptUser(userId: string, title: string, body: string): Promise<void> {
    try {
      if (!this.push.configured()) return;
      const devices = await this.prisma.device.findMany({ where: { userId, revokedAt: null, pushToken: { not: null } }, select: { pushToken: true } });
      const tokens = devices.flatMap(d => (d.pushToken ? [d.pushToken] : []));
      if (tokens.length > 0) await this.push.send({ tokens, title, body, attemptId: 'self-prompt' });
    } catch {
      this.logger.warn('could not prompt the user; the app shows the question from the journey state');
    }
  }

  // ----------------------------------------------------------- what the person does

  private async owned(userId: string, id: string) {
    const s = await this.prisma.safetySession.findFirst({ where: { id, userId } });
    if (!s) throw new NotFoundException();
    return s;
  }

  /**
   * "I'm OK" / "I need longer": answers a due check-in, or moves a running journey's arrival. The new time must be in the future and
   * within the kind's limit. Everything scheduled for the old time goes stale by itself.
   */
  async checkIn(userId: string, id: string, newArrival: Date, now: Date = new Date()): Promise<SessionView> {
    const s = await this.owned(userId, id);
    const lead = newArrival.getTime() - now.getTime();
    if (!(lead >= MIN_LEAD_MS)) throw new BadRequestException('The new arrival time must be at least a minute from now.');
    if (lead > MAX_DURATION_MS[s.kind]) throw new BadRequestException('That is longer than this kind of journey allows.');

    await this.prisma.$transaction(async tx => {
      const noIncidentYet = (await tx.emergencyIncident.count({ where: { sessionId: id } })) === 0;
      // From ACTIVE the journey simply gets a new time; from a due/grace/escalating one it is the person ANSWERING.
      if (s.state === 'ACTIVE') {
        await tx.sessionEvent.create({ data: { sessionId: id, fromState: 'ACTIVE', toState: 'ACTIVE', event: 'CHECKED_IN', actor: 'user', reason: 'EXTENDED', occurredAt: now } });
      } else {
        const r = await this.apply(id, 'USER_RESPONDED', 'user', 'CHECKED_IN', { noIncidentRaisedYet: noIncidentYet }, now, tx);
        if (!r.applied) throw new ConflictException(s.state === 'ALERTED' ? 'An alert has already gone out. End it from the emergency screen.' : 'This journey cannot be checked in right now.');
      }
      await tx.safetySession.update({ where: { id }, data: { expectedArrivalAt: newArrival, checkInDueAt: newArrival } });
      await this.queue.enqueueSessionTick(tx, id, 'deadline', newArrival.getTime(), sec(lead));
    });
    return this.view(userId, id, now);
  }

  /** "I've arrived." Confirmation by the person: never a timer. If an alert already went out, it is resolved and the contacts told. */
  async arrive(userId: string, id: string, now: Date = new Date()): Promise<SessionView> {
    const s = await this.owned(userId, id);
    if (SESSION_TERMINAL.includes(s.state)) return this.view(userId, id, now); // idempotent
    const incident = await this.prisma.emergencyIncident.findFirst({ where: { sessionId: id }, orderBy: { createdAt: 'desc' }, select: { id: true, state: true } });
    const out = await this.apply(id, 'ARRIVAL_CONFIRMED', 'user', 'USER_CONFIRMED', { noIncidentRaisedYet: !incident }, now);
    if (!out.applied) throw new ConflictException('This journey cannot be ended from where it is.');
    if (out.to === 'ARRIVED') await this.apply(id, 'CLOSE', 'system', 'ARRIVED', {}, now);
    // The machine's ALERTED → CLOSED row DECLARES "resolve the incident": do it, so the contacts who were alerted are told it ended.
    if (out.from === 'ALERTED' && incident) await this.incidents.resolve({ id: userId, via: 'login' }, incident.id, now).catch(() => undefined);
    return this.view(userId, id, now);
  }

  async cancel(userId: string, id: string, now: Date = new Date()): Promise<SessionView> {
    const s = await this.owned(userId, id);
    if (SESSION_TERMINAL.includes(s.state)) return this.view(userId, id, now);
    const out = await this.apply(id, 'CANCEL', 'user', 'USER_CANCELLED', {}, now);
    if (!out.applied) throw new ConflictException('An alert is already in progress for this journey. End it from the emergency screen.');
    return this.view(userId, id, now);
  }

  // -------------------------------------------------------------------- location

  /**
   * Store the journey's positions, and say whether the latest puts the person at the destination. Arrival is closed automatically ONLY
   * from ACTIVE; in any other state the app is told and the person confirms ("never a timer alone", and not a stray fix either).
   */
  async recordLocation(userId: string, id: string, snapshots: readonly SnapshotInput[], now: Date = new Date()): Promise<{ stored: number; duplicates: number; atDestination: boolean; arrived: boolean }> {
    const s = await this.owned(userId, id);
    if (!s.shareLocation) throw new ConflictException('Location sharing is off for this journey.');
    const result = await this.locations.recordForSession(userId, id, snapshots, now.getTime());

    await this.noteHeard(id, snapshots, now);

    const latest = [...snapshots].filter(x => typeof x.accuracyM === 'number').sort((a, b) => b.capturedAt - a.capturedAt)[0];
    const here = Boolean(latest && s.destinationLat !== null && s.destinationLng !== null &&
      atDestination({ latitude: latest.latitude, longitude: latest.longitude, accuracyM: latest.accuracyM as number }, { latitude: s.destinationLat, longitude: s.destinationLng }));
    let arrived = false;
    if (here && s.state === 'ACTIVE') {
      const r = await this.apply(id, 'ARRIVAL_DETECTED', 'system', 'GEOFENCE', { withinDestinationGeofence: true }, now);
      if (r.applied) { await this.apply(id, 'CLOSE', 'system', 'ARRIVED', {}, now); arrived = true; }
    }
    // Moving away from where they are going, for long enough (RES-14): asks the person early. Best effort, and never allowed to fail an upload.
    if (!arrived) await this.checkDeviation(s, now).catch(() => undefined);
    return { ...result, atDestination: here, arrived };
  }

  /**
   * RES-14. After new positions, see whether the journey has been making no progress toward its destination (`detectDeviation`, pure, docs/specs/ROUTE_DEVIATION.md).
   * If so, the machine's own DEVIATION_DETECTED fires and the check-in is brought forward to NOW, which asks the PERSON "are you OK?" through the ordinary
   * deadline step; the grace period and the escalation after it are unchanged, so a contact hears only if the person does not answer. Off unless the
   * `route_deviation` switch is on, inert unless the person has a push address, and ONE early question per journey (the watchdog shares the allowance).
   */
  private async checkDeviation(s: { id: string; userId: string; kind: SessionKind; state: SessionState; destinationLat: number | null; destinationLng: number | null; quietAdvancedAt: Date | null; deviationAdvancedAt: Date | null }, now: Date): Promise<void> {
    const rule = DEVIATION_RULES[s.kind];
    if (!rule || s.destinationLat === null || s.destinationLng === null || s.state !== 'ACTIVE' || s.quietAdvancedAt || s.deviationAdvancedAt || !this.push.configured()) return;
    const flag = await this.prisma.featureFlag.findUnique({ where: { key: 'route_deviation' } });
    if (!evaluateFlags(flag ? [flag] : [], s.userId).route_deviation) return;

    const rows = await this.prisma.locationSnapshot.findMany({
      where: { sessionId: s.id, capturedAt: { gte: new Date(now.getTime() - 3 * 60 * 60 * 1000) } },
      orderBy: { capturedAt: 'desc' }, take: 200, select: { latitude: true, longitude: true, accuracyM: true, capturedAt: true },
    });
    const result = detectDeviation({
      kind: s.kind, destination: { latitude: s.destinationLat, longitude: s.destinationLng },
      fixes: rows.map(r => ({ latitude: r.latitude, longitude: r.longitude, accuracyM: r.accuracyM, capturedAt: r.capturedAt.getTime() })), now: now.getTime(),
    });
    if (!result.deviated) return;
    // Only if there is someone to ask: with no push address the person would be "asked" in silence and their contacts told.
    if ((await this.prisma.device.count({ where: { userId: s.userId, revokedAt: null, pushToken: { not: null } } })) === 0) return;

    await this.prisma.$transaction(async tx => {
      // Claim first, atomically: two uploads at once cannot both ask.
      const claimed = await tx.safetySession.updateMany({
        where: { id: s.id, state: 'ACTIVE', quietAdvancedAt: null, deviationAdvancedAt: null },
        data: { deviationAdvancedAt: now, deviationForMin: Math.max(1, Math.round(result.deviationForMs / 60_000)), checkInDueAt: now },
      });
      if (claimed.count !== 1) return;
      const fired = await this.apply(s.id, 'DEVIATION_DETECTED', 'system', 'MOVING_AWAY', {
        deviationForMs: result.deviationForMs, deviationGraceMs: rule.persistMs - 1, offRouteDistanceM: result.offRouteDistanceM, gpsAccuracyM: result.gpsAccuracyM,
      }, now, tx);
      if (!fired.applied) throw new Error('DEVIATION_NOT_APPLIED'); // roll the claim back: the machine said no
      await this.queue.enqueueSessionTick(tx, s.id, 'deadline', now.getTime(), 0);
    });
  }

  /**
   * Remember that the phone was heard just now, and what its battery was on its newest fix. The battery is overwritten only by a NEWER fix, so a
   * late batch of old ones cannot make a dead battery look fine or a fine one look dead.
   */
  private async noteHeard(id: string, snapshots: readonly SnapshotInput[], now: Date): Promise<void> {
    if (snapshots.length === 0) return;
    const newest = [...snapshots].sort((a, b) => b.capturedAt - a.capturedAt)[0];
    await this.prisma.safetySession.update({ where: { id }, data: { lastHeardAt: now } });
    await this.prisma.safetySession.updateMany({
      where: { id, OR: [{ lastFixAt: null }, { lastFixAt: { lt: new Date(newest.capturedAt) } }] },
      data: { lastFixAt: new Date(newest.capturedAt), lastBatteryPct: typeof newest.batteryPct === 'number' ? newest.batteryPct : null },
    });
  }

  /**
   * The phone-went-quiet watchdog (RES-15). For a running journey whose last reading was nearly empty and which has then gone quiet, bring the
   * check-in forward to NOW. That is all: it asks the PERSON "are you OK?" sooner, through the very same deadline step as any check-in, so the
   * grace period, the "person first" rule and the escalation are unchanged. Nobody else is told by this. Off unless the `battery_watchdog` switch is
   * on, inert unless the person has a push address (otherwise nobody could be asked), and at most once per journey.
   */
  async watchdog(now: Date = new Date()): Promise<number> {
    if (!this.push.configured()) return 0;
    const flag = await this.prisma.featureFlag.findUnique({ where: { key: 'battery_watchdog' } });
    const candidates = await this.prisma.safetySession.findMany({
      where: { state: 'ACTIVE', quietAdvancedAt: null, lastBatteryPct: { not: null, lte: LOW_BATTERY_PCT }, lastHeardAt: { not: null, lte: new Date(now.getTime() - QUIET_AFTER_MS) } },
      select: { id: true, userId: true, state: true, lastBatteryPct: true, lastHeardAt: true, checkInDueAt: true, quietAdvancedAt: true },
    });
    let advanced = 0;
    for (const s of candidates) {
      const decision = quietAfterLowBattery({
        state: s.state, lastBatteryPct: s.lastBatteryPct, lastHeardAt: s.lastHeardAt?.getTime() ?? null,
        checkInDueAt: s.checkInDueAt?.getTime() ?? null, alreadyAdvanced: s.quietAdvancedAt !== null, now: now.getTime(),
      });
      if (!decision.fire) continue;
      // The switch, and a staged rollout bucketed by PERSON (so one person is always in or always out), checked last because it is the cheapest to be wrong about.
      if (!evaluateFlags(flag ? [flag] : [], s.userId).battery_watchdog) continue;
      // Only if there is someone to ask: a person with no push address would be "asked" in silence and then their contacts told.
      const reachable = await this.prisma.device.count({ where: { userId: s.userId, revokedAt: null, pushToken: { not: null } } });
      if (reachable === 0) continue;
      await this.prisma.$transaction(async tx => {
        // Claim it first, atomically: two sweeps cannot both advance one journey.
        const claimed = await tx.safetySession.updateMany({ where: { id: s.id, state: 'ACTIVE', quietAdvancedAt: null }, data: { quietAdvancedAt: now, checkInDueAt: now } });
        if (claimed.count !== 1) return;
        await tx.sessionEvent.create({ data: { sessionId: s.id, fromState: 'ACTIVE', toState: 'ACTIVE', event: 'WENT_QUIET', actor: 'system', reason: 'DEVICE_WENT_QUIET', occurredAt: now } });
        await this.queue.enqueueSessionTick(tx, s.id, 'deadline', now.getTime(), 0);
        advanced += 1;
      });
    }
    return advanced;
  }

  // ------------------------------------------------- what the incident tells the journey

  private async onSos(sessionId: string, incidentId: string, now: Date) {
    await this.apply(sessionId, 'SOS_RAISED', 'user', 'SOS_DURING_JOURNEY', {}, now);
    void incidentId;
  }

  private async onIncidentResolved(sessionId: string, now: Date) {
    await this.apply(sessionId, 'INCIDENT_RESOLVED', 'system', 'INCIDENT_RESOLVED', { incidentTerminal: true }, now);
  }

  // --------------------------------------------------------------------- reading

  async view(userId: string, id: string, now: Date = new Date()): Promise<SessionView> {
    const s = await this.owned(userId, id);
    const policy = await this.prisma.escalationPolicy.findUnique({ where: { id: s.escalationPolicyId } });
    const steps = (policy?.steps ?? []) as unknown as { recipients: { id: string }[] }[];
    const list = await this.contacts.list(this.prisma, userId);
    const names = new Map(list.map(c => [c.id, c.name]));
    const incident = await this.prisma.emergencyIncident.findFirst({ where: { sessionId: id }, orderBy: { createdAt: 'desc' }, select: { id: true } });
    void now;
    return {
      id: s.id, kind: s.kind, state: s.state, expectedArrivalAt: s.expectedArrivalAt, checkInDueAt: s.checkInDueAt,
      destination: s.destinationLat !== null && s.destinationLng !== null ? { latitude: s.destinationLat, longitude: s.destinationLng, label: s.destinationLabel } : null,
      shareLocation: s.shareLocation,
      plan: { graceSeconds: policy?.graceSeconds ?? 0, contacts: steps.flatMap(st => st.recipients.map(r => names.get(r.id) ?? 'A contact')) },
      needsAnswer: s.state === 'CHECK_IN_DUE' || s.state === 'GRACE',
      incidentId: incident?.id ?? null, startedAt: s.startedAt, endedAt: s.endedAt,
    };
  }

  async active(userId: string, now: Date = new Date()): Promise<SessionView | null> {
    const s = await this.prisma.safetySession.findFirst({ where: { userId, state: { in: LIVE_STATES } }, select: { id: true } });
    return s ? this.view(userId, s.id, now) : null;
  }
}
