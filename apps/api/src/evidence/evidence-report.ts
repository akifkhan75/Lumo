import { createHash } from 'node:crypto';

/**
 * The Evidence Integrity Report (PRO-3): a pure function over rows, so what it says can be tested without a database or a store. It states what was verified, what is missing and who looked.
 *
 * WHAT IT DOES NOT CLAIM, on purpose: a hash shows a file has not changed since the server verified it. It does not prove who made the recording or that it is authentic in a legal sense, it is not
 * a statement about admissibility, and it cannot say evidence "cannot be deleted". The notice below is part of the report and is not optional.
 */
export const INTEGRITY_NOTICE =
  'Each hash shows that a chunk has not changed since the server stored and verified it. It does not prove who made the recording or that it is authentic in a legal sense, and Lumo makes no statement about whether it can be used in any proceeding.';

export interface ReportItem { id: string; incidentId: string | null; kind: string; status: string; startedAt: Date; sealedAt: Date | null; chunkCount: number | null; flagged: boolean; country: string | null; retentionDays: number | null }
export interface ReportChunk { seq: number; sizeBytes: number; sha256: string; uploadedAt: Date; verifiedAt: Date | null }
export interface ReportAccess { action: string; outcome: string; at: Date }

export function buildIntegrityReport(item: ReportItem, chunks: ReportChunk[], accesses: ReportAccess[], now: Date) {
  const sorted = [...chunks].sort((a, b) => a.seq - b.seq);
  const verified = sorted.filter((c) => c.verifiedAt);
  const have = new Set(verified.map((c) => c.seq));
  const sealed = item.status === 'sealed' && item.chunkCount !== null;
  const missing: number[] = [];
  if (sealed) for (let i = 0; i < (item.chunkCount as number); i++) if (!have.has(i)) missing.push(i);
  const notVerified = sorted.filter((c) => !c.verifiedAt).map((c) => c.seq);
  const manifest = verified.map((c) => `${c.seq}:${c.sizeBytes}:${c.sha256}`).join('\n');
  return {
    generatedAt: now.toISOString(),
    item: { id: item.id, incidentId: item.incidentId, kind: item.kind, status: item.status, startedAt: item.startedAt.toISOString(), sealedAt: item.sealedAt?.toISOString() ?? null, flaggedForKeeping: item.flagged, country: item.country, retentionDays: item.retentionDays },
    /** `complete` is only ever true for a SEALED item with every position verified. An open item is "still recording or interrupted", never complete. */
    upload: { complete: sealed && missing.length === 0 && notVerified.length === 0, sealed, expectedChunks: item.chunkCount, verifiedChunks: verified.length, missing, storedButNotVerified: notVerified },
    chunks: sorted.map((c) => ({ seq: c.seq, sizeBytes: c.sizeBytes, sha256: c.sha256, uploadedAt: c.uploadedAt.toISOString(), verifiedAt: c.verifiedAt?.toISOString() ?? null })),
    manifestSha256: createHash('sha256').update(manifest).digest('hex'),
    access: [...accesses].sort((a, b) => a.at.getTime() - b.at.getTime()).map((a) => ({ action: a.action, outcome: a.outcome, at: a.at.toISOString() })),
    notice: INTEGRITY_NOTICE,
  };
}
