import type { NextBookingDetail, NextBookingSummary, PurchasedBookingName } from '../types/bookings';
import { bookingStatus } from '../data/appointments';
import { catalogId, integer, invalidCatalog, record, requiredText } from './catalogContract';

function instant(value: unknown): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)
    || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString() !== value) invalidCatalog();
  return value;
}
export function nextBookingSummary(value: unknown): NextBookingSummary {
  const row = record(value), branch = record(row.branch), business = record(branch.business), startAt = instant(row.startAt), endAt = instant(row.endAt);
  if (Date.parse(endAt) <= Date.parse(startAt) || branch.timezone !== 'Asia/Ho_Chi_Minh' || typeof branch.available !== 'boolean') invalidCatalog();
  return Object.freeze({ id: catalogId(row.id), status: bookingStatus(row.status), version: integer(row.version, 0, 2147483647), startAt, endAt,
    serviceUnitCount: integer(row.serviceUnitCount, 1, 100), branch: Object.freeze({ id: catalogId(branch.id), name: requiredText(branch.name), address: requiredText(branch.address),
      timezone: 'Asia/Ho_Chi_Minh', available: branch.available, business: Object.freeze({ id: catalogId(business.id), name: requiredText(business.name) }) }) });
}
export function nextBookingDetail(value: unknown): NextBookingDetail {
  const row = record(value), summary = nextBookingSummary(row);
  if (!Array.isArray(row.items) || row.items.length !== summary.serviceUnitCount) invalidCatalog();
  const seen = new Set<string>(); let previousOrder = -1, previousUnit = -1;
  const items: PurchasedBookingName[] = row.items.map((value: unknown) => {
    const item = record(value), id = catalogId(item.id), serviceId = catalogId(item.serviceId), variantId = item.variantId === null ? null : catalogId(item.variantId), comboId = item.comboId === null ? null : catalogId(item.comboId);
    const selectionOrder = integer(item.selectionOrder, 0, 99), unitOrdinal = integer(item.unitOrdinal, 0, 99);
    if (seen.has(id) || selectionOrder < previousOrder || (selectionOrder === previousOrder && unitOrdinal <= previousUnit)) invalidCatalog();
    seen.add(id); previousOrder = selectionOrder; previousUnit = unitOrdinal;
    const variantNameSnapshot = item.variantNameSnapshot === null ? null : requiredText(item.variantNameSnapshot, 160);
    const comboNameSnapshot = item.comboNameSnapshot === null ? null : requiredText(item.comboNameSnapshot, 160);
    if ((variantId === null) !== (variantNameSnapshot === null) || (comboId === null) !== (comboNameSnapshot === null)) invalidCatalog();
    return Object.freeze({ id, serviceId, variantId, comboId, selectionOrder, unitOrdinal, serviceNameSnapshot: requiredText(item.serviceNameSnapshot, 160), variantNameSnapshot, comboNameSnapshot });
  });
  return Object.freeze({ ...summary, items: Object.freeze(items) });
}
