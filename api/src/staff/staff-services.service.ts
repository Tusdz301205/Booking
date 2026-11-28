import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { Actor } from '../common/tenant-scope.js';
import { lockStaff, PUBLIC_STAFF } from './staff.service.js';
import { PUBLIC_SERVICE } from '../services/services.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { mutationTransaction, requireMutationAuthority } from '../common/mutation-authority.js';
@Injectable()
export class StaffServicesService {
  constructor(private readonly prisma: PrismaService) {}
  async list(staffId: string, page: number, limit: number, privateRead = false) {
    return this.prisma.client.$transaction(async tx => {
      if (!await tx.staffProfile.findFirst({ where: { AND: [{ id: staffId }, privateRead ? { deletedAt: null } : PUBLIC_STAFF] }, select: { id: true } })) throw new NotFoundException('Staff resource not found');
      const where = { staffId, ...(privateRead ? {} : { active: true, service: PUBLIC_SERVICE }) };
      const items = await tx.staffService.findMany({ where, skip: (page - 1) * limit, take: limit, orderBy: { serviceId: 'asc' },
        select: { staffId: true, serviceId: true, active: true, service: { select: { id: true, branchId: true, categoryId: true, name: true, price: true, durationMinutes: true } } } });
      const total = await tx.staffService.count({ where });
      return { items, total, page, limit };
    }, { isolationLevel: 'RepeatableRead' });
  }
  async set(actor: Actor, staffId: string, serviceId: string, active: boolean) {
    return mutationTransaction(this.prisma.client, async tx => {
      const { branch } = await lockStaff(tx, actor, staffId);
      // Branch lock also serializes catalog edits. The SQL qualification fence
      // writes the Staff tuple to reject stale-snapshot transfer/booking races.
      const service = await tx.service.findFirst({ where: { id: serviceId, branchId: branch.id, ...(active ? { deletedAt: null, category: { deletedAt: null } } : {}) }, select: { id: true } });
      if (!service) throw new BadRequestException('Service is unavailable in this branch');
      const current = await tx.staffService.findUnique({ where: { staffId_serviceId: { staffId, serviceId } } });
      if (current?.active !== active && (current || active)) {
        await tx.staffService.upsert({ where: { staffId_serviceId: { staffId, serviceId } }, create: { staffId, serviceId, active }, update: { active } });
        await tx.auditLog.create({ data: { actorId: actor.userId, businessId: branch.businessId, branchId: branch.id,
          action: active ? 'STAFF_SERVICE_ASSIGN' : 'STAFF_SERVICE_REMOVE', entityType: 'StaffProfile', entityId: staffId, metadata: { serviceId } } });
      }
      const where: Prisma.BookingServiceWhereInput = { staffId, serviceId, booking: { status: { in: ['PENDING', 'CONFIRMED', 'CHECKED_IN'] } } };
      const total = active ? 0 : await tx.bookingService.count({ where });
      const items = total ? await tx.bookingService.findMany({ where, select: { bookingId: true, startAt: true, endAt: true }, orderBy: [{ startAt: 'asc' }, { id: 'asc' }], take: 100 }) : [];
      await requireMutationAuthority(tx, actor, 'BUSINESS_OWNER', branch.businessId);
      return { staffId, serviceId, active, conflicts: { total, items, truncated: total > items.length } };
    });
  }
}
