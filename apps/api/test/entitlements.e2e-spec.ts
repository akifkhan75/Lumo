/** Plans and entitlements (PLAT-10) against real Postgres: Free by default, the summary says what is and is not included and that help is free, a manual grant works and lapses to Free, and the contact limit limits GROWTH only and only when enforcement is on. */
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { getOptionsToken } from '@nestjs/throttler';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { NotificationQueue } from '../src/notifications/queue';

// The alert queue must be running for an SOS to be accepted; its handlers are empty here (what the queue then does is tested elsewhere).
process.env.NOTIFICATIONS_QUEUE = 'on';
process.env.NOTIFICATIONS_QUEUE_SCHEMA = 'pgboss_entitlements_e2e';
const RUN = `en_${Date.now()}_${randomUUID().slice(0, 6)}`;
let app: INestApplication;
let prisma: PrismaClient;
const api = () => request(app.getHttpServer());
let n = 0;
const account = async () => {
  const s = await api().post('/api/v1/auth/signup').send({ name: `EN ${n}`, email: `${RUN}_${n++}@example.com`, password: 'password123' }).expect(201);
  return { token: s.body.token as string, id: s.body.user.id as string, auth: { Authorization: `Bearer ${s.body.token}` } };
};
const contacts = (k: number) => Array.from({ length: k }, (_, i) => ({ name: `C${i}`, phone: `+1415555${String(1000 + i)}` }));
const save = (a: { auth: Record<string, string> }, k: number) => api().put('/api/v1/settings').set(a.auth).send({ trustedContacts: contacts(k) });

beforeAll(async () => {
  prisma = new PrismaClient();
  const m = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(getOptionsToken()).useValue([{ name: 'short', ttl: 1000, limit: 1_000_000 }]).compile();
  app = m.createNestApplication(); configureApp(app); await app.init();
  app.get(NotificationQueue).setHandlers({ send: async () => {}, expire: async () => {}, receipts: async () => {}, step: async () => {}, countdown: async () => {}, fallback: async () => {}, session: async () => {}, sweep: async () => {} });
});
afterEach(() => { delete process.env.ENTITLEMENTS_ENFORCE; });
afterAll(async () => { await app?.close(); await prisma?.$disconnect(); });

describe('entitlements', () => {
  it('needs a signed-in user; a new account is on Free with no purchase possible', async () => {
    await api().get('/api/v1/entitlements').expect(401);
    const a = await account();
    const r = (await api().get('/api/v1/entitlements').set(a.auth).expect(200)).body;
    expect(r).toMatchObject({ plan: 'free', planLabel: 'Lumo Free', enforced: false, limits: { trustedContacts: 3 }, billing: { provider: 'none', canPurchase: false } });
    expect(r.features).toEqual([]);
    expect(r.notIncluded.length).toBeGreaterThan(5);
    expect(r.alwaysFree).toMatch(/never behind a plan/);
    expect(r.alwaysFree).toMatch(/SOS button/);
  });

  it('a manual grant makes the plan effective; an expired one is Free again; there is no route to buy or change a plan', async () => {
    const a = await account();
    await prisma.subscription.create({ data: { userId: a.id, plan: 'plus', status: 'active', provider: 'manual', currentPeriodEnd: new Date(Date.now() + 86_400_000) } });
    let r = (await api().get('/api/v1/entitlements').set(a.auth).expect(200)).body;
    expect(r).toMatchObject({ plan: 'plus', limits: { trustedContacts: null } });
    expect(r.features.map((f: { key: string }) => f.key)).toContain('route_deviation');
    await prisma.subscription.update({ where: { userId: a.id }, data: { currentPeriodEnd: new Date(Date.now() - 1000) } });
    r = (await api().get('/api/v1/entitlements').set(a.auth).expect(200)).body;
    expect(r.plan).toBe('free');
    for (const verb of ['post', 'put', 'patch', 'delete'] as const) expect([404, 405]).toContain((await (api() as any)[verb]('/api/v1/entitlements').set(a.auth).send({})).status);
  });

  it('with enforcement OFF (the default) nobody is limited: a Free account can save 5 contacts', async () => {
    const a = await account();
    await save(a, 5).expect(200);
    expect((await api().get('/api/v1/settings').set(a.auth).expect(200)).body.trustedContacts).toHaveLength(5);
  });

  it('with enforcement ON a Free account can reach 3 but is refused a 4th with a plain message and a code', async () => {
    process.env.ENTITLEMENTS_ENFORCE = 'true';
    const a = await account();
    await save(a, 3).expect(200);
    const r = await save(a, 4).expect(403);
    expect(r.body.message).toMatch(/Free includes 3 trusted contacts.*existing contacts are all still alerted/);
    expect(r.body.code ?? r.body.message).toBeTruthy();
    expect((await api().get('/api/v1/settings').set(a.auth).expect(200)).body.trustedContacts).toHaveLength(3);
  });

  it('with enforcement ON, someone who already has 5 keeps all 5, may shrink, and cannot grow; Plus can', async () => {
    const a = await account();
    await save(a, 5).expect(200); // before enforcement
    process.env.ENTITLEMENTS_ENFORCE = 'true';
    await save(a, 5).expect(200);
    await save(a, 6).expect(403);
    await save(a, 2).expect(200);
    const b = await account();
    await prisma.subscription.create({ data: { userId: b.id, plan: 'plus', status: 'active', provider: 'manual' } });
    await save(b, 8).expect(200);
  });

  it('a plan never affects the SOS: a Free account on an enforcing server can still raise one', async () => {
    process.env.ENTITLEMENTS_ENFORCE = 'true';
    const a = await account();
    const r = await api().post('/api/v1/sos').set({ ...a.auth, 'Idempotency-Key': `sos-${RUN}` }).send({ triggerType: 'manual', triggeredAt: new Date().toISOString(), countdownSeconds: 0 });
    expect([200, 201]).toContain(r.status);
  });
});
