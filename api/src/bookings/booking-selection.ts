import { BadRequestException, NotFoundException } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { Prisma } from '../generated/prisma/client.js';
import { PUBLIC_SERVICE } from '../services/services.service.js';
import { loadComboTimeline } from './combo-timeline.js';
export interface BookingSelection { serviceId?: string; comboId?: string; variantId?: string; quantity: number; staffId?: string }
export interface BookingUnit {
  selectionOrder: number; unitOrdinal: number; serviceId: string; variantId: string | null; requestedStaffId: string | null;
  serviceName: string; variantName: string | null; categoryId: string; categoryName: string; durationMinutes: number; basePrice: Prisma.Decimal;
  comboId?: string; comboName?: string; comboFinalPrice?: Prisma.Decimal;
  // Ephemeral purchase identity for pricing only; never a persisted recipe field.
  comboGroupOrder?: number;
}
export function validateSelections(input: unknown): BookingSelection[] {
  if (!Array.isArray(input) || !input.length || input.length > 100) throw new BadRequestException('Provide 1..100 ordered selections');
  const allowed = new Set(['serviceId', 'comboId', 'variantId', 'quantity', 'staffId']);
  let count = 0;
  const selections = input.map(row => {
    if (!row || typeof row !== 'object' || Array.isArray(row) || Object.keys(row).some(k => !allowed.has(k))) throw new BadRequestException('Invalid selection fields');
    const value = row as Record<string, unknown>;
    const combo = value.comboId !== undefined, id = combo ? value.comboId : value.serviceId;
    if (typeof id !== 'string' || !isUUID(id) || (combo && (value.serviceId !== undefined || value.variantId !== undefined)) || !Number.isInteger(value.quantity) || Number(value.quantity) < 1 || Number(value.quantity) > 100) throw new BadRequestException('Invalid service/combo or quantity');
    for (const key of ['variantId', 'staffId']) if (value[key] !== undefined && (typeof value[key] !== 'string' || !isUUID(value[key] as string))) throw new BadRequestException('Invalid selection resource');
    count += Number(value.quantity);
    return { ...(combo ? { comboId: id.toLowerCase() } : { serviceId: id.toLowerCase() }), quantity: Number(value.quantity), ...(value.variantId ? { variantId: (value.variantId as string).toLowerCase() } : {}), ...(value.staffId ? { staffId: (value.staffId as string).toLowerCase() } : {}) };
  });
  if (count > 100) throw new BadRequestException('At most 100 expanded service units');
  return selections;
}
// Snapshot metadata is loaded in the caller's transaction, never from FE prices.
// Each combo component is a group, preserving frozen recurrence identity.
export async function loadBookingSelection(tx: Prisma.TransactionClient, branchId: string, raw: unknown) {
  const selections = validateSelections(raw), ids = [...new Set(selections.flatMap(s => s.serviceId ? [s.serviceId] : []))];
  const services = await tx.service.findMany({ where: { AND: [{ id: { in: ids }, branchId }, PUBLIC_SERVICE] },
    select: { id: true, name: true, price: true, durationMinutes: true, categoryId: true, category: { select: { name: true } } }, take: 100 });
  if (services.length !== ids.length) throw new NotFoundException('Selected service is unavailable');
  const variantIds = [...new Set(selections.flatMap(s => s.variantId ? [s.variantId] : []))];
  const variants = variantIds.length ? await tx.serviceVariant.findMany({ where: { id: { in: variantIds }, active: true, deletedAt: null },
    select: { id: true, serviceId: true, name: true, price: true, durationMinutes: true }, take: 100 }) : [];
  const byService = new Map(services.map(s => [s.id, s])), byVariant = new Map(variants.map(v => [v.id, v])), units: BookingUnit[] = [];
  let selectionOrder = 0;
  for (const selection of selections) {
    if (selection.comboId) {
      const combo = await loadComboTimeline(tx, branchId, { comboId: selection.comboId, quantity: selection.quantity, staffId: selection.staffId }, selectionOrder);
      units.push(...combo.units); selectionOrder = combo.nextSelectionOrder;
      if (units.length > 100) throw new BadRequestException('At most 100 expanded service units');
      continue;
    }
    const service = byService.get(selection.serviceId!)!, variant = selection.variantId ? byVariant.get(selection.variantId) : null;
    if (selection.variantId && (!variant || variant.serviceId !== service.id)) throw new BadRequestException('Variant is unavailable for the selected service');
    const durationMinutes = variant?.durationMinutes ?? service.durationMinutes, basePrice = variant?.price ?? service.price;
    if (!Number.isSafeInteger(durationMinutes) || durationMinutes <= 0 || !basePrice.isFinite() || basePrice.isNegative()) throw new BadRequestException('Invalid catalog duration or price');
    for (let unitOrdinal = 0; unitOrdinal < selection.quantity; unitOrdinal++) units.push({ selectionOrder, unitOrdinal, serviceId: service.id,
      variantId: variant?.id ?? null, requestedStaffId: selection.staffId ?? null, serviceName: service.name, variantName: variant?.name ?? null,
      categoryId: service.categoryId, categoryName: service.category.name, durationMinutes, basePrice });
    selectionOrder++;
    if (units.length > 100) throw new BadRequestException('At most 100 expanded service units');
  }
  return { selections, units, durationMinutes: units.reduce((n, u) => n + u.durationMinutes, 0) };
}
