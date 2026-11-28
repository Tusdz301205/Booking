import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';
export interface PublicBusinessQuery { page: number; limit: number; search?: string; districtId?: string; wardId?: string; categoryId?: string }
const select = { id: true, name: true, slug: true, description: true, contactEmail: true, contactPhone: true, logoMediaId: true } as const;
const branchWhere = (query: Partial<PublicBusinessQuery>): Prisma.BranchWhereInput => ({ status: 'APPROVED', deletedAt: null,
  OR: [{ district: { province: { code: 'HCM' } } }, { ward: { province: { code: 'HCM' } } }], ...(query.districtId ? { districtId: query.districtId } : {}), ...(query.wardId ? { wardId: query.wardId } : {}),
  ...(query.categoryId ? { service_branch: { some: { categoryId: query.categoryId, category: { deletedAt: null }, status: 'ACTIVE', isBookable: true, deletedAt: null } } } : {}) });
@Injectable()
export class PublicBusinessesService {
  constructor(private readonly prisma: PrismaService) {}
  async list(query: PublicBusinessQuery) {
    const where: Prisma.BusinessWhereInput = { status: 'APPROVED', deletedAt: null, branch_business: { some: branchWhere(query) },
      ...(query.search ? { name: { contains: query.search, mode: 'insensitive' } } : {}) };
    const [items, total] = await this.prisma.client.$transaction([
      this.prisma.client.business.findMany({ where, select, skip: (query.page - 1) * query.limit, take: query.limit, orderBy: [{ name: 'asc' }, { id: 'asc' }] }),
      this.prisma.client.business.count({ where }),
    ], { isolationLevel: 'RepeatableRead' });
    return { items, total, page: query.page, limit: query.limit };
  }
  async get(id: string) {
    const business = await this.prisma.client.business.findFirst({ where: { id, status: 'APPROVED', deletedAt: null, branch_business: { some: branchWhere({}) } }, select });
    if (!business) throw new NotFoundException('Business not found');
    return business;
  }
}
