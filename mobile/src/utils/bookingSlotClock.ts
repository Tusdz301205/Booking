import type { PublicBookingAvailability, PublicBookingSlot } from '../types/bookingAvailability';

export const MAX_SLOT_TIMER = 2147483647;
export type BookingSlotTimeSnapshot = Readonly<{
  slotTime: 'KNOWN' | 'UNKNOWN'; slots: readonly PublicBookingSlot[] | undefined;
  expiredSlotCount: number | null; estimatedServerTime: number | null; nextDelayMs: number | null;
}>;
const validClock = (value: number | null): value is number => value !== null && Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER;
export function readBookingMonotonic(): number | null {
  try { const value = performance.now(); return validClock(value) ? value : null; } catch { return null; }
}
const unknown: BookingSlotTimeSnapshot = Object.freeze({ slotTime: 'UNKNOWN', slots: undefined, expiredSlotCount: null, estimatedServerTime: null, nextDelayMs: null });

// For a validated074 receipt. Whole request elapsed time is conservative: it may
// hide a slot early. Future/membership checks do not prove policy or reservation.
export function createBookingSlotClock(receipt: PublicBookingAvailability, requestedAt: number | null, read = readBookingMonotonic) {
  const serverNow = Date.parse(receipt.serverNow);
  let last = requestedAt, valid = validClock(requestedAt) && Number.isFinite(serverNow);
  const estimate = () => {
    let now: number | null;
    try { now = read(); } catch { now = null; }
    if (!valid || !validClock(now) || last === null || now < last || requestedAt === null) { valid = false; return null; }
    last = now;
    const value = serverNow + (now - requestedAt);
    if (!Number.isFinite(value) || Math.abs(value) > 8640000000000000) { valid = false; return null; }
    return value;
  };
  return Object.freeze({
    snapshot: (): BookingSlotTimeSnapshot => {
      const now = estimate(); if (now === null) return unknown;
      const slots = Object.freeze(receipt.slots.filter(slot => Date.parse(slot.start) > now));
      return Object.freeze({ slotTime: 'KNOWN', slots, expiredSlotCount: receipt.slots.length - slots.length, estimatedServerTime: now,
        nextDelayMs: slots.length ? Math.max(1, Math.ceil(Date.parse(slots[0].start) - now)) : null });
    },
    canSelect: (slot: PublicBookingSlot | undefined): boolean => {
      const now = estimate();
      return now !== null && slot !== undefined && receipt.slots.includes(slot) && Date.parse(slot.start) > now;
    },
  });
}
