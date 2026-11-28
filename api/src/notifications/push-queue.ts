import { Prisma } from '../generated/prisma/client.js';
import { PUSH_EVENTS, pushEnabled } from './push-policy.js';

export async function queueNotificationPush(tx: Prisma.TransactionClient, notification: { id: string; type: string; userId: string; bookingId: string | null }, waitlistOfferId?: string) {
  if (!pushEnabled() || !PUSH_EVENTS.has(notification.type)) return;
  const offer = notification.type === 'WAITLIST_OFFERED' && waitlistOfferId ? await tx.waitlistOffer.findFirst({ where: { id: waitlistOfferId, status: 'PENDING', expiresAt: { gt: new Date() }, entry: { status: 'OFFERED', customer: { userId: notification.userId, deletedAt: null } } } }) : null;
  const booking = notification.bookingId ? await tx.booking.findUnique({ where: { id: notification.bookingId }, select: { customer: { select: { userId: true, deletedAt: true } }, startAt: true } }) : null;
  if (notification.type === 'WAITLIST_OFFERED' ? !offer : !booking || booking.customer.deletedAt || booking.customer.userId !== notification.userId) return;
  const now = new Date();
  const expiresAt = offer ? offer.expiresAt : notification.type === 'BOOKING_REMINDER' ? booking!.startAt : new Date(+now + 86400000);
  if (expiresAt <= now) return;
  const devices = await tx.pushDevice.findMany({ where: { userId: notification.userId, active: true,
    session: { revokedAt: null, expiresAt: { gt: now }, user: { isActive: true, deletedAt: null } } }, select: { id: true, sessionId: true } });
  if (devices.length) await tx.pushDelivery.createMany({ data: devices.map(device => ({ notificationId: notification.id, deviceId: device.id, sessionId: device.sessionId, expiresAt })), skipDuplicates: true });
}
