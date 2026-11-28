import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { isEmail, isUUID } from 'class-validator';
import { Prisma } from '../generated/prisma/client.js';
import { Actor } from '../common/tenant-scope.js';
import { parseBookingInstant } from './bookings.validation.js';
import { normalizePromotionCode } from '../promotions/promotion-code.js';
import { BookingSelection, validateSelections } from './booking-selection.js';
export interface CanonicalBookingInput { branchId: string; startAt: string; selections: BookingSelection[]; contact: { name: string; phone: string; email: string | null; address: string | null }; note: string | null; violationAcknowledged?: boolean; promotionCode?: string; depositQuote?: string; bookingQuote?: string }
function record(value: unknown, fields: string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(k => !fields.includes(k))) throw new BadRequestException('Invalid booking fields');
  return value as Record<string, unknown>;
}
function text(value: unknown, max: number): string | null {
  if (value == null) return null;
  if (typeof value !== 'string') throw new BadRequestException('Invalid booking text');
  const result = value.normalize('NFC').trim();
  if (result.length > max) throw new BadRequestException('Booking text is too long');
  return result || null;
}
export function canonicalBookingInput(raw: unknown): CanonicalBookingInput {
  const value = record(raw, ['branchId', 'startAt', 'selections', 'contact', 'note', 'violationAcknowledged', 'promotionCode', 'depositQuote', 'bookingQuote']);
  if (value.violationAcknowledged !== undefined && typeof value.violationAcknowledged !== 'boolean') throw new BadRequestException('Warning acknowledgment must be boolean');
  if (typeof value.branchId !== 'string' || !isUUID(value.branchId) || typeof value.startAt !== 'string') throw new BadRequestException('Invalid booking identity/time');
  if (value.depositQuote !== undefined && (typeof value.depositQuote !== 'string' || !/^[a-f0-9]{64}$/.test(value.depositQuote))) throw new BadRequestException('Invalid deposit quote');
  if (value.bookingQuote !== undefined && (typeof value.bookingQuote !== 'string' || !/^[a-f0-9]{64}$/.test(value.bookingQuote))) throw new BadRequestException('Invalid booking quote');
  const contact = record(value.contact, ['name', 'phone', 'email', 'address']), name = text(contact.name, 120);
  if (!name || name.length < 2 || typeof contact.phone !== 'string' || contact.phone.length > 20) throw new BadRequestException('Booking contact is required');
  const phone = contact.phone.replace(/[ ()-]/g, '');
  if (!/^\+?[0-9]{8,15}$/.test(phone)) throw new BadRequestException('Invalid contact phone');
  const email = text(contact.email, 254)?.toLowerCase() ?? null;
  if (email && !isEmail(email)) throw new BadRequestException('Invalid contact email');
  return { ...(value.bookingQuote === undefined ? {} : { bookingQuote: value.bookingQuote as string }), ...(value.depositQuote === undefined ? {} : {depositQuote: value.depositQuote as string}), ...(value.promotionCode === undefined ? {} : { promotionCode: normalizePromotionCode(value.promotionCode) }), branchId: value.branchId.toLowerCase(), startAt: parseBookingInstant(value.startAt).toISOString(), selections: validateSelections(value.selections),
    contact: { name, phone, email, address: text(contact.address, 500) }, note: text(value.note, 1000), ...(value.violationAcknowledged === undefined ? {} : { violationAcknowledged: value.violationAcknowledged }) };
}
export function bookingCommandIdentity(actorId: string, key: unknown, raw: unknown) {
  if (!isUUID(actorId) || typeof key !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{15,127}$/.test(key)) throw new BadRequestException('A valid Idempotency-Key is required');
  const input = canonicalBookingInput(raw), hash = (value: string) => createHash('sha256').update(value).digest('hex');
  const canonical = { version: 1, operation: 'BOOKING_CREATE', branchId: input.branchId, startAt: input.startAt,
    selections: input.selections.map(s => s.comboId ? { comboId: s.comboId, quantity: s.quantity, staffId: s.staffId ?? null } : { serviceId: s.serviceId, variantId: s.variantId ?? null, quantity: s.quantity, staffId: s.staffId ?? null }), contact: input.contact, note: input.note,
    // Omission preserves every existing v1 fingerprint byte-for-byte.
    ...(input.bookingQuote === undefined ? {} : { bookingQuote: input.bookingQuote }),
    ...(input.violationAcknowledged === undefined ? {} : { violationAcknowledged: input.violationAcknowledged }),
    ...(input.promotionCode === undefined ? {} : { promotionCode: input.promotionCode }), ...(input.depositQuote === undefined ? {} : {depositQuote: input.depositQuote}) };
  return { input, keyHash: hash('beautybook:booking:create:v1\0' + actorId.toLowerCase() + '\0' + key), requestFingerprint: hash(JSON.stringify(canonical)) };
}
export const bookingReceipt = (booking: { id: string; bookingCode: string; resultVersion: number }) => ({ id: booking.id, bookingCode: booking.bookingCode, resultVersion: booking.resultVersion });
// Caller authenticates/locks live Customer first. Replay precedes current
// catalog/price/slot validation, so successful retries survive later changes.
export async function readBookingCommand(tx: Prisma.TransactionClient, actor: Actor, identity: { keyHash: string; requestFingerprint: string }) {
  if (!actor.customerId) throw new ForbiddenException('Customer profile required');
  const booking = await tx.booking.findUnique({ where: { commandActorId_keyHash: { commandActorId: actor.userId, keyHash: identity.keyHash } },
    select: { id: true, bookingCode: true, resultVersion: true, customerId: true, requestFingerprint: true } });
  if (!booking) return null;
  if (booking.customerId !== actor.customerId) throw new ForbiddenException('Booking command access denied');
  if (booking.requestFingerprint !== identity.requestFingerprint) throw new ConflictException('Idempotency-Key payload differs');
  return bookingReceipt(booking);
}
