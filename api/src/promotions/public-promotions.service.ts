import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { PUBLIC_SERVICE } from '../services/services.service.js';
import { PUBLIC_COMBO } from '../combos/combos.service.js';
import { PublicPromotionQuery } from './dto/public-promotion.dto.js';

@Injectable()
export class PublicPromotionsService {
  constructor(private readonly prisma: PrismaService) {}
  // Discovery is a single paginated read, rather than a client crawl of every salon/branch.
  feed(query: PublicPromotionQuery) {
    return this.prisma.client.$transaction(async tx => {
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      const now = new Date();
      const visibleBranch: Prisma.BranchWhereInput = { deletedAt: null, status: 'APPROVED', OR: [{ district: { province: { code: 'HCM' } } }, { ward: { province: { code: 'HCM' } } }], business: { deletedAt: null, status: 'APPROVED' } };
      const where: Prisma.PromotionWhereInput = {
        deletedAt: null, active: true, autoApply: true, value: { gt: 0 }, startsAt: { lte: now }, endsAt: { gt: now },
        business: { deletedAt: null, status: 'APPROVED' },
        AND: [
          { OR: [{ branchId: null, business: { branch_business: { some: visibleBranch } } }, { branch: visibleBranch }] },
          { OR: [{ targetMode: 'ALL' }, { targetMode: 'SELECTED', OR: [
            { promotion_service_promotion: { some: { service: PUBLIC_SERVICE } } },
            { promotion_combo_promotion: { some: { combo: PUBLIC_COMBO } } },
          ] }] },
        ],
      };
      const total = await tx.promotion.count({ where });
      const rows = await tx.promotion.findMany({ where, skip: (query.page - 1) * query.limit, take: query.limit,
        orderBy: [{ endsAt: 'asc' }, { id: 'asc' }],
        select: { id: true, businessId: true, branchId: true, name: true, type: true, value: true, startsAt: true, endsAt: true, autoApply: true, targetMode: true,
          business: { select: { id: true, name: true, branch_business: { where: visibleBranch, orderBy: { id: 'asc' }, take: 1, select: { id: true, name: true, businessId: true } } } }, branch: { select: { id: true, name: true, businessId: true } },
          promotion_service_promotion: { where: { service: PUBLIC_SERVICE }, take: 100, orderBy: { serviceId: 'asc' }, select: { service: { select: { id: true, name: true } } } },
          promotion_combo_promotion: { where: { combo: PUBLIC_COMBO }, take: 100, orderBy: { comboId: 'asc' }, select: { combo: { select: { id: true, name: true } } } },
        },
      });
      return { items: rows.map(({ promotion_service_promotion, promotion_combo_promotion, ...p }) => ({ ...p, business: { id: p.business.id, name: p.business.name }, discoveryBranch: p.branch || p.business.branch_business[0], value: p.value.toFixed(2),
        serviceTargets: p.targetMode === 'ALL' ? [] : promotion_service_promotion.map(t => t.service),
        comboTargets: p.targetMode === 'ALL' ? [] : promotion_combo_promotion.map(t => t.combo),
      })), total, page: query.page, limit: query.limit, serverNow: now, pricing: 'CANDIDATES_ONLY' };
    }, { isolationLevel: 'RepeatableRead', timeout: 15000 });
  }
  list(kind: 'BRANCH' | 'SERVICE' | 'COMBO', id: string, query: PublicPromotionQuery) {
    return this.prisma.client.$transaction(async tx => {
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      const now = new Date(); let branchId = id, serviceIds: string[] = [];
      if (kind === 'SERVICE') {
        const service = await tx.service.findFirst({ where: { AND: [PUBLIC_SERVICE, { id }] }, select: { id: true, branchId: true } });
        if (!service) throw new NotFoundException('Service not found');
        branchId = service.branchId; serviceIds = [service.id];
      } else if (kind === 'COMBO') {
        const combo = await tx.combo.findFirst({ where: { AND: [PUBLIC_COMBO, { id }] }, select: { branchId: true, combo_service_combo: { take: 100, select: { serviceId: true } } } });
        if (!combo) throw new NotFoundException('Combo not found');
        branchId = combo.branchId; serviceIds = combo.combo_service_combo.map(s => s.serviceId);
      }
      const branch = await tx.branch.findFirst({ where: { id: branchId, deletedAt: null, status: 'APPROVED', OR: [{ district: { province: { code: 'HCM' } } }, { ward: { province: { code: 'HCM' } } }], business: { deletedAt: null, status: 'APPROVED' } }, select: { id: true, businessId: true } });
      if (!branch) throw new NotFoundException('Branch not found');
      const serviceTarget: Prisma.PromotionServiceWhereInput = { service: { AND: [PUBLIC_SERVICE, { branchId }] }, ...(kind === 'BRANCH' ? {} : { serviceId: { in: serviceIds } }) };
      const comboTarget: Prisma.PromotionComboWhereInput = { combo: { AND: [PUBLIC_COMBO, { branchId }] }, ...(kind === 'COMBO' ? { comboId: id } : {}) };
      const selected: Prisma.PromotionWhereInput[] = [{ promotion_service_promotion: { some: serviceTarget } }, ...(kind === 'SERVICE' ? [] : [{ promotion_combo_promotion: { some: comboTarget } }])];
      const where: Prisma.PromotionWhereInput = { businessId: branch.businessId, deletedAt: null, active: true, ...(!query.includeCodes ? {autoApply:true} : {}), ...(query.search ? { OR: [{ name: { contains: query.search, mode: 'insensitive' } }, { code: { contains: query.search, mode: 'insensitive' } }] } : {}), startsAt: { lte: now }, endsAt: { gt: now }, AND: [
        { OR: [{ branchId: null }, { branchId }] }, { OR: [{ targetMode: 'ALL' }, { targetMode: 'SELECTED', OR: selected }] } ] };
      const total = await tx.promotion.count({ where }), rows = await tx.promotion.findMany({ where, orderBy: [{ startsAt: 'desc' }, { id: 'asc' }], skip: (query.page - 1) * query.limit, take: query.limit,
        select: { code: true, id: true, businessId: true, branchId: true, name: true, type: true, value: true, startsAt: true, endsAt: true, autoApply: true, targetMode: true,
          promotion_service_promotion: { where: serviceTarget, take: 100, orderBy: { serviceId: 'asc' }, select: { service: { select: { id: true, name: true } } } },
          promotion_combo_promotion: { where: kind === 'SERVICE' ? { comboId: { in: [] } } : comboTarget, take: 100, orderBy: { comboId: 'asc' }, select: { combo: { select: { id: true, name: true } } } } } });
      return { items: rows.map(p => ({ code: p.code, id: p.id, businessId: p.businessId, branchId: p.branchId, name: p.name, type: p.type, value: p.value.toFixed(2), startsAt: p.startsAt, endsAt: p.endsAt, autoApply: p.autoApply, targetMode: p.targetMode,
        serviceTargets: p.targetMode === 'ALL' ? [] : p.promotion_service_promotion.map(t => t.service),
        comboTargets: p.targetMode === 'ALL' || kind === 'SERVICE' ? [] : p.promotion_combo_promotion.map(t => t.combo) })), total, page: query.page, limit: query.limit, serverNow: now, pricing: 'CANDIDATES_ONLY' };
    }, { isolationLevel: 'RepeatableRead', timeout: 15000 });
  }
}
