import { ConflictException, ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { Actor } from '../common/tenant-scope.js';
import { Prisma } from '../generated/prisma/client.js';
const select = { id: true, email: true, phone: true, fullName: true, isActive: true, createdAt: true, updatedAt: true } as const;
@Injectable()
export class AccountsService {
  constructor(private readonly prisma: PrismaService) {}
  async list(page: number, limit: number, search?: string, status?: 'ACTIVE' | 'INACTIVE') {
    const where: Prisma.UserWhereInput = { deletedAt: null, ...(status ? { isActive: status === 'ACTIVE' } : {}),
      ...(search ? { OR: [{ email: { contains: search, mode: 'insensitive' } }, { fullName: { contains: search, mode: 'insensitive' } }, { phone: { contains: search } }] } : {}) };
    const [items, total] = await this.prisma.client.$transaction([
      this.prisma.client.user.findMany({ where, select, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], skip: (page - 1) * limit, take: limit }),
      this.prisma.client.user.count({ where }),
    ], { isolationLevel: 'RepeatableRead' });
    return { items, total, page, limit };
  }
  async get(id: string) {
    const user = await this.prisma.client.user.findFirst({ where: { id, deletedAt: null }, select });
    if (!user) throw new NotFoundException('Account not found');
    return user;
  }
  async setStatus(actor: Actor, id: string, isActive: boolean, expectedUpdatedAt: string) {
    if (id === actor.userId && !isActive) throw new ForbiddenException('Cannot deactivate your own administrator account');
    return this.prisma.client.$transaction(async tx => {
      // Stable user ordering serializes reciprocal administrator changes and
      // shares the user-first lock used by login and password/session mutations.
      await tx.$queryRaw`SELECT id FROM users WHERE id IN (${actor.userId}::uuid,${id}::uuid) ORDER BY id FOR UPDATE`;
      const now = new Date(), administrator = await tx.user.findFirst({ where: { id: actor.userId, deletedAt: null, isActive: true }, select: { id: true } });
      const session = await tx.userSession.findFirst({ where: { id: actor.sessionId, userId: actor.userId, revokedAt: null, expiresAt: { gt: now } }, select: { id: true } });
      if (!administrator || !session) throw new UnauthorizedException('Invalid session');
      if (!await tx.userRole.findFirst({ where: { userId: actor.userId, role: { code: 'PLATFORM_ADMIN' }, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] } })) throw new ForbiddenException('Administrator access required');
      const current = await tx.user.findFirst({ where: { id, deletedAt: null }, select });
      if (!current) throw new NotFoundException('Account not found');
      if (+current.updatedAt !== Date.parse(expectedUpdatedAt)) throw new ConflictException('Account changed; reload before updating');
      if (current.isActive === isActive) return current;
      const result = await tx.user.update({ where: { id }, data: { isActive, updatedAt: new Date(Math.max(+now, +current.updatedAt + 1)) }, select });
      if (!isActive) {
        await tx.userSession.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: now } });
        await tx.accountToken.updateMany({ where: { userId: id, consumedAt: null }, data: { consumedAt: now } });
        await tx.passwordResetCode.updateMany({where:{userId:id,consumedAt:null},data:{consumedAt:now}});
      }
      await tx.auditLog.create({ data: { actorId: actor.userId, action: 'ADMIN_ACCOUNT_STATUS', entityType: 'User', entityId: id,
        metadata: { fromActive: current.isActive, toActive: isActive } } });
      return result;
    });
  }
}
