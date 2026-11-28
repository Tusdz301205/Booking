import { BadRequestException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import type { BookingUnit } from './booking-selection.js';
import type { PromotionPriceGroup } from '../promotions/promotion-pricing.js';

// Map ephemeral purchased groups back to the original ordered unit positions.
// Standalone quantities receive one offer per unit; each complete combo purchase
// receives one offer regardless of its component quantities or repeated SKU.
export function groupBookingPrices(branch: { id: string; businessId: string }, units: BookingUnit[]) {
  if (!units.length || units.length > 100) throw new BadRequestException('Invalid pricing unit count');
  const groups: PromotionPriceGroup[] = [], positions: number[][] = [], comboGroups = new Map<number, number>();
  for (const [position, unit] of units.entries()) {
    let index: number;
    if (unit.comboId) {
      const marker = unit.comboGroupOrder;
      if (marker === undefined || !Number.isInteger(marker) || marker < 0 || marker > 99 || marker > unit.selectionOrder || unit.comboFinalPrice === undefined) throw new BadRequestException('Missing purchased combo identity');
      const existing = comboGroups.get(marker);
      if (existing !== undefined) {
        if (existing !== groups.length - 1 || groups[existing].comboId !== unit.comboId) throw new BadRequestException('Invalid purchased combo membership');
        index = existing;
      } else {
        index = groups.length; comboGroups.set(marker, index);
        groups.push({ businessId: branch.businessId, branchId: branch.id, comboId: unit.comboId, comboPrice: new Prisma.Decimal(0), units: [] }); positions.push([]);
      }
      groups[index].comboPrice = groups[index].comboPrice!.plus(unit.comboFinalPrice);
    } else {
      if (unit.comboGroupOrder !== undefined || unit.comboFinalPrice !== undefined) throw new BadRequestException('Standalone unit has combo pricing metadata');
      index = groups.length;
      groups.push({ businessId: branch.businessId, branchId: branch.id, comboId: null, units: [] }); positions.push([]);
    }
    groups[index].units.push({ serviceId: unit.serviceId, price: unit.basePrice }); positions[index].push(position);
  }
  return { groups, positions };
}
