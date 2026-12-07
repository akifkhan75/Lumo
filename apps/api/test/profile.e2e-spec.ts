/**
 * Emergency profile sharing (PRO-6, docs/specs/EMERGENCY_PROFILE.md) against real Postgres and the real HTTP pipeline. Fake providers.
 * What is proven is who may NOT see it, and everywhere the value must not be.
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

process.env.NOTIFICATIONS_QUEUE = 'on';
process.env.NOTIFICATIONS_QUEUE_SCHEMA = 'pgboss_profile_e2e';
const RUN = `pr_${Date.now()}_${randomUUID().slice(0, 6)}`;
const ALLERGY = 'zzpenicillinzz';
const BLOOD = 'AB-';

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

/** An owner with a medical profile and one contact who has an account and claimed the invite. */
async function setup(label: string) {
  const s = await api().post('/api/v1/auth/signup').send({ name: `Owner ${label}`, email: `${RUN}_${label}@example.com`, password: 'password123' }).expect(201);
  const token = s.body.token as string;
  const userId = s.body.user.id as string;
  await prisma.user.update({ where: { id: userId }, data: { sendSmsOnSos: true } });
  const put = await api().put('/api/v1/settings').set(auth(token)).send({ personalInfo: { fullName: `Owner ${label}`, bloodType: BLOOD, allergies: ALLERGY }, trustedContacts: [{ name: 'Maya', phone: '+923001234500' }] }).expect(200);
  const contactId = put.body.trustedContacts[0].id as string;
  const inv = await api().post(`/api/v1/trusted-contacts/${contactId}/invite`).set(auth(token)).expect(201);
  const c = await api().post('/api/v1/auth/signup').send({ name: `Contact ${label}`, email: `${RUN}_${label}_c@example.com`, password: 'password123' }).expect(201);
  await api().post(`${inv.body.path}/claim`).set(auth(c.body.token)).expect(200);
  return { token, userId, contactId, contact: { token: c.body.token as string, userId: c.body.user.id as string } };
}
const sos = (token: string, b: Record<string, unknown> = {}) =>
  api().post('/api/v1/sos').set(auth(token)).set('Idempotency-Key', `k-${randomUUID()}`).send({ triggerType: 'manual', triggeredAt: new Date().toISOString(), ...b });
const share = (o: { token: string; contactId: string }, fields: string[]) => api().put(`/api/v1/profile/sharing/${o.contactId}`).set(auth(o.token)).send({ fields });
const read = (token: string, incidentId: string) => api().get(`/api/v1/incidents/${incidentId}/profile`).set(auth(token));

/** The state of the world in which the profile MAY be read: an incident in market PK, the contact really alerted, and responding. */
async function alertedAndResponding(o: Awaited<ReturnType<typeof setup>>) {
  const made = await sos(o.token).expect(201);
  const id = made.body.id as string;
  await prisma.emergencyIncident.update({ where: { id }, data: { regionProfileId: 'PK' } });
  await prisma.notificationAttempt.updateMany({ where: { incidentId: id, recipientId: o.contactId }, data: { sentAt: new Date() } });
  await api().post(`/api/v1/incidents/${id}/ack`).set(auth(o.contact.token)).expect(200);
  return id;
}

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
  app.get(NotificationQueue).setHandlers({ send: async () => {}, expire: async () => {}, receipts: async () => {} });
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

describe('off until a market is switched on', () => {
  it('does not exist: every route is a 404, and nothing is read even when everything else holds', async () => {
    const o = await setup('off');
    await share(o, ['bloodType']).expect(200); // on, to set up the strictest case
    const id = await alertedAndResponding(o);
    await read(o.contact.token, id).expect(200);
    delete process.env.PROFILE_SHARING_REGIONS;
    await share(o, ['bloodType']).expect(404);
    await api().get('/api/v1/profile/sharing').set(auth(o.token)).expect(404);
    await api().get('/api/v1/profile/access').set(auth(o.token)).expect(404);
    await read(o.contact.token, id).expect(404);
    process.env.PROFILE_SHARING_REGIONS = 'US'; // a different market is not this one
    await read(o.contact.token, id).expect(404);
  });
});

