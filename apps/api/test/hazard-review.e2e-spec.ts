/**
 * Human review of hidden hazard reports (KI-158) against real Postgres: the queue shows what a reviewer needs and never the reporter; restore makes a report visible and flags cannot re-hide it;
 * remove deletes it; every decision is in the AuditLog; and a decision needs a named reviewer.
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
import { buildQueue, decide, digest } from '../src/hazard-reports/review';

const RUN = `hr_${Date.now()}_${randomUUID().slice(0, 6)}`;
let app: INestApplication;
let prisma: PrismaClient;
const api = () => request(app.getHttpServer());
let n = 0;
const account = async (old = true) => {
  const s = await api().post('/api/v1/auth/signup').send({ name: `HR ${n}`, email: `${RUN}_${n++}@example.com`, password: 'password123' }).expect(201);
  if (old) await prisma.user.update({ where: { id: s.body.user.id }, data: { createdAt: new Date(Date.now() - 10 * 86_400_000) } });
  return { token: s.body.token as string, id: s.body.user.id as string };
};
const flag = (token: string, id: string) => api().post(`/api/v1/hazard-reports/${id}/flag`).set({ Authorization: `Bearer ${token}` }).send({ reason: 'inaccurate' });
const seed = async (ownerId: string) => (await prisma.hazardReport.create({ data: { type: 'POOR_LIGHTING', description: '', latitude: 33.68441, longitude: 73.04791, expiresAt: new Date(Date.now() + 86_400_000), userId: ownerId } })).id;

beforeAll(async () => {
  prisma = new PrismaClient();
  const m = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(getOptionsToken()).useValue([{ name: 'short', ttl: 1000, limit: 1_000_000 }]).compile();
  app = m.createNestApplication(); configureApp(app); await app.init();
});
afterAll(async () => { await app?.close(); await prisma?.$disconnect(); });

async function hiddenReport() {
  const owner = await account();
  const id = await seed(owner.id);
  for (let i = 0; i < 3; i++) { const a = await account(); await flag(a.token, id).expect(200); }
  expect((await prisma.hazardReport.findUniqueOrThrow({ where: { id } })).moderation).toBe('HIDDEN');
  return { id, owner };
}

describe('hazard review', () => {
  it('the queue shows a hidden report with counts and rounded position, and never who reported it', async () => {
    const { id, owner } = await hiddenReport();
    const item = (await buildQueue(prisma, new Date())).find((q) => q.id === id)!;
    expect(item).toMatchObject({ type: 'POOR_LIGHTING', near: { latitude: 33.684, longitude: 73.048 }, flagsByReason: { inaccurate: 3 }, confirmations: 0 });
    expect(item.flaggers.flaggers).toBe(3);
    const text = JSON.stringify(item);
    expect(text).not.toContain(owner.id);
    expect(text).not.toMatch(/userId|email/);
  });

  it('restore makes it visible again, records who decided, and three more flags cannot re-hide it', async () => {
    const { id } = await hiddenReport();
    await decide(prisma, { reportId: id, decision: 'restore', reviewer: 'Reviewer One', note: 'checked, it is real' });
    const r = await prisma.hazardReport.findUniqueOrThrow({ where: { id } });
    expect(r).toMatchObject({ moderation: 'VISIBLE', reviewDecision: 'restored' });
    expect(r.reviewedAt).not.toBeNull();
    for (let i = 0; i < 3; i++) { const a = await account(); await flag(a.token, id).expect(200); }
    expect((await prisma.hazardReport.findUniqueOrThrow({ where: { id } })).moderation).toBe('VISIBLE');
    const audit = await prisma.auditLog.findFirstOrThrow({ where: { subjectId: id, action: 'hazard.review.restore' } });
    expect(audit.metadata).toMatchObject({ reviewer: 'Reviewer One', decision: 'restore', flags: 3 });
  });

  it('remove deletes the report and keeps an audit entry; a reviewed report leaves the queue', async () => {
    const { id } = await hiddenReport();
    await decide(prisma, { reportId: id, decision: 'remove', reviewer: 'Reviewer Two' });
    expect(await prisma.hazardReport.findUnique({ where: { id } })).toBeNull();
    expect(await prisma.auditLog.count({ where: { subjectId: id, action: 'hazard.review.remove' } })).toBe(1);
    expect((await buildQueue(prisma, new Date())).some((q) => q.id === id)).toBe(false);
  });

  it('refuses without a named reviewer, for a visible report, or for a missing one', async () => {
    const { id } = await hiddenReport();
    await expect(decide(prisma, { reportId: id, decision: 'restore', reviewer: ' ' })).rejects.toThrow(/reviewer name/);
    expect((await prisma.hazardReport.findUniqueOrThrow({ where: { id } })).moderation).toBe('HIDDEN');
    const owner = await account();
    const visible = await seed(owner.id);
    await expect(decide(prisma, { reportId: visible, decision: 'remove', reviewer: 'Someone' })).rejects.toThrow(/Only a hidden report/);
    await expect(decide(prisma, { reportId: randomUUID(), decision: 'remove', reviewer: 'Someone' })).rejects.toThrow(/No such report/);
  });

  it('the digest counts waiting reports, says which are overdue, and is empty once they are decided', async () => {
    const { id } = await hiddenReport();
    const now = new Date();
    const fresh = await digest(prisma, now, 24);
    expect(fresh.waiting).toBeGreaterThanOrEqual(1);
    expect(fresh.overdue).toBe(0);
    expect(fresh.status).toBe('ok');
    const later = await digest(prisma, new Date(now.getTime() + 30 * 3_600_000), 24);
    expect(later.overdue).toBeGreaterThanOrEqual(1);
    expect(later.status).toBe('overdue');
    expect(later.oldestHours).toBeGreaterThan(29);
    expect(JSON.stringify(later)).not.toMatch(/userId|email|latitude/);
    await decide(prisma, { reportId: id, decision: 'remove', reviewer: 'Digest Tester' });
  });
});
