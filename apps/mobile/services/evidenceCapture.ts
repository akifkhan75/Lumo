/**
 * Evidence capture, the logic (PRO-1, docs/specs/EVIDENCE_PIPELINE.md, RECORDING_CONSENT.md). Pure of React and of the camera, so every rule can be tested without a device.
 *
 * Rules, each with a test:
 *  - CAPTURE IS REFUSED unless everything allows it, and the refusal says why: the kill-switch flag is on, the incident is not a duress incident (KI-28), the market is cleared (both legal
 *    confirmations), and the person has not been recorded without a visible indicator. Audio is never part of this: the recording is video-only until counsel answers (option A).
 *  - NOTHING HERE IS AWAITED BY SOS. `startCapture` is for the caller to fire and forget; every failure is caught and turned into a state, never thrown.
 *  - "BACKED UP" IS NEVER CLAIMED EARLY. `backedUp` is true only after the server sealed the recording and reported every position verified. A chunk the server did not verify stays pending.
 *  - A STORAGE-FULL OR DEAD NETWORK keeps the capture alive locally and reports the gap; it does not pretend.
 */
export const MAX_CHUNK_BYTES = 512 * 1024;
export const SEGMENT_SECONDS = 10;

export interface CaptureGate {
  flagOn: boolean;
  isDuress: boolean;
  /** The resolved market profile says recording is cleared: `recordingConsentConfirmed && legalReviewApproved`. */
  marketCleared: boolean;
  /** The camera permission the person has granted. */
  cameraGranted: boolean;
}
export type CaptureRefusal = 'paused' | 'duress' | 'market-not-cleared' | 'no-camera-permission';
export const REFUSAL_TEXT: Record<CaptureRefusal, string> = {
  paused: 'Recording is paused by Lumo for now.',
  duress: 'Recording is not available in this situation.',
  'market-not-cleared': 'Recording is not available where you are yet.',
  'no-camera-permission': 'Allow the camera to record. Nothing is being recorded.',
};
/** The first reason capture may not start, or null if it may. Order matters: a paused feature is reported before a missing permission. */
export function captureRefusal(g: CaptureGate): CaptureRefusal | null {
  if (!g.flagOn) return 'paused';
  if (g.isDuress) return 'duress';
  if (!g.marketCleared) return 'market-not-cleared';
  if (!g.cameraGranted) return 'no-camera-permission';
  return null;
}

/** Split bytes into pieces the server accepts (1 byte to 512 KiB). An empty input gives no pieces. */
export function splitIntoChunks(bytes: Uint8Array, max = MAX_CHUNK_BYTES): Uint8Array[] {
  const out: Uint8Array[] = [];
  for (let i = 0; i < bytes.length; i += max) out.push(bytes.subarray(i, Math.min(bytes.length, i + max)));
  return out;
}

export interface UploaderDeps {
  create: (input: { startedAt: string; incidentId?: string; country?: string }) => Promise<{ id: string }>;
  upload: (id: string, seq: number, body: { dataBase64: string; sha256: string }) => Promise<{ verified: boolean }>;
  seal: (id: string, chunkCount: number) => Promise<{ complete: boolean; missing: number[] }>;
  sha256Hex: (bytes: Uint8Array) => Promise<string>;
  toBase64: (bytes: Uint8Array) => string;
  now: () => Date;
}
export interface UploadSnapshot {
  state: 'idle' | 'recording' | 'sealing' | 'sealed' | 'unavailable';
  total: number;
  verified: number;
  /** Chunks produced but not (yet) verified by the server: still on the phone only. */
  pending: number;
  missing: number[];
  /** True ONLY when the server sealed it and reported every position verified. */
  backedUp: boolean;
  reason: string | null;
}

/** Uploads chunks in order, retrying. It never throws: a failure is a state the screen shows in words. */
export class EvidenceUploader {
  private id: string | null = null;
  private chunks: Uint8Array[] = [];
  private verified = new Set<number>();
  private state: UploadSnapshot['state'] = 'idle';
  private reason: string | null = null;
  private missing: number[] = [];
  private sealedComplete = false;
  private draining = false;

  constructor(private readonly deps: UploaderDeps, private readonly opts: { incidentId?: string; country?: string; maxAttempts?: number } = {}) {}

  snapshot(): UploadSnapshot {
    return { state: this.state, total: this.chunks.length, verified: this.verified.size, pending: this.chunks.length - this.verified.size, missing: this.missing, backedUp: this.state === 'sealed' && this.sealedComplete, reason: this.reason };
  }

  async start(): Promise<void> {
    try {
      this.id = (await this.deps.create({ startedAt: this.deps.now().toISOString(), incidentId: this.opts.incidentId, country: this.opts.country })).id;
      this.state = 'recording';
    } catch {
      // Not stored anywhere: the server could not open an item (no storage, not enabled, offline). Say so; the recording stays unbacked.
      this.state = 'unavailable';
      this.reason = 'The recording cannot be backed up right now.';
    }
  }

  /** Add a finished video segment. It is split and queued; the drain runs in the background of the caller. */
  async addSegment(bytes: Uint8Array): Promise<void> {
    for (const c of splitIntoChunks(bytes)) this.chunks.push(c);
    await this.drain();
  }

  private async drain(): Promise<void> {
    if (this.draining || !this.id || this.state === 'unavailable') return;
    this.draining = true;
    try {
      for (let seq = 0; seq < this.chunks.length; seq++) {
        if (this.verified.has(seq)) continue;
        if (!(await this.sendWithRetry(seq))) break; // keep order; the rest stay pending and are reported as such
      }
    } finally { this.draining = false; }
  }

  private async sendWithRetry(seq: number): Promise<boolean> {
    const max = this.opts.maxAttempts ?? 3;
    const bytes = this.chunks[seq];
    for (let attempt = 0; attempt < max; attempt++) {
      try {
        const res = await this.deps.upload(this.id as string, seq, { dataBase64: this.deps.toBase64(bytes), sha256: await this.deps.sha256Hex(bytes) });
        if (res.verified) { this.verified.add(seq); return true; }
      } catch { /* retry */ }
    }
    return false;
  }

  /** Stop recording: retry what is pending, then ask the server to seal. `backedUp` follows the server's answer, not our count. */
  async finish(): Promise<UploadSnapshot> {
    if (!this.id || this.state === 'unavailable') return this.snapshot();
    this.state = 'sealing';
    await this.drain();
    try {
      const r = await this.deps.seal(this.id, this.chunks.length);
      this.missing = r.missing;
      this.sealedComplete = r.complete && this.verified.size === this.chunks.length;
      this.state = 'sealed';
      if (!this.sealedComplete) this.reason = 'Some of the recording could not be backed up.';
    } catch {
      this.state = 'sealing';
      this.reason = 'The recording could not be sealed yet. It is not confirmed as backed up.';
    }
    return this.snapshot();
  }
}
