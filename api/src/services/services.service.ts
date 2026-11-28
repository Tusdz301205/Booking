import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { Actor } from '../common/tenant-scope.js';
import { Prisma } from '../generated/prisma/client.js';
import { CreateService, PatchService, ServiceQuery } from './dto/services.dto.js';
import { lockMutationAuthority, mutationTransaction, requireMutationAuthority } from '../common/mutation-authority.js';

export const PUBLIC_SERVICE: Prisma.ServiceWhereInput = {
  deletedAt: null, status: 'ACTIVE', isBookable: true, category: { deletedAt: null },
  branch: { deletedAt: null, status: 'APPROVED', business: { deletedAt: null, status: 'APPROVED' }, OR: [{ district: { province: { code: 'HCM' } } }, { ward: { province: { code: 'HCM' } } }] },
};
const serviceSelect = { id: true, branchId: true, categoryId: true, name: true, description: true, price: true,
  durationMinutes: true, status: true, isBookable: true, updatedAt: true } as const;
// Reused by all service/variant writes: lock tenant, then branch, then resource.
export async function lockCatalogBranch(tx: Prisma.TransactionClient, actor: Actor, branchId: string) {
  const initial = await tx.branch.findUnique({ where: { id: branchId }, select: { businessId: true } });
  if (!initial) throw new NotFoundException('Branch not found');
  // A no-op non-key UPDATE both takes NO KEY UPDATE (compatible with audit FK
  // KEY SHARE) and writes an MVCC fence for stale Serializable booking snapshots.
  await tx.$executeRaw`UPDATE businesses SET updated_at=updated_at WHERE id=${initial.businessId}::uuid`;
  await tx.$queryRaw`SELECT id FROM branches WHERE id=${branchId}::uuid FOR UPDATE`;
  await lockMutationAuthority(tx, actor, 'BUSINESS_OWNER', initial.businessId);
  const branch = await tx.branch.findFirst({ where: { id: branchId, deletedAt: null, business: { deletedAt: null, owner: { userId: actor.userId } } } });
  const grant = await tx.userRole.findFirst({ where: { userId: actor.userId, businessId: initial.businessId,
    role: { code: 'BUSINESS_OWNER' }, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] } });
  if (!branch || !grant) throw new NotFoundException('Branch not found');
  return branch;
}
@Injectable()
export class ServicesService {
  constructor(private readonly prisma: PrismaService) {}

  async list(query: ServiceQuery, privateBranchId?: string) {
    if (!privateBranchId && (query.page - 1) * query.limit > 10000) throw new BadRequestException('Narrow the search instead of requesting deep pagination');
    if (query.minPrice !== undefined && query.maxPrice !== undefined && new Prisma.Decimal(query.minPrice).gt(query.maxPrice)) throw new BadRequestException('minPrice exceeds maxPrice');
    const filters: Prisma.ServiceWhereInput = {
      ...(query.branchId ? { branchId: query.branchId } : {}), ...(query.categoryId ? { categoryId: query.categoryId } : {}),
      ...(query.businessId || query.districtId || query.wardId ? { branch: { ...(query.businessId ? { businessId: query.businessId } : {}), ...(query.districtId ? { districtId: query.districtId } : {}), ...(query.wardId ? { wardId: query.wardId } : {}) } } : {}),
      ...(query.search ? { OR: [{ name: { contains: query.search, mode: 'insensitive' } }, { branch: { business: { name: { contains: query.search, mode: 'insensitive' } } } }] } : {}),
      ...(query.minPrice !== undefined || query.maxPrice !== undefined ? { price: { ...(query.minPrice !== undefined ? { gte: query.minPrice } : {}), ...(query.maxPrice !== undefined ? { lte: query.maxPrice } : {}) } } : {}),
    };
    const where: Prisma.ServiceWhereInput = { AND: [privateBranchId ? { branchId: privateBranchId, deletedAt: null } : PUBLIC_SERVICE, filters] };
    const orderBy: Prisma.ServiceOrderByWithRelationInput[] = query.sort === 'name' ? [{ name: 'asc' }, { id: 'asc' }] : [{ price: query.sort === 'price-desc' ? 'desc' : 'asc' }, { id: 'asc' }];
    if (!privateBranchId) {
      return this.prisma.client.$transaction(async tx => {
        const items = await tx.service.findMany({ where, orderBy, skip: (query.page - 1) * query.limit, take: query.limit,
          select: { ...serviceSelect,
            category: { select: { id: true, name: true } },
            branch: { select: { id: true, businessId: true, name: true, address: true, district: { select: { name: true } }, ward: { select: { name: true } }, business: { select: { id: true, name: true } } } },
            service_image_service: { where: { deletedAt: null, imageType: 'PROMOTIONAL', visibility: 'PUBLIC',
              media: { deletedAt: null, purpose: 'PROMOTIONAL', visibility: 'PUBLIC', mimeType: { in: ['image/png', 'image/jpeg', 'image/webp'] } } },
              orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }], take: 1, select: { mediaId: true } },
          } });
        const total = await tx.service.count({ where });
        return { items: items.map(({ service_image_service: images, ...item }) => ({ ...item, imageUrl: images[0] ? `/api/v1/media/public/${images[0].mediaId}` : null })), total, page: query.page, limit: query.limit };
      }, { isolationLevel: 'RepeatableRead' });
    }
    const [items, total] = await this.prisma.client.$transaction([
      this.prisma.client.service.findMany({ where, select: serviceSelect, orderBy, skip: (query.page - 1) * query.limit, take: query.limit }),
      this.prisma.client.service.count({ where }),
    ], { isolationLevel: 'RepeatableRead' });
    return { items, total, page: query.page, limit: query.limit };
  }
  async get(id: string, privateRead = false) {
    const item = await this.prisma.client.service.findFirst({ where: { AND: [{ id }, privateRead ? { deletedAt: null } : PUBLIC_SERVICE] }, select: serviceSelect });
    if (!item) throw new NotFoundException('Service not found');
    return item;
  }
  async write(actor: Actor, input: CreateService | PatchService, branchId?: string, id?: string, remove = false) {
    return mutationTransaction(this.prisma.client, async tx => {
      const initial = id ? await tx.service.findUnique({ where: { id }, select: { branchId: true } }) : null;
      const targetBranch = initial?.branchId ?? branchId;
      if (!targetBranch) throw new NotFoundException('Service not found');
      const branch = await lockCatalogBranch(tx, actor, targetBranch);
      if (id) {
        await tx.$queryRaw`SELECT id FROM services WHERE id=${id}::uuid FOR UPDATE`;
        if (!await tx.service.findFirst({ where: { id, branchId: targetBranch, deletedAt: null } })) throw new NotFoundException('Service not found');
      }
      if (input.categoryId && !await tx.serviceCategory.findFirst({ where: { id: input.categoryId, businessId: branch.businessId, deletedAt: null } })) throw new BadRequestException('Category is unavailable in this business');
      const item = id ? await tx.service.update({ where: { id }, data: remove ? { deletedAt: new Date(), isBookable: false } : input, select: serviceSelect })
        : await tx.service.create({ data: { ...input as CreateService, branchId: targetBranch }, select: serviceSelect });
      await tx.auditLog.create({ data: { actorId: actor.userId, businessId: branch.businessId, branchId: branch.id,
        action: remove ? 'SERVICE_DELETE' : id ? 'SERVICE_UPDATE' : 'SERVICE_CREATE', entityType: 'Service', entityId: item.id } });
      await requireMutationAuthority(tx, actor, 'BUSINESS_OWNER', branch.businessId);
      return item;
    });
  }
}
