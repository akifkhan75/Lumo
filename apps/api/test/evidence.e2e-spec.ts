/**
 * Evidence upload and access control (PRO-2, PRO-4) against real Postgres AND a real S3-compatible store (MinIO, `docker compose up -d minio`).
 * Skipped when no store is reachable, so a laptop without MinIO still runs the rest of the suite; CI must provide one.
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { getOptionsToken } from '@nestjs/throttler';
import { CreateBucketCommand, S3Client } from '@aws-sdk/client-s3';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { EvidenceService } from '../src/evidence/evidence.service';
import { S3EvidenceStore, type EvidenceStore } from '../src/evidence/evidence-store';

const CFG = { endpoint: process.env.EVIDENCE_S3_ENDPOINT ?? 'http://localhost:9100', region: 'us-east-1', bucket: 'lumo-evidence-test', accessKeyId: process.env.EVIDENCE_S3_ACCESS_KEY_ID ?? 'lumo_minio', secretAccessKey: process.env.EVIDENCE_S3_SECRET_ACCESS_KEY ?? 'lumo_minio_password' };
const RUN = `ev_${Date.now()}_${randomUUID().slice(0, 6)}`;
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');

let app: INestApplication;
let prisma: PrismaClient;
let svc: EvidenceService;
let store: S3EvidenceStore;
let reachable = false;
const api = () => request(app.getHttpServer());
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
let n = 0;
const account = async (label: string) => {
  const s = await api().post('/api/v1/auth/signup').send({ name: `EV ${label}`, email: `${RUN}_${label}_${n++}@example.com`, password: 'password123' }).expect(201);
  return { token: s.body.token as string, id: s.body.user.id as string };
};
const KEK = randomBytes(32);
const open = (t: string) => api().post('/api/v1/evidence').set(auth(t)).send({ startedAt: new Date().toISOString() });
const put = (t: string, id: string, seq: number, data: Buffer, hash = sha(data)) => api().put(`/api/v1/evidence/${id}/chunks/${seq}`).set(auth(t)).send({ dataBase64: data.toString('base64'), sha256: hash });

beforeAll(async () => {
  prisma = new PrismaClient();
  try {
    await new S3Client({ region: CFG.region, endpoint: CFG.endpoint, forcePathStyle: true, credentials: { accessKeyId: CFG.accessKeyId, secretAccessKey: CFG.secretAccessKey } }).send(new CreateBucketCommand({ Bucket: CFG.bucket })).catch((e) => { if (!/Already|exists|Owned/i.test(String(e?.name ?? e))) throw e; });
    reachable = true;
  } catch { reachable = false; }
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(getOptionsToken()).useValue([{ name: 'short', ttl: 1000, limit: 1_000_000 }]).compile();
  app = moduleRef.createNestApplication();
  configureApp(app);
  await app.init();
  svc = moduleRef.get(EvidenceService);
  store = new S3EvidenceStore(CFG);
  svc.setDeps({ store, kek: KEK, captureEnabled: true });
});
afterAll(async () => { await app?.close(); await prisma?.$disconnect(); });

describe('evidence: availability gates', () => {
  it('with no storage it says so (503) and records nothing', async () => {
    const a = await account('nostore');
    svc.setDeps({ store: null, kek: KEK, captureEnabled: true });
    const r = await open(a.token);
    svc.setDeps({ store, kek: KEK, captureEnabled: true });
    expect(r.status).toBe(503);
    expect(await prisma.evidenceItem.count({ where: { userId: a.id } })).toBe(0);
  });
  it('with capture not enabled it is refused (403)', async () => {
    const a = await account('off');
    svc.setDeps({ store, kek: KEK, captureEnabled: false });
    const r = await open(a.token);
    svc.setDeps({ store, kek: KEK, captureEnabled: true });
    expect(r.status).toBe(403);
  });
  it('there is no delete route for the phone to call', async () => {
    const a = await account('nodelete');
    const item = (await open(a.token).expect(201)).body.id;
    expect((await api().delete(`/api/v1/evidence/${item}`).set(auth(a.token))).status).toBe(404);
  });
});

describe.skipIf(false)('evidence: upload, verification, gaps, authorisation (real object store)', () => {
  it('stores ciphertext, verifies by reading back, and reports a gap instead of hiding it', async (ctx) => {
    if (!reachable) return ctx.skip();
    const a = await account('owner');
    const id = (await open(a.token).expect(201)).body.id;
    const c0 = randomBytes(2000), c1 = randomBytes(1500), c3 = randomBytes(900);
    for (const [seq, d] of [[0, c0], [1, c1], [3, c3]] as const) {
      const r = await put(a.token, id, seq, d).expect(200);
      expect(r.body).toMatchObject({ seq, sha256: sha(d), verified: true });
    }
    const row = await prisma.evidenceChunk.findFirstOrThrow({ where: { itemId: id, seq: 0 } });
    const raw = await store.get(row.objectKey);
    expect(raw.includes(c0.subarray(0, 64))).toBe(false); // what the store holds is not the plaintext
    expect(row.verifiedAt).not.toBeNull();
    const sealed = await api().post(`/api/v1/evidence/${id}/seal`).set(auth(a.token)).send({ chunkCount: 4 }).expect(200);
    expect(sealed.body).toMatchObject({ complete: false, missing: [2], verifiedCount: 3 });
    const back = await api().get(`/api/v1/evidence/${id}/chunks/1`).set(auth(a.token)).expect(200);
    expect(Buffer.from(back.body.dataBase64, 'base64').equals(c1)).toBe(true);
    await api().put(`/api/v1/evidence/${id}/chunks/2`).set(auth(a.token)).send({ dataBase64: randomBytes(10).toString('base64'), sha256: '0'.repeat(64) }).expect(409); // sealed
  });

  it('refuses a chunk whose hash does not match, and stores nothing', async (ctx) => {
    if (!reachable) return ctx.skip();
    const a = await account('badhash');
    const id = (await open(a.token).expect(201)).body.id;
    await put(a.token, id, 0, randomBytes(500), 'a'.repeat(64)).expect(422);
    expect(await prisma.evidenceChunk.count({ where: { itemId: id } })).toBe(0);
  });

  it('never overwrites: the same chunk again is fine, a different chunk at the same position is a conflict', async (ctx) => {
    if (!reachable) return ctx.skip();
    const a = await account('overwrite');
    const id = (await open(a.token).expect(201)).body.id;
    const d = randomBytes(700);
    await put(a.token, id, 0, d).expect(200);
    await put(a.token, id, 0, d).expect(200);
    await put(a.token, id, 0, randomBytes(700)).expect(409);
  });

  it('does NOT report backed up when the stored object cannot be verified', async (ctx) => {
    if (!reachable) return ctx.skip();
    const a = await account('tamper');
    const id = (await open(a.token).expect(201)).body.id;
    const lying: EvidenceStore = { put: (k, b) => store.put(k, b), get: async (k) => { const b = Buffer.from(await store.get(k)); b[b.length - 1] ^= 0xff; return b; }, delete: (k) => store.delete(k) };
    svc.setDeps({ store: lying, kek: KEK, captureEnabled: true });
    const r = await put(a.token, id, 0, randomBytes(600));
    svc.setDeps({ store, kek: KEK, captureEnabled: true });
    expect(r.status).toBe(503);
    expect((await prisma.evidenceChunk.findFirstOrThrow({ where: { itemId: id, seq: 0 } })).verifiedAt).toBeNull();
    const sealed = await api().post(`/api/v1/evidence/${id}/seal`).set(auth(a.token)).send({ chunkCount: 1 }).expect(200);
    expect(sealed.body).toMatchObject({ complete: false, missing: [0] });
  });

  it('another account gets "not found" for every action, and each attempt is in the owner\'s access log', async (ctx) => {
    if (!reachable) return ctx.skip();
    const owner = await account('own2'), other = await account('other');
    const id = (await open(owner.token).expect(201)).body.id;
    await put(owner.token, id, 0, randomBytes(300)).expect(200);
    await put(other.token, id, 1, randomBytes(300)).expect(404);
    await api().get(`/api/v1/evidence/${id}/chunks/0`).set(auth(other.token)).expect(404);
    await api().post(`/api/v1/evidence/${id}/seal`).set(auth(other.token)).send({ chunkCount: 1 }).expect(404);
    await api().get(`/api/v1/evidence/${id}/access-log`).set(auth(other.token)).expect(404);
    const log = (await api().get(`/api/v1/evidence/${id}/access-log`).set(auth(owner.token)).expect(200)).body as { action: string; outcome: string }[];
    expect(log.filter((l) => l.outcome === 'refused').map((l) => l.action).sort()).toEqual(['access-log', 'read', 'seal', 'upload']);
    expect((await prisma.evidenceChunk.count({ where: { itemId: id } }))).toBe(1); // the stranger's upload stored nothing
  });

  it('integrity report: gaps, access (including refusals) and the notice; export needs a fresh confirmation', async (ctx) => {
    if (!reachable) return ctx.skip();
    const a = await account('report'), other = await account('report-other');
    const id = (await api().post('/api/v1/evidence').set(auth(a.token)).send({ startedAt: new Date().toISOString(), country: 'pk' }).expect(201)).body.id;
    await put(a.token, id, 0, randomBytes(200)).expect(200);
    await put(a.token, id, 2, randomBytes(200)).expect(200);
    await api().post(`/api/v1/evidence/${id}/seal`).set(auth(a.token)).send({ chunkCount: 3 }).expect(200);
    await api().get(`/api/v1/evidence/${id}/integrity-report`).set(auth(other.token)).expect(404);
    const rep = (await api().get(`/api/v1/evidence/${id}/integrity-report`).set(auth(a.token)).expect(200)).body;
    expect(rep.upload).toMatchObject({ complete: false, missing: [1], verifiedChunks: 2 });
    expect(rep.item).toMatchObject({ country: 'PK', retentionDays: 90 });
    expect(rep.access.some((x: { outcome: string }) => x.outcome === 'refused')).toBe(true);
    expect(rep.notice).toMatch(/does not prove who made the recording/);
    await api().post(`/api/v1/evidence/${id}/export`).set(auth(a.token)).send({ confirmed: false }).expect(400);
    await api().post(`/api/v1/evidence/${id}/export`).set(auth(a.token)).send({}).expect(400);
    const exp = (await api().post(`/api/v1/evidence/${id}/export`).set(auth(a.token)).send({ confirmed: true }).expect(200)).body;
    expect(exp.export.confirmedAt).toBeTruthy();
    expect(exp.access.some((x: { action: string }) => x.action === 'export')).toBe(true);
  });

  it('retention deletes expired, unflagged evidence (objects and rows) and keeps the rest', async (ctx) => {
    if (!reachable) return ctx.skip();
    const a = await account('purge');
    const mk = async () => { const id = (await open(a.token).expect(201)).body.id; await put(a.token, id, 0, randomBytes(100)).expect(200); return id as string; };
    const [old, flaggedOld, fresh] = [await mk(), await mk(), await mk()];
    const longAgo = new Date(Date.now() - 200 * 86_400_000);
    await prisma.evidenceItem.update({ where: { id: old }, data: { startedAt: longAgo, retentionDays: 90 } });
    await prisma.evidenceItem.update({ where: { id: flaggedOld }, data: { startedAt: longAgo, retentionDays: 90, flagged: true } });
    const key = (await prisma.evidenceChunk.findFirstOrThrow({ where: { itemId: old } })).objectKey;
    const r = await svc.purgeExpired(new Date());
    expect(r.failed).toEqual([]);
    expect(await prisma.evidenceItem.findUnique({ where: { id: old } })).toBeNull();
    expect(await prisma.evidenceItem.findUnique({ where: { id: flaggedOld } })).not.toBeNull();
    expect(await prisma.evidenceItem.findUnique({ where: { id: fresh } })).not.toBeNull();
    await expect(store.get(key)).rejects.toBeTruthy(); // the bytes are gone, not just the row
  });
});
