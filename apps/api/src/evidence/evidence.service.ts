import { Inject } from '@nestjs/common';
import type { RegionRegistry } from '@lumo/region-profiles';
import { REGION_REGISTRY } from '../regions/regions.module';
import { buildIntegrityReport } from './evidence-report';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, ServiceUnavailableException, UnprocessableEntityException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { decryptChunk, encryptChunk, newDataKey, parseKek, sha256Hex, unwrapKey, wrapKey } from './evidence-crypto';
import { readEvidenceStoreConfig, S3EvidenceStore, type EvidenceStore } from './evidence-store';

export const MAX_CHUNK_BYTES = 512 * 1024;
export const MAX_CHUNKS = 20_000;
export const DEFAULT_RETENTION_DAYS = 90;

export interface EvidenceDeps {
  store: EvidenceStore | null;
  kek: Buffer | null;
  captureEnabled: boolean;
}

export const evidenceDepsFromEnv = (env: NodeJS.ProcessEnv = process.env): EvidenceDeps => {
  const cfg = readEvidenceStoreConfig(env);
  return { store: cfg ? new S3EvidenceStore(cfg) : null, kek: parseKek(env.EVIDENCE_KEK), captureEnabled: env.EVIDENCE_CAPTURE_ENABLED === 'true' };
};

/**
 * Evidence upload (PRO-2) and access control (PRO-4). Four rules, each tested:
 *  - A chunk counts as backed up only when the server has READ IT BACK from the store, decrypted it and the hash matches what the device declared. A successful write is not enough (PLAT-9).
 *  - Nothing here is on the dispatch path; an SOS never awaits any of it.
 *  - Another account's item is "not found", and the attempt is written to the access log.
 *  - There is no way for the phone to delete or overwrite uploaded evidence: a different chunk for an already-stored position is a conflict, and there is no delete route.
 */
@Injectable()
export class EvidenceService {
  private deps: EvidenceDeps = evidenceDepsFromEnv();
  constructor(private readonly prisma: PrismaService, @Inject(REGION_REGISTRY) private readonly regions: RegionRegistry) {}
  /** For tests and wiring only. */
  setDeps(d: EvidenceDeps) { this.deps = d; }

  private ready(): { store: EvidenceStore; kek: Buffer } {
    const { store, kek } = this.deps;
    if (!store || !kek) throw new ServiceUnavailableException('Evidence storage is not set up on this server, so nothing can be backed up. Nothing has been recorded.');
    return { store, kek };
  }

  private async log(itemId: string | null, userId: string, action: string, outcome: 'allowed' | 'refused') {
    await this.prisma.evidenceAccess.create({ data: { itemId, userId, action, outcome } });
  }

  private async owned(userId: string, itemId: string, action: string) {
    const item = await this.prisma.evidenceItem.findUnique({ where: { id: itemId } });
    if (!item || item.userId !== userId) {
      await this.log(item ? item.id : null, userId, action, 'refused');
      throw new NotFoundException('No such evidence item.');
    }
    return item;
  }

  async create(userId: string, input: { incidentId?: string; startedAt: Date; country?: string }) {
    this.ready();
    if (!this.deps.captureEnabled) throw new ForbiddenException('Evidence capture is not enabled. It stays off until each market has written legal clearance (docs/specs/RECORDING_CONSENT.md).');
    if (input.incidentId) {
      const incident = await this.prisma.emergencyIncident.findUnique({ where: { id: input.incidentId } });
      if (!incident || incident.userId !== userId) throw new NotFoundException('No such incident.');
      // Standing rule until counsel answers (KI-28): no capture during a duress incident, in any market.
      if (incident.isDuress) throw new ForbiddenException('Evidence capture is not available during this kind of incident.');
    }
    const { kek } = this.ready();
    const id = (await import('node:crypto')).randomUUID();
    const wrappedKey = wrapKey(kek, id, newDataKey());
    // The keeping window comes from the market's profile, fixed now. A market with no profile gets DEFAULT_RETENTION_DAYS, a placeholder until counsel sets the windows (KI-137).
    const country = input.country?.trim().toUpperCase() || null;
    const retentionDays = this.regions.profileFor(country)?.privacy.retention.videoDays ?? DEFAULT_RETENTION_DAYS;
    return this.prisma.evidenceItem.create({ data: { id, userId, incidentId: input.incidentId ?? null, startedAt: input.startedAt, wrappedKey, country, retentionDays } });
  }

