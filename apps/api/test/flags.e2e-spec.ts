/**
 * The kill switch (PLAT-6, docs/specs/KILL_SWITCH.md) against real Postgres and the real HTTP pipeline.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { getOptionsToken } from '@nestjs/throttler';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { FLAG_KEYS, FLAG_REGISTRY } from '../src/flags/registry';
import { PrismaService } from '../src/prisma/prisma.service';

let app: INestApplication;
let prisma: PrismaClient;
const config = (q = '') => request(app.getHttpServer()).get(`/api/v1/config${q}`);

beforeAll(async () => {
  prisma = new PrismaClient();
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(getOptionsToken()).useValue([{ name: 'short', ttl: 1000, limit: 1_000_000 }])
    .compile();
  app = moduleRef.createNestApplication();
  configureApp(app);
  await app.init();
});
// The flag table is shared with every other suite running at the same time (the watchdog's tests switch `battery_watchdog`), so this one touches only
// the three keys it owns and never clears the table.
const MINE = ['shake_trigger', 'voice_trigger', 'crash_trigger'];
afterEach(async () => { await prisma.featureFlag.deleteMany({ where: { key: { in: MINE } } }); });
afterAll(async () => { await prisma.featureFlag.deleteMany({ where: { key: { in: MINE } } }); await prisma.$disconnect(); await app.close(); });

describe('GET /api/v1/config', () => {
  it('is public (no login), carries every registered flag, and is never cached', async () => {
    const r = await config('?installId=install-12345678').expect(200);
    expect(Object.keys(r.body.flags).sort()).toEqual([...FLAG_KEYS].sort());
    for (const k of FLAG_KEYS.filter(k => MINE.includes(k))) expect(r.body.flags[k]).toBe(FLAG_REGISTRY[k].defaultOn);
    expect(FLAG_REGISTRY.battery_watchdog.defaultOn).toBe(false); // the inferred watchdog is OFF by default (its own suite switches it, so the live value is not asserted here)
    expect(r.headers['cache-control']).toBe('no-store');
    expect(Number.isNaN(Date.parse(r.body.fetchedAt))).toBe(false);
  });

  it('a switched-off feature is off for every install, at once, with no release', async () => {
    await prisma.featureFlag.create({ data: { key: 'shake_trigger', enabled: false, reason: 'false-positive storm' } });
    for (const id of ['install-aaaaaaaa', 'install-bbbbbbbb']) expect((await config(`?installId=${id}`).expect(200)).body.flags.shake_trigger).toBe(false);
    expect((await config().expect(200)).body.flags.shake_trigger).toBe(false); // even with no install id
    expect((await config('?installId=install-aaaaaaaa').expect(200)).body.flags.voice_trigger).toBe(true); // and only that one
  });

  it('a staged rollout gives one install the same answer every time', async () => {
    await prisma.featureFlag.create({ data: { key: 'crash_trigger', enabled: true, rolloutPercent: 50 } });
    const ids = Array.from({ length: 40 }, (_, i) => `install-${String(i).padStart(8, '0')}`);
    const first = await Promise.all(ids.map(async id => (await config(`?installId=${id}`).expect(200)).body.flags.crash_trigger));
    const second = await Promise.all(ids.map(async id => (await config(`?installId=${id}`).expect(200)).body.flags.crash_trigger));
    expect(second).toEqual(first);
    expect(first.some(Boolean)).toBe(true);
    expect(first.some(v => !v)).toBe(true);
  });

  it('knows nothing about the caller: it stores nothing and refuses what it did not ask for', async () => {
    const before = await prisma.auditLog.count();
    await config('?installId=install-12345678').expect(200);
    expect(await prisma.auditLog.count()).toBe(before);
    await config('?installId=x').expect(400); // too short to be an install id
    await config('?installId=install-12345678&email=a@b.c').expect(400);
  });

  it('answers 503, never the defaults, when it cannot read the flags: a default could switch a killed feature back on', async () => {
    const svc = app.get(PrismaService);
    const original = svc.featureFlag.findMany;
    (svc.featureFlag as any).findMany = () => Promise.reject(new Error('database down'));
    try { await config('?installId=install-12345678').expect(503); } finally { (svc.featureFlag as any).findMany = original; }
  });
});
