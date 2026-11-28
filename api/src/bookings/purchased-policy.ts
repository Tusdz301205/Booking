import type { Prisma } from '../generated/prisma/client.js';
/** A policy edit must not change the cancellation contract of an existing
 * deposit. Historical bookings without a deposit retain the current policy.
 */
export async function purchasedCancellationHours(tx: Prisma.TransactionClient, bookingId: string, currentHours: number) {
  const deposit = await tx.bookingDeposit.findUnique({ where: { bookingId }, select: { cancellationHours: true } });
  return deposit?.cancellationHours ?? currentHours;
}
