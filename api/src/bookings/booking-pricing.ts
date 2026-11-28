import {walletMode,walletTerms} from '../payments/wallet-core.js';
import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { BookingUnit, loadBookingSelection } from './booking-selection.js';
import { PricePreviewBody } from './dto/available-slots.dto.js';
import { applyBookingPromotions } from '../promotions/booking-promotion-prices.js';
import { DEFAULT_POLICY } from '../branches/branch-policy.service.js';
import { bookingQuote } from './booking-quote.js';
const MAX_AMOUNT = new Prisma.Decimal('999999999999.99');
function validAmount(amount: Prisma.Decimal) {
  if (!amount.isFinite() || amount.isNegative() || amount.decimalPlaces() > 2 || amount.gt(MAX_AMOUNT)) throw new BadRequestException('Catalog amount exceeds supported precision');
  return amount;
}
// Standalone and fixed combo base estimates; P4 adds eligible promotions.
// These fields become immutable purchased snapshots on atomic create (T005).
export function priceStandaloneUnits(units: BookingUnit[]) {
  if (!units.length || units.length > 100) throw new BadRequestException('Invalid pricing selection size');
  let total = new Prisma.Decimal(0), totalDiscount = new Prisma.Decimal(0);
  const items = units.map(unit => {
    const amount = validAmount(unit.basePrice); total = total.plus(amount);
    const final = validAmount(unit.comboFinalPrice ?? amount), discount = validAmount(amount.minus(final)); totalDiscount = totalDiscount.plus(discount);
    return { selectionOrder: unit.selectionOrder, unitOrdinal: unit.unitOrdinal, serviceId: unit.serviceId, variantId: unit.variantId,
      categorySnapshotId: unit.categoryId, categoryNameSnapshot: unit.categoryName, serviceNameSnapshot: unit.serviceName,
      variantNameSnapshot: unit.variantName, durationSnapshot: unit.durationMinutes,
      ...(unit.comboId ? { comboId: unit.comboId, comboNameSnapshot: unit.comboName! } : {}),
      priceOriginalSnapshot: amount.toFixed(2), discountSnapshot: discount.toFixed(2), priceFinalSnapshot: final.toFixed(2) };
  });
  validAmount(total);
  return { items, totalOriginalAmount: total.toFixed(2), totalDiscountAmount: totalDiscount.toFixed(2), totalEstimatedAmount: total.minus(totalDiscount).toFixed(2) };
}
@Injectable()
export class BookingPricingService {
  constructor(private readonly prisma: PrismaService) {}
  async preview(input: PricePreviewBody) {
    return this.prisma.client.$transaction(async tx => {
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      const recipe = await loadBookingSelection(tx, input.branchId, input.selections);
      const branch = await tx.branch.findUniqueOrThrow({ where: { id: input.branchId }, select: { id: true, businessId: true } }), now = new Date();
      const prices = await applyBookingPromotions(tx, branch, recipe.units, priceStandaloneUnits(recipe.units), now, input.promotionCode);
      const policy = { ...DEFAULT_POLICY, ...await tx.branchBookingPolicy.findUnique({ where: { branchId: branch.id } }) }, cancellationHours = policy.cancellationHours;
      return { bookingQuote: bookingQuote(branch.id, prices, recipe.durationMinutes, policy), ...(walletMode()?{walletDeposit:walletTerms(branch.id,prices.totalEstimatedAmount,cancellationHours)}:{}), ...prices, durationMinutes: recipe.durationMinutes, serverNow: now };
    }, { isolationLevel: 'RepeatableRead' });
  }
}
