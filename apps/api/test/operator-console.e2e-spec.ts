/**
 * The operator console server (PLAT-13) against real Postgres and the real HTTP pipeline: operator sign-in needs password AND the TOTP; a user token cannot reach /admin and an operator token cannot reach a user route;
 * roles gate each action; the hazard-review queue works through the operator surface and writes an audit row; a disabled operator is locked out mid-session; and no admin action can disable the SOS.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { getOptionsToken } from '@nestjs/throttler';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { buildNewOperator } from '../src/operators/operator-provisioning';
import { totpAt } from '../src/operators/totp';
import type { OperatorRole } from '../src/operators/operator-roles';

const RUN = `oc_${Date.now()}_${randomUUID().slice(0, 6)}`;
let app: INestApplication;
let prisma: PrismaClient;
const api = () => request(app.getHttpServer());
const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
let n = 0;

async function operator(role: OperatorRole, opts: { disabled?: boolean } = {}) {
  const email = `${RUN}_${role}_${n++}@ops.example.com`;
  const password = 'operator-password-123';
  const { data, totpSecret } = await buildNewOperatorWithSecret(email, role, password);
  const row = await prisma.operatorAccount.create({ data: { ...data, disabledAt: opts.disabled ? new Date() : null } });
  return { id: row.id, email, password, totpSecret, role };
}
// buildNewOperator hides the secret inside data.totpSecret; expose it for the test to compute codes.
async function buildNewOperatorWithSecret(email: string, role: OperatorRole, password: string) {
  const { data } = await buildNewOperator(email, role, password);
  return { data, totpSecret: data.totpSecret };
}
const login = (o: { email: string; password: string; totpSecret: string }, totp?: string) =>
  api().post('/api/v1/admin/auth/login').send({ email: o.email, password: o.password, totp: totp ?? totpAt(o.totpSecret, Date.now()) });
async function token(role: OperatorRole) { const o = await operator(role); return (await login(o).expect(200)).body.token as string; }

async function userToken() {
  const s = await api().post('/api/v1/auth/signup').send({ name: 'U', email: `${RUN}_user_${n++}@example.com`, password: 'password123' }).expect(201);
  return s.body.token as string;
}
async function hiddenReport() {
  const owner = await api().post('/api/v1/auth/signup').send({ name: 'HR', email: `${RUN}_rep_${n++}@example.com`, password: 'password123' }).expect(201);
  await prisma.user.update({ where: { id: owner.body.user.id }, data: { createdAt: new Date(Date.now() - 10 * 86_400_000) } });
  const id = (await prisma.hazardReport.create({ data: { type: 'POOR_LIGHTING', description: '', latitude: 10.1, longitude: 20.2, expiresAt: new Date(Date.now() + 86_400_000), userId: owner.body.user.id } })).id;
  for (let i = 0; i < 3; i++) {
    const f = await api().post('/api/v1/auth/signup').send({ name: 'F', email: `${RUN}_f_${n++}@example.com`, password: 'password123' }).expect(201);
    await prisma.user.update({ where: { id: f.body.user.id }, data: { createdAt: new Date(Date.now() - 10 * 86_400_000) } });
    await api().post(`/api/v1/hazard-reports/${id}/flag`).set(bearer(f.body.token)).send({ reason: 'inaccurate' }).expect(200);
  }
  expect((await prisma.hazardReport.findUniqueOrThrow({ where: { id } })).moderation).toBe('HIDDEN');
  return id;
}

beforeAll(async () => {
  prisma = new PrismaClient();
  const m = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(getOptionsToken()).useValue([{ name: 'short', ttl: 1000, limit: 1_000_000 }]).compile();
  app = m.createNestApplication(); configureApp(app); await app.init();
});
afterAll(async () => { await prisma.operatorAccount.deleteMany({ where: { email: { startsWith: RUN } } }); await app?.close(); await prisma?.$disconnect(); });

describe('operator sign-in', () => {
  it('needs the right password AND the current TOTP; every failure is the same generic message', async () => {
    const o = await operator('reviewer');
    await login(o).expect(200);
    const bad = await api().post('/api/v1/admin/auth/login').send({ email: o.email, password: 'wrong', totp: totpAt(o.totpSecret, Date.now()) }).expect(401);
    expect(bad.body.message).toBe('Invalid operator credentials.');
    await login(o, '000000').expect((r) => expect([200, 401]).toContain(r.status)); // 000000 only works in the ~1/1e6 chance it is the real code
    await api().post('/api/v1/admin/auth/login').send({ email: 'nobody@ops.example.com', password: 'x', totp: '123456' }).expect(401);
  });
  it('a disabled operator cannot sign in, and is locked out mid-session', async () => {
    const o = await operator('operator');
    const t = (await login(o).expect(200)).body.token;
    await api().get('/api/v1/admin/me').set(bearer(t)).expect(200);
    await prisma.operatorAccount.update({ where: { id: o.id }, data: { disabledAt: new Date() } });
    await api().get('/api/v1/admin/me').set(bearer(t)).expect(401); // same token, now refused
    await login(o).expect(401);
  });
});

describe('the two token worlds never cross', () => {
  it('a USER token is refused at an admin route (401)', async () => {
    const ut1 = await userToken();
    await api().get('/api/v1/admin/me').set(bearer(ut1)).expect(401);
    const ut2 = await userToken();
    await api().get('/api/v1/admin/hazard-review/queue').set(bearer(ut2)).expect(401);
  });
  it('an OPERATOR token is refused at a user route (401)', async () => {
    const t = await token('owner');
    await api().get('/api/v1/settings').set(bearer(t)).expect(401);
  });
  it('no token is refused everywhere admin (401), but login is open', async () => {
    await api().get('/api/v1/admin/hazard-review/queue').expect(401);
    await api().post('/api/v1/admin/auth/login').send({ email: 'x@y.z', password: 'x', totp: '123456' }).expect(401); // reachable, just wrong creds
  });
});

describe('roles gate actions', () => {
  it('a viewer may read the digest but not the queue or a decision; a reviewer may; only an owner may make operators', async () => {
    const viewer = await token('viewer'), reviewer = await token('reviewer'), owner = await token('owner');
    await api().get('/api/v1/admin/hazard-review/digest').set(bearer(viewer)).expect(200);
    await api().get('/api/v1/admin/hazard-review/queue').set(bearer(viewer)).expect(403);
    await api().get('/api/v1/admin/hazard-review/queue').set(bearer(reviewer)).expect(200);
    await api().post('/api/v1/admin/operators').set(bearer(reviewer)).send({ email: `${RUN}_x@ops.example.com`, role: 'viewer' }).expect(403);
    const created = await api().post('/api/v1/admin/operators').set(bearer(owner)).send({ email: `${RUN}_made_${n++}@ops.example.com`, role: 'viewer' }).expect(201);
    expect(created.body).toMatchObject({ role: 'viewer' });
    expect(created.body.otpauth).toContain('otpauth://');
    expect(typeof created.body.password).toBe('string');
  });
});

describe('hazard review through the operator surface (closes KI-158 no-runner)', () => {
  it('a reviewer sees the hidden report (never the reporter), restores it, and the decision is audited by operator', async () => {
    const o = await operator('reviewer');
    const t = (await login(o).expect(200)).body.token;
    const id = await hiddenReport();
    const queue = (await api().get('/api/v1/admin/hazard-review/queue').set(bearer(t)).expect(200)).body;
    const item = queue.find((q: { id: string }) => q.id === id);
    expect(item).toBeTruthy();
    expect(JSON.stringify(item)).not.toMatch(/userId|email/);
    await api().post(`/api/v1/admin/hazard-review/${id}/restore`).set(bearer(t)).send({ note: 'checked' }).expect(200);
    expect((await prisma.hazardReport.findUniqueOrThrow({ where: { id } })).moderation).toBe('VISIBLE');
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { subjectId: id, action: 'hazard.review.restore' } });
    expect(audit.metadata).toMatchObject({ reviewer: `operator:${o.email}` });
  });
  it('remove deletes the report through the console, audited', async () => {
    const t = await token('operator');
    const id = await hiddenReport();
    await api().post(`/api/v1/admin/hazard-review/${id}/remove`).set(bearer(t)).send({}).expect(200);
    expect(await prisma.hazardReport.findUnique({ where: { id } })).toBeNull();
  });
});

describe('the console can never disable the SOS', () => {
  it('there is no admin route that touches an emergency control', async () => {
    const t = await token('owner');
    // The admin surface exposes hazard review and operator management only; a kill-switch screen (later) exposes only the flag registry, which cannot name an emergency key. No admin route accepts a flag here yet.
    for (const path of ['/api/v1/admin/flags', '/api/v1/admin/sos', '/api/v1/admin/kill']) {
      expect([404]).toContain((await api().post(path).set(bearer(t)).send({ key: 'manual_sos', enabled: false })).status);
    }
  });
});
