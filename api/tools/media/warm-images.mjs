// Read-only database/R2 job. It creates only local, permission-gated derivatives.
import 'reflect-metadata';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { PrismaService } from '../../dist/prisma/prisma.service.js';
import { MediaService } from '../../dist/media/media.service.js';
import { R2MediaStorage } from '../../dist/media/media-storage.js';
const options = process.argv.slice(2);
if (options.length && (options.length !== 2 || options[0] !== '--limit' || !/^[1-9]\d{0,3}$/.test(options[1]))) throw new Error('Usage: npm run media:warm -- [--limit 1000]');
const limit = options.length ? Number(options[1]) : 1000;
if (limit > 1000) throw new Error('Warmup is limited to 1000 images per run');
const prisma = new PrismaService(), started = Date.now();
try {
  const items = await prisma.client.mediaFile.findMany({ where: { deletedAt: null, visibility: 'PUBLIC', mimeType: { in: ['image/png','image/jpeg','image/webp'] } }, select: { id: true, sizeBytes: true }, orderBy: { id: 'asc' }, take: limit });
  const service = new MediaService(prisma, new R2MediaStorage()), results = [];
  let index = 0, completed = 0;
  await Promise.all(Array.from({ length: 2 }, async () => {
    while (index < items.length) {
      const media = items[index++], widths = {}, begin = Date.now();
      try {
        for (const width of [320,640,960]) {
          const image = await service.publicContent(media.id, width);
          if (image.notModified) throw new Error('Unexpected conditional reply');
          widths[width] = image.bytes.length;
        }
        results.push({ id: media.id, originalBytes: media.sizeBytes, widths, elapsedMs: Date.now() - begin, status: 'READY' });
      } catch (error) {
        results.push({ id: media.id, status: error.getStatus?.() === 404 ? 'NOT_PUBLIC' : 'FAILED', code: error.getStatus?.() ?? 'ERROR' });
      }
      completed++;
      if (completed % 10 === 0 || completed === items.length) console.log(`Prepared ${completed}/${items.length} images`);
    }
  }));
  const ready = results.filter(row => row.status === 'READY'), failed = results.filter(row => row.status === 'FAILED');
  const report = { images: items.length, prepared: ready.length, skipped: results.filter(row => row.status === 'NOT_PUBLIC').length, failed: failed.length,
    originalBytes: ready.reduce((n,row) => n + row.originalBytes, 0), thumbnail640Bytes: ready.reduce((n,row) => n + row.widths[640], 0), elapsedMs: Date.now() - started, results };
  const directory = resolve(process.env.MEDIA_IMAGE_CACHE_DIR ?? '.local/media-image-cache');
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, 'warm-report.json'), JSON.stringify(report, null, 2));
  const { results: _, ...summary } = report;
  console.log(JSON.stringify(summary, null, 2));
  if (failed.length) process.exitCode = 1;
} finally { await prisma.onModuleDestroy(); }
