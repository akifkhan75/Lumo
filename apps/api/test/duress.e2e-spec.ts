/**
 * The duress code (DET-8, docs/specs/DURESS.md) against real Postgres and the real HTTP pipeline. Fake providers.
 *
 * The property under test is "indistinguishable", so it is an EQUALITY test: a real cancel and a duress cancel on two identical setups, then everything the
 * owner's device can read, with ids and times normalised, must be deeply equal. A visual check would not catch a single differing field.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { getOptionsToken } from '@nestjs/throttler';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { IncidentService } from '../src/incidents/incident.service';
import { NotificationQueue } from '../src/notifications/queue';
import { SendWorker } from '../src/notifications/send-worker';
import { DURESS_LINE } from '../src/notifications/message-templates';
import { PUSH_PROVIDER } from '../src/notifications/push/push-provider';
import { SMS_PROVIDER, type SmsOutcome, type SmsProvider } from '../src/notifications/sms/sms-provider';

process.env.NOTIFICATIONS_QUEUE = 'on';
process.env.NOTIFICATIONS_QUEUE_SCHEMA = 'pgboss_duress_e2e';
const RUN = `du_${Date.now()}_${randomUUID().slice(0, 6)}`;
const PASSWORD = 'password123';

class FakeSms implements SmsProvider {
  calls: { to: string; body: string; attemptId: string }[] = [];
  configured() { return true; }
  async send(r: { to: string; body: string; attemptId: string }): Promise<SmsOutcome> { this.calls.push(r); return { kind: 'accepted', providerMessageId: `SM_${randomUUID().slice(0, 8)}`, status: 'queued' }; }
}
class FakePush {
  configured() { return true; }
  async send(r: { tokens: readonly string[] }) { return { kind: 'accepted' as const, tickets: r.tokens.map((token, i) => ({ token, id: `T${i}` })), deadTokens: [] }; }
  async receipts() { return new Map(); }
}
const sms = new FakeSms();

let app: INestApplication;
let prisma: PrismaClient;
let incidents: IncidentService;
let worker: SendWorker;
const api = () => request(app.getHttpServer());
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
const key = () => `k-${randomUUID()}`;
const expoToken = () => `ExponentPushToken[${randomUUID().replace(/-/g, '').slice(0, 22)}]`;

/** An owner with a cancel PIN set (so the countdown is 10 s), two contacts who agreed, and an emergency token. */
async function setup(label: string, o: { pin?: boolean; claim?: boolean } = {}) {
  const s = await api().post('/api/v1/auth/signup').send({ name: `Owner ${label}`, email: `${RUN}_${label}@example.com`, password: PASSWORD }).expect(201);
  const token = s.body.token as string;
  const userId = s.body.user.id as string;
  await prisma.user.update({ where: { id: userId }, data: { sendSmsOnSos: true } });
  const put = await api().put('/api/v1/settings').set(auth(token)).send({ trustedContacts: [{ name: 'Maya', phone: '+923001234500' }, { name: 'Dad', phone: '+923001234501' }] }).expect(200);
  const ids: string[] = put.body.trustedContacts.map((c: { id: string }) => c.id);
  let contactToken = '';
  for (let i = 0; i < ids.length; i++) {
    const inv = await api().post(`/api/v1/trusted-contacts/${ids[i]}/invite`).set(auth(token)).expect(201);
    if (i === 0 && o.claim) {
      const c = await api().post('/api/v1/auth/signup').send({ name: `Contact ${label}`, email: `${RUN}_${label}_c@example.com`, password: PASSWORD }).expect(201);
      await api().post(`${inv.body.path}/claim`).set(auth(c.body.token)).expect(200);
      await api().post('/api/v1/devices').set(auth(c.body.token)).send({ platform: 'android', osVersion: '14', pushToken: expoToken() }).expect(201);
      contactToken = c.body.token;
    } else {
      await api().post(`${inv.body.path}/accept`).expect(200);
    }
  }
  if (o.pin ?? true) await api().post('/api/v1/settings/cancel-pin').set(auth(token)).send({ enabled: true, password: PASSWORD }).expect(204);
  const emergency = (await api().post('/api/v1/emergency-token').set(auth(token)).send({ deviceKey: `install-${label}-aaaa` }).expect(201)).body.token as string;
  return { token, userId, ids, emergency, contactToken };
}
const sos = (token: string, over: Record<string, unknown> = {}, k = key()) =>
  api().post('/api/v1/sos').set(auth(token)).set('Idempotency-Key', k).send({ triggerType: 'manual', triggeredAt: new Date().toISOString(), countdownSeconds: 10, ...over });

