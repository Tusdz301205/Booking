import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { Actor } from '../common/tenant-scope.js';
import { lockStaff, PUBLIC_STAFF } from './staff.service.js';
import { TimeOffBody, TimeOffQuery } from './dto/staff-time-off.dto.js';
import { mutationTransaction, requireMutationAuthority } from '../common/mutation-authority.js';
function interval(from: string, to: string) {
  const start = new Date(from), end = new Date(to);
  if (!Number.isFinite(+start) || !Number.isFinite(+end) || +start >= +end || end.getTime() - start.getTime() > 366 * 86400000) throw new BadRequestException('Provide a positive interval of at most 366 days');
  return { start, end };
}
@Injectable()
export class StaffTimeOffService {
  constructor(private readonly prisma: PrismaService) {}
  async list(staffId: string, query: TimeOffQuery, privateRead = false) {
    const { start, end } = interval(query.from, query.to);
    return this.prisma.client.$transaction(async tx => {
      if (!await tx.staffProfile.findFirst({ where: { AND: [{ id: staffId }, privateRead ? { deletedAt: null } : PUBLIC_STAFF] }, select: { id: true } })) throw new NotFoundException('Staff resource not found');
      const where = { staffId, startsAt: { lt: end }, endsAt: { gt: start } };
      const items = await tx.staffTimeOff.findMany({ where, ...(privateRead ? {} : { select: { id: true, staffId: true, startsAt: true, endsAt: true } }),
        skip: (query.page - 1) * query.limit, take: query.limit, orderBy: [{ startsAt: 'asc' }, { id: 'asc' }] });
      const total = await tx.staffTimeOff.count({ where });
      return { items, total, page: query.page, limit: query.limit };
    }, { isolationLevel: 'RepeatableRead' });
  }
  async write(actor: Actor, staffId: string, body?: TimeOffBody, id?: string) {
    const proposed = body ? interval(body.startsAt, body.endsAt) : null;
    return mutationTransaction(this.prisma.client, async tx => {
      const { branch } = await lockStaff(tx, actor, staffId);
      const current = id ? await tx.staffTimeOff.findFirst({ where: { id, staffId } }) : null;
      if (id && !current) {
        if (body) throw new NotFoundException('Time off not found');
        await requireMutationAuthority(tx, actor, 'BUSINESS_OWNER', branch.businessId);
        return { id, removed: false };
      }
      if (!proposed) {
        await tx.staffTimeOff.delete({ where: { id: current!.id } });
        await tx.auditLog.create({ data: { actorId: actor.userId, businessId: branch.businessId, branchId: branch.id,
          action: 'STAFF_TIME_OFF_DELETE', entityType: 'StaffTimeOff', entityId: current!.id, metadata: { staffId } } });
        await requireMutationAuthority(tx, actor, 'BUSINESS_OWNER', branch.businessId);
        return { id: current!.id, removed: true };
      }
      if (await tx.staffTimeOff.findFirst({ where: { staffId, ...(id ? { id: { not: id } } : {}), startsAt: { lt: proposed.end }, endsAt: { gt: proposed.start } } })) throw new ConflictException('Staff time off overlaps another interval');
      const item = id ? await tx.staffTimeOff.update({ where: { id }, data: { startsAt: proposed.start, endsAt: proposed.end, reason: body!.reason ?? null } })
        : await tx.staffTimeOff.create({ data: { staffId, startsAt: proposed.start, endsAt: proposed.end, reason: body!.reason ?? null, recordedById: actor.userId } });
      const where = { staffId, startAt: { lt: proposed.end }, endAt: { gt: proposed.start }, booking: { status: { in: ['PENDING', 'CONFIRMED', 'CHECKED_IN'] as ('PENDING' | 'CONFIRMED' | 'CHECKED_IN')[] } } };
      const total = await tx.bookingService.count({ where });
      const conflicts = total ? await tx.bookingService.findMany({ where, select: { id: true, bookingId: true, startAt: true, endAt: true }, orderBy: [{ startAt: 'asc' }, { id: 'asc' }], take: 100 }) : [];
      await tx.auditLog.create({ data: { actorId: actor.userId, businessId: branch.businessId, branchId: branch.id,
        action: id ? 'STAFF_TIME_OFF_UPDATE' : 'STAFF_TIME_OFF_CREATE', entityType: 'StaffTimeOff', entityId: item.id,
        metadata: { staffId, conflictingAssignments: total } } });
      await requireMutationAuthority(tx, actor, 'BUSINESS_OWNER', branch.businessId);
      return { ...item, conflicts, conflictCount: total, conflictsTruncated: total > conflicts.length, existingBookingsPreserved: true };
    });
  }
}
