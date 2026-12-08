/**
 * Refresh tokens (KI-4, docs/specs/SESSIONS.md) against real Postgres and the real HTTP pipeline.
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
import { FAMILY_MAX_AGE_MS, REFRESH_TTL_MS, REUSE_GRACE_MS, USED_KEEP_MS, hashRefreshToken } from '../src/auth/refresh-tokens';

const RUN = `rf_${Date.now()}_${randomUUID().slice(0, 6)}`;
let app: INestApplication;
let prisma: PrismaClient;
const api = () => request(app.getHttpServer());
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
const row = (token: string) => prisma.refreshToken.findUniqueOrThrow({ where: { tokenHash: hashRefreshToken(token) } });
const refresh = (refreshToken: string) => api().post('/api/v1/auth/refresh').send({ refreshToken });

async function signup(label: string) {
  const r = await api().post('/api/v1/auth/signup').send({ name: `Owner ${label}`, email: `${RUN}_${label}@example.com`, password: 'password123' }).expect(201);
  return { token: r.body.token as string, refreshToken: r.body.refreshToken as string, userId: r.body.user.id as string, email: `${RUN}_${label}@example.com` };
}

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
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SET LOCAL lumo.erasure = 'on'`;
    await tx.user.deleteMany({ where: { email: { startsWith: RUN } } });
  });
  await prisma.$disconnect();
  await app.close();
});

describe('signing in starts a session that can be renewed', () => {
  it('signup and login each return an access token AND a refresh token, and only a HASH of the refresh token is stored', async () => {
    const s = await signup('basic');
    expect(s.refreshToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const l = await api().post('/api/v1/auth/login').send({ email: s.email, password: 'password123' }).expect(200);
    expect(l.body.refreshToken).not.toBe(s.refreshToken);
    const stored = await prisma.refreshToken.findMany({ where: { userId: s.userId } });
    expect(stored).toHaveLength(2); // two logins, two families
    expect(new Set(stored.map((r) => r.familyId)).size).toBe(2);
    expect(JSON.stringify(stored)).not.toContain(s.refreshToken);
  });

  it('the access token is short-lived (an hour), and works until then', async () => {
    const s = await signup('ttl');
    const payload = JSON.parse(Buffer.from(s.token.split('.')[1], 'base64url').toString());
    expect(payload.exp - payload.iat).toBe(3600);
    await api().get('/api/v1/settings').set(auth(s.token)).expect(200);
  });
});

describe('refreshing', () => {
  it('trades a refresh token for a new pair without needing the access token, and the old refresh token is used up', async () => {
    const s = await signup('rotate');
    const r = await refresh(s.refreshToken).expect(200);
    expect(r.body.token).toEqual(expect.any(String));
    expect(r.body.refreshToken).not.toBe(s.refreshToken);
    await api().get('/api/v1/settings').set(auth(r.body.token)).expect(200); // the new access token works
    expect((await row(s.refreshToken)).usedAt).not.toBeNull();
    expect((await row(r.body.refreshToken)).familyId).toBe((await row(s.refreshToken)).familyId); // one login, one family
  });

  it('a chain of refreshes keeps working, each token once', async () => {
    let t = (await signup('chain')).refreshToken;
    for (let i = 0; i < 4; i++) { const r = await refresh(t).expect(200); t = r.body.refreshToken; }
    expect(await prisma.refreshToken.count({ where: { familyId: (await row(t)).familyId } })).toBe(5);
  });

  it('a retry inside the grace (the answer was lost) gets a fresh token and does NOT end the login', async () => {
    const s = await signup('grace');
    const first = await refresh(s.refreshToken).expect(200);
    const again = await refresh(s.refreshToken).expect(200); // the phone never got the first answer and asked again at once
    expect(again.body.refreshToken).not.toBe(first.body.refreshToken);
    await refresh(again.body.refreshToken).expect(200);
  });

  it('presenting a used token AFTER the grace is replay: the whole login is ended, including the newest token', async () => {
    const s = await signup('reuse');
    const first = await refresh(s.refreshToken).expect(200);
    await prisma.refreshToken.update({ where: { tokenHash: hashRefreshToken(s.refreshToken) }, data: { usedAt: new Date(Date.now() - REUSE_GRACE_MS - 5000) } });
    await refresh(s.refreshToken).expect(401); // the thief (or the restored backup)
    await refresh(first.body.refreshToken).expect(401); // and so the honest holder is ended too: they sign in again
    expect((await row(first.body.refreshToken)).revokedAt).not.toBeNull();
  });

  it('another login of the same person is NOT touched by that', async () => {
    const s = await signup('twodevices');
    const other = (await api().post('/api/v1/auth/login').send({ email: s.email, password: 'password123' }).expect(200)).body.refreshToken as string;
    await prisma.refreshToken.update({ where: { tokenHash: hashRefreshToken(s.refreshToken) }, data: { usedAt: new Date(Date.now() - REUSE_GRACE_MS - 5000) } });
    await refresh(s.refreshToken).expect(401);
    await refresh(other).expect(200);
  });

  it('every failure is the same 401, so nothing is learnt about which tokens exist', async () => {
    const s = await signup('same401');
    await prisma.refreshToken.update({ where: { tokenHash: hashRefreshToken(s.refreshToken) }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const bodies = [
      (await refresh(s.refreshToken).expect(401)).body, // expired
      (await refresh('x'.repeat(43)).expect(401)).body, // never existed
    ];
    expect(bodies[0].message).toBe(bodies[1].message);
  });

  it('an expired token, a login past its absolute age, and a deleted account are all refused', async () => {
    const a = await signup('expired');
    await prisma.refreshToken.update({ where: { tokenHash: hashRefreshToken(a.refreshToken) }, data: { expiresAt: new Date(Date.now() - 1) } });
    await refresh(a.refreshToken).expect(401);
    const b = await signup('old');
    await prisma.refreshToken.update({ where: { tokenHash: hashRefreshToken(b.refreshToken) }, data: { familyStartedAt: new Date(Date.now() - FAMILY_MAX_AGE_MS - 1000) } });
    await refresh(b.refreshToken).expect(401);
    const c = await signup('gone');
    await prisma.$transaction(async (tx) => { await tx.$executeRaw`SET LOCAL lumo.erasure = 'on'`; await tx.user.delete({ where: { id: c.userId } }); });
    await refresh(c.refreshToken).expect(401);
  });

  it('is sliding: each refresh issues a token good for the full 90 days, but never past the family\'s absolute age', async () => {
    const s = await signup('slide');
    const r = await refresh(s.refreshToken).expect(200);
    const next = await row(r.body.refreshToken);
    expect(next.expiresAt.getTime() - Date.now()).toBeGreaterThan(REFRESH_TTL_MS - 60_000);
    expect(next.familyStartedAt.getTime()).toBe((await row(s.refreshToken)).familyStartedAt.getTime());
  });

  it('forgets used tokens after a week, and only those', async () => {
    const s = await signup('prune');
    const first = await refresh(s.refreshToken).expect(200);
    await prisma.refreshToken.update({ where: { tokenHash: hashRefreshToken(s.refreshToken) }, data: { usedAt: new Date(Date.now() - USED_KEEP_MS - 60_000) } });
    await refresh(first.body.refreshToken).expect(200);
    expect(await prisma.refreshToken.count({ where: { tokenHash: hashRefreshToken(s.refreshToken) } })).toBe(0);
    expect(await prisma.refreshToken.count({ where: { tokenHash: hashRefreshToken(first.body.refreshToken) } })).toBe(1);
  });

  it('refuses a body that is not a token, and an access token in its place', async () => {
    const s = await signup('shape');
    await api().post('/api/v1/auth/refresh').send({}).expect(400);
    await api().post('/api/v1/auth/refresh').send({ refreshToken: 'short' }).expect(400);
    await refresh(s.token).expect(400); // a JWT is not even the right shape for one
  });
});

describe('signing out', () => {
  it('ends this login (its whole family), always answers 204, and leaves other logins alone', async () => {
    const s = await signup('logout');
    const other = (await api().post('/api/v1/auth/login').send({ email: s.email, password: 'password123' }).expect(200)).body.refreshToken as string;
    const r = await refresh(s.refreshToken).expect(200);
    await api().post('/api/v1/auth/logout').send({ refreshToken: r.body.refreshToken }).expect(204);
    await refresh(r.body.refreshToken).expect(401);
    await api().post('/api/v1/auth/logout').send({ refreshToken: r.body.refreshToken }).expect(204); // again
    await api().post('/api/v1/auth/logout').send({ refreshToken: 'y'.repeat(43) }).expect(204); // never existed: the same answer
    await refresh(other).expect(200);
  });
});