describe('the rules', () => {
  it('rule 1: default is nobody. A contact who is alerted and responding sees nothing until a grant', async () => {
    const o = await setup('default');
    const id = await alertedAndResponding(o);
    await read(o.contact.token, id).expect(404);
  });

  it('rule 4: per field. Granting blood type shares blood type and not the allergy', async () => {
    const o = await setup('field');
    await share(o, ['bloodType']).expect(200);
    const id = await alertedAndResponding(o);
    const r = await read(o.contact.token, id).expect(200);
    expect(r.body.fields).toEqual([{ field: 'bloodType', value: BLOOD, enteredAt: expect.any(String) }]);
    expect(r.body.notVerified).toBe(true);
    expect(JSON.stringify(r.body)).not.toContain(ALLERGY);
  });

  it('rule 3: only after THIS contact pressed "I\'m responding", and not after they withdraw', async () => {
    const o = await setup('resp');
    await share(o, ['bloodType', 'allergies']).expect(200);
    const made = await sos(o.token).expect(201);
    const id = made.body.id as string;
    await prisma.emergencyIncident.update({ where: { id }, data: { regionProfileId: 'PK' } });
    await prisma.notificationAttempt.updateMany({ where: { incidentId: id, recipientId: o.contactId }, data: { sentAt: new Date() } });
    await read(o.contact.token, id).expect(404); // alerted, not yet responding
    await api().post(`/api/v1/incidents/${id}/ack`).set(auth(o.contact.token)).expect(200);
    await read(o.contact.token, id).expect(200);
    await api().post(`/api/v1/incidents/${id}/unack`).set(auth(o.contact.token)).expect(200);
    await read(o.contact.token, id).expect(404);
  });

  it('rule 3: someone else\'s response does not open it (a link holder or another contact sets the state, not this contact)', async () => {
    const o = await setup('other');
    await share(o, ['bloodType']).expect(200);
    const made = await sos(o.token).expect(201);
    const id = made.body.id as string;
    await prisma.emergencyIncident.update({ where: { id }, data: { regionProfileId: 'PK', state: 'ACKNOWLEDGED', acknowledgedAt: new Date() } });
    await prisma.notificationAttempt.updateMany({ where: { incidentId: id, recipientId: o.contactId }, data: { sentAt: new Date() } });
    await read(o.contact.token, id).expect(404);
  });

  it('rule 3: a contact who was never alerted gets nothing', async () => {
    const o = await setup('unalerted');
    await share(o, ['bloodType']).expect(200);
    const made = await sos(o.token).expect(201);
    const id = made.body.id as string;
    await prisma.emergencyIncident.update({ where: { id }, data: { regionProfileId: 'PK' } });
    await prisma.notificationAttempt.deleteMany({ where: { incidentId: id } }).catch(() => undefined);
    await api().post(`/api/v1/incidents/${id}/ack`).set(auth(o.contact.token)).expect(200);
    await prisma.notificationAttempt.updateMany({ where: { incidentId: id }, data: { sentAt: null, deliveredAt: null, acknowledgedAt: null } });
    await read(o.contact.token, id).expect(404);
  });

  it('rule 3: a stranger, the owner themself, and a rehearsal all get the same 404', async () => {
    const o = await setup('who');
    const stranger = await setup('who_x');
    await share(o, ['bloodType']).expect(200);
    const id = await alertedAndResponding(o);
    await read(stranger.token, id).expect(404);
    await read(o.token, id).expect(404);
    await read(o.contact.token, randomUUID()).expect(404);
    const practice = await sos(o.token, { mode: 'practice' }).expect(201);
    await prisma.emergencyIncident.update({ where: { id: practice.body.id }, data: { regionProfileId: 'PK' } });
    await read(o.contact.token, practice.body.id).expect(404);
  });

  it('rule 3: ends a short while after the incident closes, and never opens for a cancelled alert', async () => {
    const o = await setup('tail');
    await share(o, ['bloodType']).expect(200);
    const id = await alertedAndResponding(o);
    await prisma.emergencyIncident.update({ where: { id }, data: { state: 'CLOSED', closedAt: new Date(Date.now() - 60_000) } });
    await read(o.contact.token, id).expect(200);
    await prisma.emergencyIncident.update({ where: { id }, data: { closedAt: new Date(Date.now() - 3 * 60 * 60_000) } });
    await read(o.contact.token, id).expect(404);
    await prisma.emergencyIncident.update({ where: { id }, data: { state: 'CANCELLED', closedAt: new Date() } });
    await read(o.contact.token, id).expect(404);
  });

  it('rule 5: revoking is instant, and sends nobody anything', async () => {
    const o = await setup('revoke');
    await share(o, ['bloodType', 'allergies']).expect(200);
    const id = await alertedAndResponding(o);
    await read(o.contact.token, id).expect(200);
    const mine = { incident: { userId: o.userId } };
    const before = await prisma.notificationAttempt.count({ where: mine });
    await api().delete('/api/v1/profile/sharing').set(auth(o.token)).expect(204);
    await read(o.contact.token, id).expect(404);
    expect(await prisma.notificationAttempt.count({ where: mine })).toBe(before); // no message, to the contact or anyone
    expect((await api().get('/api/v1/profile/sharing').set(auth(o.token)).expect(200)).body.sharing).toEqual([]);
  });

  it('rule 5: replacing the set with fewer fields drops the rest at once', async () => {
    const o = await setup('replace');
    await share(o, ['bloodType', 'allergies']).expect(200);
    await share(o, ['allergies']).expect(200);
    const id = await alertedAndResponding(o);
    const r = await read(o.contact.token, id).expect(200);
    expect(r.body.fields.map((f: { field: string }) => f.field)).toEqual(['allergies']);
    await share(o, []).expect(200);
    await read(o.contact.token, id).expect(404);
  });

  it('only a linked contact who has agreed can be granted anything', async () => {
    const o = await setup('grant');
    await share({ token: o.token, contactId: randomUUID() }, ['bloodType']).expect(404);
    const put = await api().put('/api/v1/settings').set(auth(o.token)).send({ trustedContacts: [{ id: o.contactId, name: 'Maya', phone: '+923001234500' }, { name: 'Nobody', phone: '+923001234501' }] }).expect(200);
    const nobody = put.body.trustedContacts.find((c: { name: string }) => c.name === 'Nobody').id;
    await share({ token: o.token, contactId: nobody }, ['bloodType']).expect(404);
    await api().put(`/api/v1/profile/sharing/${o.contactId}`).set(auth(o.token)).send({ fields: ['bloodType', 'photoOfMyId'] }).expect(400);
  });

  it('rule 6: every read is logged for the owner with field NAMES, never values', async () => {
    const o = await setup('log');
    await share(o, ['bloodType', 'allergies']).expect(200);
    const id = await alertedAndResponding(o);
    await read(o.contact.token, id).expect(200);
    const log = (await api().get('/api/v1/profile/access').set(auth(o.token)).expect(200)).body;
    expect(log.reads).toHaveLength(1);
    expect(log.reads[0]).toMatchObject({ incidentId: id, fields: ['bloodType', 'allergies'] });
    expect(JSON.stringify(log)).not.toContain(ALLERGY);
    expect(JSON.stringify(await prisma.profileAccess.findMany())).not.toContain(ALLERGY);
    await expect(prisma.profileAccess.updateMany({ data: { fields: [] } })).rejects.toThrow(/append-only/);
  });
});

