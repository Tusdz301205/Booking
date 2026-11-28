import { ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { Actor } from '../common/tenant-scope.js';
import { readCustomerBookingPolicy } from './customer-booking-policy.js';
@Injectable()
export class BookingPolicyReaderService {
  constructor(private readonly prisma: PrismaService) {}
  async self(actor: Actor, branchId: string) {
    return this.prisma.client.$transaction(async tx => {
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      const now = new Date();
      if (!await tx.userSession.findFirst({ where: { id: actor.sessionId, userId: actor.userId, revokedAt: null, expiresAt: { gt: now }, user: { isActive: true, deletedAt: null } }, select: { id: true } })) throw new UnauthorizedException('Invalid session');
      if (!actor.customerId || !await tx.customerProfile.findFirst({ where: { id: actor.customerId, userId: actor.userId, deletedAt: null }, select: { id: true } }) || !await tx.userRole.findFirst({ where: { userId: actor.userId, businessId: null, branchId: null, role: { code: 'CUSTOMER' }, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }, select: { id: true } })) throw new ForbiddenException('Customer access required');
      const branch = await tx.branch.findFirst({ where: { id: branchId, deletedAt: null, status: 'APPROVED', business: { deletedAt: null, status: 'APPROVED' }, OR: [{ district: { province: { code: 'HCM' } } }, { ward: { province: { code: 'HCM' } } }] }, select: { businessId: true, business: { select: { name: true } } } });
      if (!branch) throw new NotFoundException('Branch is unavailable');
      return { ...await readCustomerBookingPolicy(tx, actor.customerId, branch.businessId, now), businessName: branch.business.name };
    }, { isolationLevel: 'RepeatableRead', maxWait: 5000, timeout: 15000 });
  }
}
