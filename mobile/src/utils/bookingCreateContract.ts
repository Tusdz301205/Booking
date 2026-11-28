import type { BookingCreateReceipt, CapturedBookingCreateInput } from '../types/bookingCreate';
import { catalogId, integer, invalidCatalog, record } from './catalogContract';
import { pricePreviewInput } from './pricePreviewContract';

const fields = (row: Record<string, unknown>, allowed: readonly string[]) => { if (Object.keys(row).some(key => !allowed.includes(key))) invalidCatalog(400); };
function text(value: unknown, max: number): string | null {
  if (value == null) return null;
  if (typeof value !== 'string') invalidCatalog(400);
  const result = value.normalize('NFC').trim();
  if (result.length > max) invalidCatalog(400);
  return result || null;
}
function instant(value: unknown): string {
  if (typeof value !== 'string') invalidCatalog(400);
  const parts = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!parts || +parts[2] > 23 || +parts[3] > 59 || +parts[4] > 59) invalidCatalog(400);
  const day = new Date(parts[1] + 'T00:00:00.000Z'), parsed = new Date(value);
  if (!Number.isFinite(+day) || day.toISOString().slice(0, 10) !== parts[1] || !Number.isFinite(+parsed)) invalidCatalog(400);
  const result = parsed.toISOString(); if (!/^\d{4}-/.test(result)) invalidCatalog(400);
  return result;
}
export function bookingCreateInput(value: unknown): CapturedBookingCreateInput {
  try {
    const row = record(value); fields(row, ['branchId', 'selections', 'startAt', 'contact', 'note', 'violationAcknowledged', 'promotionCode', 'depositQuote', 'bookingQuote']);
    if (row.depositQuote !== undefined && (typeof row.depositQuote !== 'string' || !/^[a-f0-9]{64}$/.test(row.depositQuote))) invalidCatalog(400);
    if (row.bookingQuote !== undefined && (typeof row.bookingQuote !== 'string' || !/^[a-f0-9]{64}$/.test(row.bookingQuote))) invalidCatalog(400);
    const recipe = pricePreviewInput({ branchId: row.branchId, selections: row.selections, ...(row.promotionCode === undefined ? {} : {promotionCode:row.promotionCode}) }), contact = record(row.contact);
    fields(contact, ['name', 'phone', 'email', 'address']);
    const name = text(contact.name, 120), email = text(contact.email, 254)?.toLowerCase() ?? null;
    if (!name || name.length < 2 || typeof contact.phone !== 'string' || contact.phone.length > 20) invalidCatalog(400);
    const phone = contact.phone.replace(/[ ()-]/g, '');
    if (!/^\+?[0-9]{8,15}$/.test(phone) || email !== null && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) invalidCatalog(400);
    if (row.violationAcknowledged !== undefined && typeof row.violationAcknowledged !== 'boolean') invalidCatalog(400);
    return Object.freeze({ ...recipe, ...(row.bookingQuote === undefined ? {} : {bookingQuote:row.bookingQuote as string}), ...(row.depositQuote === undefined ? {} : {depositQuote:row.depositQuote as string}), startAt: instant(row.startAt), contact: Object.freeze({ name, phone, email, address: text(contact.address, 500) }), note: text(row.note, 1000),
      ...(row.violationAcknowledged === undefined ? {} : { violationAcknowledged: row.violationAcknowledged }) });
  } catch { return invalidCatalog(400); }
}
export function bookingCreateReceipt(value: unknown): BookingCreateReceipt {
  const row = record(value);
  if (typeof row.bookingCode !== 'string' || !/^BB-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(row.bookingCode)) invalidCatalog();
  return Object.freeze({ id: catalogId(row.id), bookingCode: row.bookingCode, resultVersion: integer(row.resultVersion, 1, 2147483647) });
}