describe('rule 7: when it was entered', () => {
  it('records when a value CHANGED: re-saving the same value keeps its date, a new value moves it, clearing removes it', async () => {
    const o = await setup('dates');
    const at = async () => (await prisma.user.findUniqueOrThrow({ where: { id: o.userId }, select: { bloodTypeEnteredAt: true, allergiesEnteredAt: true } }));
    const first = await at();
    expect(first.bloodTypeEnteredAt).toBeInstanceOf(Date);
    await new Promise(r => setTimeout(r, 20));
    const save = (info: Record<string, string>) => api().put('/api/v1/settings').set(auth(o.token)).send({ personalInfo: { fullName: 'X', ...info } }).expect(200);
    await save({ bloodType: BLOOD, allergies: ALLERGY }); // the same
    expect((await at()).bloodTypeEnteredAt).toEqual(first.bloodTypeEnteredAt);
    await save({ bloodType: 'O+' }); // changed; allergies not sent, so untouched
    const second = await at();
    expect(second.bloodTypeEnteredAt!.getTime()).toBeGreaterThan(first.bloodTypeEnteredAt!.getTime());
    expect(second.allergiesEnteredAt).toEqual(first.allergiesEnteredAt);
    await save({ allergies: '' });
    expect((await at()).allergiesEnteredAt).toBeNull();
  });
});

