import { ConflictException, NotFoundException } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import type { Actor } from '../common/tenant-scope.js';
import type { CanonicalBookingInput } from '../bookings/booking-command.js';
import { validateSelections } from '../bookings/booking-selection.js';

export async function checkWaitlistOffer(tx: Prisma.TransactionClient, actor: Actor, input: CanonicalBookingInput, offerId: string, replayId?: string, expectedEndAt?: Date) {
  const ref = await tx.waitlistOffer.findFirst({ where: { id: offerId, entry: { customerId: actor.customerId! } }, include: { entry: true } });
  if (!ref) throw new NotFoundException('Waitlist offer not found');
  if (replayId) {
    if (ref.bookingId !== replayId || ref.status !== 'ACCEPTED') throw new ConflictException('Booking command belongs to another request');
    return ref;
  }
  await tx.$queryRaw`SELECT id FROM waitlist_entries WHERE id=${ref.entryId}::uuid FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM waitlist_offers WHERE id=${offerId}::uuid FOR UPDATE`;
  const offer = await tx.waitlistOffer.findUniqueOrThrow({ where: { id: offerId }, include: { entry: true } });
  if (offer.status !== 'PENDING' || offer.entry.status !== 'OFFERED' || offer.expiresAt <= new Date()) throw new ConflictException('Waitlist offer has expired or is no longer available');
  if (expectedEndAt && +offer.endAt !== +expectedEndAt) throw new ConflictException({ code: 'WAITLIST_OFFER_CHANGED', message: 'The offered duration changed; refresh your waitlist' });
  if (offer.entry.branchId !== input.branchId || offer.startAt.toISOString() !== input.startAt || JSON.stringify(validateSelections(offer.entry.selections)) !== JSON.stringify(input.selections)) throw new ConflictException('Waitlist selection changed');
  return offer;
}

export async function finishWaitlistOffer(tx: Prisma.TransactionClient, offerId: string, bookingId: string) {
  const now = new Date(), offer = await tx.waitlistOffer.findUniqueOrThrow({ where: { id: offerId } });
  const result = await tx.waitlistOffer.updateMany({ where: { id: offerId, status: 'PENDING', expiresAt: { gt: now } }, data: { status: 'ACCEPTED', bookingId } });
  if (result.count !== 1) throw new ConflictException('Waitlist offer expired; no booking or deposit was created');
  await tx.waitlistEntry.update({ where: { id: offer.entryId }, data: { status: 'BOOKED', version: { increment: 1 } } });
}
