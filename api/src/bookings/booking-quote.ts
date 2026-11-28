import { ConflictException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { walletMode, walletTerms } from '../payments/wallet-core.js';

type Prices = { items: unknown[]; totalOriginalAmount: string; totalDiscountAmount: string; totalEstimatedAmount: string };
type Terms = { cancellationHours: number; rescheduleHours: number };
/** Customer acceptance binds all purchased units, duration and financial terms.
 * This is an equality proof, never authority to charge a client-supplied amount.
 * Deliberately excludes availability/clock: those are rechecked inside create.
 */
export function bookingQuote(branchId: string, prices: Prices, durationMinutes: number, policy: Terms) {
  return createHash('sha256').update(JSON.stringify({ version: 1, branchId, ...prices, durationMinutes,
    cancellationHours: policy.cancellationHours, rescheduleHours: policy.rescheduleHours,
    walletDeposit: walletMode() ? walletTerms(branchId, prices.totalEstimatedAmount, policy.cancellationHours) : null,
  })).digest('hex');
}
export function requireBookingQuote(accepted: string | undefined, branchId: string, prices: Prices, durationMinutes: number, policy: Terms) {
  if (!accepted || accepted !== bookingQuote(branchId, prices, durationMinutes, policy)) throw new ConflictException({
    code: 'BOOKING_QUOTE_CHANGED', message: 'Review the current price, duration and booking terms before confirming',
  });
}