describe('the owner\'s own re-check', () => {
  it('settings say when each value was last changed, and "still right" moves only the dates of values that are set', async () => {
    const o = await setup('confirm');
    const get = async () => (await api().get('/api/v1/settings').set(auth(o.token)).expect(200)).body;
    const first = (await get()).medicalEnteredAt;
    expect(first.bloodType).toEqual(expect.any(String));
    // an old value, and one that is empty
    await prisma.user.update({ where: { id: o.userId }, data: { bloodTypeEnteredAt: new Date(Date.now() - 400 * 86_400_000), allergies: null, allergiesEnteredAt: null } });
    const old = (await get()).medicalEnteredAt;
    expect(Date.parse(old.bloodType)).toBeLessThan(Date.now() - 300 * 86_400_000);
    expect(old.allergies).toBeNull();
    const after = (await api().post('/api/v1/settings/medical/confirm').set(auth(o.token)).expect(200)).body;
    expect(Date.now() - Date.parse(after.medicalEnteredAt.bloodType)).toBeLessThan(60_000);
    expect(after.medicalEnteredAt.allergies).toBeNull(); // nothing set, nothing confirmed
    expect(after.personalInfo.bloodType).toBe(BLOOD); // no value changed
    await api().post('/api/v1/settings/medical/confirm').expect(401);
  });

  it('sending the read-only dates back is refused, so the client must not (the api-client strips them)', async () => {
    const o = await setup('echo');
    await api().put('/api/v1/settings').set(auth(o.token)).send({ medicalEnteredAt: { bloodType: null, allergies: null } }).expect(400);
  });
});

describe('the real app path', () => {
  it('"I\'m responding" pressed on the push alert (the device receipt) is what opens it, and the receipt names the incident', async () => {
    const o = await setup('receipt');
    await api().post('/api/v1/devices').set(auth(o.contact.token)).send({ platform: 'android', osVersion: '14', pushToken: `ExponentPushToken[${randomUUID()}]` }).expect(201);
    await share(o, ['bloodType']).expect(200);
    const made = await sos(o.token).expect(201);
    const id = made.body.id as string;
    await prisma.emergencyIncident.update({ where: { id }, data: { regionProfileId: 'PK' } });
    const attempt = await prisma.notificationAttempt.findFirstOrThrow({ where: { incidentId: id, recipientId: o.contactId, channel: 'push' } });
    await prisma.notificationAttempt.update({ where: { id: attempt.id }, data: { sentAt: new Date() } });
    await read(o.contact.token, id).expect(404);
    const r = await api().post(`/api/v1/notifications/${attempt.id}/receipt`).set(auth(o.contact.token)).send({ kind: 'delivered' }).expect(200);
    expect(r.body.incidentId).toBe(id);
    await read(o.contact.token, id).expect(404); // delivered is not responding
    await api().post(`/api/v1/notifications/${attempt.id}/receipt`).set(auth(o.contact.token)).send({ kind: 'acknowledged' }).expect(200);
    await read(o.contact.token, id).expect(200);
  });
});

describe('the value is nowhere else', () => {
  it('is in no incident view, history, timeline, export, journey page, or the contact\'s ack', async () => {
    const o = await setup('leak');
    await share(o, ['bloodType', 'allergies']).expect(200);
    const id = await alertedAndResponding(o);
    await read(o.contact.token, id).expect(200);
    const outputs = [
      (await api().get(`/api/v1/incidents/${id}`).set(auth(o.token))).text,
      (await api().get('/api/v1/incidents').set(auth(o.token))).text,
      (await api().get(`/api/v1/incidents/${id}/timeline`).set(auth(o.token))).text,
      (await api().post(`/api/v1/incidents/${id}/export`).set(auth(o.token)).send({ format: 'csv', password: 'password123' })).text,
      (await api().post(`/api/v1/incidents/${id}/export`).set(auth(o.token)).send({ format: 'json', password: 'password123' })).text,
      (await api().post(`/api/v1/incidents/${id}/ack`).set(auth(o.contact.token))).text,
      (await api().get('/api/v1/profile/sharing').set(auth(o.token))).text,
      JSON.stringify(await prisma.incidentEvent.findMany({ where: { incidentId: id } })),
      JSON.stringify(await prisma.notificationAttempt.findMany({ where: { incidentId: id } })),
      JSON.stringify(await prisma.auditLog.findMany({ where: { actorId: o.userId } })),
    ];
    for (const out of outputs) { expect(out).not.toContain(ALLERGY); expect(out).not.toContain(`"${BLOOD}"`); }
  });

  it('is encrypted in the database', async () => {
    const o = await setup('enc');
    const row = await prisma.user.findUnique({ where: { id: o.userId }, select: { bloodType: true, allergies: true } });
    expect(row?.allergies).not.toContain(ALLERGY);
    expect(row?.bloodType).not.toBe(BLOOD);
  });
});
