/**
 * The nearby query (docs/specs/HAZARD_NEARBY.md) against real Postgres and the real HTTP pipeline: the bounding-box pre-filter, the exact distance, the antimeridian,
 * newest-first cursor paging, expiry, labels, and refusal of malformed input.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { getOptionsToken } from '@nestjs/throttler';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { HAZARD_CONFIRMATION_FLOOR } from '@lumo/safety-domain';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';

const RUN = `hn_${Date.now()}_${randomUUID().slice(0, 6)}`;
let app: INestApplication;
let prisma: PrismaClient;
let token: string;
let userId: string;
const created: string[] = [];

const api = () => request(app.getHttpServer());
const auth = () => ({ Authorization: `Bearer ${token}` });
const DEG_LAT_M = 111_320;
const mk = async (lat: number, lng: number, o: { agoMin?: number; type?: 'POOR_LIGHTING' | 'OBSTRUCTED_PATH'; source?: 'COMMUNITY' | 'OFFICIAL_FEED'; expired?: boolean; confirmers?: number } = {}) => {
  const at = new Date(Date.now() - (o.agoMin ?? 1) * 60_000);
  const r = await prisma.hazardReport.create({
    data: { type: o.type ?? 'POOR_LIGHTING', source: o.source ?? 'COMMUNITY', description: `${RUN} test`, latitude: lat, longitude: lng, reportedAt: at, expiresAt: new Date(Date.now() + (o.expired ? -60_000 : 86_400_000)), userId },
  });
  created.push(r.id);
  for (let i = 0; i < (o.confirmers ?? 0); i++) {
    const u = await prisma.user.create({ data: { email: `${RUN}_c${i}_${randomUUID().slice(0, 4)}@example.com`, fullName: 'C', passwordHash: 'x' } });
    await prisma.hazardConfirmation.create({ data: { reportId: r.id, userId: u.id } });
  }
  return r;
};

beforeAll(async () => {
  prisma = new PrismaClient();
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(getOptionsToken()).useValue([{ name: 'short', ttl: 1000, limit: 1_000_000 }])
    .compile();
  app = moduleRef.createNestApplication();
  configureApp(app);
  await app.init();
  const s = await api().post('/api/v1/auth/signup').send({ name: 'Nearby', email: `${RUN}@example.com`, password: 'password123' }).expect(201);
  token = s.body.token; userId = s.body.user.id;
});

afterAll(async () => {
  await prisma.hazardReport.deleteMany({ where: { id: { in: created } } });
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SET LOCAL lumo.erasure = 'on'`;
    await tx.user.deleteMany({ where: { email: { startsWith: RUN } } });
  });
  await prisma.$disconnect();
  await app.close();
});

const nearby = (q: Record<string, unknown>) => api().get('/api/v1/hazard-reports/nearby').set(auth()).query(q);

describe('GET /api/v1/hazard-reports/nearby', () => {
  // Far from every other test's data: the equator at 40 E.
  const C = { lat: 0.5, lng: 40.5 };

  it('returns only reports inside the circle, with distance rounded to 10 m, age and a label, nearest-first NOT implied: newest first', async () => {
    const near = await mk(C.lat + 500 / DEG_LAT_M, C.lng, { agoMin: 5 });
    const mid = await mk(C.lat + 1500 / DEG_LAT_M, C.lng, { agoMin: 60 });
    await mk(C.lat + 2500 / DEG_LAT_M, C.lng); // outside 2 km
    // In the bounding box corner but OUTSIDE the circle: must be dropped by the exact distance.
    await mk(C.lat + 1900 / DEG_LAT_M, C.lng + 1900 / DEG_LAT_M);
    const r = await nearby({ lat: C.lat, lng: C.lng, radiusM: 2000 }).expect(200);
    expect(r.body.reports.map((x: { id: string }) => x.id)).toEqual([near.id, mid.id]);
    expect(r.body.radiusM).toBe(2000);
    expect(r.body.truncated).toBe(false);
    expect(r.body.reports[0]).toMatchObject({ distanceM: 500, ageMinutes: 5, confidence: 'unconfirmed', confirmationCount: 0, influencesRouting: false });
    expect(r.body.reports[0].distanceM % 10).toBe(0);
    expect(r.body.reports[0]).not.toHaveProperty('userId');
    expect(JSON.stringify(r.body)).not.toMatch(/"risk|score|dangerous/i);
  });

  it('never serves an expired report', async () => {
    const e = await mk(C.lat - 300 / DEG_LAT_M, C.lng, { expired: true });
    const r = await nearby({ lat: C.lat, lng: C.lng, radiusM: 1000 }).expect(200);
    expect(r.body.reports.map((x: { id: string }) => x.id)).not.toContain(e.id);
  });

  it('labels what has been confirmed by several people and what a verified source said, and nothing else', async () => {
    const conf = await mk(C.lat, C.lng + 400 / (DEG_LAT_M), { confirmers: HAZARD_CONFIRMATION_FLOOR });
    const off = await mk(C.lat, C.lng - 400 / (DEG_LAT_M), { source: 'OFFICIAL_FEED' });
    const r = await nearby({ lat: C.lat, lng: C.lng, radiusM: 1000 }).expect(200);
    const by = (id: string) => r.body.reports.find((x: { id: string }) => x.id === id);
    expect(by(conf.id)).toMatchObject({ confidence: 'confirmed', confirmationCount: HAZARD_CONFIRMATION_FLOOR, influencesRouting: true });
    expect(by(off.id)).toMatchObject({ confidence: 'verified', source: 'OFFICIAL_FEED' });
  });

  it('pages newest first with a cursor, with no gaps and no repeats', async () => {
    const P = { lat: 5.5, lng: 41.5 };
    const ids: string[] = [];
    for (let i = 0; i < 7; i++) ids.push((await mk(P.lat + (i * 50) / DEG_LAT_M, P.lng, { agoMin: 10 + i })).id); // i=0 is the newest
    const seen: string[] = [];
    let cursor: string | undefined;
    for (let guard = 0; guard < 5; guard++) {
      const r = await nearby({ lat: P.lat, lng: P.lng, radiusM: 1000, limit: 3, ...(cursor ? { cursor } : {}) }).expect(200);
      seen.push(...r.body.reports.map((x: { id: string }) => x.id));
      cursor = r.body.nextCursor ?? undefined;
      if (!cursor) break;
    }
    expect(seen).toEqual(ids);
  });

  it('finds reports across the antimeridian from either side', async () => {
    const east = await mk(10, 179.998, { agoMin: 2 });
    const west = await mk(10, -179.998, { agoMin: 3 });
    for (const lng of [179.999, -179.999]) {
      const r = await nearby({ lat: 10, lng, radiusM: 1000 }).expect(200);
      const ids = r.body.reports.map((x: { id: string }) => x.id);
      expect(ids).toContain(east.id);
      expect(ids).toContain(west.id);
    }
  });

  it('defaults and clamps: no radius is 2 km; refuses a radius or limit out of range, a bad point, and a bad cursor', async () => {
    expect((await nearby({ lat: C.lat, lng: C.lng }).expect(200)).body.radiusM).toBe(2000);
    for (const bad of [{ radiusM: 50 }, { radiusM: 20_000 }, { limit: 0 }, { limit: 101 }, { lat: 91 }, { lng: 181 }, { lat: 'x' }, { cursor: 'nope' }, { extra: 1 }]) {
      await nearby({ lat: C.lat, lng: C.lng, ...bad }).expect(400);
    }
    await api().get('/api/v1/hazard-reports/nearby').query({ lng: 1 }).set(auth()).expect(400); // no lat
  });

  it('needs a signed-in user', async () => {
    await api().get('/api/v1/hazard-reports/nearby').query({ lat: 1, lng: 1 }).expect(401);
  });

  it('is not read as a report id, and the old list still works', async () => {
    await api().get('/api/v1/hazard-reports').set(auth()).expect(200);
    await api().post('/api/v1/hazard-reports/nearby/confirm').set(auth()).expect(400); // an id route: "nearby" is not a uuid
  });
});
