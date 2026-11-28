import { createHash, randomUUID } from 'node:crypto';
import { NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
const KEY = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.bin$/;
const SHA256 = /^[a-f0-9]{64}$/;
const MAX_BYTES = 10 * 1024 * 1024;
const LOCATIONS: Readonly<Record<string, { folder: string; extension: string }>> = {
  'image/png': { folder: 'images', extension: 'png' },
  'image/jpeg': { folder: 'images', extension: 'jpg' },
  'image/webp': { folder: 'images', extension: 'webp' },
  'application/pdf': { folder: 'pdf', extension: 'pdf' },
};
const supportedMime = (mimeType: string) => Object.hasOwn(LOCATIONS, mimeType);

export const MEDIA_STORAGE = Symbol('MEDIA_STORAGE');

function validReference(storageKey: string, expected?: { sizeBytes: number; sha256: string }) {
  return KEY.test(storageKey) && (!expected || Number.isInteger(expected.sizeBytes) && expected.sizeBytes >= 1 && expected.sizeBytes <= MAX_BYTES && SHA256.test(expected.sha256));
}

interface R2Settings {
  endpoint: string;
  bucket: string;
  prefix: string;
  accessKeyId: string;
  secretAccessKey: string;
}

function r2Settings(): R2Settings {
  const accountId = process.env.R2_ACCOUNT_ID?.trim();
  const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim();
  const bucket = process.env.R2_BUCKET_NAME?.trim();
  const rawEndpoint = process.env.R2_ENDPOINT?.trim();
  const prefix = (process.env.R2_KEY_PREFIX?.trim() || '').replace(/^\/+|\/+$/g, '');
  if (!accountId || !/^[a-f0-9]{32}$/i.test(accountId) || !accessKeyId || !secretAccessKey || !bucket || !rawEndpoint) throw new ServiceUnavailableException('R2 storage is not configured');
  let endpoint: URL;
  try { endpoint = new URL(rawEndpoint); } catch { throw new ServiceUnavailableException('R2 storage is not configured'); }
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.search || endpoint.hash || endpoint.pathname !== '/' || endpoint.hostname !== `${accountId}.r2.cloudflarestorage.com`) throw new ServiceUnavailableException('Invalid R2 endpoint');
  if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket) || prefix && !/^[A-Za-z0-9!_.*'()/-]{1,128}$/.test(prefix)) throw new ServiceUnavailableException('Invalid R2 storage namespace');
  return { endpoint: endpoint.origin, bucket, prefix, accessKeyId, secretAccessKey };
}

function remoteUnavailable(): ServiceUnavailableException { return new ServiceUnavailableException('Media storage is temporarily unavailable'); }
function missingObject(error: unknown) {
  if (!error || typeof error !== 'object') return false;
  const value = error as { name?: unknown; $metadata?: { httpStatusCode?: unknown } };
  return value.name === 'NoSuchKey' || value.name === 'NotFound' || value.$metadata?.httpStatusCode === 404;
}

export class R2MediaStorage {
  private readonly settings: R2Settings;
  private readonly client: S3Client;

  constructor(client?: S3Client, settings?: R2Settings) {
    this.settings = settings ?? r2Settings();
    this.client = client ?? new S3Client({
      region: 'auto',
      endpoint: this.settings.endpoint,
      credentials: { accessKeyId: this.settings.accessKeyId, secretAccessKey: this.settings.secretAccessKey },
      maxAttempts: 3,
    });
  }

  private objectKey(storageKey: string) { return this.settings.prefix ? `${this.settings.prefix}/${storageKey}` : storageKey; }
  private typedObjectKey(storageKey: string, mimeType: string) {
    const location = LOCATIONS[mimeType];
    return this.objectKey(`${location.folder}/${storageKey.slice(0, -4)}.${location.extension}`);
  }

  // MIME comes from content inspection in each upload service, never a filename.
  // Keep the opaque DB key compatible with existing media/chat constraints.
  async put(bytes: Buffer, mimeType: string) {
    if (!Buffer.isBuffer(bytes) || bytes.length < 1 || bytes.length > MAX_BYTES || !supportedMime(mimeType)) throw new ServiceUnavailableException('Invalid media storage payload');
    const storageKey = randomUUID() + '.bin';
    try {
      await this.client.send(new PutObjectCommand({
        Bucket: this.settings.bucket,
        Key: this.typedObjectKey(storageKey, mimeType),
        Body: bytes,
        ContentLength: bytes.length,
        ContentType: mimeType,
        Metadata: { sha256: createHash('sha256').update(bytes).digest('hex'), size: String(bytes.length) },
      }));
      return storageKey;
    } catch { throw remoteUnavailable(); }
  }

  async get(storageKey: string, expected: { sizeBytes: number; sha256: string; mimeType: string }) {
    if (!validReference(storageKey, expected) || !supportedMime(expected.mimeType)) throw new NotFoundException('Media content not found');
    // Only a missing typed object permits a legacy lookup. Corrupt bytes or an
    // R2 outage must not be hidden by serving a different object.
    for (const key of [this.typedObjectKey(storageKey, expected.mimeType), this.objectKey(storageKey)]) {
      try {
        const response = await this.client.send(new GetObjectCommand({
          Bucket: this.settings.bucket,
          Key: key,
          // Fetch at most one byte beyond the trusted database size so a
          // replaced oversized object cannot cause an unbounded allocation.
          Range: `bytes=0-${expected.sizeBytes}`,
        }));
        if (!response.Body) throw new NotFoundException('Media content not found');
        const bytes = Buffer.from(await response.Body.transformToByteArray());
        if (bytes.length !== expected.sizeBytes || createHash('sha256').update(bytes).digest('hex') !== expected.sha256) throw new NotFoundException('Media content not found');
        return bytes;
      } catch (error) {
        if (missingObject(error)) continue;
        if (error instanceof NotFoundException) throw error;
        throw remoteUnavailable();
      }
    }
    throw new NotFoundException('Media content not found');
  }

  async discardUncommitted(storageKey: string, mimeType: string) {
    if (!validReference(storageKey) || !supportedMime(mimeType)) throw new NotFoundException('Media content not found');
    try { await this.client.send(new DeleteObjectCommand({ Bucket: this.settings.bucket, Key: this.typedObjectKey(storageKey, mimeType) })); }
    catch (error) { if (!missingObject(error)) throw remoteUnavailable(); }
  }
}
