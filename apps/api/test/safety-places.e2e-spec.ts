/** Safety places (PREV-4) against real Postgres and the real pipeline: nearest first (never by tier), tier and source always shown, filters, validation, auth, and no write route. */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { getOptionsToken } from '@nestjs/throttler';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';

const RUN = `sp_${Date.now()}_${randomUUID().slice(0, 6)}`;
const DEG = 111_320;
let app: INestApplication;
let prisma: PrismaClient;
let token: string;
const api = () => request(app.getHttpServer());
const auth = () => ({ Authorization: `Bearer ${token}` });
// A quiet corner of the map so other tests' rows do not interfere.
const C = { lat: -45.0, lng: 170.0 };
const place = (name: string, dMetres: number, tier: string, kind = 'police') => prisma.safetyPlace.create({ data: { name: `${RUN} ${name}`, kind, latitude: C.lat + dMetres / DEG, longitude: C.lng, tier, source: 'test source', verifiedAt: tier === 'official' ? new Date('2026-11-01') : null } });

beforeAll(async () => {
  prisma = new PrismaClient();
  const m = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(getOptionsToken()).useValue([{ name: 'short', ttl: 1000, limit: 1_000_000 }]).compile();
  app = m.createNestApplication(); configureApp(app); await app.init();
  token = (await api().post('/api/v1/auth/signup').send({ name: 'SP', email: `${RUN}@example.com`, password: 'password123' }).expect(201)).body.token;
  await place('far official', 900, 'official');
  await place('near unverified', 100, 'unverified');
  await place('mid community pharmacy', 400, 'community', 'pharmacy');
  await place('outside', 5000, 'official');
});
afterAll(async () => { await prisma.safetyPlace.deleteMany({ where: { name: { startsWith: RUN } } }); await app?.close(); await prisma?.$disconnect(); });

const get = (q: Record<string, unknown>) => api().get('/api/v1/safety-places/nearby').set(auth()).query({ lat: C.lat, lng: C.lng, ...q });

describe('safety places', () => {
  it('needs a signed-in user', async () => { await api().get('/api/v1/safety-places/nearby').query(C).expect(401); });

  it('lists nearest first, NOT by tier, with tier words, source and the disclaimer on every list', async () => {
    const r = (await get({ radiusM: 2000 }).expect(200)).body;
    const names = r.places.filter((p: { name: string }) => p.name.startsWith(RUN)).map((p: { name: string }) => p.name.replace(`${RUN} `, ''));
    expect(names).toEqual(['near unverified', 'mid community pharmacy', 'far official']);
    const first = r.places.find((p: { name: string }) => p.name.includes('near unverified'));
    expect(first).toMatchObject({ tier: 'unverified', tierLabel: 'Not verified', kindLabel: 'Police station', source: 'test source', verifiedAt: null, distanceM: 100 });
    expect(r.disclaimer).toMatch(/not checked that any of them is open or safe/);
    expect(JSON.stringify(r)).not.toMatch(/\bsafe place\b|is safe/i);
  });

  it('respects the radius, the kind filter and the tier filter', async () => {
    const inner = (await get({ radiusM: 500 }).expect(200)).body.places.filter((p: { name: string }) => p.name.startsWith(RUN));
    expect(inner).toHaveLength(2);
    const pharm = (await get({ radiusM: 2000, kind: 'pharmacy' }).expect(200)).body.places.filter((p: { name: string }) => p.name.startsWith(RUN));
    expect(pharm.map((p: { kind: string }) => p.kind)).toEqual(['pharmacy']);
    const off = (await get({ radiusM: 2000, tier: 'official' }).expect(200)).body.places.filter((p: { name: string }) => p.name.startsWith(RUN));
    expect(off).toHaveLength(1);
    expect(off[0].tier).toBe('official');
  });

  it('refuses bad input and unknown parameters, and there is no way to write', async () => {
    await get({ kind: 'castle' }).expect(400);
    await get({ tier: 'gold' }).expect(400);
    await get({ radiusM: 5 }).expect(400);
    await get({ colour: 'red' }).expect(400);
    await api().get('/api/v1/safety-places/nearby').set(auth()).query({ lat: 100, lng: 0 }).expect(400);
    for (const verb of ['post', 'put', 'patch', 'delete'] as const) expect([404, 405]).toContain((await (api() as any)[verb]('/api/v1/safety-places').set(auth()).send({})).status);
  });
});
