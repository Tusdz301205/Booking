import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { Actor } from '../common/tenant-scope.js';
import { BookingStatus } from '../generated/prisma/client.js';
import { lockCustomer, lockSelf } from './customer-access.js';
export interface ProfileInput { fullName?: string; phone?: string | null; address?: string | null; dateOfBirth?: string | null; avatarMediaId?: string | null }
export interface HistoryQuery { from?: string; to?: string; branchId?: string; status?: BookingStatus }
const select = { id: true, email: true, fullName: true, phone: true, address: true, dateOfBirth: true, avatarMediaId: true,
  isEmailVerified: true, isPhoneVerified: true, updatedAt: true, customer_profile_user: { select: { id: true, address: true, deletedAt: true } } } as const;
@Injectable()
export class ProfileService {
  constructor(private readonly prisma: PrismaService) {}
  async get(actor: Actor) {
    const user = await this.prisma.client.user.findFirst({ where: { id: actor.userId, deletedAt: null, isActive: true }, select });
    if (!user) throw new NotFoundException('Account not found');
    if (user.customer_profile_user?.deletedAt) throw new ForbiddenException('Customer profile unavailable');
    const { customer_profile_user: customer, dateOfBirth, ...safe } = user;
    return { ...safe, customerId: customer?.id ?? null, dateOfBirth: dateOfBirth?.toISOString().slice(0, 10) ?? null };
  }
  async update(actor: Actor, input: ProfileInput) {
    const birthday = input.dateOfBirth == null ? input.dateOfBirth : new Date(input.dateOfBirth + 'T00:00:00Z');
    if (birthday && (!Number.isFinite(+birthday) || birthday.toISOString().slice(0, 10) !== input.dateOfBirth || +birthday > Date.now())) throw new BadRequestException('Invalid date of birth');
    try {
      await this.prisma.client.$transaction(async tx => {
        if (actor.customerId) await lockCustomer(tx, actor); else await lockSelf(tx, actor);
        const current = await tx.user.findUniqueOrThrow({ where: { id: actor.userId }, select: { phone: true } });
        if (input.avatarMediaId) {
          await tx.$queryRaw`SELECT id FROM media_files WHERE id=${input.avatarMediaId}::uuid FOR SHARE`;
          if (!await tx.mediaFile.findFirst({ where: { id: input.avatarMediaId, uploaderId: actor.userId, purpose: 'AVATAR', deletedAt: null }, select: { id: true } })) throw new BadRequestException('Avatar must be your own live avatar media');
        }
        await tx.user.update({ where: { id: actor.userId }, data: { ...input, dateOfBirth: birthday,
          ...(input.phone !== undefined && input.phone !== current.phone ? { isPhoneVerified: false } : {}) } });
        if (actor.customerId && input.address !== undefined) await tx.customerProfile.update({ where: { id: actor.customerId }, data: { address: input.address } });
        await tx.auditLog.create({ data: { actorId: actor.userId, action: 'SELF_PROFILE_UPDATE', entityType: 'User', entityId: actor.userId,
          metadata: { changedFields: Object.keys(input) } } });
      });
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'P2002') throw new ConflictException('Phone is already in use');
      throw error;
    }
    return this.get(actor);
  }
  async stats(actor: Actor, query: HistoryQuery) {
    if (!actor.customerId) throw new ForbiddenException('Customer profile required');
    const from = query.from ? new Date(query.from) : null, to = query.to ? new Date(query.to) : null;
    if (Boolean(from) !== Boolean(to) || (from && to && (!Number.isFinite(+from) || !Number.isFinite(+to) || +from >= +to || +to - +from > 366 * 86400000))) throw new BadRequestException('Provide both from/to in a positive interval up to 366 days');
    return this.prisma.client.$transaction(async tx => {
      if (!await tx.customerProfile.findFirst({ where: { id: actor.customerId!, userId: actor.userId, deletedAt: null }, select: { id: true } })) throw new ForbiddenException('Customer profile unavailable');
      const groups = await tx.booking.groupBy({ by: ['status'], where: { customerId: actor.customerId!, ...(from && to ? { startAt: { gte: from, lt: to } } : {}),
        ...(query.branchId ? { branchId: query.branchId } : {}), ...(query.status ? { status: query.status } : {}) }, _count: { _all: true } });
      const byStatus = Object.fromEntries(Object.values(BookingStatus).map(status => [status, 0]));
      for (const group of groups) byStatus[group.status] = group._count._all;
      return { totalBookings: groups.reduce((n, g) => n + g._count._all, 0), byStatus,
        filters: { from: from?.toISOString() ?? null, to: to?.toISOString() ?? null, branchId: query.branchId ?? null, status: query.status ?? null },
        metric: 'Booking count; startAt in [from,to); includes cancelled/terminal history and deleted salon references' };
    }, { isolationLevel: 'RepeatableRead' });
  }
}
