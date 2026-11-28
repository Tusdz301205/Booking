import { BadRequestException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { allocateComboPrice } from '../bookings/combo-timeline.js';

export interface PromotionCandidate {
  id: string; name: string; businessId: string; branchId: string | null;
  type: 'FIXED' | 'PERCENT'; value: Prisma.Decimal;
  startsAt: Date; endsAt: Date; active: boolean; autoApply: boolean; deletedAt: Date | null;
  targetMode: 'ALL' | 'SELECTED'; serviceIds: readonly string[]; comboIds: readonly string[];
}
export interface PromotionPriceGroup {
  businessId: string; branchId: string; comboId: string | null; comboPrice?: Prisma.Decimal;
  units: { serviceId: string; price: Prisma.Decimal }[];
}
interface PromotionSnapshot { promotionId: string; promotionNameSnapshot: string; promotionTypeSnapshot: 'FIXED' | 'PERCENT'; promotionValueSnapshot: string }
export interface PromotionGroupPrice {
  path: 'BASE' | 'SERVICE' | 'COMBO'; promotion: PromotionSnapshot | null;
  items: ({ priceOriginalSnapshot: string; discountSnapshot: string; priceFinalSnapshot: string } & Partial<PromotionSnapshot>)[];
  totalOriginalAmount: string; totalDiscountAmount: string; totalEstimatedAmount: string;
}
const MAX_CENTS = 99999999999999n;
function cents(value: Prisma.Decimal) {
  if (!value.isFinite() || value.isNegative() || value.decimalPlaces() > 2) throw new BadRequestException('Invalid promotion amount');
  const amount = BigInt(value.mul(100).toFixed(0));
  if (amount > MAX_CENTS) throw new BadRequestException('Promotion amount exceeds supported precision');
  return amount;
}
const decimal = (value: bigint) => new Prisma.Decimal(value.toString()).div(100);
export function promotionDiscount(amount: Prisma.Decimal, type: 'FIXED' | 'PERCENT', value: Prisma.Decimal) {
  const base = cents(amount), rate = cents(value);
  if (type !== 'FIXED' && type !== 'PERCENT' || type === 'PERCENT' && rate > 10000n) throw new BadRequestException('Invalid promotion type or percentage');
  // Round percentage discounts half-up once on the eligible group subtotal.
  // BigInt keeps all fractional cents exact, including maximum Decimal(14,2).
  const discount = type === 'FIXED' ? rate : (base * rate + 5000n) / 10000n;
  return decimal(discount > base ? base : discount);
}
function result(group: PromotionPriceGroup, finals: Prisma.Decimal[], path: PromotionGroupPrice['path'], promotion: PromotionCandidate | null, eligible: boolean[]): PromotionGroupPrice {
  const snapshot: PromotionSnapshot | null = promotion ? { promotionId: promotion.id.toLowerCase(), promotionNameSnapshot: promotion.name, promotionTypeSnapshot: promotion.type, promotionValueSnapshot: promotion.value.toFixed(2) } : null;
  const original = group.units.reduce((sum, u) => sum + cents(u.price), 0n), final = finals.reduce((sum, value) => sum + cents(value), 0n);
  if (original > MAX_CENTS || final > original) throw new BadRequestException('Group estimate exceeds supported precision');
  return { path, promotion: snapshot, items: group.units.map((unit, index) => {
    const discount = cents(unit.price) - cents(finals[index]);
    if (discount < 0n) throw new BadRequestException('Promotion cannot increase an item price');
    return { priceOriginalSnapshot: unit.price.toFixed(2), discountSnapshot: decimal(discount).toFixed(2), priceFinalSnapshot: finals[index].toFixed(2), ...(snapshot && eligible[index] ? snapshot : {}) };
  }), totalOriginalAmount: decimal(original).toFixed(2), totalDiscountAmount: decimal(original - final).toFixed(2), totalEstimatedAmount: decimal(final).toFixed(2) };
}
function better(current: PromotionGroupPrice, candidate: PromotionGroupPrice) {
  const difference = new Prisma.Decimal(candidate.totalEstimatedAmount).comparedTo(current.totalEstimatedAmount);
  if (difference !== 0) return difference < 0;
  if (!current.promotion) return false; // Retain the base offer when there is no extra benefit.
  if (!candidate.promotion) return true;
  if (candidate.promotion.promotionId !== current.promotion.promotionId) return candidate.promotion.promotionId < current.promotion.promotionId;
  return candidate.path === 'COMBO' && current.path !== 'COMBO';
}

// No database writes or reads. The caller may stream all candidates from a
// paginated snapshot, retaining only one winner per bounded purchased group.
// A service-target path starts at unbundled original prices; a combo-target
// path starts at the advertised combo price. One program wins the entire group.
export async function pricePromotionGroups(groups: PromotionPriceGroup[], candidates: Iterable<PromotionCandidate> | AsyncIterable<PromotionCandidate>, now: Date, manualPromotionId?: string): Promise<PromotionGroupPrice[]> {
  if (!Number.isFinite(+now) || !groups.length || groups.length > 100 || groups.reduce((n, g) => n + g.units.length, 0) > 100) throw new BadRequestException('Invalid promotion pricing selection');
  const bases = groups.map(group => {
    if (!group.units.length || (!group.comboId && (group.units.length !== 1 || group.comboPrice !== undefined)) || (group.comboId && group.comboPrice === undefined)) throw new BadRequestException('Invalid purchased promotion group');
    const prices = group.units.map(u => u.price);
    prices.forEach(cents);
    return group.comboId ? allocateComboPrice(prices, group.comboPrice!) : prices;
  });
  const best = groups.map((group, index) => result(group, bases[index], 'BASE', null, group.units.map(() => false)));
  for await (const promotion of candidates) {
    if (!promotion.active || (!promotion.autoApply && promotion.id !== manualPromotionId) || promotion.deletedAt) continue;
    if (!Number.isFinite(+promotion.startsAt) || !Number.isFinite(+promotion.endsAt) || +promotion.endsAt <= +promotion.startsAt) throw new BadRequestException('Invalid promotion validity interval');
    if (+promotion.startsAt > +now || +promotion.endsAt <= +now) continue;
    if (promotion.targetMode !== 'ALL' && promotion.targetMode !== 'SELECTED') throw new BadRequestException('Invalid promotion target mode');
    for (const [index, group] of groups.entries()) {
      if (promotion.businessId !== group.businessId || promotion.branchId !== null && promotion.branchId !== group.branchId) continue;
      const eligible = group.units.map(unit => promotion.targetMode === 'ALL' || promotion.serviceIds.includes(unit.serviceId));
      if (eligible.some(Boolean)) {
        const eligiblePrices = group.units.filter((_unit, i) => eligible[i]).map(unit => unit.price), subtotal = eligiblePrices.reduce((sum, p) => sum.plus(p), new Prisma.Decimal(0));
        const discount = promotionDiscount(subtotal, promotion.type, promotion.value);
        if (discount.gt(0)) {
          const allocated = allocateComboPrice(eligiblePrices, discount); let ordinal = 0;
          const finals = group.units.map((unit, i) => eligible[i] ? unit.price.minus(allocated[ordinal++]) : unit.price);
          const candidate = result(group, finals, 'SERVICE', promotion, eligible);
          if (better(best[index], candidate)) best[index] = candidate;
        }
      }
      if (group.comboId && (promotion.targetMode === 'ALL' || promotion.comboIds.includes(group.comboId))) {
        const discount = promotionDiscount(group.comboPrice!, promotion.type, promotion.value);
        if (discount.gt(0)) {
          const allocated = allocateComboPrice(bases[index], discount), finals = bases[index].map((price, i) => price.minus(allocated[i]));
          const candidate = result(group, finals, 'COMBO', promotion, group.units.map(() => true));
          if (better(best[index], candidate)) best[index] = candidate;
        }
      }
    }
  }
  const total = best.reduce((sum, price) => sum + cents(new Prisma.Decimal(price.totalOriginalAmount)), 0n);
  if (total > MAX_CENTS) throw new BadRequestException('Booking estimate exceeds supported precision');
  return best;
}
