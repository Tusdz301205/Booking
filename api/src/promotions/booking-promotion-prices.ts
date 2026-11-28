import { BadRequestException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import type { BookingUnit } from '../bookings/booking-selection.js';
import type { priceStandaloneUnits } from '../bookings/booking-pricing.js';
import { groupBookingPrices } from '../bookings/booking-price-groups.js';
import { normalizePromotionCode } from './promotion-code.js';
import { pricePromotionGroups } from './promotion-pricing.js';
import type { PromotionCandidate, PromotionGroupPrice } from './promotion-pricing.js';

type BasePrices = ReturnType<typeof priceStandaloneUnits>;
// Caller owns its readonly/Serializable transaction, catalogue snapshot/locks,
// validated public recipe and fresh pricing decision time. No nested transaction.
export async function applyBookingPromotions(tx: Prisma.TransactionClient, branch: { id: string; businessId: string }, units: BookingUnit[], base: BasePrices, now: Date, promotionCode?: string) {
  if (base.items.length !== units.length) throw new BadRequestException('Invalid promotion snapshot membership');
  const { groups, positions } = groupBookingPrices(branch, units);
  const serviceIds = [...new Set(units.map(u => u.serviceId))], comboIds = [...new Set(units.flatMap(u => u.comboId ? [u.comboId] : []))];
  const code = normalizePromotionCode(promotionCode);
  const manual = code ? await tx.promotion.findFirst({ where: { businessId: branch.businessId, code, deletedAt: null, active: true, startsAt: { lte: now }, endsAt: { gt: now }, OR: [{ branchId: null }, { branchId: branch.id }] }, include: { promotion_service_promotion: { where: { serviceId: { in: serviceIds } }, select: { serviceId: true } }, promotion_combo_promotion: { where: { comboId: { in: comboIds } }, select: { comboId: true } } } }) : null;
  if (code && (!manual || manual.value.lte(0) || manual.targetMode !== 'ALL' && !manual.promotion_service_promotion.length && !manual.promotion_combo_promotion.length)) throw new BadRequestException({code:'PROMOTION_CODE_INVALID'});
  async function* candidates(): AsyncGenerator<PromotionCandidate> {
    if (manual) yield { ...manual, serviceIds: manual.promotion_service_promotion.map(s => s.serviceId), comboIds: manual.promotion_combo_promotion.map(c => c.comboId) };
    let cursor: string | undefined;
    for (;;) {
      const page = await tx.promotion.findMany({ where: { businessId: branch.businessId, deletedAt: null, active: true, autoApply: true, startsAt: { lte: now }, endsAt: { gt: now }, ...(cursor ? { id: { gt: cursor } } : {}),
        AND: [{ OR: [{ branchId: null }, { branchId: branch.id }] }, { OR: [{ targetMode: 'ALL' }, { targetMode: 'SELECTED', OR: [
          { promotion_service_promotion: { some: { serviceId: { in: serviceIds } } } }, { promotion_combo_promotion: { some: { comboId: { in: comboIds } } } } ] }] }] },
        take: 100, orderBy: { id: 'asc' }, select: { id: true, businessId: true, branchId: true, name: true, type: true, value: true, startsAt: true, endsAt: true, active: true, autoApply: true, deletedAt: true, targetMode: true,
          promotion_service_promotion: { where: { serviceId: { in: serviceIds } }, take: 100, select: { serviceId: true } },
          promotion_combo_promotion: { where: { comboId: { in: comboIds } }, take: 100, select: { comboId: true } } } });
      for (const p of page) {
        const { promotion_service_promotion: services, promotion_combo_promotion: combos, ...metadata } = p;
        yield { ...metadata, serviceIds: services.map(s => s.serviceId), comboIds: combos.map(c => c.comboId) };
      }
      if (page.length < 100) break;
      cursor = page[page.length - 1].id;
    }
  }
  const prices = await pricePromotionGroups(groups, candidates(), now, manual?.id);
  const items: (BasePrices['items'][number] & PromotionGroupPrice['items'][number])[] = base.items.map(item => ({ ...item }));
  for (const [group, price] of prices.entries()) for (const [ordinal, item] of price.items.entries()) items[positions[group][ordinal]] = { ...items[positions[group][ordinal]], ...item };
  const totalOriginal = prices.reduce((sum, p) => sum.plus(p.totalOriginalAmount), new Prisma.Decimal(0)), totalFinal = prices.reduce((sum, p) => sum.plus(p.totalEstimatedAmount), new Prisma.Decimal(0));
  if (!totalOriginal.eq(base.totalOriginalAmount)) throw new BadRequestException('Promotion snapshot originals must match the validated recipe');
  return { items, totalOriginalAmount: totalOriginal.toFixed(2), totalDiscountAmount: totalOriginal.minus(totalFinal).toFixed(2), totalEstimatedAmount: totalFinal.toFixed(2) };
}