/** Every id becomes <id>, every time becomes <time>: what is left is the SHAPE and the WORDS the owner's device would show. */
function normalise(v: unknown): unknown {
  const s = JSON.stringify(v)
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<id>')
    .replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z/g, '<time>')
    .replace(/lumo-incident-<id>/g, 'lumo-incident');
  return JSON.parse(s);
}

beforeAll(async () => {
  prisma = new PrismaClient();
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(getOptionsToken()).useValue([{ name: 'short', ttl: 1000, limit: 1_000_000 }])
    .overrideProvider(SMS_PROVIDER).useValue(sms)
    .overrideProvider(PUSH_PROVIDER).useValue(new FakePush())
    .compile();
  app = moduleRef.createNestApplication();
  configureApp(app);
  await app.init();
  incidents = app.get(IncidentService);
  worker = app.get(SendWorker);
});
beforeEach(() => {
  sms.calls = [];
  // The queue is driven by hand: what the queue does after a duress cancel is `dispatch`, called explicitly below.
  app.get(NotificationQueue).setHandlers({ send: async () => {}, expire: async () => {}, receipts: async () => {}, step: async () => {}, countdown: async () => {}, fallback: async () => {}, session: async () => {}, sweep: async () => {} });
});
afterAll(async () => {
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SET LOCAL lumo.erasure = 'on'`;
    await tx.contactInvite.deleteMany({ where: { contact: { user: { email: { startsWith: RUN } } } } });
    await tx.user.deleteMany({ where: { email: { startsWith: RUN } } });
  });
  await prisma.$disconnect();
  await app.close();
});

/** Read everything the owner's device can read about an incident, by login and by emergency token. */
async function whatTheOwnerCanRead(o: Awaited<ReturnType<typeof setup>>, id: string) {
  const byLogin = (await api().get(`/api/v1/incidents/${id}`).set(auth(o.token)).expect(200)).body;
  const byToken = (await api().get(`/api/v1/incidents/${id}`).set(auth(o.emergency)).expect(200)).body;
  const history = (await api().get('/api/v1/incidents').set(auth(o.token)).expect(200)).body;
  const timeline = (await api().get(`/api/v1/incidents/${id}/timeline`).set(auth(o.token)).expect(200)).body;
  const csv = (await api().post(`/api/v1/incidents/${id}/export`).set(auth(o.token)).send({ format: 'csv', password: PASSWORD }).expect(200)).text;
  const json = (await api().post(`/api/v1/incidents/${id}/export`).set(auth(o.token)).send({ format: 'json', password: PASSWORD }).expect(200)).body;
  const again = await api().post(`/api/v1/incidents/${id}/cancel`).set(auth(o.token)).send({});
  const resolve = await api().post(`/api/v1/incidents/${id}/resolve`).set(auth(o.token)).send({});
  return { byLogin, byToken, history, timeline, csv, json, again: { status: again.status, body: again.body }, resolve: { status: resolve.status, body: resolve.body } };
}

describe('indistinguishable', () => {
  it('a duress cancel and a real cancel leave the owner\'s device able to read exactly the same things', async () => {
    const real = await setup('eq_real');
    const duress = await setup('eq_duress');
    const a = await sos(real.token).expect(201);
    const b = await sos(duress.token).expect(201);
    expect(a.body.countdownEndsAt).not.toBeNull();

    const cancelReal = await api().post(`/api/v1/incidents/${a.body.id}/cancel`).set(auth(real.token)).send({}).expect(200);
    const cancelDuress = await api().post(`/api/v1/incidents/${b.body.id}/cancel`).set(auth(duress.token)).send({ duress: true }).expect(200);
    expect(normalise(cancelDuress.body)).toEqual(normalise(cancelReal.body)); // the cancel response itself
    expect(cancelDuress.body.state).toBe('CANCELLED');

    // what the queue then does
    await incidents.dispatch(a.body.id);
    await incidents.dispatch(b.body.id);

    const r = await whatTheOwnerCanRead(real, a.body.id);
    const d = await whatTheOwnerCanRead(duress, b.body.id);
    expect(normalise(d.byLogin)).toEqual(normalise(r.byLogin));
    expect(normalise(d.byToken)).toEqual(normalise(r.byToken));
    expect(normalise(d.history)).toEqual(normalise(r.history));
    expect(normalise(d.timeline)).toEqual(normalise(r.timeline));
    expect(normalise(d.json)).toEqual(normalise(r.json));
    expect(d.csv.replace(/<id>|[0-9a-f-]{36}/g, 'id').replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, 'time')).toEqual(r.csv.replace(/[0-9a-f-]{36}/g, 'id').replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, 'time'));
    expect(d.again).toEqual({ status: 200, body: expect.anything() });
    expect(normalise(d.again)).toEqual(normalise(r.again)); // cancelling it again
    expect(normalise(d.resolve)).toEqual(normalise(r.resolve)); // trying to end it
    expect(r.resolve.status).toBe(409);
  });

  it('...while the alert really does go out to the contacts', async () => {
    const o = await setup('goes_out');
    const made = await sos(o.token).expect(201);
    await api().post(`/api/v1/incidents/${made.body.id}/cancel`).set(auth(o.token)).send({ duress: true }).expect(200);
    await incidents.dispatch(made.body.id);
    const row = await prisma.emergencyIncident.findUniqueOrThrow({ where: { id: made.body.id } });
    expect(row.isDuress).toBe(true);
    expect(['NOTIFYING', 'NOTIFIED', 'PARTIALLY_NOTIFIED']).toContain(row.state);
    const attempts = await prisma.notificationAttempt.findMany({ where: { incidentId: made.body.id, purpose: 'ALERT', state: 'QUEUED' } });
    expect(attempts.length).toBeGreaterThan(0);
    for (const a of attempts.filter((x) => x.channel === 'sms')) await worker.send(a.id);
    expect(sms.calls.length).toBeGreaterThan(0);
    for (const c of sms.calls) {
      expect(c.body).toContain(DURESS_LINE);
      expect(c.body).toContain('asked Lumo to alert you');
      expect(c.body).not.toContain('Please check your messages or call them');
    }
    // and the owner's own view of that same incident still says cancelled, with nothing attempted
    const view = (await api().get(`/api/v1/incidents/${made.body.id}`).set(auth(o.token)).expect(200)).body;
    expect(view).toMatchObject({ state: 'CANCELLED', outcome: 'CANCELLED', attempts: [], reached: [], pending: [], failed: [] });
  });

  it('an ordinary alert carries no such guidance', async () => {
    const o = await setup('plain');
    const made = await sos(o.token, { countdownSeconds: 0 }).expect(201);
    const [a] = await prisma.notificationAttempt.findMany({ where: { incidentId: made.body.id, channel: 'sms', state: 'QUEUED' } });
    await worker.send(a.id);
    expect(sms.calls[0].body).not.toContain('under pressure');
  });
});

describe('the same refusals as a real cancel', () => {
  it('after the deadline, a duress cancel is refused word for word as a real cancel is, and starts nothing', async () => {
    const real = await setup('late_real');
    const duress = await setup('late_duress');
    const a = await sos(real.token).expect(201);
    const b = await sos(duress.token).expect(201);
    for (const id of [a.body.id, b.body.id]) await prisma.emergencyIncident.update({ where: { id }, data: { countdownEndsAt: new Date(Date.now() - 1000) } });
    const r = await api().post(`/api/v1/incidents/${a.body.id}/cancel`).set(auth(real.token)).send({});
    const d = await api().post(`/api/v1/incidents/${b.body.id}/cancel`).set(auth(duress.token)).send({ duress: true });
    expect(r.status).toBe(409);
    expect({ status: d.status, body: normalise(d.body) }).toEqual({ status: r.status, body: normalise(r.body) });
    expect((await prisma.emergencyIncident.findUniqueOrThrow({ where: { id: b.body.id } })).isDuress).toBe(false);
  });

  it('a duress cancel by someone else\'s account is a 404, like any other', async () => {
    const o = await setup('own'); const x = await setup('other');
    const made = await sos(o.token).expect(201);
    await api().post(`/api/v1/incidents/${made.body.id}/cancel`).set(auth(x.token)).send({ duress: true }).expect(404);
  });

  it('the old way of starting an SOS under duress is still refused, nothing sent', async () => {
    const o = await setup('refused');
    await sos(o.token, { duress: true }).expect(400);
  });
});

describe('cancelled while offline, by the key the press was made with', () => {
  it('a duress cancel for a press that NEVER ARRIVED creates the incident and sends it, and answers exactly as a real cancel-by-key does', async () => {
    const real = await setup('key_real');
    const duress = await setup('key_duress');
    const kr = key(); const kd = key();
    const r = await api().post('/api/v1/sos/cancel').set(auth(real.token)).set('Idempotency-Key', kr).send({}).expect(200);
    const d = await api().post('/api/v1/sos/cancel').set(auth(duress.token)).set('Idempotency-Key', kd).send({ duress: true }).expect(200);
    expect(normalise(d.body)).toEqual(normalise(r.body));
    expect(d.body.state).toBe('CANCELLED');
    const idD = (await prisma.emergencyIncident.findUniqueOrThrow({ where: { idempotencyKey: kd } })).id;
    await incidents.dispatch(idD);
    expect((await prisma.emergencyIncident.findUniqueOrThrow({ where: { id: idD } })).isDuress).toBe(true);
    expect(await prisma.notificationAttempt.count({ where: { incidentId: idD } })).toBeGreaterThan(0);
    const idR = (await prisma.emergencyIncident.findUniqueOrThrow({ where: { idempotencyKey: kr } })).id;
    expect(await prisma.notificationAttempt.count({ where: { incidentId: idR } })).toBe(0); // a real cancel sends nothing
  });

  it('a duress cancel for a press that DID arrive cancels that one and sends it, and a repeat plans nothing twice', async () => {
    const o = await setup('key_arrived');
    const k = key();
    await sos(o.token, {}, k).expect(201);
    await api().post('/api/v1/sos/cancel').set(auth(o.token)).set('Idempotency-Key', k).send({ duress: true }).expect(200);
    const id = (await prisma.emergencyIncident.findUniqueOrThrow({ where: { idempotencyKey: k } })).id;
    await incidents.dispatch(id);
    const n = await prisma.notificationAttempt.count({ where: { incidentId: id } });
    await incidents.dispatch(id); // the queue delivering twice
    await api().post('/api/v1/sos/cancel').set(auth(o.token)).set('Idempotency-Key', k).send({ duress: true }).expect(200);
    expect(await prisma.notificationAttempt.count({ where: { incidentId: id } })).toBe(n);
  });
});

describe('the cancel PIN and the countdown', () => {
  it('without a PIN the manual countdown stays 3 seconds, with one it is up to 10', async () => {
    const none = await setup('cd_none', { pin: false });
    const set = await setup('cd_set');
    const a = await sos(none.token).expect(201);
    const b = await sos(set.token).expect(201);
    const len = async (id: string) => { const r = await prisma.emergencyIncident.findUniqueOrThrow({ where: { id } }); return Math.round((r.countdownEndsAt!.getTime() - r.createdAt.getTime()) / 1000); };
    expect(await len(a.body.id)).toBeLessThanOrEqual(3);
    expect(await len(b.body.id)).toBeGreaterThanOrEqual(9);
    expect(await len(b.body.id)).toBeLessThanOrEqual(10);
  });

  it('turning it on or off needs the account password, and a wrong one changes nothing', async () => {
    const o = await setup('pin_pw', { pin: false });
    await api().post('/api/v1/settings/cancel-pin').set(auth(o.token)).send({ enabled: true, password: 'nope' }).expect(403);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: o.userId } })).cancelPinSet).toBe(false);
    await api().post('/api/v1/settings/cancel-pin').set(auth(o.token)).send({ enabled: true, password: PASSWORD }).expect(204);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: o.userId } })).cancelPinSet).toBe(true);
    await api().post('/api/v1/settings/cancel-pin').send({ enabled: false, password: PASSWORD }).expect(401);
    await api().post('/api/v1/settings/cancel-pin').set(auth(o.emergency)).send({ enabled: false, password: PASSWORD }).expect(401); // not with an emergency token
  });

  it('the flag appears in no response the person can read', async () => {
    const o = await setup('pin_hidden');
    const seen = JSON.stringify((await api().get('/api/v1/settings').set(auth(o.token)).expect(200)).body);
    expect(seen).not.toMatch(/cancelPin|duress/i);
  });
});

describe('what the contact is told', () => {
  it('a contact\'s answer to a duress alert says so to THEM, and never to the owner', async () => {
    const o = await setup('contact', { claim: true });
    const made = await sos(o.token).expect(201);
    await api().post(`/api/v1/incidents/${made.body.id}/cancel`).set(auth(o.token)).send({ duress: true }).expect(200);
    await incidents.dispatch(made.body.id);
    const ack = await api().post(`/api/v1/incidents/${made.body.id}/ack`).set(auth(o.contactToken)).expect(200);
    expect(ack.body).toMatchObject({ recorded: true });
    const view = (await api().get(`/api/v1/incidents/${made.body.id}`).set(auth(o.token)).expect(200)).body;
    expect(view).toMatchObject({ state: 'CANCELLED', outcome: 'CANCELLED', acknowledged: [], attempts: [], escalation: null }); // the owner's device shows no acknowledgement
    const row = await prisma.emergencyIncident.findUniqueOrThrow({ where: { id: made.body.id } });
    expect(row.state).toBe('ACKNOWLEDGED'); // but it was recorded: the contacts' halt of the ladder still happens
  });
});
