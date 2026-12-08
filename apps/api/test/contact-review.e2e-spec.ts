/**
 * Re-confirming who can reach you (PRO-8, docs/specs/CONSENT_RECONFIRMATION.md) against real Postgres and the real HTTP pipeline.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { getOptionsToken } from '@nestjs/throttler';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { NotificationQueue } from '../src/notifications/queue';
import { PUSH_PROVIDER } from '../src/notifications/push/push-provider';
import { SMS_PROVIDER, type SmsOutcome, type SmsProvider } from '../src/notifications/sms/sms-provider';
import { PROFILE_PAUSE_AFTER_MS, RECONFIRM_EVERY_MS } from '../src/trusted-contacts/reconfirm';

process.env.NOTIFICATIONS_QUEUE = 'on';
process.env.NOTIFICATIONS_QUEUE_SCHEMA = 'pgboss_review_e2e';
const RUN = `rv_${Date.now()}_${randomUUID().slice(0, 6)}`;
const DAY = 86_400_000;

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
const expoToken = () => `ExponentPushToken[${randomUUID().replace(/-/g, '').slice(0, 22)}]`;

/** An owner with Maya (agreed by link), Dad (invited, not yet agreed) and a contact who CLAIMED with an account (for the profile tests). */
async function setup(label: string, o: { claim?: boolean } = {}) {
  const s = await api().post('/api/v1/auth/signup').send({ name: `Owner ${label}`, email: `${RUN}_${label}@example.com`, password: 'password123' }).expect(201);
  const token = s.body.token as string;
  const userId = s.body.user.id as string;
  await prisma.user.update({ where: { id: userId }, data: { sendSmsOnSos: true } });
  const put = await api().put('/api/v1/settings').set(auth(token)).send({
    personalInfo: { fullName: `Owner ${label}`, bloodType: 'O+', allergies: 'nuts' },
    trustedContacts: [{ name: 'Maya', phone: '+923001234500' }, { name: 'Dad', phone: '+923001234501' }],
  }).expect(200);
  const [maya, dad] = put.body.trustedContacts.map((c: { id: string }) => c.id) as string[];
  const invMaya = await api().post(`/api/v1/trusted-contacts/${maya}/invite`).set(auth(token)).expect(201);
  let contactToken = '';
  if (o.claim) {
    const c = await api().post('/api/v1/auth/signup').send({ name: 'Contact', email: `${RUN}_${label}_c@example.com`, password: 'password123' }).expect(201);
    await api().post(`${invMaya.body.path}/claim`).set(auth(c.body.token)).expect(200);
    await api().post('/api/v1/devices').set(auth(c.body.token)).send({ platform: 'android', osVersion: '14', pushToken: expoToken() }).expect(201);
    contactToken = c.body.token;
  } else {
    await api().post(`${invMaya.body.path}/accept`).expect(200);
  }
  await api().post(`/api/v1/trusted-contacts/${dad}/invite`).set(auth(token)).expect(201); // invited, never agreed
  const emergency = (await api().post('/api/v1/emergency-token').set(auth(token)).send({ deviceKey: `install-${label}-aaaa` }).expect(201)).body.token as string;
  return { token, userId, maya, dad, emergency, contactToken };
}
const consentOf = async (contactId: string) => {
  const c = await prisma.trustedContact.findUniqueOrThrow({ where: { id: contactId }, select: { consentId: true } });
  return prisma.consentRecord.findUniqueOrThrow({ where: { id: c.consentId! } });
};
const setDue = async (contactId: string, due: Date | null, grantedAt?: Date) => {
  const c = await prisma.trustedContact.findUniqueOrThrow({ where: { id: contactId }, select: { consentId: true } });
  await prisma.consentRecord.update({ where: { id: c.consentId! }, data: { reconfirmDueAt: due, reconfirmedAt: null, ...(grantedAt ? { grantedAt } : {}) } });
};
const review = (token: string) => api().get('/api/v1/trusted-contacts/review').set(auth(token));

