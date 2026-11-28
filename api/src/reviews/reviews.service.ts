import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { Actor } from '../common/tenant-scope.js';
import { lockCustomer } from '../customers/customer-access.js';
import { classifyBookingDatabaseFailure } from '../bookings/booking-db-errors.js';
import { BookingReaderService } from '../bookings/booking-reader.service.js';
import { CreateReview } from './dto/reviews.dto.js';
import type { Prisma } from '../generated/prisma/client.js';
import { AbsaStoreService } from './absa/absa-store.service.js';
const select = { id: true, bookingId: true, rating: true, comment: true, visibility: true, createdAt: true, updatedAt: true,
  photos:{where:{media:{deletedAt:null}},orderBy:{sortOrder:'asc' as const},take:5,select:{id:true,mediaId:true}},
  review_service_rating_review: { take: 100, orderBy: { bookingServiceId: 'asc' as const }, select: { bookingServiceId: true, staffId: true, rating: true, comment: true,
    bookingService: { select: { serviceId: true, serviceNameSnapshot: true, variantNameSnapshot: true, comboNameSnapshot: true, selectionOrder: true, unitOrdinal: true } } } } } as const;
function projectReview(row: Prisma.ReviewGetPayload<{ select: typeof select }>) {
  const { review_service_rating_review: itemRatings, ...review } = row;
  return { ...review,photos:review.photos.map(photo=>({...photo,contentUrl:`/api/v1/media/${photo.mediaId}/content`})), itemRatings };
}
export function isReviewBookingConflict(error: unknown) {
  const queue: unknown[] = [error], seen = new Set<object>();
  let unique = false, review = false, otherModel = false, exactField = false;
  for (let n = 0; queue.length && n < 32; n++) {
    const value = queue.shift();
    if (!value || typeof value !== 'object' || seen.has(value)) continue;
    seen.add(value); const node = value as Record<string, unknown>;
    if ([node.code, node.originalCode].some(code => code === 'P2002' || code === '23505')) unique = true;
    if (node.modelName === 'Review') review = true;
    if (typeof node.modelName === 'string' && node.modelName !== 'Review') otherModel = true;
    for (const fields of [node.target, node.fields]) if (Array.isArray(fields) && fields.length === 1 && ['bookingId', 'booking_id'].includes(fields[0])) exactField = true;
    for (const key of ['meta', 'cause', 'driverAdapterError', 'constraint']) if (node[key] && typeof node[key] === 'object') queue.push(node[key]);
  }
  return unique && review && !otherModel && exactField;
}
@Injectable()
export class ReviewsService {
  private readonly logger = new Logger('ReviewsService');
  private absaUnavailableLogged = false;
  constructor(private readonly prisma: PrismaService, private readonly reader: BookingReaderService, @Optional() private readonly absa?: AbsaStoreService) {}
  /** Enqueue only after the review commits; inference runs in a separate worker. */
  async scheduleAnalysis(review: { id: string; comment: string | null }) {
    if (!this.absa || !review.comment?.trim()) return 'SKIPPED' as const;
    const outcome = await this.absa.enqueue(review.id, 'REVIEW_CREATED').catch(() => 'ERROR' as const);
    if (outcome === 'UNAVAILABLE' && !this.absaUnavailableLogged) {
      this.absaUnavailableLogged = true;
      this.logger.warn('ABSA store is not installed; reviews are saved without AI analysis (apply the Prisma migrations)');
    }
    return outcome;
  }
  ownBooking(actor: Actor, bookingId: string) {
    return this.reader.readSnapshot(actor, async (tx, now) => {
      const customerId = await this.reader.requireCustomerScope(tx, actor, now);
      const booking = await tx.booking.findFirst({ where: { id: bookingId, customerId }, select: { status: true } });
      if (!booking) throw new NotFoundException('Booking not found');
      const review = await tx.review.findUnique({ where: { bookingId }, select });
      return { bookingId, eligible: booking.status === 'COMPLETED' && !review, review: review ? projectReview(review) : null };
    });
  }
  async create(actor: Actor, body: CreateReview) {
    const ratings = (body.itemRatings ?? []).map(item => ({ ...item, bookingServiceId: item.bookingServiceId.toLowerCase() }));
    if (new Set(ratings.map(i => i.bookingServiceId)).size !== ratings.length) throw new BadRequestException('Rate each purchased service unit once');
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const created = await this.prisma.client.$transaction(async tx => {
          const customerId = await lockCustomer(tx, actor);
          const initial = await tx.booking.findFirst({ where: { id: body.bookingId, customerId }, select: { id: true } });
          if (!initial) throw new NotFoundException('Booking not found');
          await tx.$queryRaw`SELECT id FROM bookings WHERE id=${body.bookingId}::uuid FOR UPDATE`;
          await lockCustomer(tx, actor);
          const booking = await tx.booking.findFirst({ where: { id: body.bookingId, customerId }, select: { status: true, branchId: true, branch: { select: { businessId: true } } } });
          if (!booking) throw new NotFoundException('Booking not found');
          if (booking.status !== 'COMPLETED') throw new ConflictException('Only completed bookings can be reviewed');
          if (await tx.review.findUnique({ where: { bookingId: body.bookingId }, select: { id: true } })) throw new ConflictException('Booking already reviewed');
          const items = ratings.length ? await tx.bookingService.findMany({ where: { bookingId: body.bookingId, id: { in: ratings.map(r => r.bookingServiceId) } }, select: { id: true, staffId: true }, take: 100 }) : [];
          if (items.length !== ratings.length) throw new BadRequestException('Ratings must belong to the reviewed booking');
          const staffByItem = new Map(items.map(item => [item.id, item.staffId]));
          const photoIds=(body.photoIds??[]).map(id=>id.toLowerCase());
          if(new Set(photoIds).size!==photoIds.length||photoIds.length>5)throw new BadRequestException('Choose up to five unique photos');
          const photos=photoIds.length?await tx.reviewPhoto.findMany({where:{id:{in:photoIds},bookingId:body.bookingId,reviewId:null,media:{uploaderId:actor.userId,purpose:'REVIEW_PHOTO',visibility:'PRIVATE',deletedAt:null}},select:{id:true,mediaId:true}}):[];
          if(photos.length!==photoIds.length)throw new BadRequestException('Photos must belong to this booking and customer');
          for(const photo of [...photos].sort((a,b)=>a.mediaId.localeCompare(b.mediaId)))await tx.$queryRaw`SELECT id FROM media_files WHERE id=${photo.mediaId}::uuid FOR UPDATE`;
          const review = await tx.review.create({ data: { bookingId: body.bookingId, customerId, rating: body.rating, comment: body.comment || null }, select });
          for(const [sortOrder,id] of photoIds.entries()){
            await tx.reviewPhoto.update({where:{id},data:{reviewId:review.id,sortOrder}});
            await tx.mediaFile.update({where:{id:photos.find(photo=>photo.id===id)!.mediaId},data:{visibility:'PUBLIC'}});
          }
          for (const item of ratings) await tx.reviewServiceRating.create({ data: { reviewId: review.id, bookingServiceId: item.bookingServiceId, staffId: staffByItem.get(item.bookingServiceId)!, rating: item.rating, comment: item.comment || null } });
          await tx.auditLog.create({ data: { actorId: actor.userId, businessId: booking.branch.businessId, branchId: booking.branchId, action: 'REVIEW_CREATE', entityType: 'Review', entityId: review.id, metadata: { bookingId: body.bookingId, rating: body.rating, ratedUnits: ratings.length } } });
          await lockCustomer(tx, actor);
          return projectReview(await tx.review.findUniqueOrThrow({ where: { id: review.id }, select }));
        }, { isolationLevel: 'Serializable', maxWait: 5000, timeout: 15000 });
        await this.scheduleAnalysis(created);
        return created;
      } catch (error) {
        if (isReviewBookingConflict(error)) throw new ConflictException('Booking already reviewed');
        if (classifyBookingDatabaseFailure(error) !== 'RETRY_TRANSACTION') throw error;
        if (attempt === 3) throw new ConflictException('Review changed concurrently; retry');
      }
    }
    throw new ConflictException('Review changed concurrently; retry');
  }
}
