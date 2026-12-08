/**
 * The operations report and the paging line (PLAT-8, docs/engineering/OBSERVABILITY.md), against real Postgres.
 * Known incidents are made for a handful of people, and the report restricted to them must say exactly what happened, and nothing personal.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import { INestApplication, Logger, LoggerService } from '@nestjs/common';
import { getOptionsToken } from '@nestjs/throttler';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { IncidentService, PAGE_ALL_CHANNELS_FAILED } from '../src/incidents/incident.service';
import { NotificationQueue } from '../src/notifications/queue';
import { buildOpsReport } from '../src/ops/report';
import { PUSH_PROVIDER } from '../src/notifications/push/push-provider';
import { SMS_PROVIDER, type SmsOutcome, type SmsProvider } from '../src/notifications/sms/sms-provider';

process.env.NOTIFICATIONS_QUEUE = 'on';
process.env.NOTIFICATIONS_QUEUE_SCHEMA = 'pgboss_ops_e2e';
const RUN = `op_${Date.now()}_${randomUUID().slice(0, 6)}`;
const PHONE = '+923001234588';
const NAME = 'Perpetua Ashgrove-Lindqvist';
const PASSWORD = 'password123';

const lines: string[] = [];
const cap = (...p: unknown[]) => lines.push(p.map(x => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '));
const capturing: LoggerService = { log: cap, error: cap, warn: cap, debug: cap, verbose: cap, fatal: cap };

class FakeSms implements SmsProvider {
  configured() { return true; }
  async send(): Promise<SmsOutcome> { return { kind: 'accepted', providerMessageId: `SM_${randomUUID().slice(0, 8)}`, status: 'queued' }; }
}
class FakePush {
  configured() { return true; }
  async send(r: { tokens: readonly string[] }) { return { kind: 'accepted' as const, tickets: r.tokens.map((token, i) => ({ token, id: `T${i}` })), deadTokens: [] }; }
  async receipts() { return new Map(); }
}

let app: INestApplication;
let prisma: PrismaClient;
let incidents: IncidentService;
const api = () => request(app.getHttpServer());
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

async function owner(label: string, o: { contacts?: boolean } = {}) {
  const s = await api().post('/api/v1/auth/signup').send({ name: `Owner ${label}`, email: `${RUN}_${label}@example.com`, password: PASSWORD }).expect(201);
  const token = s.body.token as string;
  const userId = s.body.user.id as string;
  await prisma.user.update({ where: { id: userId }, data: { sendSmsOnSos: true } });
  if (o.contacts ?? true) {
    const put = await api().put('/api/v1/settings').set(auth(token)).send({ trustedContacts: [{ name: NAME, phone: PHONE }] }).expect(200);
    const inv = await api().post(`/api/v1/trusted-contacts/${put.body.trustedContacts[0].id}/invite`).set(auth(token)).expect(201);
    await api().post(`${inv.body.path}/accept`).expect(200);
  }
  return { token, userId };
}
const sos = (token: string, over: Record<string, unknown> = {}) =>
  api().post('/api/v1/sos').set(auth(token)).set('Idempotency-Key', `k-${randomUUID()}`).send({ triggerType: 'manual', triggeredAt: new Date().toISOString(), countdownSeconds: 0, ...over });
const report = (userIds: string[]) => buildOpsReport(prisma, { since: new Date(Date.now() - 3_600_000), until: new Date(Date.now() + 60_000), userIds });

beforeAll(async () => {
  prisma = new PrismaClient();
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(getOptionsToken()).useValue([{ name: 'short', ttl: 1000, limit: 1_000_000 }])
    .overrideProvider(SMS_PROVIDER).useValue(new FakeSms())
    .overrideProvider(PUSH_PROVIDER).useValue(new FakePush())
    .compile();
  app = moduleRef.createNestApplication();
  configureApp(app);
  Logger.overrideLogger(capturing);
  app.useLogger(capturing);
  await app.init();
  incidents = app.get(IncidentService);
});
beforeEach(() => {
  lines.length = 0;
  app.get(NotificationQueue).setHandlers({ send: async () => {}, expire: async () => {}, receipts: async () => {}, step: async () => {}, countdown: async () => {}, fallback: async () => {}, session: async () => {}, sweep: async () => {} });
});
afterAll(async () => {
  Logger.overrideLogger(['error', 'warn', 'log']);
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SET LOCAL lumo.erasure = 'on'`;
    await tx.contactInvite.deleteMany({ where: { contact: { user: { email: { startsWith: RUN } } } } });
    await tx.user.deleteMany({ where: { email: { startsWith: RUN } } });
  });
  await prisma.$disconnect();
  await app.close();
});

describe('the paging line', () => {
  it('a REAL incident nobody could be reached for emits one stable line with an opaque reference and nothing else', async () => {
    const o = await owner('page', { contacts: false });
    const made = await sos(o.token).expect(201);
    const page = lines.filter(l => l.includes(PAGE_ALL_CHANNELS_FAILED));
    expect(page).toHaveLength(1);
    expect(page[0].startsWith(`${PAGE_ALL_CHANNELS_FAILED} incident=${made.body.id}`)).toBe(true); // Nest appends the logger's context name after it
    expect(page[0]).not.toMatch(/\+\d|@|Owner/);
  });

  it('the token an alert matches is pinned: changing it silently turns paging off', () => {
    expect(PAGE_ALL_CHANNELS_FAILED).toBe('LUMO_PAGE ALL_CHANNELS_FAILED');
  });

  it('a rehearsal that reaches nobody pages nobody', async () => {
    const o = await owner('rehearsal', { contacts: false });
    await sos(o.token, { mode: 'practice' }).expect(201);
    expect(lines.filter(l => l.includes(PAGE_ALL_CHANNELS_FAILED))).toEqual([]);
  });

  it('an incident that did reach someone pages nobody', async () => {
    const o = await owner('fine');
    await sos(o.token).expect(201);
    expect(lines.filter(l => l.includes(PAGE_ALL_CHANNELS_FAILED))).toEqual([]);
  });
});

describe('the report', () => {
  it('counts exactly what happened, real incidents only, with the duress alert counted as dispatched', async () => {
    const a = await owner('ra');               // dispatched, one attempt delivered, acknowledged
    const b = await owner('rb');               // cancelled within the countdown
    const c = await owner('rc');               // duress cancel, dispatched
    const d = await owner('rd', { contacts: false }); // nobody to reach
    const e = await owner('re');               // a rehearsal
    await api().post('/api/v1/settings/cancel-pin').set(auth(b.token)).send({ enabled: true, password: PASSWORD }).expect(204);
    await api().post('/api/v1/settings/cancel-pin').set(auth(c.token)).send({ enabled: true, password: PASSWORD }).expect(204);

    const ia = (await sos(a.token).expect(201)).body.id as string;
    const attempts = await prisma.notificationAttempt.findMany({ where: { incidentId: ia } });
    const sms = attempts.find(x => x.channel === 'sms')!;
    const t0 = sms.queuedAt;
    await prisma.notificationAttempt.update({ where: { id: sms.id }, data: { state: 'DELIVERED', sentAt: new Date(t0.getTime() + 2000), deliveredAt: new Date(t0.getTime() + 6000) } });
    await prisma.emergencyIncident.update({ where: { id: ia }, data: { acknowledgedAt: new Date() } });

    const ib = (await sos(b.token, { countdownSeconds: 10 }).expect(201)).body.id as string;
    await api().post(`/api/v1/incidents/${ib}/cancel`).set(auth(b.token)).send({}).expect(200);

    const ic = (await sos(c.token, { countdownSeconds: 10 }).expect(201)).body.id as string;
    await api().post(`/api/v1/incidents/${ic}/cancel`).set(auth(c.token)).send({ duress: true }).expect(200);
    await incidents.dispatch(ic);

    await sos(d.token).expect(201);
    await sos(e.token, { mode: 'practice' }).expect(201);

    const r = await report([a.userId, b.userId, c.userId, d.userId, e.userId]);
    expect(r.incidents).toMatchObject({
      real: 4,                       // the rehearsal is not counted
      byTrigger: { manual: 4 },
      dispatched: 2,                 // a and c (the duress alert went out); d never dispatched to anyone, b was cancelled
      cancelledWithinCountdown: 1,   // b only: c is NOT counted as cancelled, the truth is that it went out
      acknowledged: 1, acknowledgementRate: 0.5,
      allChannelsFailed: 1,          // d
      duress: 1,
    });
    expect(r.attempts.latencySeconds.sms.toSent).toMatchObject({ p50: 2, n: 1 });
    expect(r.attempts.latencySeconds.sms.toDelivered).toMatchObject({ p50: 6, n: 1 });
    expect(r.attempts.byChannelState.sms.DELIVERED).toBe(1);
    expect(r.notes.join(' ')).toContain('rehearsals are excluded');
    expect(r.evidence.uploadFailures).toBeNull(); // not built: not zero
  });

  it('holds nothing personal: no name, number, email, id, position or body', async () => {
    const o = await owner('priv');
    await sos(o.token, { location: { latitude: 33.684412, longitude: 73.047912, accuracyM: 12, capturedAt: Date.now() - 1000 } }).expect(201);
    const text = JSON.stringify(await report([o.userId]));
    for (const secret of [PHONE, '923001234588', NAME, 'Owner priv', `${RUN}_priv`, o.userId, '33.6844', '73.0479']) expect(text).not.toContain(secret);
    expect(text).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i); // not even an opaque id: no per-incident rows
  });

  it('counts the watchdog\'s fires from the session record', async () => {
    const o = await owner('wd');
    const j = await api().post('/api/v1/safety-sessions').set(auth(o.token)).send({ kind: 'walk_home', expectedArrivalAt: new Date(Date.now() + 600_000).toISOString() }).expect(201);
    await prisma.sessionEvent.create({ data: { sessionId: j.body.id, fromState: 'ACTIVE', toState: 'ACTIVE', event: 'WENT_QUIET', actor: 'system', reason: 'DEVICE_WENT_QUIET', occurredAt: new Date() } });
    expect((await report([o.userId])).sessions.watchdogFires).toBe(1);
  });
});
