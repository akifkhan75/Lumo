import { describe, expect, it } from 'vitest';
import { buildIntegrityReport, INTEGRITY_NOTICE } from './evidence-report';

const T = new Date('2026-12-10T10:00:00Z');
const item = (o = {}) => ({ id: 'i', incidentId: null, kind: 'video', status: 'sealed', startedAt: T, sealedAt: T, chunkCount: 3, flagged: false, country: 'PK', retentionDays: 90, ...o });
const ch = (seq: number, verified = true) => ({ seq, sizeBytes: 10, sha256: 'a'.repeat(64), uploadedAt: T, verifiedAt: verified ? T : null });

describe('integrity report', () => {
  it('is complete only when sealed and every position is verified', () => {
    expect(buildIntegrityReport(item(), [ch(0), ch(1), ch(2)], [], T).upload.complete).toBe(true);
  });
  it('names a gap instead of hiding it', () => {
    const r = buildIntegrityReport(item(), [ch(0), ch(2)], [], T);
    expect(r.upload).toMatchObject({ complete: false, missing: [1], verifiedChunks: 2 });
  });
  it('a stored-but-unverified chunk is not counted as backed up', () => {
    const r = buildIntegrityReport(item(), [ch(0), ch(1), ch(2, false)], [], T);
    expect(r.upload).toMatchObject({ complete: false, missing: [2], storedButNotVerified: [2], verifiedChunks: 2 });
  });
  it('an open item is never complete', () => {
    expect(buildIntegrityReport(item({ status: 'open', chunkCount: null, sealedAt: null }), [ch(0)], [], T).upload.complete).toBe(false);
  });
  it('lists access in time order, including refusals, and always carries the notice', () => {
    const r = buildIntegrityReport(item(), [], [{ action: 'read', outcome: 'refused', at: new Date(T.getTime() + 5) }, { action: 'upload', outcome: 'allowed', at: T }], T);
    expect(r.access.map((a) => a.action)).toEqual(['upload', 'read']);
    expect(r.notice).toBe(INTEGRITY_NOTICE);
  });
  it('makes no claim of admissibility or permanence anywhere in the report', () => {
    const text = JSON.stringify(buildIntegrityReport(item(), [ch(0)], [], T)).toLowerCase();
    expect(text).not.toMatch(/court-admissible|legally admissible|cannot be deleted|tamper-proof/);
  });
  it('the manifest hash changes when any chunk hash changes', () => {
    const a = buildIntegrityReport(item(), [ch(0), ch(1), ch(2)], [], T).manifestSha256;
    const b = buildIntegrityReport(item(), [ch(0), { ...ch(1), sha256: 'b'.repeat(64) }, ch(2)], [], T).manifestSha256;
    expect(a).not.toBe(b);
  });
});
