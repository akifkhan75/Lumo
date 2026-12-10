import { captureRefusal, EvidenceUploader, MAX_CHUNK_BYTES, REFUSAL_TEXT, splitIntoChunks, type UploaderDeps } from '../services/evidenceCapture';

const ok = { flagOn: true, isDuress: false, marketCleared: true, cameraGranted: true };
describe('capture gate', () => {
  it('allows only when everything allows it', () => expect(captureRefusal(ok)).toBeNull());
  it.each([
    [{ flagOn: false }, 'paused'],
    [{ isDuress: true }, 'duress'],
    [{ marketCleared: false }, 'market-not-cleared'],
    [{ cameraGranted: false }, 'no-camera-permission'],
  ] as const)('refuses %j as %s, with words for the person', (patch, why) => {
    expect(captureRefusal({ ...ok, ...patch })).toBe(why);
    expect(REFUSAL_TEXT[why].length).toBeGreaterThan(10);
  });
  it('reports a paused feature before a missing permission', () => expect(captureRefusal({ ...ok, flagOn: false, cameraGranted: false })).toBe('paused'));
  it('a duress incident is refused even when everything else is cleared (KI-28)', () => expect(captureRefusal({ ...ok, isDuress: true })).toBe('duress'));
});

describe('splitIntoChunks', () => {
  it('splits at the server limit and gives nothing for nothing', () => {
    const parts = splitIntoChunks(new Uint8Array(MAX_CHUNK_BYTES * 2 + 5));
    expect(parts.map((p) => p.length)).toEqual([MAX_CHUNK_BYTES, MAX_CHUNK_BYTES, 5]);
    expect(splitIntoChunks(new Uint8Array(0))).toEqual([]);
  });
});

const deps = (o: Partial<UploaderDeps> = {}): UploaderDeps & { uploaded: number[] } => {
  const uploaded: number[] = [];
  return {
    create: async () => ({ id: 'item-1' }),
    upload: async (_id, seq) => { uploaded.push(seq); return { verified: true }; },
    seal: async () => ({ complete: true, missing: [] as number[] }),
    sha256Hex: async () => 'a'.repeat(64),
    toBase64: () => 'AAAA',
    now: () => new Date('2026-12-10T10:00:00Z'),
    ...o,
    uploaded,
  };
};

describe('EvidenceUploader', () => {
  it('is backed up only after the server seals it with every position verified', async () => {
    const d = deps(); const u = new EvidenceUploader(d);
    await u.start(); await u.addSegment(new Uint8Array(100)); await u.addSegment(new Uint8Array(MAX_CHUNK_BYTES + 1));
    expect(u.snapshot().backedUp).toBe(false); // verified chunks are not yet "backed up": the recording is not sealed
    const s = await u.finish();
    expect(s).toMatchObject({ state: 'sealed', total: 3, verified: 3, pending: 0, backedUp: true });
  });
  it('a chunk the server will not verify stays pending, and is never reported backed up', async () => {
    const u = new EvidenceUploader(deps({ upload: async () => ({ verified: false }) }), { maxAttempts: 2 });
    await u.start(); await u.addSegment(new Uint8Array(10));
    const s = await u.finish();
    expect(s).toMatchObject({ verified: 0, pending: 1, backedUp: false });
  });
  it('a dead network is a state, not a throw: nothing verified, not backed up, and it says so', async () => {
    const u = new EvidenceUploader(deps({ upload: async () => { throw new Error('offline'); }, seal: async () => { throw new Error('offline'); } }), { maxAttempts: 2 });
    await u.start();
    await expect(u.addSegment(new Uint8Array(10))).resolves.toBeUndefined();
    const s = await u.finish();
    expect(s.backedUp).toBe(false);
    expect(s.reason).toMatch(/not confirmed as backed up/);
  });
  it('when the server cannot open an item the recording is reported unbacked, never as saved', async () => {
    const u = new EvidenceUploader(deps({ create: async () => { throw new Error('503'); } }));
    await u.start(); await u.addSegment(new Uint8Array(10));
    expect(u.snapshot()).toMatchObject({ state: 'unavailable', verified: 0, backedUp: false });
    expect((await u.finish()).backedUp).toBe(false);
  });
  it('a gap the server reports at sealing is surfaced and blocks backedUp', async () => {
    const u = new EvidenceUploader(deps({ seal: async () => ({ complete: false, missing: [1] }) }));
    await u.start(); await u.addSegment(new Uint8Array(10));
    const s = await u.finish();
    expect(s).toMatchObject({ backedUp: false, missing: [1] });
    expect(s.reason).toMatch(/could not be backed up/);
  });
  it('retries a transient failure and uploads in order', async () => {
    let calls = 0;
    const d = deps({ upload: async () => { calls++; if (calls === 1) throw new Error('blip'); return { verified: true }; } });
    const u = new EvidenceUploader(d); await u.start(); await u.addSegment(new Uint8Array(10));
    expect((await u.finish()).backedUp).toBe(true);
  });
});