  async uploadChunk(userId: string, itemId: string, seq: number, dataBase64: string, declaredSha256: string) {
    const { store, kek } = this.ready();
    const item = await this.owned(userId, itemId, 'upload');
    if (item.status !== 'open') throw new ConflictException('This recording is sealed; no more chunks can be added.');
    if (!Number.isInteger(seq) || seq < 0 || seq >= MAX_CHUNKS) throw new BadRequestException('Bad chunk number.');
    const plain = Buffer.from(dataBase64, 'base64');
    if (plain.length === 0 || plain.length > MAX_CHUNK_BYTES) throw new BadRequestException(`A chunk must be 1 to ${MAX_CHUNK_BYTES} bytes.`);
    const actual = sha256Hex(plain);
    if (actual !== declaredSha256.toLowerCase()) throw new UnprocessableEntityException('The chunk does not match its declared hash, so it was not stored. Send it again.');

    const existing = await this.prisma.evidenceChunk.findUnique({ where: { itemId_seq: { itemId, seq } } });
    if (existing) {
      if (existing.sha256 !== actual) throw new ConflictException('A different chunk is already stored at this position. Uploaded evidence is never overwritten.');
      if (existing.verifiedAt) return this.summary(existing);
    }
    const dataKey = unwrapKey(kek, itemId, item.wrappedKey);
    const objectKey = `evidence/${userId}/${itemId}/${String(seq).padStart(6, '0')}`;
    const stored = encryptChunk(dataKey, itemId, seq, plain);
    await store.put(objectKey, stored);
    const row = existing ?? (await this.prisma.evidenceChunk.create({ data: { itemId, seq, sizeBytes: plain.length, sha256: actual, objectKey } }));
    // Verification is a separate step from the write: read it back, decrypt, compare.
    let ok = false;
    try {
      ok = sha256Hex(decryptChunk(dataKey, itemId, seq, await store.get(objectKey))) === actual;
    } catch {
      ok = false;
    }
    if (!ok) throw new ServiceUnavailableException('The chunk could not be verified in storage, so it is NOT backed up. Send it again.');
    return this.summary(await this.prisma.evidenceChunk.update({ where: { id: row.id }, data: { verifiedAt: new Date() } }));
  }

  private summary(c: { seq: number; sizeBytes: number; sha256: string; verifiedAt: Date | null }) {
    return { seq: c.seq, sizeBytes: c.sizeBytes, sha256: c.sha256, verified: c.verifiedAt !== null };
  }

  /** Close the recording. `missing` lists every position below chunkCount that is not verified: a gap is reported, never hidden. */
  async seal(userId: string, itemId: string, chunkCount: number) {
    const item = await this.owned(userId, itemId, 'seal');
    if (!Number.isInteger(chunkCount) || chunkCount < 0 || chunkCount > MAX_CHUNKS) throw new BadRequestException('Bad chunk count.');
    if (item.status === 'sealed' && item.chunkCount !== chunkCount) throw new ConflictException('This recording was already sealed with a different count.');
    const chunks = await this.prisma.evidenceChunk.findMany({ where: { itemId, verifiedAt: { not: null } }, select: { seq: true } });
    const have = new Set(chunks.map((c) => c.seq));
    const missing: number[] = [];
    for (let i = 0; i < chunkCount; i++) if (!have.has(i)) missing.push(i);
    if (item.status === 'open') await this.prisma.evidenceItem.update({ where: { id: itemId }, data: { status: 'sealed', sealedAt: new Date(), chunkCount } });
    return { id: itemId, status: 'sealed' as const, chunkCount, verifiedCount: chunkCount - missing.length, missing, complete: missing.length === 0 };
  }

