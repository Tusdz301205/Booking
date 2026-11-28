import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { Actor } from '../common/tenant-scope.js';
import { lockCatalogBranch, PUBLIC_SERVICE } from './services.service.js';
import { mutationTransaction, requireMutationAuthority } from '../common/mutation-authority.js';
export interface VariantInput { code?: string; name?: string; price?: string; durationMinutes?: number; active?: boolean }
@Injectable()
export class VariantsService {
  constructor(private readonly prisma: PrismaService) {}
  async list(serviceId: string, page: number, limit: number, privateRead = false) {
    return this.prisma.client.$transaction(async tx => {
      const parent = await tx.service.findFirst({ where: { AND: [{ id: serviceId }, privateRead ? { deletedAt: null } : PUBLIC_SERVICE] }, select: { id: true } });
      if (!parent) throw new NotFoundException('Service not found');
      const where = { serviceId, deletedAt: null, ...(privateRead ? {} : { active: true }) };
      const items = await tx.serviceVariant.findMany({ where, skip: (page - 1) * limit, take: limit, orderBy: [{ code: 'asc' }, { id: 'asc' }] });
      const total = await tx.serviceVariant.count({ where });
      return { items, total, page, limit };
    }, { isolationLevel: 'RepeatableRead' });
  }
  async write(actor: Actor, serviceId: string, input: VariantInput, id?: string, remove = false) {
    try {
      return await mutationTransaction(this.prisma.client, async tx => {
        const initial = await tx.service.findUnique({ where: { id: serviceId }, select: { branchId: true } });
        if (!initial) throw new NotFoundException('Service not found');
        const branch = await lockCatalogBranch(tx, actor, initial.branchId);
        await tx.$queryRaw`SELECT id FROM services WHERE id=${serviceId}::uuid FOR UPDATE`;
        if (!await tx.service.findFirst({ where: { id: serviceId, deletedAt: null } })) throw new NotFoundException('Service not found');
        if (id) {
          await tx.$queryRaw`SELECT id FROM service_variants WHERE id=${id}::uuid FOR UPDATE`;
          if (!await tx.serviceVariant.findFirst({ where: { id, serviceId, deletedAt: null } })) throw new NotFoundException('Variant not found');
        }
        const result = id ? await tx.serviceVariant.update({ where: { id }, data: remove ? { deletedAt: new Date(), active: false } : input })
          : await tx.serviceVariant.create({ data: { serviceId, code: input.code!, name: input.name!, price: input.price!, durationMinutes: input.durationMinutes!, ...(input.active === undefined ? {} : { active: input.active }) } });
        await tx.auditLog.create({ data: { actorId: actor.userId, businessId: branch.businessId, branchId: branch.id,
          action: remove ? 'VARIANT_DELETE' : id ? 'VARIANT_UPDATE' : 'VARIANT_CREATE', entityType: 'ServiceVariant', entityId: result.id } });
        await requireMutationAuthority(tx, actor, 'BUSINESS_OWNER', branch.businessId);
        return result;
      });
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'P2002') throw new ConflictException('Variant code already exists for this service');
      throw error;
    }
  }
}
