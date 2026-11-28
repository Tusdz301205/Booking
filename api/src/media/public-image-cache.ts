import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile, rename, readdir, stat, unlink } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import sharp from 'sharp';
import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import type { R2MediaStorage } from './media-storage.js';

export const IMAGE_WIDTHS = [320, 640, 960] as const;
export interface ImageReference { storageKey: string; mimeType: string; sizeBytes: number; sha256: string }
const digest = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex');
const recipe = `webp-v1-q78-${sharp.versions.sharp}-${sharp.versions.vips}`;
export function publicImageEtag(media: ImageReference, width?: number) {
  return width ? `W/"${digest(`${recipe}:${media.sha256}:${media.mimeType}:${width}`)}"` : `"${media.sha256}"`;
}
export function matchesImageEtag(header: string | undefined, etag: string) {
  return typeof header === 'string' && header.length <= 8192 && header.split(',').some(value => value.trim() === '*' || value.trim().replace(/^W\//, '') === etag.replace(/^W\//, ''));
}

// Stores verified bytes only. Authorization is deliberately outside this cache
// and is checked on every request, including conditional and disk-cache hits.
export class PublicImageCache {
  private readonly memory = new Map<string, { bytes: Buffer; expires: number }>();
  private readonly pending = new Map<string, Promise<Buffer>>();
  private memoryBytes = 0;
  private renders = 0;
  private readonly waiters: (() => void)[] = [];
  private pruning?: Promise<void>;
  private lastPruned = 0;
  private writtenSincePrune = 0;
  private readonly directory: string;
  constructor(private readonly storage: Pick<R2MediaStorage, 'get'>, private readonly options: { directory?: string; maxBytes?: number; ttlMs?: number; now?: () => number } = {}) {
    this.directory = resolve(options.directory ?? process.env.MEDIA_IMAGE_CACHE_DIR ?? '.local/media-image-cache');
  }
  private now() { return this.options.now?.() ?? Date.now(); }
  private cached(key: string) {
    const entry = this.memory.get(key);
    if (!entry) return;
    this.memory.delete(key);
    if (entry.expires <= this.now()) { this.memoryBytes -= entry.bytes.length; return; }
    this.memory.set(key, entry);
    return entry.bytes;
  }
  private remember(key: string, bytes: Buffer) {
    const maximum = this.options.maxBytes ?? 128 * 1024 * 1024;
    if (bytes.length > maximum) return bytes;
    const previous = this.memory.get(key);
    if (previous) { this.memoryBytes -= previous.bytes.length; this.memory.delete(key); }
    while (this.memoryBytes + bytes.length > maximum && this.memory.size) {
      const oldest = this.memory.keys().next().value!;
      this.memoryBytes -= this.memory.get(oldest)!.bytes.length;
      this.memory.delete(oldest);
    }
    this.memory.set(key, { bytes, expires: this.now() + (this.options.ttlMs ?? 300_000) });
    this.memoryBytes += bytes.length;
    return bytes;
  }
  private async once(key: string, work: () => Promise<Buffer>) {
    const cached = this.cached(key);
    if (cached) return cached;
    const pending = this.pending.get(key);
    if (pending) return pending;
    if (this.pending.size >= 32) throw new ServiceUnavailableException('Image processing is busy; retry shortly');
    const promise = (async () => this.remember(key, await work()))();
    this.pending.set(key, promise);
    try { return await promise; } finally { this.pending.delete(key); }
  }
  original(media: ImageReference) {
    const key = digest(JSON.stringify([media.storageKey, media.sha256, media.sizeBytes, media.mimeType]));
    return this.once('original:' + key, () => this.storage.get(media.storageKey, media));
  }
  async thumbnail(media: ImageReference, width: number) {
    if (!IMAGE_WIDTHS.includes(width as typeof IMAGE_WIDTHS[number]) || !['image/png', 'image/jpeg', 'image/webp'].includes(media.mimeType)) throw new BadRequestException('Unsupported image size');
    const key = digest(JSON.stringify([recipe, media.sha256, media.mimeType, media.sizeBytes, width]));
    return this.once(key, async () => {
      const stored = await this.readDisk(key, media, width);
      if (stored) return stored;
      // Queue before reading the original so at most two large images are decoded.
      if (this.renders >= 2) await new Promise<void>(resolve => this.waiters.push(resolve));
      else this.renders++;
      try {
        const original = await this.original(media);
        let bytes: Buffer;
        try {
          bytes = await sharp(original, { limitInputPixels: 24_000_000, failOn: 'error', animated: false })
            .rotate().resize({ width, height: 1440, fit: 'inside', withoutEnlargement: true })
            .toColourspace('srgb').webp({ quality: 78, effort: 4 }).toBuffer();
        } catch { throw new ServiceUnavailableException('Image thumbnail is temporarily unavailable'); }
        await this.writeDisk(key, media, width, bytes);
        return bytes;
      } finally {
        const next = this.waiters.shift();
        if (next) next(); else this.renders--;
      }
    });
  }
  private async readDisk(key: string, media: ImageReference, width: number) {
    try {
      if ((await stat(join(this.directory, key + '.json'))).size > 4096) return;
      const metadata = JSON.parse(await readFile(join(this.directory, key + '.json'), 'utf8'));
      if (metadata.recipe !== recipe || metadata.sourceSha256 !== media.sha256 || metadata.sourceSize !== media.sizeBytes
        || metadata.width !== width || metadata.mimeType !== 'image/webp' || !Number.isInteger(metadata.sizeBytes)
        || metadata.sizeBytes < 1 || metadata.sizeBytes > 4 * 1024 * 1024 || !/^[a-f0-9]{64}$/.test(metadata.sha256)) return;
      const file = join(this.directory, key + '.webp');
      if ((await stat(file)).size !== metadata.sizeBytes) return;
      const bytes = await readFile(file);
      if (bytes.length === metadata.sizeBytes && digest(bytes) === metadata.sha256) return bytes;
    } catch { /* A cold/unavailable cache is rebuilt from verified source bytes. */ }
  }
  private async writeDisk(key: string, media: ImageReference, width: number, bytes: Buffer) {
    const temporary = join(this.directory, key + '.' + randomUUID() + '.tmp');
    try {
      await mkdir(this.directory, { recursive: true });
      await writeFile(temporary, bytes, { flag: 'wx', mode: 0o600 });
      await rename(temporary, join(this.directory, key + '.webp'));
      await writeFile(join(this.directory, key + '.json'), JSON.stringify({ recipe, sourceSha256: media.sha256, sourceSize: media.sizeBytes, width, mimeType: 'image/webp', sizeBytes: bytes.length, sha256: digest(bytes) }), { mode: 0o600 });
      this.writtenSincePrune += bytes.length;
      if (!this.pruning && (Date.now() - this.lastPruned > 60_000 || this.writtenSincePrune >= 16 * 1024 * 1024)) {
        this.lastPruned = Date.now();
        this.writtenSincePrune = 0;
        this.pruning = this.prune().catch(() => {}).finally(() => { this.pruning = undefined; });
      }
      await this.pruning;
    } catch { /* A read-only/full disk must not prevent image delivery. */ }
    finally { await unlink(temporary).catch(() => {}); }
  }
  private async prune() {
    const files = await readdir(this.directory), entries = [];
    let bytes = 0;
    for (const name of files) {
      if (!/^[a-f0-9]{64}\.(?:webp|json)$/.test(name)) continue;
      const info = await stat(join(this.directory, name)).catch(() => null);
      if (!info?.isFile()) continue;
      bytes += info.size; entries.push({ name, size: info.size, modified: info.mtimeMs });
    }
    entries.sort((a, b) => a.modified - b.modified);
    for (const entry of entries) {
      if (bytes <= 512 * 1024 * 1024 && Date.now() - entry.modified <= 7 * 86400_000) continue;
      await unlink(join(this.directory, entry.name)).catch(() => {});
      bytes -= entry.size;
    }
  }
}
