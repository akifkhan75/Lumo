/**
 * PLAT-8: nothing personal reaches a log (docs/engineering/OBSERVABILITY.md). "An observability pipeline that leaks location is itself a safety incident."
 *
 * Every logger line, every console call and every byte written to stdout or stderr is captured while the real app runs the paths that handle the most
 * sensitive data, with DISTINCTIVE seeded values. None of them may appear anywhere. The test is written to find things, not to confirm.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Test } from '@nestjs/testing';
import { INestApplication, Logger, LoggerService } from '@nestjs/common';
import { getOptionsToken } from '@nestjs/throttler';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { AiService } from '../src/ai/ai.service';
import { IncidentService } from '../src/incidents/incident.service';
import { NotificationQueue } from '../src/notifications/queue';
import { SendWorker } from '../src/notifications/send-worker';
import { PrismaService } from '../src/prisma/prisma.service';
import { SessionService } from '../src/sessions/session.service';
import { PUSH_PROVIDER } from '../src/notifications/push/push-provider';
import { SMS_PROVIDER, type SmsOutcome, type SmsProvider } from '../src/notifications/sms/sms-provider';

process.env.NOTIFICATIONS_QUEUE = 'on';
process.env.NOTIFICATIONS_QUEUE_SCHEMA = 'pgboss_logprivacy_e2e';
const RUN = `lp_${Date.now()}_${randomUUID().slice(0, 6)}`;

// Distinctive, so a hit cannot be a coincidence. Every one is something a log must never hold.
const SEEDED = {
  latitude: '33.684412', longitude: '73.047912', latitudeShort: '33.6844', longitudeShort: '73.0479',
  phoneE164: '+923001234577', phoneDigits: '923001234577', phoneLocal: '03001234577',
  email: 'zuleikha.fenwick@contact.example', contactName: 'Zuleikha Q-Fenwick', ownerName: 'Ottoline Quillfeather',
  allergy: 'zzpenicillinzz', blood: 'AB-', pin: '2468', password: 'password123-secret',
};

const lines: string[] = [];
const capture = (...parts: unknown[]) => lines.push(parts.map(p => (p instanceof Error ? `${p.name}: ${p.message}\n${p.stack}` : typeof p === 'string' ? p : JSON.stringify(p))).join(' '));
const capturingLogger: LoggerService = { log: capture, error: capture, warn: capture, debug: capture, verbose: capture, fatal: capture };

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
const api = () => request(app.getHttpServer());
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
const MIN = 60_000;

beforeAll(async () => {
  prisma = new PrismaClient();
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(getOptionsToken()).useValue([{ name: 'short', ttl: 1000, limit: 1_000_000 }])
    .overrideProvider(SMS_PROVIDER).useValue(new FakeSms())
    .overrideProvider(PUSH_PROVIDER).useValue(new FakePush())
    .compile();
  app = moduleRef.createNestApplication();
  configureApp(app);
  Logger.overrideLogger(capturingLogger); // every `new Logger(...)` in the app now writes here, wherever it is
  app.useLogger(capturingLogger);
  await app.init();
});
beforeEach(() => {
  lines.length = 0;
  for (const m of ['log', 'info', 'warn', 'error', 'debug'] as const) vi.spyOn(console, m).mockImplementation((...a: unknown[]) => capture(...a));
  vi.spyOn(process.stdout, 'write').mockImplementation(((c: unknown) => { capture(String(c)); return true; }) as never);
  vi.spyOn(process.stderr, 'write').mockImplementation(((c: unknown) => { capture(String(c)); return true; }) as never);
  app.get(NotificationQueue).setHandlers({ send: async () => {}, expire: async () => {}, receipts: async () => {}, step: async () => {}, countdown: async () => {}, fallback: async () => {}, session: async () => {}, sweep: async () => {} });
});
afterEach(() => { vi.restoreAllMocks(); });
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

/** Fails, naming WHICH seeded value leaked and in which line, so a hit is a finding and not a mystery. */
function expectNoSeededValueInLogs() {
  const found: string[] = [];
  for (const [name, value] of Object.entries(SEEDED)) for (const l of lines) if (l.includes(value)) found.push(`${name} in: ${l.slice(0, 160).replace(/\s+/g, ' ')}`);
  expect(found).toEqual([]);
}

async function seededOwner(label: string) {
  const s = await api().post('/api/v1/auth/signup').send({ name: SEEDED.ownerName, email: `${RUN}_${label}@example.com`, password: SEEDED.password }).expect(201);
  const token = s.body.token as string;
  const userId = s.body.user.id as string;
  await prisma.user.update({ where: { id: userId }, data: { sendSmsOnSos: true } });
  const put = await api().put('/api/v1/settings').set(auth(token)).send({
    personalInfo: { fullName: SEEDED.ownerName, bloodType: SEEDED.blood, allergies: SEEDED.allergy },
    trustedContacts: [{ name: SEEDED.contactName, phone: SEEDED.phoneE164 }],
  }).expect(200);
  const contactId = put.body.trustedContacts[0].id as string;
  const inv = await api().post(`/api/v1/trusted-contacts/${contactId}/invite`).set(auth(token)).expect(201);
  await api().post(`${inv.body.path}/accept`).expect(200);
  return { token, userId, contactId };
}