beforeAll(async () => {
  prisma = new PrismaClient();
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(getOptionsToken()).useValue([{ name: 'short', ttl: 1000, limit: 1_000_000 }])
    .overrideProvider(SMS_PROVIDER).useValue(new FakeSms())
    .overrideProvider(PUSH_PROVIDER).useValue(new FakePush())
    .compile();
  app = moduleRef.createNestApplication();
  configureApp(app);
  await app.init();
});
beforeEach(() => {
  process.env.PROFILE_SHARING_REGIONS = 'PK';
  app.get(NotificationQueue).setHandlers({ send: async () => {}, expire: async () => {}, receipts: async () => {}, step: async () => {}, countdown: async () => {}, fallback: async () => {}, session: async () => {}, sweep: async () => {} });
});
afterEach(() => { delete process.env.PROFILE_SHARING_REGIONS; });
afterAll(async () => {
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SET LOCAL lumo.erasure = 'on'`;
    await tx.contactInvite.deleteMany({ where: { contact: { user: { email: { startsWith: RUN } } } } });
    await tx.user.deleteMany({ where: { email: { startsWith: RUN } } });
  });
  await prisma.$disconnect();
  await app.close();
});

describe('the review', () => {
  it('lists who has agreed, with when each was last confirmed and is next asked, and leaves out who has not agreed', async () => {
    const o = await setup('list');
    const r = (await review(o.token).expect(200)).body;
    expect(r.contacts.map((c: { name: string }) => c.name)).toEqual(['Maya']); // Dad was invited but never agreed
    expect(r.contacts[0]).toMatchObject({ id: o.maya, state: 'ok', profileFields: [], profilePaused: false });
    expect(Date.parse(r.contacts[0].dueAt) - Date.now()).toBeGreaterThan(RECONFIRM_EVERY_MS - 60_000);
    expect(Date.parse(r.contacts[0].lastConfirmedAt)).toBeLessThanOrEqual(Date.now());
    expect(r.needReview).toBe(0);
    expect(typeof r.alertsIncludePosition).toBe('boolean');
  });

  it('moves from ok to soon to overdue as the date comes', async () => {
    const o = await setup('states');
    await setDue(o.maya, new Date(Date.now() + 10 * DAY));
    expect((await review(o.token).expect(200)).body.contacts[0].state).toBe('soon');
    await setDue(o.maya, new Date(Date.now() - 1000));
    const r = (await review(o.token).expect(200)).body;
    expect(r.contacts[0].state).toBe('overdue');
    expect(r.needReview).toBe(1);
  });

  it('a contact who agreed before dates existed counts from when they agreed', async () => {
    const o = await setup('legacy');
    await setDue(o.maya, null, new Date(Date.now() - 100 * DAY));
    expect((await review(o.token).expect(200)).body.contacts[0].state).toBe('overdue');
    await setDue(o.maya, null, new Date(Date.now() - 10 * DAY));
    expect((await review(o.token).expect(200)).body.contacts[0].state).toBe('ok');
  });

  it('is the person\'s own, and login only: another account sees nothing of it, and an emergency token cannot read it', async () => {
    const o = await setup('own'); const x = await setup('other');
    expect(JSON.stringify((await review(x.token).expect(200)).body)).not.toContain(o.maya);
    await review(o.emergency).expect(401);
    await api().get('/api/v1/trusted-contacts/review').expect(401);
  });
});

describe('"still right"', () => {
  it('moves one contact out another 90 days, records who and when, and touches no other', async () => {
    const o = await setup('one');
    await setDue(o.maya, new Date(Date.now() - 5 * DAY));
    await api().post(`/api/v1/trusted-contacts/${o.maya}/reconfirm`).set(auth(o.token)).expect(204);
    const c = await consentOf(o.maya);
    expect(c.reconfirmedAt).not.toBeNull();
    expect(c.reconfirmDueAt!.getTime() - Date.now()).toBeGreaterThan(RECONFIRM_EVERY_MS - 60_000);
    const r = (await review(o.token).expect(200)).body;
    expect(r.contacts[0]).toMatchObject({ state: 'ok' });
    expect(await prisma.auditLog.count({ where: { actorId: o.userId, action: 'contact.reconfirmed', subjectId: o.maya } })).toBe(1);
  });

  it('is refused (404) for someone else\'s contact, a removed one, one who has not agreed, and a stranger\'s id', async () => {
    const o = await setup('refuse'); const x = await setup('refuse_x');
    await api().post(`/api/v1/trusted-contacts/${o.maya}/reconfirm`).set(auth(x.token)).expect(404);
    await api().post(`/api/v1/trusted-contacts/${o.dad}/reconfirm`).set(auth(o.token)).expect(404); // never agreed
    await api().post(`/api/v1/trusted-contacts/${randomUUID()}/reconfirm`).set(auth(o.token)).expect(404);
    await api().put('/api/v1/settings').set(auth(o.token)).send({ trustedContacts: [] }).expect(200); // removes them
    await api().post(`/api/v1/trusted-contacts/${o.maya}/reconfirm`).set(auth(o.token)).expect(404);
    await api().post(`/api/v1/trusted-contacts/${o.maya}/reconfirm`).set(auth(o.emergency)).expect(401);
  });

  it('"everyone is still right" confirms all who have agreed, and says how many', async () => {
    const o = await setup('all');
    await setDue(o.maya, new Date(Date.now() - DAY));
    const r = await api().post('/api/v1/trusted-contacts/reconfirm').set(auth(o.token)).expect(200);
    expect(r.body).toEqual({ confirmed: 1 });
    expect((await review(o.token).expect(200)).body.contacts[0].state).toBe('ok');
    const none = await setup('all_none');
    await api().put('/api/v1/settings').set(auth(none.token)).send({ trustedContacts: [] }).expect(200);
    expect((await api().post('/api/v1/trusted-contacts/reconfirm').set(auth(none.token)).expect(200)).body).toEqual({ confirmed: 0 });
  });
});

describe('an unanswered question never stops an alert', () => {
  it('an SOS still goes to a contact whose confirmation is long overdue', async () => {
    const o = await setup('alerts');
    await setDue(o.maya, new Date(Date.now() - 400 * DAY));
    const made = await api().post('/api/v1/sos').set(auth(o.token)).set('Idempotency-Key', `k-${randomUUID()}`).send({ triggerType: 'manual', triggeredAt: new Date().toISOString(), countdownSeconds: 0 }).expect(201);
    const attempts = await prisma.notificationAttempt.findMany({ where: { incidentId: made.body.id, purpose: 'ALERT' } });
    expect(attempts.some((a) => a.recipientId === o.maya && a.state === 'QUEUED')).toBe(true);
  });
});

describe('medical details for a contact left unconfirmed', () => {
  async function arranged(label: string) {
    const o = await setup(label, { claim: true });
    await api().put(`/api/v1/profile/sharing/${o.maya}`).set(auth(o.token)).send({ fields: ['bloodType'] }).expect(200);
    const made = await api().post('/api/v1/sos').set(auth(o.token)).set('Idempotency-Key', `k-${randomUUID()}`).send({ triggerType: 'manual', triggeredAt: new Date().toISOString(), countdownSeconds: 0 }).expect(201);
    const id = made.body.id as string;
    await prisma.emergencyIncident.update({ where: { id }, data: { regionProfileId: 'PK' } });
    await prisma.notificationAttempt.updateMany({ where: { incidentId: id, recipientId: o.maya }, data: { sentAt: new Date() } });
    await api().post(`/api/v1/incidents/${id}/ack`).set(auth(o.contactToken)).expect(200);
    return { o, id };
  }
  const read = (token: string, id: string) => api().get(`/api/v1/incidents/${id}/profile`).set(auth(token));

  it('are readable until the question has gone a month unanswered, then paused, and shown as paused to the owner', async () => {
    const { o, id } = await arranged('pause');
    await setDue(o.maya, new Date(Date.now() - (PROFILE_PAUSE_AFTER_MS - 2 * DAY)));
    await read(o.contactToken, id).expect(200); // overdue, but not a month overdue
    await setDue(o.maya, new Date(Date.now() - (PROFILE_PAUSE_AFTER_MS + DAY)));
    await read(o.contactToken, id).expect(404);
    const sharing = (await api().get('/api/v1/profile/sharing').set(auth(o.token)).expect(200)).body.sharing;
    expect(sharing).toEqual([{ contactId: o.maya, fields: ['bloodType'], paused: true }]);
    expect((await review(o.token).expect(200)).body.contacts[0]).toMatchObject({ profileFields: ['bloodType'], profilePaused: true });
  });

  it('come back the moment the owner confirms, with the grant intact', async () => {
    const { o, id } = await arranged('restore');
    await setDue(o.maya, new Date(Date.now() - (PROFILE_PAUSE_AFTER_MS + DAY)));
    await read(o.contactToken, id).expect(404);
    await api().post(`/api/v1/trusted-contacts/${o.maya}/reconfirm`).set(auth(o.token)).expect(204);
    await read(o.contactToken, id).expect(200);
    expect((await api().get('/api/v1/profile/sharing').set(auth(o.token)).expect(200)).body.sharing[0].paused).toBe(false);
  });
});