  /** The owner reads one chunk back, decrypted. Logged. */
  async readChunk(userId: string, itemId: string, seq: number) {
    const { store, kek } = this.ready();
    const item = await this.owned(userId, itemId, 'read');
    const chunk = await this.prisma.evidenceChunk.findUnique({ where: { itemId_seq: { itemId, seq } } });
    if (!chunk || !chunk.verifiedAt) throw new NotFoundException('No verified chunk at this position.');
    await this.log(itemId, userId, 'read', 'allowed');
    return decryptChunk(unwrapKey(kek, itemId, item.wrappedKey), itemId, seq, await store.get(chunk.objectKey));
  }

  async accessLog(userId: string, itemId: string) {
    await this.owned(userId, itemId, 'access-log');
    await this.log(itemId, userId, 'access-log', 'allowed');
    return this.prisma.evidenceAccess.findMany({ where: { itemId }, orderBy: { at: 'asc' }, select: { action: true, outcome: true, at: true } });
  }

  /** PRO-3. Reading the report is itself an access, and is logged before the report is built so the report includes it. */
  async integrityReport(userId: string, itemId: string, action: 'report' | 'export' = 'report') {
    const item = await this.owned(userId, itemId, action);
    await this.log(itemId, userId, action, 'allowed');
    const [chunks, accesses] = await Promise.all([
      this.prisma.evidenceChunk.findMany({ where: { itemId }, select: { seq: true, sizeBytes: true, sha256: true, uploadedAt: true, verifiedAt: true } }),
      this.prisma.evidenceAccess.findMany({ where: { itemId }, select: { action: true, outcome: true, at: true } }),
    ]);
    return buildIntegrityReport(item, chunks, accesses, new Date());
  }

  /**
   * PRO-8 / REC-1. An export is a copy that leaves Lumo's protection (the access log, the encryption, the retention window). So it needs the person to say, at that moment, that they understand that
   * (`confirmed`), it is logged as its own action, and what comes back is the Integrity Report with the confirmation stamped into it. It does not include the video: chunks are read one by one by the owner.
   */
  async exportPackage(userId: string, itemId: string, confirmed: boolean) {
    if (!confirmed) throw new BadRequestException('Confirm that you understand an exported copy is no longer protected by Lumo.');
    const report = await this.integrityReport(userId, itemId, 'export');
    return { ...report, export: { confirmedAt: new Date().toISOString(), statement: 'The person confirmed that an exported copy is no longer protected by Lumo access controls or retention.' } };
  }

  /**
   * PRO-5. Deletes evidence past its own keeping window (sealed time, else start time, plus `retentionDays`), unless flagged. Objects first, then rows, one item at a time: if an object delete
   * fails the row stays and the next run tries again, so a row never claims "deleted" while bytes remain. Run by `pnpm --filter api evidence:purge`, never by a request, and OFF unless EVIDENCE_RETENTION_ENABLED=true.
   */
  async purgeExpired(now: Date) {
    const { store } = this.ready();
    const items = await this.prisma.evidenceItem.findMany({ where: { flagged: false, retentionDays: { not: null } }, include: { chunks: { select: { objectKey: true } } } });
    const expired = items.filter((i) => (i.sealedAt ?? i.startedAt).getTime() + (i.retentionDays as number) * 86_400_000 < now.getTime());
    let deleted = 0;
    const failed: string[] = [];
    for (const i of expired) {
      try {
        for (const c of i.chunks) await store.delete(c.objectKey);
        await this.prisma.evidenceAccess.create({ data: { itemId: null, userId: i.userId, action: 'purge', outcome: 'allowed' } });
        await this.prisma.evidenceItem.delete({ where: { id: i.id } });
        deleted++;
      } catch {
        failed.push(i.id);
      }
    }
    return { examined: items.length, expired: expired.length, deleted, failed };
  }
}
