import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { Actor } from '../common/tenant-scope.js';
import { PUBLIC_SERVICE } from '../services/services.service.js';
import { lockCustomer } from './customer-access.js';
@Injectable()
export class SavedServicesService {
  constructor(private readonly prisma: PrismaService) {}
  async status(actor: Actor, serviceIds: readonly string[]) {
    const customerId = actor.customerId;
    if (!customerId) throw new ForbiddenException('Customer profile required');
    return this.prisma.client.$transaction(async tx => {
      if (!await tx.customerProfile.findFirst({ where: { id: customerId, userId: actor.userId, deletedAt: null }, select: { id: true } }))
        throw new ForbiddenException('Customer profile required');
      const services = await tx.service.findMany({ where: { AND: [{ id: { in: [...serviceIds] } }, PUBLIC_SERVICE] }, select: { id: true } });
      const saved = await tx.customerSavedService.findMany({ where: { customerId, serviceId: { in: services.map(service => service.id) },
        customer: { userId: actor.userId, deletedAt: null } }, select: { serviceId: true } });
      const publicIds = new Set(services.map(service => service.id)), savedIds = new Set(saved.map(item => item.serviceId));
      return { items: serviceIds.map(serviceId => ({ serviceId, saved: publicIds.has(serviceId) ? savedIds.has(serviceId) : null })) };
    }, { isolationLevel: 'RepeatableRead' });
  }
  async list(actor: Actor, page: number, limit: number) {
    if (!actor.customerId) throw new ForbiddenException('Customer profile required');
    const where = { customerId: actor.customerId, customer: { userId: actor.userId, deletedAt: null }, service: PUBLIC_SERVICE };
    const [items, total] = await this.prisma.client.$transaction([
      this.prisma.client.customerSavedService.findMany({ where, select: { serviceId: true, createdAt: true,
        service: { select: { id: true, branchId: true, categoryId: true, name: true, description: true, price: true, durationMinutes: true } } },
        orderBy: [{ createdAt: 'desc' }, { serviceId: 'asc' }], skip: (page - 1) * limit, take: limit }),
      this.prisma.client.customerSavedService.count({ where }),
    ], { isolationLevel: 'RepeatableRead' });
    return { items, total, page, limit };
  }
  async set(actor: Actor, serviceId: string, save: boolean) {
    return this.prisma.client.$transaction(async tx => {
      const customerId = await lockCustomer(tx, actor);
      if (save) {
        const initial = await tx.service.findUnique({ where: { id: serviceId }, select: { branchId: true, branch: { select: { businessId: true } } } });
        if (!initial) throw new NotFoundException('Service not found');
        await tx.$queryRaw`SELECT id FROM businesses WHERE id=${initial.branch.businessId}::uuid FOR SHARE`;
        await tx.$queryRaw`SELECT id FROM branches WHERE id=${initial.branchId}::uuid FOR SHARE`;
        await tx.$queryRaw`SELECT id FROM services WHERE id=${serviceId}::uuid FOR SHARE`;
        if (!await tx.service.findFirst({ where: { AND: [{ id: serviceId }, PUBLIC_SERVICE] }, select: { id: true } })) throw new NotFoundException('Service not found');
        await tx.customerSavedService.createMany({ data: [{ customerId, serviceId }], skipDuplicates: true });
      } else await tx.customerSavedService.deleteMany({ where: { customerId, serviceId } });
      return { serviceId, saved: save };
    });
  }
}
