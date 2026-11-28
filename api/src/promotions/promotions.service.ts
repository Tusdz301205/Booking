import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { Actor } from '../common/tenant-scope.js';
import { classifyBookingDatabaseFailure } from '../bookings/booking-db-errors.js';
import { parseBookingInstant } from '../bookings/bookings.validation.js';
import { lockPromotionScope, replacePromotionTargets, requirePromotionOwner, validatePromotionTargets } from './promotion-targets.service.js';
import { normalizePromotionCode } from './promotion-code.js';
import { CreatePromotion, PatchPromotion, PromotionQuery, PromotionTargetsDto } from './dto/promotion.dto.js';
const select = { code: true, id: true, businessId: true, branchId: true, name: true, type: true, value: true, startsAt: true, endsAt: true, active: true, autoApply: true, targetMode: true, createdAt: true, updatedAt: true,
  promotion_service_promotion: { take: 100, orderBy: { serviceId: 'asc' as const }, select: { serviceId: true } },
  promotion_combo_promotion: { take: 100, orderBy: { comboId: 'asc' as const }, select: { comboId: true } },
  _count: { select: { promotion_service_promotion: true, promotion_combo_promotion: true } } } satisfies Prisma.PromotionSelect;
const project = (p: Prisma.PromotionGetPayload<{ select: typeof select }>) => {
  const { promotion_service_promotion: services, promotion_combo_promotion: combos, _count: counts, ...metadata } = p;
  return { ...metadata, value: p.value.toFixed(2), targets: { targetMode: p.targetMode, serviceIds: services.map(s => s.serviceId), comboIds: combos.map(c => c.comboId), serviceCount: counts.promotion_service_promotion, comboCount: counts.promotion_combo_promotion } };
};
@Injectable()
export class PromotionsService {
  constructor(private readonly prisma: PrismaService) {}
  private read<T>(work: (tx: Prisma.TransactionClient) => Promise<T>) {
    return this.prisma.client.$transaction(async tx => { await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY'); return work(tx); }, { isolationLevel: 'RepeatableRead', timeout: 15000 });
  }
  list(actor: Actor, query: PromotionQuery) {
    return this.read(async tx => {
      await requirePromotionOwner(tx, actor, query.businessId, query.branchId ?? null, new Date());
      const where: Prisma.PromotionWhereInput = { businessId: query.businessId, deletedAt: null, ...(query.branchId ? { OR: [{ branchId: null }, { branchId: query.branchId }] } : {}),
        ...(query.status !== 'ALL' ? { active: query.status === 'ACTIVE' } : {}), ...(query.search ? { AND: [{ OR: [{ name: { contains: query.search, mode: 'insensitive' } }, { code: { contains: query.search, mode: 'insensitive' } }] }] } : {}) };
      const total = await tx.promotion.count({ where }), items = await tx.promotion.findMany({ where, select, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (query.page - 1) * query.limit, take: query.limit });
      return { items: items.map(project), total, page: query.page, limit: query.limit };
    });
  }
  get(actor: Actor, id: string) {
    return this.read(async tx => {
      const p = await tx.promotion.findFirst({ where: { id, deletedAt: null }, select });
      if (!p) throw new NotFoundException('Promotion not found');
      await requirePromotionOwner(tx, actor, p.businessId, p.branchId, new Date());
      return project(p);
    });
  }
  async write(actor: Actor, input: CreatePromotion | PatchPromotion, id?: string, remove = false, targetsInput?: PromotionTargetsDto) {
    const requestedTargets = targetsInput !== undefined ? targetsInput : input.targets;
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        return await this.prisma.client.$transaction(async tx => {
          const existing = id ? await tx.promotion.findFirst({ where: { id, deletedAt: null } }) : null;
          if (id && !existing) throw new NotFoundException('Promotion not found');
          const creation = input as CreatePromotion, businessId = existing?.businessId ?? creation.businessId, branchId = existing ? existing.branchId : creation.branchId ?? null;
          await lockPromotionScope(tx, actor, businessId, branchId);
          if (id) await tx.$queryRaw`SELECT id FROM promotions WHERE id=${id}::uuid FOR UPDATE`;
          const data = remove ? { active: false, deletedAt: new Date() } : {
            ...(input.code !== undefined ? { code: input.code === null ? null : normalizePromotionCode(input.code) } : {}), ...(input.name !== undefined ? { name: input.name } : {}), ...(input.type !== undefined ? { type: input.type } : {}), ...(input.value !== undefined ? { value: new Prisma.Decimal(input.value) } : {}),
            ...(input.startsAt !== undefined ? { startsAt: parseBookingInstant(input.startsAt) } : {}), ...(input.endsAt !== undefined ? { endsAt: parseBookingInstant(input.endsAt) } : {}),
            ...(input.active !== undefined ? { active: input.active } : {}), ...(input.autoApply !== undefined ? { autoApply: input.autoApply } : {}) };
          const type = !remove && input.type !== undefined ? input.type : existing?.type ?? creation.type, value = !remove && input.value !== undefined ? new Prisma.Decimal(input.value) : existing?.value ?? new Prisma.Decimal(creation.value);
          const startsAt = !remove && input.startsAt !== undefined ? parseBookingInstant(input.startsAt) : existing?.startsAt, endsAt = !remove && input.endsAt !== undefined ? parseBookingInstant(input.endsAt) : existing?.endsAt;
          if (!startsAt || !endsAt || +endsAt <= +startsAt || value.lt(0) || value.gt('999999999999.99') || (type === 'PERCENT' && value.gt(100))) throw new BadRequestException('Invalid promotion value or validity interval');
          if (!remove && input.code) {
            const duplicate = await tx.promotion.findFirst({ where: { businessId, code: normalizePromotionCode(input.code), ...(id ? { id: { not: id } } : {}) }, select: { id: true } });
            if (duplicate) throw new ConflictException({code:'PROMOTION_CODE_EXISTS'});
          }
          const targets = !remove && requestedTargets !== undefined ? await validatePromotionTargets(tx, businessId, branchId, requestedTargets) : existing ? null : await validatePromotionTargets(tx, businessId, branchId, creation.targets);
          let p = id ? await tx.promotion.update({ where: { id }, data }) : await tx.promotion.create({ data: { ...data, name: creation.name, type, value, startsAt, endsAt, businessId, branchId, targetMode: targets!.targetMode } });
          if (targets) await replacePromotionTargets(tx, p.id, targets);
          if (targets) p = await tx.promotion.findUniqueOrThrow({ where: { id: p.id } });
          await tx.auditLog.create({ data: { actorId: actor.userId, businessId, branchId, action: remove ? 'PROMOTION_DELETE' : targetsInput ? 'PROMOTION_TARGETS_UPDATE' : id ? 'PROMOTION_UPDATE' : 'PROMOTION_CREATE', entityType: 'Promotion', entityId: p.id,
            metadata: { after: { code: p.code, name: p.name, type: p.type, value: p.value.toFixed(2), startsAt: p.startsAt.toISOString(), endsAt: p.endsAt.toISOString(), active: p.active, autoApply: p.autoApply, targetMode: p.targetMode, ...(targets ? { targets: { targetMode: targets.targetMode, serviceIds: targets.serviceIds, comboIds: targets.comboIds } } : {}) } } } });
          await requirePromotionOwner(tx, actor, businessId, branchId, new Date());
          return project(await tx.promotion.findUniqueOrThrow({ where: { id: p.id }, select }));
        }, { isolationLevel: 'Serializable', maxWait: 5000, timeout: 15000 });
      } catch (error) {
        if (classifyBookingDatabaseFailure(error) !== 'RETRY_TRANSACTION') throw error;
        if (attempt === 3) throw new ConflictException('Promotion changed concurrently; retry');
      }
    }
    throw new ConflictException('Promotion changed concurrently; retry');
  }
}
