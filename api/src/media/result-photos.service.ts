import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { Actor } from '../common/tenant-scope.js';
import { isUUID } from 'class-validator';
import { classifyBookingDatabaseFailure } from '../bookings/booking-db-errors.js';
import { lockMediaUpload, requireMediaOwner, resultConsentWhere } from './media-access.js';
import { CaptureResultConsent, CreateResultPhoto, PublishResultPhotos, ResultPhotoQuery, ResultPhotoVersion } from './dto/result-photos.dto.js';
import { PUBLIC_SERVICE } from '../services/services.service.js';
import { GalleryQuery } from './dto/gallery.dto.js';
const select = { id: true, serviceId: true, mediaId: true, bookingId: true, bookingServiceId: true, visibility: true, consentSubjectId: true,
  consentSubjectReference: true, proofMediaId: true, consentCapturedAt: true, consentSource: true, consentVersion: true, revokedAt: true, publishedAt: true, createdAt: true, updatedAt: true } as const;
async function serviceScope(tx: Prisma.TransactionClient, id: string, historicalRead = false) {
  if (!isUUID(id)) throw new BadRequestException('Invalid result service');
  const service = await tx.service.findFirst({ where: { id, ...(historicalRead ? {} : { deletedAt: null }), branch: { ...(historicalRead ? {} : { deletedAt: null }), business: { deletedAt: null } } }, select: { id: true, branchId: true, branch: { select: { businessId: true } } } });
  if (!service) throw new NotFoundException('Result service not found');
  return { businessId: service.branch.businessId, branchId: service.branchId };
}
async function proof(tx: Prisma.TransactionClient, id: string | null | undefined, scope: { businessId: string; branchId: string }) {
  if (id && !await tx.mediaFile.findFirst({ where: { id, purpose: 'CONSENT_PROOF', visibility: 'PRIVATE', deletedAt: null, businessId: scope.businessId, OR: [{ branchId: null }, { branchId: scope.branchId }] }, select: { id: true } })) throw new BadRequestException('Private consent proof unavailable');
}
@Injectable()
export class ResultPhotosService {
  constructor(private readonly prisma: PrismaService) {}
  list(actor: Actor, query: ResultPhotoQuery) {
    return this.prisma.client.$transaction(async tx => {
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY'); const scope = await serviceScope(tx, query.serviceId, true); await requireMediaOwner(tx, actor, scope.businessId, null);
      const where = { serviceId: query.serviceId, imageType: 'RESULT' as const, deletedAt: null, media: { deletedAt: null } };
      const total = await tx.serviceImage.count({ where }), items = await tx.serviceImage.findMany({ where, select, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (query.page - 1) * query.limit, take: query.limit });
      return { items, total, page: query.page, limit: query.limit };
    }, { isolationLevel: 'RepeatableRead', timeout: 15000 });
  }
  get(actor: Actor, id: string) {
    return this.prisma.client.$transaction(async tx => {
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY'); const photo = await tx.serviceImage.findFirst({ where: { id, imageType: 'RESULT', deletedAt: null, media: { deletedAt: null } }, select });
      if (!photo) throw new NotFoundException('Result photo not found'); const scope = await serviceScope(tx, photo.serviceId, true); await requireMediaOwner(tx, actor, scope.businessId, null); return photo;
    }, { isolationLevel: 'RepeatableRead', timeout: 15000 });
  }
  private async write<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    for (let attempt = 0; attempt < 4; attempt++) {
      try { return await this.prisma.client.$transaction(work, { isolationLevel: 'Serializable', maxWait: 5000, timeout: 15000 }); }
      catch (error) { if (classifyBookingDatabaseFailure(error) !== 'RETRY_TRANSACTION') throw error; if (attempt === 3) throw new ConflictException('Result photo changed concurrently; retry'); }
    }
    throw new ConflictException('Result photo changed concurrently; retry');
  }
  create(actor: Actor, body: CreateResultPhoto) {
    if (body.bookingId ? body.consentSubjectReference !== undefined : !body.consentSubjectReference || !body.proofMediaId || body.bookingServiceId !== undefined) throw new BadRequestException('Use booking provenance or identified external subject with private proof');
    return this.write(async tx => {
      const scope = await serviceScope(tx, body.serviceId); await requireMediaOwner(tx, actor, scope.businessId, scope.branchId); await lockMediaUpload(tx, actor, 'RESULT', scope.businessId, scope.branchId);
      let customerId: string | undefined;
      if (body.bookingId) {
        await tx.$queryRaw`SELECT id FROM bookings WHERE id=${body.bookingId}::uuid FOR UPDATE`;
        const booking = await tx.booking.findFirst({ where: { id: body.bookingId, branchId: scope.branchId, deletedAt: null }, select: { customerId: true } });
        if (!booking || !await tx.bookingService.findFirst({ where: { bookingId: body.bookingId, serviceId: body.serviceId, ...(body.bookingServiceId ? { id: body.bookingServiceId } : {}) }, select: { id: true } })) throw new BadRequestException('Booking provenance does not match result service');
        customerId = booking.customerId;
      }
      for (const id of [...new Set([body.mediaId, ...(body.proofMediaId ? [body.proofMediaId] : [])].map(value => value.toLowerCase()))].sort()) await tx.$queryRaw`SELECT id FROM media_files WHERE id=${id}::uuid FOR UPDATE`;
      if (!await tx.mediaFile.findFirst({ where: { id: body.mediaId, purpose: 'RESULT', deletedAt: null, visibility: 'PRIVATE', businessId: scope.businessId, OR: [{ branchId: null }, { branchId: scope.branchId }] }, select: { id: true } })) throw new BadRequestException('Private result media unavailable');
      await proof(tx, body.proofMediaId, scope);
      if (await tx.serviceImage.findUnique({ where: { serviceId_mediaId: { serviceId: body.serviceId, mediaId: body.mediaId } }, select: { id: true } })) throw new ConflictException('Result media already linked to service');
      const photo = await tx.serviceImage.create({ data: { serviceId: body.serviceId, mediaId: body.mediaId, imageType: 'RESULT', visibility: 'PRIVATE', bookingId: body.bookingId, bookingServiceId: body.bookingServiceId, consentSubjectId: customerId, consentSubjectReference: body.consentSubjectReference, proofMediaId: body.proofMediaId }, select });
      await tx.auditLog.create({ data: { actorId: actor.userId, ...scope, action: 'RESULT_PHOTO_CREATE', entityType: 'ServiceImage', entityId: photo.id } }); await requireMediaOwner(tx, actor, scope.businessId, scope.branchId); return photo;
    });
  }
  capture(actor: Actor, id: string, body: CaptureResultConsent) {
    return this.write(async tx => {
      const initial = await tx.serviceImage.findFirst({ where: { id, imageType: 'RESULT', deletedAt: null }, select: { serviceId: true, mediaId: true, proofMediaId: true } });
      if (!initial) throw new NotFoundException('Result photo not found'); const scope = await serviceScope(tx, initial.serviceId); await requireMediaOwner(tx, actor, scope.businessId, scope.branchId); await lockMediaUpload(tx, actor, 'RESULT', scope.businessId, scope.branchId);
      for (const mediaId of [...new Set([initial.mediaId, ...(initial.proofMediaId ? [initial.proofMediaId] : [])].map(value => value.toLowerCase()))].sort()) await tx.$queryRaw`SELECT id FROM media_files WHERE id=${mediaId}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM service_images WHERE id=${id}::uuid FOR UPDATE`;
      const photo = await tx.serviceImage.findFirst({ where: { id, imageType: 'RESULT', deletedAt: null, media: { deletedAt: null } }, select });
      if (!photo) throw new NotFoundException('Result photo not found'); if (photo.visibility !== 'PRIVATE' || photo.revokedAt) throw new ConflictException('Consent can only be captured for a private unrevoked photo');
      const now = new Date(), capturedAt = new Date(body.capturedAt); if (!Number.isFinite(+capturedAt) || capturedAt > now) throw new BadRequestException('Consent capture time must not be in the future');
      if (!photo.consentSubjectId && (!photo.consentSubjectReference || !photo.proofMediaId)) throw new BadRequestException('Identified consent subject required'); await proof(tx, photo.proofMediaId, scope);
      const updated = await tx.serviceImage.update({ where: { id }, data: { consentCapturedAt: capturedAt, consentSource: body.source, consentVersion: body.version, consentCapturedById: actor.userId }, select });
      await tx.auditLog.create({ data: { actorId: actor.userId, ...scope, action: 'RESULT_CONSENT_CAPTURE', entityType: 'ServiceImage', entityId: id } }); await requireMediaOwner(tx, actor, scope.businessId, scope.branchId); return updated;
    });
  }
  publicList(serviceId: string, query: GalleryQuery) {
    return this.prisma.client.$transaction(async tx => {
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      if (!isUUID(serviceId)) throw new BadRequestException('Invalid result service');
      const service = await tx.service.findFirst({ where: { AND: [{ id: serviceId }, PUBLIC_SERVICE] }, select: { branch: { select: { businessId: true } } } });
      if (!service) throw new NotFoundException('Result service not found');
      const consent = resultConsentWhere(tx, service.branch.businessId), where: Prisma.ServiceImageWhereInput = {
        AND: [{ serviceId }, consent], media: { purpose: 'RESULT', visibility: 'PUBLIC', deletedAt: null, service_image_media: { every: consent } },
      };
      const total = await tx.serviceImage.count({ where }), items = await tx.serviceImage.findMany({ where, select: { id: true, serviceId: true, mediaId: true, sortOrder: true, publishedAt: true }, orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }], skip: (query.page - 1) * query.limit, take: query.limit });
      return { items: items.map(item => ({ ...item, imageType: 'RESULT', contentUrl: `/api/v1/media/public/${item.mediaId}` })), total, page: query.page, limit: query.limit };
    }, { isolationLevel: 'RepeatableRead', timeout: 15000 });
  }
  publish(actor: Actor, body: PublishResultPhotos) {
    const requested = new Map(body.photos.map(item => [item.id.toLowerCase(), item.expectedUpdatedAt]));
    if (requested.size !== body.photos.length) throw new BadRequestException('Duplicate result photo');
    return this.write(async tx => {
      const initial = await tx.mediaFile.findFirst({ where: { id: body.mediaId, purpose: 'RESULT', deletedAt: null }, select: { businessId: true } });
      if (!initial?.businessId) throw new NotFoundException('Result media not found'); const businessId = initial.businessId;
      await requireMediaOwner(tx, actor, businessId, null); await lockMediaUpload(tx, actor, 'RESULT', businessId, null);
      const aliases = await tx.serviceImage.findMany({ where: { mediaId: body.mediaId, imageType: 'RESULT' }, select: { ...select, deletedAt: true, consentCapturedById: true }, orderBy: { id: 'asc' }, take: 101 });
      if (!aliases.length || aliases.length > 100 || aliases.length !== requested.size || aliases.some(photo => !requested.has(photo.id))) throw new ConflictException('Explicitly include every use of this result file, up to 100');
      const scopes = new Map<string, { businessId: string; branchId: string }>();
      for (const photo of aliases) { const scope = await serviceScope(tx, photo.serviceId); if (scope.businessId !== businessId) throw new BadRequestException('Result scope mismatch'); scopes.set(photo.serviceId, scope); }
      for (const id of [...new Set([...scopes.values()].map(scope => scope.branchId))].sort()) await tx.$queryRaw`SELECT id FROM branches WHERE id=${id}::uuid FOR UPDATE`;
      const mediaIds = [...new Set([body.mediaId.toLowerCase(), ...aliases.flatMap(photo => photo.proofMediaId ? [photo.proofMediaId] : [])])].sort();
      for (const id of mediaIds) await tx.$queryRaw`SELECT id FROM media_files WHERE id=${id}::uuid FOR UPDATE`;
      for (const photo of aliases) await tx.$queryRaw`SELECT id FROM service_images WHERE id=${photo.id}::uuid FOR UPDATE`;
      const media = await tx.mediaFile.findFirst({ where: { id: body.mediaId, purpose: 'RESULT', deletedAt: null, businessId }, select: { visibility: true } });
      if (!media) throw new NotFoundException('Result media not found'); const now = new Date();
      for (const photo of aliases) {
        if (photo.deletedAt || photo.revokedAt || !photo.consentCapturedAt || photo.consentCapturedAt > now || !photo.consentSource?.trim() || !photo.consentVersion?.trim() || !photo.consentCapturedById || !photo.consentSubjectId && (!photo.consentSubjectReference?.trim() || !photo.proofMediaId)) throw new ConflictException('Every result use requires complete unrevoked consent');
        if (!await tx.service.findFirst({ where: { AND: [{ id: photo.serviceId }, PUBLIC_SERVICE] }, select: { id: true } })) throw new ConflictException('Result service is not public');
        await proof(tx, photo.proofMediaId, scopes.get(photo.serviceId)!);
      }
      const response = async () => ({ mediaId: body.mediaId.toLowerCase(), photos: await tx.serviceImage.findMany({ where: { mediaId: body.mediaId, imageType: 'RESULT' }, select, orderBy: { id: 'asc' }, take: 100 }) });
      if (media.visibility === 'PUBLIC' && aliases.every(photo => photo.visibility === 'PUBLIC')) { await requireMediaOwner(tx, actor, businessId, null); return response(); }
      for (const photo of aliases) if (+photo.updatedAt !== +new Date(requested.get(photo.id)!)) throw new ConflictException('Result photo changed; reload before publishing');
      for (const photo of aliases) await tx.serviceImage.update({ where: { id: photo.id }, data: { visibility: 'PUBLIC', publishedAt: now, publishedById: actor.userId } });
      await tx.mediaFile.update({ where: { id: body.mediaId }, data: { visibility: 'PUBLIC' } });
      await tx.auditLog.create({ data: { actorId: actor.userId, businessId, action: 'RESULT_PHOTO_PUBLISH', entityType: 'MediaFile', entityId: body.mediaId, metadata: { photoIds: aliases.map(photo => photo.id) } } });
      await requireMediaOwner(tx, actor, businessId, null); return response();
    });
  }
  withdraw(actor: Actor, id: string, body: ResultPhotoVersion, remove = false) {
    return this.write(async tx => {
      const initial = await tx.serviceImage.findFirst({ where: { id, imageType: 'RESULT', deletedAt: null }, select: { mediaId: true, media: { select: { businessId: true } } } });
      if (!initial?.media.businessId) throw new NotFoundException('Result photo not found'); const businessId = initial.media.businessId;
      // Business-wide Owner authority also permits withdrawal of an image whose
      // old service/branch was hidden. That cannot widen public delivery.
      await requireMediaOwner(tx, actor, businessId, null); await lockMediaUpload(tx, actor, 'RESULT', businessId, null);
      await tx.$queryRaw`SELECT id FROM media_files WHERE id=${initial.mediaId}::uuid FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM service_images WHERE id=${id}::uuid FOR UPDATE`;
      const photo = await tx.serviceImage.findFirst({ where: { id, imageType: 'RESULT', deletedAt: null }, select }); if (!photo) throw new NotFoundException('Result photo not found');
      if (photo.revokedAt && !remove) { await requireMediaOwner(tx, actor, businessId, null); return photo; }
      if (+photo.updatedAt !== +new Date(body.expectedUpdatedAt)) throw new ConflictException('Result photo changed; reload before withdrawal');
      await tx.mediaFile.update({ where: { id: initial.mediaId }, data: { visibility: 'PRIVATE' } });
      await tx.serviceImage.updateMany({ where: { mediaId: initial.mediaId, imageType: 'RESULT' }, data: { visibility: 'PRIVATE' } });
      const updated = await tx.serviceImage.update({ where: { id }, data: { visibility: 'PRIVATE', revokedAt: new Date(), ...(remove ? { deletedAt: new Date() } : {}) }, select });
      await tx.auditLog.create({ data: { actorId: actor.userId, businessId, action: remove ? 'RESULT_PHOTO_DELETE' : 'RESULT_CONSENT_WITHDRAW', entityType: 'ServiceImage', entityId: id } }); await requireMediaOwner(tx, actor, businessId, null); return updated;
    });
  }
}