describe('what the real paths write to a log', () => {
  it('an SOS with a position, sent by the worker, is clean', async () => {
    const o = await seededOwner('sos');
    const made = await api().post('/api/v1/sos').set(auth(o.token)).set('Idempotency-Key', `k-${randomUUID()}`)
      .send({ triggerType: 'manual', triggeredAt: new Date().toISOString(), countdownSeconds: 0, location: { latitude: 33.684412, longitude: 73.047912, accuracyM: 12, capturedAt: Date.now() - 1000 }, place: { country: 'PK' } }).expect(201);
    for (const a of await prisma.notificationAttempt.findMany({ where: { incidentId: made.body.id, state: 'QUEUED' } })) await app.get(SendWorker).send(a.id);
    await api().get(`/api/v1/incidents/${made.body.id}`).set(auth(o.token)).expect(200);
    await api().get(`/api/v1/incidents/${made.body.id}/timeline`).set(auth(o.token)).expect(200);
    expectNoSeededValueInLogs();
  });

  it('a duress cancel, its dispatch and the contacts\' message are clean', async () => {
    const o = await seededOwner('duress');
    await api().post('/api/v1/settings/cancel-pin').set(auth(o.token)).send({ enabled: true, password: SEEDED.password }).expect(204);
    const made = await api().post('/api/v1/sos').set(auth(o.token)).set('Idempotency-Key', `k-${randomUUID()}`).send({ triggerType: 'manual', triggeredAt: new Date().toISOString(), countdownSeconds: 10, location: { latitude: 33.684412, longitude: 73.047912, accuracyM: 12, capturedAt: Date.now() - 1000 } }).expect(201);
    await api().post(`/api/v1/incidents/${made.body.id}/cancel`).set(auth(o.token)).send({ duress: true }).expect(200);
    await app.get(IncidentService).dispatch(made.body.id);
    for (const a of await prisma.notificationAttempt.findMany({ where: { incidentId: made.body.id, state: 'QUEUED' } })) await app.get(SendWorker).send(a.id);
    expectNoSeededValueInLogs();
  });

  it('a journey that goes quiet and misses its check-in, with positions, is clean', async () => {
    const o = await seededOwner('journey');
    const j = await api().post('/api/v1/safety-sessions').set(auth(o.token)).send({ kind: 'walk_home', expectedArrivalAt: new Date(Date.now() + 10 * MIN).toISOString() }).expect(201);
    await api().post(`/api/v1/safety-sessions/${j.body.id}/location`).set(auth(o.token)).send({ snapshots: [{ latitude: 33.684412, longitude: 73.047912, accuracyM: 12, capturedAt: Date.now() - 1000, source: 'gps', batteryPct: 6 }] }).expect(200);
    const s = await prisma.safetySession.findUniqueOrThrow({ where: { id: j.body.id } });
    const due = s.checkInDueAt!.getTime();
    const sessions = app.get(SessionService);
    await sessions.tick(j.body.id, 'deadline', due, new Date(due + 1000));
    await sessions.tick(j.body.id, 'grace', due, new Date(due + 181_000));
    const [inc] = await prisma.emergencyIncident.findMany({ where: { sessionId: j.body.id } });
    for (const a of await prisma.notificationAttempt.findMany({ where: { incidentId: inc.id, state: 'QUEUED' } })) await app.get(SendWorker).send(a.id);
    const link = await api().post(`/api/v1/safety-sessions/${j.body.id}/links`).set(auth(o.token)).send({}).expect(201);
    await api().get(`/api${link.body.path}`.replace('/api/j/', '/api/v1/j/')).expect(200);
    expectNoSeededValueInLogs();
  });

  it('a validation failure that carries a phone number and a position is clean', async () => {
    const o = await seededOwner('validation');
    await api().put('/api/v1/settings').set(auth(o.token)).send({ trustedContacts: [{ name: SEEDED.contactName, phone: `${SEEDED.phoneE164}-not-a-phone-!!` }] }).expect(400);
    await api().post('/api/v1/sos').set(auth(o.token)).set('Idempotency-Key', 'k-1234567890').send({ triggerType: 'nope', location: { latitude: 33.684412, longitude: 73.047912 } }).expect(400);
    expectNoSeededValueInLogs();
  });
});

describe('what the error paths write', () => {
  it('an unexpected failure whose message quotes personal data logs a reference and WHERE, never what', async () => {
    const o = await seededOwner('err500');
    const prismaSvc = app.get(PrismaService);
    vi.spyOn(prismaSvc.user, 'findUnique').mockRejectedValueOnce(
      new Error(`Invalid \`prisma.user.update()\` invocation:\n{ data: { fullName: "${SEEDED.ownerName}", phone: "${SEEDED.phoneE164}", allergies: "${SEEDED.allergy}", lat: ${SEEDED.latitude} } }`),
    );
    const res = await api().get('/api/v1/settings').set(auth(o.token));
    expect(res.status).toBe(500);
    expect(JSON.stringify(res.body)).not.toContain(SEEDED.phoneE164);
    expect(lines.some(l => /GET \/api\/v1\/settings -> 500 \[[0-9a-f-]{36}\]/.test(l))).toBe(true); // it WAS logged, with a reference to find it by
    expectNoSeededValueInLogs();
  });

  it('a model reply that cannot be parsed is not written out, because it can echo what the person told it', async () => {
    const ai = app.get(AiService) as unknown as { parseJsonResponse(t: string): unknown };
    expect(ai.parseJsonResponse(`I am at ${SEEDED.latitude},${SEEDED.longitude} and my number is ${SEEDED.phoneE164} - not json`)).toBeNull();
    expectNoSeededValueInLogs();
  });
});
