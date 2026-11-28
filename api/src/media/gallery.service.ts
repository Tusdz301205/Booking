import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { Actor } from '../common/tenant-scope.js';
import { PUBLIC_SERVICE } from '../services/services.service.js';
import { PUBLIC_COMBO } from '../combos/combos.service.js';
import { PUBLIC_STAFF } from '../staff/staff.service.js';
import { classifyBookingDatabaseFailure } from '../bookings/booking-db-errors.js';
import { lockMediaUpload, requireMediaOwner } from './media-access.js';
import { GalleryKind, GalleryLinkBody, GalleryQuery } from './dto/gallery.dto.js';
const branchPublic: Prisma.BranchWhereInput = { deletedAt: null, status: 'APPROVED', business: { deletedAt: null, status: 'APPROVED' }, OR: [{ district: { province: { code: 'HCM' } } }, { ward: { province: { code: 'HCM' } } }] };
// These SQL identifiers are exclusively server-defined; user input is never an
// identifier. All target IDs and query values stay bound parameters.
const tables = { business: ['business_images', 'business_id'], branch: ['branch_images', 'branch_id'], service: ['service_images', 'service_id'], combo: ['combo_images', 'combo_id'], staff: ['staff_images', 'staff_id'] } as const;
const linkSelect = { id: true, mediaId: true, sortOrder: true } as const;
type Scope = { businessId: string; branchId: string | null };
async function target(tx: Prisma.TransactionClient, kind: GalleryKind, id: string, publicRead: boolean): Promise<Scope> {
  if (!Object.hasOwn(tables, kind) || !isUUID(id)) throw new BadRequestException('Invalid gallery target');
  if (kind === GalleryKind.BUSINESS) {
    const item = await tx.business.findFirst({ where: { id, deletedAt: null, ...(publicRead ? { status: 'APPROVED', branch_business: { some: branchPublic } } : {}) }, select: { id: true } });
    if (item) return { businessId: item.id, branchId: null };
  } else if (kind === GalleryKind.BRANCH) {
    const item = await tx.branch.findFirst({ where: { id, ...(publicRead ? branchPublic : { deletedAt: null, business: { deletedAt: null } }) }, select: { id: true, businessId: true } });
    if (item) return { businessId: item.businessId, branchId: item.id };
  } else {
    const select = { branchId: true, branch: { select: { businessId: true } } } as const;
    const privateWhere = { id, deletedAt: null, branch: { deletedAt: null, business: { deletedAt: null } } };
    const item = kind === GalleryKind.SERVICE ? await tx.service.findFirst({ where: publicRead ? { AND: [{ id }, PUBLIC_SERVICE] } : privateWhere, select })
      : kind === GalleryKind.COMBO ? await tx.combo.findFirst({ where: publicRead ? { AND: [{ id }, PUBLIC_COMBO] } : privateWhere, select })
      : await tx.staffProfile.findFirst({ where: publicRead ? { AND: [{ id }, PUBLIC_STAFF] } : privateWhere, select });
    if (item) return { businessId: item.branch.businessId, branchId: item.branchId };
  }
  throw new NotFoundException('Gallery target not found');
}
@Injectable()
export class GalleryService {
  constructor(private readonly prisma: PrismaService) {}
  list(kind: GalleryKind, id: string, query: GalleryQuery, actor?: Actor) {
    return this.prisma.client.$transaction(async tx => {
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      const scope = await target(tx, kind, id, !actor);
      if (actor) await requireMediaOwner(tx, actor, scope.businessId, scope.branchId);
      const [table, column] = tables[kind], service = kind === GalleryKind.SERVICE;
      const active = service ? Prisma.sql`g.visibility='PUBLIC'` : Prisma.sql`g.active`;
      const where = Prisma.sql`g.${Prisma.raw(column)}=${id}::uuid AND m.deleted_at IS NULL AND m.purpose='PROMOTIONAL'
        ${service ? Prisma.sql`AND g.image_type='PROMOTIONAL' AND g.deleted_at IS NULL` : Prisma.empty}
        ${actor ? Prisma.empty : Prisma.sql`AND (${active}) AND m.visibility='PUBLIC'`}`;
      const count = await tx.$queryRaw<{ total: number }[]>(Prisma.sql`SELECT count(*)::int total FROM ${Prisma.raw(table)} g JOIN media_files m ON m.id=g.media_id WHERE ${where}`);
      const items = await tx.$queryRaw<{ id: string; mediaId: string; sortOrder: number; active: boolean; mimeType: string; sizeBytes: number }[]>(Prisma.sql`
        SELECT g.id,g.media_id AS "mediaId",g.sort_order AS "sortOrder",(${active}) AS active,m.mime_type AS "mimeType",m.size_bytes AS "sizeBytes"
        FROM ${Prisma.raw(table)} g JOIN media_files m ON m.id=g.media_id WHERE ${where}
        ORDER BY g.sort_order,g.id OFFSET ${(query.page - 1) * query.limit} LIMIT ${query.limit}`);
      return { items: items.map(item => ({ ...item, imageType: 'PROMOTIONAL', contentUrl: `/api/v1/media/${actor ? '' : 'public/'}${item.mediaId}${actor ? '/content' : ''}` })), total: count[0].total, page: query.page, limit: query.limit };
    }, { isolationLevel: 'RepeatableRead', timeout: 15000 });
  }
  async write(actor: Actor, kind: GalleryKind, id: string, mediaId: string, body: GalleryLinkBody, remove = false) {
    if (!isUUID(mediaId)) throw new BadRequestException('Invalid gallery media');
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        return await this.prisma.client.$transaction(async tx => {
          const initial = await target(tx, kind, id, false);
          await requireMediaOwner(tx, actor, initial.businessId, initial.branchId);
          await lockMediaUpload(tx, actor, 'PROMOTIONAL', initial.businessId, initial.branchId);
          const scope = await target(tx, kind, id, false);
          await tx.$queryRaw`SELECT id FROM media_files WHERE id=${mediaId}::uuid FOR UPDATE`;
          if (!await tx.mediaFile.findFirst({ where: { id: mediaId, purpose: 'PROMOTIONAL', deletedAt: null, businessId: scope.businessId, OR: [{ branchId: null }, { branchId: scope.branchId }], mimeType: { in: ['image/png', 'image/jpeg', 'image/webp'] } }, select: { id: true } })) throw new BadRequestException('Promotional media unavailable for target');
          const active = remove ? false : body.active, sortOrder = body.sortOrder;
          let link: { id: string; mediaId: string; sortOrder: number };
          if (remove) {
            const [table, column] = tables[kind];
            const found = await tx.$queryRaw<{ id: string }[]>(Prisma.sql`SELECT id FROM ${Prisma.raw(table)} WHERE ${Prisma.raw(column)}=${id}::uuid AND media_id=${mediaId}::uuid ${kind === GalleryKind.SERVICE ? Prisma.sql`AND image_type='PROMOTIONAL' AND deleted_at IS NULL` : Prisma.empty}`);
            if (!found.length) throw new NotFoundException('Gallery link not found');
          }
          switch (kind) {
            case GalleryKind.BUSINESS: link = await tx.businessImage.upsert({ where: { businessId_mediaId: { businessId: id, mediaId } }, create: { businessId: id, mediaId, active, sortOrder }, update: { active, ...(remove ? {} : { sortOrder }) }, select: linkSelect }); break;
            case GalleryKind.BRANCH: link = await tx.branchImage.upsert({ where: { branchId_mediaId: { branchId: id, mediaId } }, create: { branchId: id, mediaId, active, sortOrder }, update: { active, ...(remove ? {} : { sortOrder }) }, select: linkSelect }); break;
            case GalleryKind.COMBO: link = await tx.comboImage.upsert({ where: { comboId_mediaId: { comboId: id, mediaId } }, create: { comboId: id, mediaId, active, sortOrder }, update: { active, ...(remove ? {} : { sortOrder }) }, select: linkSelect }); break;
            case GalleryKind.STAFF: link = await tx.staffImage.upsert({ where: { staffId_mediaId: { staffId: id, mediaId } }, create: { staffId: id, mediaId, active, sortOrder }, update: { active, ...(remove ? {} : { sortOrder }) }, select: linkSelect }); break;
            case GalleryKind.SERVICE: link = await tx.serviceImage.upsert({ where: { serviceId_mediaId: { serviceId: id, mediaId } }, create: { serviceId: id, mediaId, imageType: 'PROMOTIONAL', visibility: active ? 'PUBLIC' : 'PRIVATE', sortOrder }, update: { visibility: active ? 'PUBLIC' : 'PRIVATE', deletedAt: remove ? new Date() : null, ...(remove ? {} : { sortOrder }) }, select: linkSelect }); break;
          }
          if (active) await tx.mediaFile.update({ where: { id: mediaId }, data: { visibility: 'PUBLIC' } });
          await tx.auditLog.create({ data: { actorId: actor.userId, businessId: scope.businessId, branchId: scope.branchId, action: remove ? 'GALLERY_REMOVE' : 'GALLERY_LINK_SET', entityType: 'GalleryImage', entityId: link.id, metadata: { targetKind: kind, active } } });
          await requireMediaOwner(tx, actor, scope.businessId, scope.branchId);
          return { ...link, active, imageType: 'PROMOTIONAL' };
        }, { isolationLevel: 'Serializable', maxWait: 5000, timeout: 15000 });
      } catch (error) {
        if (classifyBookingDatabaseFailure(error) !== 'RETRY_TRANSACTION') throw error;
        if (attempt === 3) throw new ConflictException('Gallery changed concurrently; retry');
      }
    }
    throw new ConflictException('Gallery changed concurrently; retry');
  }
}
