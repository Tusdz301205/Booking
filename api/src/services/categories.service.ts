import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { Actor } from '../common/tenant-scope.js';
import { Prisma } from '../generated/prisma/client.js';
import { lockMutationAuthority, mutationTransaction, requireMutationAuthority } from '../common/mutation-authority.js';
import { PUBLIC_CATEGORY, PUBLIC_CATEGORY_COVER } from './category-cover.js';

export interface CategoryInput { name?: string; slug?: string; coverMediaId?: string | null }
export interface CategoryQuery { page: number; limit: number; search?: string; businessId?: string }
@Injectable()
export class CategoriesService {
  constructor(private readonly prisma: PrismaService) {}

  async list(query: CategoryQuery, privateBusinessId?: string) {
    const where: Prisma.ServiceCategoryWhereInput = {
      deletedAt: null,
      ...(privateBusinessId ? { businessId: privateBusinessId } : {
        ...(query.businessId ? { businessId: query.businessId } : {}),
        ...PUBLIC_CATEGORY,
      }),
      ...(query.search ? { OR: [{ name: { contains: query.search, mode: 'insensitive' } }, { slug: { contains: query.search, mode: 'insensitive' } }] } : {}),
    };
    return this.prisma.client.$transaction(async tx => {
      const items = await tx.serviceCategory.findMany({ where, select: { id: true, name: true, slug: true, businessId: true, coverMediaId: true, business: { select: { name: true } }, coverMedia: { select: { id: true, branchId: true } } },
        orderBy: [{ name: 'asc' }, { id: 'asc' }], skip: (query.page - 1) * query.limit, take: query.limit }),
        total = await tx.serviceCategory.count({ where });
      const visible = privateBusinessId ? [] : await tx.mediaFile.findMany({ where: { AND: [PUBLIC_CATEGORY_COVER, { id: { in: items.flatMap(item => item.coverMediaId ? [item.coverMediaId] : []) } }] }, select: { id: true } });
      const publicIds = new Set(visible.map(media => media.id));
      return { items: items.map(({ business, coverMedia, coverMediaId, ...item }) => ({ ...item, businessName: business.name,
        coverMediaId: privateBusinessId || publicIds.has(coverMediaId ?? '') ? coverMediaId : null,
        ...(privateBusinessId ? { coverMediaBranchId: coverMedia?.branchId ?? null } : {}),
        coverUrl: coverMediaId && publicIds.has(coverMediaId) ? `/api/v1/media/public/${coverMediaId}` : null,
      })), total, page: query.page, limit: query.limit };
    }, { isolationLevel: 'RepeatableRead' });
  }

  async get(businessId: string, id: string) {
    const category = await this.prisma.client.serviceCategory.findFirst({ where: { id, businessId, deletedAt: null } });
    if (!category) throw new NotFoundException('Category not found');
    return category;
  }

  async write(actor: Actor, businessId: string, input: CategoryInput, id?: string, remove = false) {
    try {
      return await mutationTransaction(this.prisma.client, async tx => {
        // Business-scoped categories share the catalog MVCC fence even when no
        // Branch row changes. Stale Serializable create transactions must retry.
        await tx.$executeRaw`UPDATE businesses SET updated_at=updated_at WHERE id=${businessId}::uuid`;
        await lockMutationAuthority(tx, actor, 'BUSINESS_OWNER', businessId);
        const business = await tx.business.findFirst({ where: { id: businessId, deletedAt: null, owner: { userId: actor.userId } } });
        const grant = await tx.userRole.findFirst({ where: { userId: actor.userId, businessId,
          role: { code: 'BUSINESS_OWNER' }, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] } });
        if (!business || !grant) throw new NotFoundException('Business not found');
        if (id) {
          await tx.$queryRaw`SELECT id FROM service_categories WHERE id=${id}::uuid FOR UPDATE`;
          if (!await tx.serviceCategory.findFirst({ where: { id, businessId, deletedAt: null } })) throw new NotFoundException('Category not found');
          if (remove && await tx.service.count({ where: { categoryId: id, deletedAt: null } })) throw new ConflictException('Move or remove services before removing category');
        }
        if (!remove && input.coverMediaId) {
          await tx.$queryRaw`SELECT id FROM media_files WHERE id=${input.coverMediaId}::uuid FOR UPDATE`;
          const media = await tx.mediaFile.findFirst({ where: { id: input.coverMediaId, businessId, purpose: 'PROMOTIONAL', deletedAt: null,
            mimeType: { in: ['image/png', 'image/jpeg', 'image/webp'] },
            OR: [{ branchId: null }, { branch: { businessId, deletedAt: null } }],
          }, select: { id: true } });
          if (!media) throw new BadRequestException('Category cover must be an available promotional image from this business');
          await tx.mediaFile.update({ where: { id: media.id }, data: { visibility: 'PUBLIC' } });
        }
        const result = id ? await tx.serviceCategory.update({ where: { id }, data: remove ? { deletedAt: new Date() } : input })
          : await tx.serviceCategory.create({ data: { businessId, name: input.name!, slug: input.slug!, coverMediaId: input.coverMediaId } });
        await tx.auditLog.create({ data: { actorId: actor.userId, businessId, action: remove ? 'CATEGORY_DELETE' : id ? 'CATEGORY_UPDATE' : 'CATEGORY_CREATE', entityType: 'ServiceCategory', entityId: result.id } });
        await requireMutationAuthority(tx, actor, 'BUSINESS_OWNER', businessId);
        return result;
      });
    } catch (error) {
      if (error && typeof error === 'object' && 'code' in error && error.code === 'P2002') throw new ConflictException('Category slug already exists in this business');
      throw error;
    }
  }
}
