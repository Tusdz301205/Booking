import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { Actor } from '../common/tenant-scope.js';
import { classifyBookingDatabaseFailure } from '../bookings/booking-db-errors.js';
import { inspectMediaContent } from './media-content.js';
import { MEDIA_STORAGE, R2MediaStorage } from './media-storage.js';
import { lockMediaUpload, requireMediaOwner, requireMediaSession, requirePrivateMedia, requirePublicMedia } from './media-access.js';
import { lockSelf } from '../customers/customer-access.js';
import { UploadMediaBody } from './dto/media.dto.js';
import { IMAGE_WIDTHS, PublicImageCache, matchesImageEtag, publicImageEtag } from './public-image-cache.js';
import { validatePdfContent } from './pdf-validation.js';
export interface UploadFile { buffer: Buffer; mimetype: string; size: number }
function project(media: { id: string; purpose: string; mimeType: string; sizeBytes: number; visibility: string; businessId: string | null; branchId: string | null }) {
  return { id: media.id, purpose: media.purpose, mimeType: media.mimeType, sizeBytes: media.sizeBytes, visibility: media.visibility, businessId: media.businessId, branchId: media.branchId };
}
@Injectable()
export class MediaService {
  private readonly images: PublicImageCache;
  constructor(private readonly prisma: PrismaService, @Inject(MEDIA_STORAGE) private readonly storage: R2MediaStorage) { this.images = new PublicImageCache(storage); }
  metadata(actor: Actor, id: string) {
    return this.prisma.client.$transaction(async tx => { await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY'); return project(await requirePrivateMedia(tx, actor, id)); }, { isolationLevel: 'RepeatableRead', timeout: 15000 });
  }
  async content(id: string, actor?: Actor) {
    if (!actor) {
      const content = await this.publicContent(id);
      if (content.notModified) throw new NotFoundException('Media content not found');
      return content;
    }
    return this.prisma.client.$transaction(async tx => {
      if (actor) await lockSelf(tx, actor);
      // Image/document link writers already fence this same tuple in SQL.
      // READ COMMITTED observes current policy after a row wait and file I/O.
      await tx.$queryRaw`SELECT id FROM media_files WHERE id=${id}::uuid FOR SHARE`;
      const authorize = () => actor ? requirePrivateMedia(tx, actor, id) : requirePublicMedia(tx, id);
      const media = await authorize();
      const extensions: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'application/pdf': 'pdf' };
      const extension = Object.hasOwn(extensions, media.mimeType) ? extensions[media.mimeType] : undefined;
      const attachment = ['LEGAL_DOCUMENT', 'CONSENT_PROOF'].includes(media.purpose);
      if (!extension || media.mimeType === 'application/pdf' && !attachment) throw new NotFoundException('Media content not found');
      const bytes = await this.storage.get(media.storageKey, media);
      await authorize();
      return { bytes, mimeType: media.mimeType, disposition: `${attachment ? 'attachment' : 'inline'}; filename="${media.id}.${extension}"` };
    }, { isolationLevel: 'ReadCommitted', maxWait: 5000, timeout: 15000 });
  }
  private readPublic(id: string) {
    return this.prisma.client.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM media_files WHERE id=${id}::uuid FOR SHARE`;
      return requirePublicMedia(tx, id);
    }, { isolationLevel: 'ReadCommitted', maxWait: 5000, timeout: 15000 });
  }
  async publicContent(id: string, width?: number, ifNoneMatch?: string) {
    if (width !== undefined && !IMAGE_WIDTHS.includes(width as typeof IMAGE_WIDTHS[number])) throw new BadRequestException('Unsupported image size');
    const media = await this.readPublic(id);
    const extensions: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
    if (!Object.hasOwn(extensions, media.mimeType)) throw new NotFoundException('Media content not found');
    const etag = publicImageEtag(media, width);
    const notModified = matchesImageEtag(ifNoneMatch, etag);
    // No database connection or row lock is retained during R2 I/O/encoding.
    const bytes = notModified ? undefined : width ? await this.images.thumbnail(media, width) : await this.images.original(media);
    // Recheck revocation/visibility after I/O, even on a cache hit or 304.
    const current = await this.readPublic(id);
    if (current.sha256 !== media.sha256 || current.storageKey !== media.storageKey || current.mimeType !== media.mimeType || current.sizeBytes !== media.sizeBytes) throw new NotFoundException('Media content changed');
    if (notModified) return { notModified: true as const, etag };
    return { notModified: false as const, etag, bytes: bytes!, mimeType: width ? 'image/webp' : media.mimeType,
      disposition: `inline; filename="${media.id}${width ? '-' + width : ''}.${width ? 'webp' : extensions[media.mimeType]}"` };
  }
  async upload(actor: Actor, file: UploadFile | undefined, body: UploadMediaBody) {
    if (!file || !Buffer.isBuffer(file.buffer) || file.size !== file.buffer.length) throw new BadRequestException('One valid file is required');
    const info = inspectMediaContent(file.buffer, file.mimetype, body.purpose), businessId = body.businessId ?? null, branchId = body.branchId ?? null;
    await this.prisma.client.$transaction(async tx => {
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      await requireMediaSession(tx, actor);
      if (body.purpose === 'AVATAR') { if (businessId || branchId) throw new BadRequestException('Avatar has personal scope'); }
      else { if (!businessId) throw new BadRequestException('Business scope required'); await requireMediaOwner(tx, actor, businessId, branchId); }
    }, { isolationLevel: 'RepeatableRead', timeout: 15000 });
    if (info.mimeType === 'application/pdf') await validatePdfContent(file.buffer);
    const storageKey = await this.storage.put(file.buffer, info.mimeType);
    let uncertainCommit = false;
    try {
      for (let attempt = 0; attempt < 4; attempt++) {
        let callbackCompleted = false;
        try {
          return await this.prisma.client.$transaction(async tx => {
            await lockMediaUpload(tx, actor, body.purpose, businessId, branchId);
            const media = await tx.mediaFile.create({ data: { purpose: body.purpose, businessId, branchId, uploaderId: actor.userId, storageKey, mimeType: info.mimeType, sizeBytes: info.sizeBytes, sha256: info.sha256, visibility: 'PRIVATE' } });
            await tx.auditLog.create({ data: { actorId: actor.userId, businessId, branchId, action: 'MEDIA_UPLOAD', entityType: 'MediaFile', entityId: media.id, metadata: { purpose: media.purpose, mimeType: media.mimeType, sizeBytes: media.sizeBytes } } });
            if (body.purpose === 'AVATAR') await requireMediaSession(tx, actor); else await requireMediaOwner(tx, actor, businessId!, branchId);
            callbackCompleted = true;
            return project(media);
          }, { isolationLevel: 'Serializable', maxWait: 5000, timeout: 15000 });
        } catch (error) {
          if (classifyBookingDatabaseFailure(error) !== 'RETRY_TRANSACTION') { uncertainCommit = callbackCompleted; throw error; }
          if (attempt === 3) throw new ConflictException('Media scope changed concurrently; retry');
        }
      }
      throw new ConflictException('Media scope changed concurrently; retry');
    } catch (error) {
      // A lost COMMIT response may still have persisted metadata. Resolve the
      // opaque key before deleting bytes; if the DB is unreachable, preserve the
      // private file rather than damaging a possibly committed media object.
      let committed;
      try { committed = await this.prisma.client.mediaFile.findUnique({ where: { storageKey }, select: { id: true } }); }
      catch { throw error; }
      if (committed) return this.metadata(actor, committed.id);
      // Absence on another connection cannot disprove an in-flight COMMIT.
      // Only callback failures or explicit transaction-abort codes prove that
      // no commit can still materialize. Unknown outcomes retain private bytes.
      if (uncertainCommit) throw error;
      await this.storage.discardUncommitted(storageKey, info.mimeType);
      throw error;
    }
  }
}
