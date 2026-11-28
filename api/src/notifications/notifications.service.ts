import { waitlistNotificationTargets } from '../waitlist/waitlist-notification.js';
import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { PrismaService } from '../prisma/prisma.service.js';
import { Actor } from '../common/tenant-scope.js';
import { lockSelf } from '../customers/customer-access.js';
import { requireMediaSession } from '../media/media-access.js';
import { classifyBookingDatabaseFailure } from '../bookings/booking-db-errors.js';
import { NotificationsQuery } from './dto/notifications.dto.js';
import { branchChangeNotificationTargets, type BranchChangeTarget } from './branch-change-notification.js';
const select = { id: true, type: true, title: true, body: true, readAt: true, createdAt: true, bookingId: true, changeRequestId: true,
  notification_outbox_notification: { select: { eventType: true, aggregateId: true } } } as const;
type Selected = { notification_outbox_notification: { eventType: string; aggregateId: string } | null; bookingId: string | null; changeRequestId: string | null };
function project<T extends Selected>(notification: T, branchChangeTarget?: BranchChangeTarget | { kind: 'WAITLIST'; id: string }) {
  const { notification_outbox_notification: event, ...safe } = notification;
  const target = notification.changeRequestId ? { kind: 'CHANGE_REQUEST', id: notification.changeRequestId, bookingId: notification.bookingId }
    : notification.bookingId ? { kind: 'BOOKING', id: notification.bookingId }
    : event && isUUID(event.aggregateId) && ['BUSINESS_REVIEWED', 'BRANCH_REVIEWED'].includes(event.eventType) ? { kind: event.eventType === 'BUSINESS_REVIEWED' ? 'BUSINESS' : 'BRANCH', id: event.aggregateId }
    : event?.eventType === 'CHAT_MESSAGE' && isUUID(event.aggregateId) ? { kind: 'CHAT', id: event.aggregateId }
    : branchChangeTarget ?? null;
  return { ...safe, target };
}
@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService) {}
  list(actor: Actor, query: NotificationsQuery) {
    if (query.unreadOnly === 'true' && query.state === 'read') throw new BadRequestException('Conflicting notification filters');
    const state = query.unreadOnly === 'true' ? 'unread' : query.state;
    return this.prisma.client.$transaction(async tx => {
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY'); await requireMediaSession(tx, actor);
      const where = { userId: actor.userId, ...(state === 'unread' ? { readAt: null } : state === 'read' ? { readAt: { not: null } } : {}) };
      const total = await tx.notification.count({ where }), unreadCount = await tx.notification.count({ where: { userId: actor.userId, readAt: null } });
      const items = await tx.notification.findMany({ where, select, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (query.page - 1) * query.limit, take: query.limit });
      const targets = await branchChangeNotificationTargets(tx, items.flatMap(item => item.notification_outbox_notification ? [item.notification_outbox_notification] : []), actor.userId);
      const waiting = await waitlistNotificationTargets(tx, items.flatMap(item => item.notification_outbox_notification ? [item.notification_outbox_notification] : []), actor.userId);
      return { items: items.map(item => project(item, targets.get(item.notification_outbox_notification?.aggregateId ?? '') ?? waiting.get(item.notification_outbox_notification?.aggregateId ?? ''))), total, unreadCount, page: query.page, limit: query.limit };
    }, { isolationLevel: 'RepeatableRead', timeout: 15000 });
  }
  count(actor: Actor) {
    return this.prisma.client.$transaction(async tx => { await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY'); await requireMediaSession(tx, actor); return { unreadCount: await tx.notification.count({ where: { userId: actor.userId, readAt: null } }) }; }, { isolationLevel: 'RepeatableRead', timeout: 15000 });
  }
  async read(actor: Actor, id?: string) {
    if (id !== undefined && !isUUID(id)) throw new BadRequestException('Invalid notification');
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        return await this.prisma.client.$transaction(async tx => {
          await lockSelf(tx, actor);
          if (id) {
            await tx.$queryRaw`SELECT id FROM notifications WHERE id=${id}::uuid AND user_id=${actor.userId}::uuid FOR UPDATE`;
            const notification = await tx.notification.findFirst({ where: { id, userId: actor.userId }, select });
            if (!notification) throw new NotFoundException('Notification not found');
            const item = notification.readAt ? notification : await tx.notification.update({ where: { id }, data: { readAt: new Date() }, select });
            await requireMediaSession(tx, actor);
            const targets = await branchChangeNotificationTargets(tx, item.notification_outbox_notification ? [item.notification_outbox_notification] : [], actor.userId);
            const waiting = await waitlistNotificationTargets(tx, item.notification_outbox_notification ? [item.notification_outbox_notification] : [], actor.userId);
            return project(item, targets.get(item.notification_outbox_notification?.aggregateId ?? '') ?? waiting.get(item.notification_outbox_notification?.aggregateId ?? ''));
          }
          const updated = await tx.notification.updateMany({ where: { userId: actor.userId, readAt: null }, data: { readAt: new Date() } });
          await requireMediaSession(tx, actor); return { updated: updated.count };
        }, { isolationLevel: 'Serializable', maxWait: 5000, timeout: 15000 });
      } catch (error) { if (classifyBookingDatabaseFailure(error) !== 'RETRY_TRANSACTION') throw error; if (attempt === 3) throw new ConflictException('Inbox changed concurrently; retry'); }
    }
    throw new ConflictException('Inbox changed concurrently; retry');
  }
}
