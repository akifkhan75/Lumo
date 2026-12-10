import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';

/**
 * Where encrypted evidence chunks live. Only CIPHERTEXT ever reaches a store. The port is small so a test double and the real S3-compatible adapter (AWS S3, Cloudflare R2, MinIO) are interchangeable,
 * and so a failure is a thrown error here, never a quiet "ok".
 */
export interface EvidenceStore {
  put(key: string, bytes: Buffer): Promise<void>;
  get(key: string): Promise<Buffer>;
  delete(key: string): Promise<void>;
}

export interface EvidenceStoreConfig {
  endpoint?: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
}

/** Null when storage is not configured. There is NO local-disk or in-memory fallback: evidence the server only appeared to keep would be a fake success (PLAT-9). */
export function readEvidenceStoreConfig(env: NodeJS.ProcessEnv = process.env): EvidenceStoreConfig | null {
  const bucket = env.EVIDENCE_S3_BUCKET?.trim();
  const accessKeyId = env.EVIDENCE_S3_ACCESS_KEY_ID?.trim();
  const secretAccessKey = env.EVIDENCE_S3_SECRET_ACCESS_KEY?.trim();
  if (!bucket || !accessKeyId || !secretAccessKey) return null;
  return { endpoint: env.EVIDENCE_S3_ENDPOINT?.trim() || undefined, region: env.EVIDENCE_S3_REGION?.trim() || 'auto', bucket, accessKeyId, secretAccessKey };
}

export class S3EvidenceStore implements EvidenceStore {
  private readonly client: S3Client;
  constructor(private readonly cfg: EvidenceStoreConfig) {
    this.client = new S3Client({
      region: cfg.region,
      endpoint: cfg.endpoint,
      forcePathStyle: Boolean(cfg.endpoint), // MinIO and most S3-compatible stores want path-style
      credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey },
    });
  }
  async put(key: string, bytes: Buffer): Promise<void> {
    await this.client.send(new PutObjectCommand({ Bucket: this.cfg.bucket, Key: key, Body: bytes, ContentType: 'application/octet-stream' }));
  }
  async get(key: string): Promise<Buffer> {
    const out = await this.client.send(new GetObjectCommand({ Bucket: this.cfg.bucket, Key: key }));
    if (!out.Body) throw new Error('empty object body');
    return Buffer.from(await out.Body.transformToByteArray());
  }
  async delete(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.cfg.bucket, Key: key }));
  }
}
