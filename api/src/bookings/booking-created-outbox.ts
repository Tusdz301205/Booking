import { Prisma } from '../generated/prisma/client.js';
export async function enqueueBookingCreated(tx: Prisma.TransactionClient, input: { id: string; businessId: string; branchId: string; ownerUserId: string; customerUserId: string; confirmed: boolean; now: Date }) {
  const recipients = await tx.userRole.findMany({ where: { businessId: input.businessId,
    user: { isActive: true, deletedAt: null }, AND: [ { OR: [{ expiresAt: null }, { expiresAt: { gt: input.now } }] },
      { OR: [{ role: { code: 'BUSINESS_OWNER' }, userId: input.ownerUserId, branchId: null }, { role: { code: 'RECEPTIONIST' }, branchId: input.branchId }] } ] }, select: { userId: true }, distinct: ['userId'] });
  const events = recipients.map(({ userId }) => ({ userId, eventType: 'BOOKING_CREATED' }));
  if (input.confirmed) events.push({ userId: input.customerUserId, eventType: 'BOOKING_CONFIRMED' });
  for (const { userId, eventType } of events) await tx.notificationOutbox.create({ data: {
    eventType, aggregateId: input.id, bookingId: input.id, userId,
    dedupeKey: `${eventType}:${input.id}:${userId}`, payload: { bookingId: input.id, branchId: input.branchId },
  } });
}
