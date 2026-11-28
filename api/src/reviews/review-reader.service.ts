import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { PrismaService } from '../prisma/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { PUBLIC_SERVICE } from '../services/services.service.js';
import { PUBLIC_STAFF } from '../staff/staff.service.js';
import { Actor } from '../common/tenant-scope.js';
import { BookingReaderService } from '../bookings/booking-reader.service.js';
import { ManageReviewQuery, ReviewPageQuery } from './dto/review-read.dto.js';
const publicBranch: Prisma.BranchWhereInput = { deletedAt: null, status: 'APPROVED', OR: [{ district: { province: { code: 'HCM' } } }, { ward: { province: { code: 'HCM' } } }], business: { deletedAt: null, status: 'APPROVED' } };
@Injectable()
export class ReviewReaderService {
  constructor(private readonly prisma: PrismaService, private readonly reader: BookingReaderService) {}
  publicList(kind: 'BUSINESS' | 'SERVICE' | 'STAFF', id: string, query: ReviewPageQuery) {
    return this.prisma.client.$transaction(async tx => {
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      let branch: Prisma.BranchWhereInput, target: Prisma.ReviewServiceRatingWhereInput = {};
      if (kind === 'BUSINESS') {
        if (!await tx.business.findFirst({ where: { id, deletedAt: null, status: 'APPROVED', branch_business: { some: publicBranch } }, select: { id: true } })) throw new NotFoundException('Business not found');
        branch = { AND: [publicBranch, { businessId: id }] };
      } else if (kind === 'SERVICE') {
        const service = await tx.service.findFirst({ where: { AND: [PUBLIC_SERVICE, { id }] }, select: { branchId: true } });
        if (!service) throw new NotFoundException('Service not found');
        branch = { AND: [publicBranch, { id: service.branchId }] }; target = { bookingService: { serviceId: id } };
      } else {
        const staff = await tx.staffProfile.findFirst({ where: { AND: [PUBLIC_STAFF, { id }] }, select: { branchId: true } });
        if (!staff) throw new NotFoundException('Staff not found');
        branch = { AND: [publicBranch, { id: staff.branchId }] }; target = { staffId: id };
      }
      const where: Prisma.ReviewWhereInput = { visibility: 'PUBLIC', booking: { status: 'COMPLETED', branch }, ...(query.rating ? { rating: query.rating } : {}),
        ...(kind === 'BUSINESS' ? {} : { review_service_rating_review: { some: target } }) };
      return this.page(tx, where, target, query, false);
    }, { isolationLevel: 'RepeatableRead', timeout: 15000 });
  }
  manage(actor: Actor, query: ManageReviewQuery) {
    if (typeof query.branchId !== 'string' || !isUUID(query.branchId)) throw new BadRequestException('A valid branch scope is required');
    return this.reader.readSnapshot(actor, async (tx, now) => {
      const branch = await tx.branch.findFirst({ where: { id: query.branchId, deletedAt: null, business: { deletedAt: null, owner: { userId: actor.userId, deletedAt: null } } }, select: { businessId: true } });
      if (!branch) throw new NotFoundException('Branch not found');
      if (!await tx.userRole.findFirst({ where: { userId: actor.userId, businessId: branch.businessId, branchId: null, role: { code: 'BUSINESS_OWNER' }, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }, select: { id: true } })) throw new ForbiddenException('Owner access required');
      return this.page(tx, { booking: { branchId: query.branchId, status: 'COMPLETED' }, ...(query.visibility ? { visibility: query.visibility } : {}), ...(query.rating ? { rating: query.rating } : {}) }, {}, query, true);
    });
  }
  private async page(tx: Prisma.TransactionClient, where: Prisma.ReviewWhereInput, target: Prisma.ReviewServiceRatingWhereInput, query: ReviewPageQuery, management: boolean) {
    const overall = await tx.review.aggregate({ where, _count: { _all: true }, _avg: { rating: true } });
    const units = await tx.reviewServiceRating.aggregate({ where: { AND: [{ review: where }, target] }, _count: { _all: true }, _avg: { rating: true } });
    const rows = await tx.review.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (query.page - 1) * query.limit, take: query.limit, select: {
      id: true, bookingId: true, rating: true, comment: true, visibility: true, createdAt: true,
      photos:{where:{media:{deletedAt:null}},take:5,orderBy:{sortOrder:'asc'},select:{id:true,mediaId:true}},
      customer: { select: { deletedAt: true, user: { select: { fullName: true, isActive: true, deletedAt: true } } } },
      review_service_rating_review: { where: target, take: 100, orderBy: { bookingServiceId: 'asc' }, select: { rating: true, comment: true, staff: { select: { id: true, name: true } },
        bookingService: { select: { serviceId: true, serviceNameSnapshot: true, variantNameSnapshot: true, comboNameSnapshot: true, selectionOrder: true, unitOrdinal: true } } } } } });
    return { items: rows.map(row => ({ id: row.id, rating: row.rating, comment: row.comment, createdAt: row.createdAt,
      photos:row.photos.map(photo=>({...photo,contentUrl:`/api/v1/media/${management?'':'public/'}${photo.mediaId}${management?'/content':''}`})),
      customerName: !row.customer.deletedAt && row.customer.user.isActive && !row.customer.user.deletedAt ? row.customer.user.fullName : 'Khách hàng',
      ...(management ? { bookingId: row.bookingId, visibility: row.visibility } : {}),
      itemRatings: row.review_service_rating_review.map(item => ({ rating: item.rating, comment: item.comment, staff: item.staff, service: item.bookingService })) })),
      total: overall._count._all, page: query.page, limit: query.limit, metrics: { reviewCount: overall._count._all, overallRatingAverage: overall._avg.rating, ratedUnitCount: units._count._all, unitRatingAverage: units._avg.rating } };
  }
}
