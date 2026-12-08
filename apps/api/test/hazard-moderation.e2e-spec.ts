/**
 * Anti-abuse for hazard reports (docs/specs/HAZARD_MODERATION.md, PREV-6) against real Postgres and the real HTTP pipeline: new accounts cannot take part, no free text, no people-behaviour types,
 * limits, duplicates, confirmations that must be near, and flags that hide.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { getOptionsToken } from '@nestjs/throttler';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { HAZARD_CREATE_PER_HOUR, HAZARD_HIDE_AT_FLAGS } from '@lumo/safety-domain';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';

const RUN = `hm_${Date.now()}_${randomUUID().slice(0, 6)}`;
let app: INestApplication;
let prisma: PrismaClient;
const api = () => request(app.getHttpServer());
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
const DEG = 111_320;
let seq = 0;

/** An account, optionally backdated so it is old enough to take part. */
async function account(label: string, o: { old?: boolean } = { old: true }) {
  const s = await api().post('/api/v1/auth/signup').send({ name: `HM ${label}`, email: `${RUN}_${label}_${seq++}@example.com`, password: 'password123' }).expect(201);
  if (o.old !== false) await prisma.user.update({ where: { id: s.body.user.id }, data: { createdAt: new Date(Date.now() - 10 * 24 * 3600_000) } });
  return { token: s.body.token as string, id: s.body.user.id as string };
}
const report = (token: string, lat: number, lng: number, extra: Record<string, unknown> = {}) =>
  api().post('/api/v1/hazard-reports').set(auth(token)).send({ type: 'POOR_LIGHTING', latitude: lat, longitude: lng, ...extra });
const nearbyIds = async (token: string, lat: number, lng: number) =>
  (await api().get('/api/v1/hazard-reports/nearby').set(auth(token)).query({ lat, lng, radiusM: 500 }).expect(200)).body.reports.map((r: { id: string }) => r.id);

beforeAll(async () => {
  prisma = new PrismaClient();
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(getOptionsToken()).useValue([{ name: 'short', ttl: 1000, limit: 1_000_000 }])
    .compile();
  app = moduleRef.createNestApplication();
  configureApp(app);
  await app.init();
});

