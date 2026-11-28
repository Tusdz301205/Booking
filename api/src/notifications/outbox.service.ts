import { Injectable } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { classifyBookingDatabaseFailure } from '../bookings/booking-db-errors.js';
import { InvalidNotificationEvent, notificationTemplate } from './notification-template.js';
import { branchChangeNotificationTargets, isBranchChangeNotification } from './branch-change-notification.js';
import { queueNotificationPush } from './push-queue.js';
import { reminderKey } from './push-policy.js';
export interface OutboxClaim { id: string; attempts: number; lockedUntil: Date }
class LeaseExpired extends Error {}
@Injectable()
export class OutboxService {
  constructor(private readonly prisma: PrismaService) {}
  async claim(limit = 50, leaseMs = 60000): Promise<OutboxClaim[]> {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100 || !Number.isInteger(leaseMs) || leaseMs < 1000 || leaseMs > 300000) throw new Error('Invalid outbox claim bounds');
    const now = new Date(), until = new Date(+now + leaseMs);
    return this.prisma.client.$transaction(tx => tx.$queryRaw<OutboxClaim[]>`
      WITH due AS (SELECT id FROM notification_outboxs WHERE (status='PENDING' AND available_at<=${now}) OR (status='PROCESSING' AND locked_until<=${now})
        ORDER BY available_at,id FOR UPDATE SKIP LOCKED LIMIT ${limit})
      UPDATE notification_outboxs o SET status='PROCESSING',attempts=o.attempts+1,locked_until=${until},updated_at=${now}
      FROM due WHERE o.id=due.id RETURNING o.id,o.attempts,o.locked_until AS "lockedUntil"`, { isolationLevel: 'ReadCommitted', maxWait: 5000, timeout: 15000 });
  }
  private async transaction<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    for (let attempt = 0; attempt < 4; attempt++) {
      try { return await this.prisma.client.$transaction(work, { isolationLevel: 'ReadCommitted', maxWait: 5000, timeout: 15000 }); }
      catch (error) { if (classifyBookingDatabaseFailure(error) !== 'RETRY_TRANSACTION' || attempt === 3) throw error; }
    }
    throw new Error('Outbox transaction retry exhausted');
  }
  async deliver(claim: OutboxClaim): Promise<boolean> {
    if (!isUUID(claim.id) || !Number.isInteger(claim.attempts) || claim.attempts < 1 || !Number.isFinite(+claim.lockedUntil)) throw new Error('Invalid outbox claim');
    return this.transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM notification_outboxs WHERE id=${claim.id}::uuid FOR UPDATE`;
      // Do not load arbitrary private payload into the notification pipeline.
      const event = await tx.notificationOutbox.findUnique({ where: { id: claim.id }, select: { id: true, status: true, attempts: true, lockedUntil: true, eventType: true, aggregateId: true, userId: true, dedupeKey: true, bookingId: true, changeRequestId: true } });
      if (!event || event.status !== 'PROCESSING' || event.attempts !== claim.attempts || +event.lockedUntil! !== +claim.lockedUntil || !event.lockedUntil || event.lockedUntil <= new Date()) return false;
      if (event.eventType === 'BOOKING_REMINDER') {
        const booking = event.bookingId ? await tx.booking.findUnique({ where: { id: event.bookingId }, select: { id: true, status: true, startAt: true, deletedAt: true } }) : null;
        if (!booking || booking.deletedAt || booking.status !== 'CONFIRMED' || booking.startAt <= new Date() || event.dedupeKey !== reminderKey(booking.id, booking.startAt)) {
          await tx.notificationOutbox.update({ where: { id: event.id }, data: { status: 'DELIVERED', lockedUntil: null } });
          return true;
        }
      }
      if (event.eventType === 'WAITLIST_OFFERED') {
        const offer = await tx.waitlistOffer.findFirst({ where: { id: event.aggregateId, status: 'PENDING', expiresAt: { gt: new Date() }, entry: { status: 'OFFERED', customer: { userId: event.userId, deletedAt: null } } } });
        if (!offer) {
          await tx.notificationOutbox.update({ where: { id: event.id }, data: { status: 'DELIVERED', lockedUntil: null } });
          return true;
        }
      }
      if (isBranchChangeNotification(event.eventType) && !(await branchChangeNotificationTargets(tx, [event], event.userId)).has(event.aggregateId)) throw new InvalidNotificationEvent();
      const text = notificationTemplate({ ...event, payload: null });
      let notification = await tx.notification.findUnique({ where: { dedupeKey: event.dedupeKey }, select: { id: true, userId: true, bookingId: true, changeRequestId: true, type: true, title: true, body: true } });
      if (notification && (notification.userId !== event.userId || notification.bookingId !== event.bookingId || notification.changeRequestId !== event.changeRequestId || notification.type !== text.type || notification.title !== text.title || notification.body !== text.body)) throw new InvalidNotificationEvent();
      if (!notification) notification = await tx.notification.create({ data: { ...text, userId: event.userId, dedupeKey: event.dedupeKey, bookingId: event.bookingId, changeRequestId: event.changeRequestId }, select: { id: true, userId: true, bookingId: true, changeRequestId: true, type: true, title: true, body: true } });
      await queueNotificationPush(tx, notification, event.eventType === 'WAITLIST_OFFERED' ? event.aggregateId : undefined);
      if (event.lockedUntil <= new Date()) throw new LeaseExpired('Outbox lease expired');
      await tx.notificationOutbox.update({ where: { id: event.id }, data: { status: 'DELIVERED', lockedUntil: null, notificationId: notification.id } });
      if (event.lockedUntil <= new Date()) throw new LeaseExpired('Outbox lease expired');
      return true;
    });
  }
  async fail(claim: OutboxClaim, error: unknown): Promise<boolean> {
    const terminal = error instanceof InvalidNotificationEvent || claim.attempts >= 8;
    const availableAt = new Date(Date.now() + Math.min(60000, 1000 * 2 ** Math.min(claim.attempts - 1, 6)));
    const result = await this.prisma.client.notificationOutbox.updateMany({ where: { id: claim.id, status: 'PROCESSING', attempts: claim.attempts, lockedUntil: claim.lockedUntil }, data: { status: terminal ? 'FAILED' : 'PENDING', lockedUntil: null, availableAt } });
    return result.count === 1;
  }
}
