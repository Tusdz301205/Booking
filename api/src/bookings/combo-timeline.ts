import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PUBLIC_SERVICE } from '../services/services.service.js';
import type { BookingUnit } from './booking-selection.js';
const MAX_CENTS = 99999999999999n;
function cents(value: Prisma.Decimal): bigint {
  if (!value.isFinite() || value.isNegative() || value.decimalPlaces() > 2) throw new BadRequestException('Invalid combo amount');
  const amount = BigInt(value.mul(100).toFixed(0));
  if (amount > MAX_CENTS) throw new BadRequestException('Combo amount exceeds supported precision');
  return amount;
}
// Allocate once per purchased combo, preserving the exact advertised price.
// Fraction ties follow component/unit order; integer arithmetic never rounds
// through JS floating point or charges the fixed combo discount per member.
export function allocateComboPrice(prices: Prisma.Decimal[], target: Prisma.Decimal): Prisma.Decimal[] {
  if (!prices.length || prices.length > 100) throw new BadRequestException('Invalid combo unit count');
  const originals = prices.map(cents), total = originals.reduce((n, v) => n + v, 0n), targetCents = cents(target);
  if (total > MAX_CENTS) throw new BadRequestException('Combo component total exceeds supported precision');
  if (!total) {
    const count = BigInt(prices.length), share = targetCents / count, remainder = targetCents % count;
    return prices.map((_price, index) => new Prisma.Decimal((share + (BigInt(index) < remainder ? 1n : 0n)).toString()).div(100));
  }
  const rows = originals.map((amount, index) => ({ index, value: targetCents * amount / total, fraction: targetCents * amount % total }));
  let remainder = targetCents - rows.reduce((n, r) => n + r.value, 0n);
  for (const row of [...rows].sort((a, b) => a.fraction === b.fraction ? a.index - b.index : a.fraction > b.fraction ? -1 : 1)) {
    if (!remainder) break;
    row.value++; remainder--;
  }
  return rows.map(row => new Prisma.Decimal(row.value.toString()).div(100));
}
export async function loadComboTimeline(tx: Prisma.TransactionClient, branchId: string, selection: { comboId: string; quantity: number; staffId?: string }, firstOrder: number) {
  if (!Number.isInteger(selection.quantity) || selection.quantity < 1 || selection.quantity > 100 || !Number.isInteger(firstOrder) || firstOrder < 0 || firstOrder > 99) throw new BadRequestException('Invalid combo quantity or order');
  const combo = await tx.combo.findFirst({ where: { id: selection.comboId, branchId, active: true, deletedAt: null,
    branch: { deletedAt: null, status: 'APPROVED', business: { deletedAt: null, status: 'APPROVED' }, OR: [{ district: { province: { code: 'HCM' } } }, { ward: { province: { code: 'HCM' } } }] },
    combo_service_combo: { some: {}, every: { service: PUBLIC_SERVICE, OR: [{ variantId: null }, { variant: { active: true, deletedAt: null } }] } } },
    select: { id: true, name: true, price: true, combo_service_combo: { take: 101, orderBy: { sortOrder: 'asc' }, select: { quantity: true, sortOrder: true, variantId: true,
      service: { select: { id: true, branchId: true, name: true, price: true, durationMinutes: true, categoryId: true, category: { select: { name: true } } } },
      variant: { select: { id: true, serviceId: true, name: true, price: true, durationMinutes: true } } } } } });
  if (!combo) throw new NotFoundException('Selected combo is unavailable');
  const members = combo.combo_service_combo;
  const count = members.reduce((n, m) => n + m.quantity, 0);
  if (members.length > 100 || count * selection.quantity > 100 || firstOrder + members.length * selection.quantity > 100) throw new BadRequestException('At most 100 expanded service units');
  const recipe: BookingUnit[] = [];
  for (const [order, member] of members.entries()) {
    if (member.sortOrder !== order || member.service.branchId !== branchId || (member.variantId && (!member.variant || member.variant.serviceId !== member.service.id))) throw new BadRequestException('Invalid combo component');
    const durationMinutes = member.variant?.durationMinutes ?? member.service.durationMinutes, basePrice = member.variant?.price ?? member.service.price;
    if (!Number.isSafeInteger(durationMinutes) || durationMinutes <= 0 || !Number.isInteger(member.quantity) || member.quantity < 1) throw new BadRequestException('Invalid combo duration or quantity');
    for (let unitOrdinal = 0; unitOrdinal < member.quantity; unitOrdinal++) recipe.push({ selectionOrder: order, unitOrdinal, serviceId: member.service.id, variantId: member.variant?.id ?? null,
      requestedStaffId: selection.staffId ?? null, serviceName: member.service.name, variantName: member.variant?.name ?? null, categoryId: member.service.categoryId, categoryName: member.service.category.name, durationMinutes, basePrice });
  }
  const allocated = allocateComboPrice(recipe.map(u => u.basePrice), combo.price), units: BookingUnit[] = [];
  // A premium combo uses its allocated package prices as the purchased base.
  // Keep nonnegative discount snapshots and apply later promotions to this base.
  const premium = combo.price.gt(recipe.reduce((sum, unit) => sum.plus(unit.basePrice), new Prisma.Decimal(0)));
  for (let ordinal = 0; ordinal < selection.quantity; ordinal++) for (const [index, unit] of recipe.entries()) units.push({ ...unit,
    basePrice: premium ? allocated[index] : unit.basePrice,
    selectionOrder: firstOrder + ordinal * members.length + unit.selectionOrder, comboId: combo.id, comboName: combo.name, comboFinalPrice: allocated[index], comboGroupOrder: firstOrder + ordinal * members.length });
  return { units, nextSelectionOrder: firstOrder + selection.quantity * members.length };
}