afterAll(async () => {
  const users = await prisma.user.findMany({ where: { email: { startsWith: RUN } }, select: { id: true } });
  await prisma.hazardReport.deleteMany({ where: { userId: { in: users.map((u) => u.id) } } });
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SET LOCAL lumo.erasure = 'on'`;
    await tx.user.deleteMany({ where: { email: { startsWith: RUN } } });
  });
  await prisma.$disconnect();
  await app.close();
});

describe('who may report', () => {
  it('a NEW account cannot report, and is told how long to wait', async () => {
    const n = await account('new', { old: false });
    const r = await report(n.token, -30.001, 20.001).expect(403);
    expect(JSON.stringify(r.body)).toMatch(/too new.*3 days/);
  });

  it('refuses free text and the people-behaviour types with a 400, never silently', async () => {
    const a = await account('types');
    await report(a.token, -30.002, 20.002, { description: 'Pat sells stolen goods' }).expect(400);
    for (const type of ['THEFT_REPORTED', 'HARASSMENT_REPORTED', 'AGGRESSION_REPORTED']) await report(a.token, -30.003, 20.003, { type }).expect(400);
    const ok = await report(a.token, -30.004, 20.004).expect(201);
    expect(ok.body).not.toHaveProperty('description');
    const row = await prisma.hazardReport.findUniqueOrThrow({ where: { id: ok.body.id } });
    expect(row.description).toBe('');
  });
});

describe('limits and duplicates', () => {
  it('stops one account reporting more than the hourly limit', async () => {
    const a = await account('limit');
    for (let i = 0; i < HAZARD_CREATE_PER_HOUR; i++) await report(a.token, -31 - i * 0.01, 21).expect(201);
    const r = await report(a.token, -32, 22).expect(429);
    expect(JSON.stringify(r.body)).toMatch(/Try again later/);
  });

  it('does not create the same observation twice: it returns the existing report to confirm instead', async () => {
    const a = await account('dup_a');
    const b = await account('dup_b');
    const first = await report(a.token, -33.0, 23.0).expect(201);
    const again = await report(b.token, -33.0 + 20 / DEG, 23.0).expect(409); // 20 m away
    expect(again.body).toMatchObject({ mine: false, existing: { id: first.body.id } });
    expect(again.body.message).toMatch(/confirm it instead/);
    const mine = await report(a.token, -33.0, 23.0).expect(409);
    expect(mine.body).toMatchObject({ mine: true });
    // A different type at the same place is a different observation.
    await report(b.token, -33.0, 23.0, { type: 'OBSTRUCTED_PATH' }).expect(201);
    // Far enough away is a different place.
    await report(b.token, -33.0 + 200 / DEG, 23.0).expect(201);
  });
});

describe('confirming', () => {
  it('needs an old enough account that is NEAR the place, and the reporter cannot confirm their own', async () => {
    const owner = await account('c_owner');
    const near = await account('c_near');
    const fresh = await account('c_fresh', { old: false });
    const r = await report(owner.token, -34.0, 24.0).expect(201);
    const at = (lat: number, lng: number) => ({ latitude: lat, longitude: lng });
    await api().post(`/api/v1/hazard-reports/${r.body.id}/confirm`).set(auth(owner.token)).send(at(-34.0, 24.0)).expect(409);
    await api().post(`/api/v1/hazard-reports/${r.body.id}/confirm`).set(auth(fresh.token)).send(at(-34.0, 24.0)).expect(403);
    await api().post(`/api/v1/hazard-reports/${r.body.id}/confirm`).set(auth(near.token)).send(at(-34.0 + 2000 / DEG, 24.0)).expect(403); // 2 km away
    await api().post(`/api/v1/hazard-reports/${r.body.id}/confirm`).set(auth(near.token)).send({}).expect(400); // no position, no confirmation
    const ok = await api().post(`/api/v1/hazard-reports/${r.body.id}/confirm`).set(auth(near.token)).send(at(-34.0 + 100 / DEG, 24.0)).expect(201);
    expect(ok.body.confirmationCount).toBe(1);
    await api().post(`/api/v1/hazard-reports/${r.body.id}/confirm`).set(auth(near.token)).send(at(-34.0, 24.0)).expect(409); // once only
    // The position is not kept anywhere on the confirmation.
    const conf = await prisma.hazardConfirmation.findFirstOrThrow({ where: { reportId: r.body.id } });
    expect(Object.keys(conf).sort()).toEqual(['createdAt', 'id', 'reportId', 'userId']);
  });
});

describe('flagging', () => {
  it('hides a report at three DIFFERENT people, never tells the flagger, never deletes it, and a hidden report cannot be confirmed', async () => {
    const owner = await account('f_owner');
    const lat = -35.0, lng = 25.0;
    const r = await report(owner.token, lat, lng).expect(201);
    const viewer = await account('f_viewer');
    expect(await nearbyIds(viewer.token, lat, lng)).toContain(r.body.id);

    await api().post(`/api/v1/hazard-reports/${r.body.id}/flag`).set(auth(owner.token)).send({ reason: 'inaccurate' }).expect(409); // not your own
    for (let i = 0; i < HAZARD_HIDE_AT_FLAGS; i++) {
      const f = await account(`f_${i}`);
      const res = await api().post(`/api/v1/hazard-reports/${r.body.id}/flag`).set(auth(f.token)).send({ reason: 'abusive' }).expect(200);
      expect(res.body).toEqual({ flagged: true }); // the same answer whether or not it hid
      if (i === 0) await api().post(`/api/v1/hazard-reports/${r.body.id}/flag`).set(auth(f.token)).send({ reason: 'abusive' }).expect(409); // once each
    }
    expect(await nearbyIds(viewer.token, lat, lng)).not.toContain(r.body.id);
    expect((await api().get('/api/v1/hazard-reports').set(auth(viewer.token)).expect(200)).body.map((x: { id: string }) => x.id)).not.toContain(r.body.id);
    const row = await prisma.hazardReport.findUniqueOrThrow({ where: { id: r.body.id } });
    expect(row.moderation).toBe('HIDDEN'); // kept for review, not deleted
    await api().post(`/api/v1/hazard-reports/${r.body.id}/confirm`).set(auth(viewer.token)).send({ latitude: lat, longitude: lng }).expect(404);
  });

  it('a flag carries a reason from a fixed list only, and a new account cannot flag', async () => {
    const owner = await account('g_owner');
    const r = await report(owner.token, -36.0, 26.0).expect(201);
    const f = await account('g_flagger');
    await api().post(`/api/v1/hazard-reports/${r.body.id}/flag`).set(auth(f.token)).send({ reason: 'he is a thief' }).expect(400);
    await api().post(`/api/v1/hazard-reports/${r.body.id}/flag`).set(auth(f.token)).send({}).expect(400);
    const fresh = await account('g_fresh', { old: false });
    await api().post(`/api/v1/hazard-reports/${r.body.id}/flag`).set(auth(fresh.token)).send({ reason: 'abusive' }).expect(403);
  });
});

describe('what is served', () => {
  it('never serves an old report about what people did, or any free text', async () => {
    const a = await account('s_a');
    const old = await prisma.hazardReport.create({ data: { type: 'HARASSMENT_REPORTED', description: 'Pat the shopkeeper', latitude: -37.0, longitude: 27.0, expiresAt: new Date(Date.now() + 86_400_000), userId: a.id } });
    const mine = await prisma.hazardReport.create({ data: { type: 'POOR_LIGHTING', description: 'Pat the shopkeeper again', latitude: -37.0005, longitude: 27.0, expiresAt: new Date(Date.now() + 86_400_000), userId: a.id } });
    const v = await account('s_viewer');
    const ids = await nearbyIds(v.token, -37.0, 27.0);
    expect(ids).toContain(mine.id);
    expect(ids).not.toContain(old.id);
    const body = JSON.stringify((await api().get('/api/v1/hazard-reports/nearby').set(auth(v.token)).query({ lat: -37.0, lng: 27.0 }).expect(200)).body);
    expect(body).not.toContain('Pat');
    expect(body).not.toContain('description');
  });
});
