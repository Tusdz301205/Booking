import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { isISO8601, length, isUUID } from 'class-validator';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { Actor } from '../common/tenant-scope.js';
import { classifyBookingDatabaseFailure } from '../bookings/booking-db-errors.js';
import { notificationTemplate, InvalidNotificationEvent } from './notification-template.js';

const select = { id: true, eventType: true, aggregateId: true, userId: true, dedupeKey: true, status: true, attempts: true, lockedUntil: true,
  notificationId: true, bookingId: true, changeRequestId: true, createdAt: true, updatedAt: true } as const;
type Event = Prisma.NotificationOutboxGetPayload<{ select: typeof select }>;
type Target = { kind: string; id: string; name: string; bookingId?: string; status: string };
export interface RecoveryInput { expectedAttempts: number; expectedUpdatedAt: string; reason: string }

@Injectable()
export class OutboxRecoveryService {
  constructor(private readonly prisma: PrismaService) {}

  private async admin(tx: Prisma.TransactionClient, actor: Actor) {
    const now = new Date();
    if (!await tx.userSession.findFirst({ where: { id: actor.sessionId, userId: actor.userId, revokedAt: null, expiresAt: { gt: now }, user: { isActive: true, deletedAt: null } }, select: { id: true } })) throw new UnauthorizedException('Invalid session');
    if (!await tx.userRole.findFirst({ where: { userId: actor.userId, businessId: null, branchId: null, role: { code: 'PLATFORM_ADMIN' }, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }, select: { id: true } })) throw new ForbiddenException('Administrator access required');
  }
  private async grant(tx: Prisma.TransactionClient, userId: string, role: 'CUSTOMER' | 'BUSINESS_OWNER' | 'RECEPTIONIST', businessId: string | null, branchId: string | null, now: Date) {
    return Boolean(await tx.userRole.findFirst({ where: { userId, businessId, branchId, role: { code: role }, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] }, select: { id: true } }));
  }
  private async source(tx: Prisma.TransactionClient, event: Event, now: Date): Promise<Target | null> {
    const { userId, aggregateId } = event;
    if (event.eventType.startsWith('BRANCH_CHANGE_')) {
      const request = await tx.branchChangeRequest.findFirst({ where: { id: aggregateId, branch: { deletedAt: null, business: { deletedAt: null, owner: { userId, deletedAt: null } } } }, select: { branchId: true, status: true, branch: { select: { businessId: true, name: true } } } });
      return request && await this.grant(tx, userId, 'BUSINESS_OWNER', request.branch.businessId, null, now) ? { kind: 'BRANCH', id: request.branchId, name: request.branch.name, status: request.status } : null;
    }
    if (event.eventType === 'BUSINESS_REVIEWED') {
      const business = await tx.business.findFirst({ where: { id: aggregateId, deletedAt: null, owner: { userId, deletedAt: null } }, select: { id: true, name: true, status: true } });
      return business && await this.grant(tx, userId, 'BUSINESS_OWNER', business.id, null, now) ? { kind: 'BUSINESS', id: business.id, name: business.name, status: business.status } : null;
    }
    if (event.eventType === 'BRANCH_REVIEWED') {
      const branch = await tx.branch.findFirst({ where: { id: aggregateId, deletedAt: null, business: { deletedAt: null, owner: { userId, deletedAt: null } } }, select: { id: true, name: true, businessId: true, status: true } });
      return branch && await this.grant(tx, userId, 'BUSINESS_OWNER', branch.businessId, null, now) ? { kind: 'BRANCH', id: branch.id, name: branch.name, status: branch.status } : null;
    }
    const booking = await tx.booking.findFirst({ where: { id: event.bookingId!, deletedAt: null, branch: { deletedAt: null, business: { deletedAt: null } } },
      select: { id: true, bookingCode: true, status: true, customer: { select: { userId: true, deletedAt: true } }, branch: { select: { id: true, businessId: true, business: { select: { owner: { select: { userId: true, deletedAt: true } } } } } } } });
    if (!booking) return null;
    let status: string = booking.status;
    if (event.changeRequestId) {
      const request = await tx.appointmentChangeRequest.findFirst({ where: { id: event.changeRequestId, bookingId: booking.id }, select: { status: true } });
      if (!request) return null; status = request.status;
    }
    const staffEvent = ['BOOKING_CREATED', 'BOOKING_CHANGE_REQUESTED', 'BOOKING_CANCELLED'].includes(event.eventType);
    const customerEvent = !['BOOKING_CREATED', 'BOOKING_CHANGE_REQUESTED'].includes(event.eventType);
    const customer = customerEvent && booking.customer.userId === userId && !booking.customer.deletedAt && await this.grant(tx, userId, 'CUSTOMER', null, null, now);
    const owner = booking.branch.business.owner;
    const operator = staffEvent && (owner.userId === userId && !owner.deletedAt && await this.grant(tx, userId, 'BUSINESS_OWNER', booking.branch.businessId, null, now)
      || await this.grant(tx, userId, 'RECEPTIONIST', booking.branch.businessId, booking.branch.id, now));
    return customer || operator ? { kind: event.changeRequestId ? 'CHANGE_REQUEST' : 'BOOKING', id: event.changeRequestId ?? booking.id, name: booking.bookingCode, ...(event.changeRequestId ? { bookingId: booking.id } : {}), status } : null;
  }
  private async inspect(tx: Prisma.TransactionClient, event: Event) {
    let blockedReason: string | null = event.status !== 'FAILED' ? 'NOT_FAILED' : event.attempts < 8 ? 'NOT_EXHAUSTED' : event.attempts >= 2147483647 ? 'COUNTER_LIMIT'
      : event.lockedUntil ? 'LEASE_PRESENT' : event.notificationId ? 'DELIVERY_LINK_PRESENT' : null;
    let text: ReturnType<typeof notificationTemplate> | null = null, target: Target | null = null;
    const recipient = await tx.user.findFirst({ where: { id: event.userId, deletedAt: null }, select: { fullName: true, email: true, isActive: true } });
    try { text = notificationTemplate({ ...event, payload: null }); }
    catch (error) { if (!(error instanceof InvalidNotificationEvent)) throw error; blockedReason ??= 'INVALID_EVENT'; }
    if (text && !blockedReason) {
      if (!recipient?.isActive) blockedReason = 'INVALID_RECIPIENT';
      else { target = await this.source(tx, event, new Date()); if (!target) blockedReason = 'SOURCE_OR_ACCESS_CHANGED'; }
      const inbox = await tx.notification.findUnique({ where: { dedupeKey: event.dedupeKey }, select: { id: true, userId: true, bookingId: true, changeRequestId: true, type: true, title: true, body: true } });
      if (inbox && (inbox.userId !== event.userId || inbox.bookingId !== event.bookingId || inbox.changeRequestId !== event.changeRequestId || inbox.type !== text.type || inbox.title !== text.title || inbox.body !== text.body)) blockedReason = 'INBOX_CONFLICT';
    }
    // Admin needs a recognizable recipient/source to review a recovery. Only
    // account name/email are exposed; never payload, dedupe, credentials or notes.
    return { id: event.id, eventType: event.eventType, status: event.status, attempts: event.attempts, createdAt: event.createdAt, updatedAt: event.updatedAt,
      title: text?.title ?? null, body: text?.body ?? null, recipient: recipient ? { fullName: recipient.fullName, email: recipient.email } : null, target, eligible: blockedReason === null, blockedReason };
  }
  list(actor: Actor, page: number, limit: number) {
    return this.prisma.client.$transaction(async tx => {
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY'); await this.admin(tx, actor);
      const where = { status: 'FAILED' as const }, total = await tx.notificationOutbox.count({ where });
      const rows = await tx.notificationOutbox.findMany({ where, select, take: limit, skip: (page - 1) * limit, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
      const items = []; for (const row of rows) items.push(await this.inspect(tx, row));
      await this.admin(tx, actor); return { items, total, page, limit };
    }, { isolationLevel: 'RepeatableRead', timeout: 15000 });
  }
  get(actor: Actor, id: string) {
    return this.prisma.client.$transaction(async tx => {
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY'); await this.admin(tx, actor);
      const row = await tx.notificationOutbox.findUnique({ where: { id }, select });
      if (!row) throw new NotFoundException('Outbox event not found');
      const result = await this.inspect(tx, row); await this.admin(tx, actor); return result;
    }, { isolationLevel: 'RepeatableRead', timeout: 15000 });
  }
  async requeue(actor: Actor, id: string, input: RecoveryInput) {
    const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
    if (!isUUID(id) || !Number.isInteger(input.expectedAttempts) || input.expectedAttempts < 8 || input.expectedAttempts > 2147483646 || !isISO8601(input.expectedUpdatedAt, { strict: true }) || !input.expectedUpdatedAt.includes('T') || !length(reason, 3, 500)) throw new BadRequestException('Invalid recovery command');
    for (let attempt = 0; attempt < 4; attempt++) {
      try { return await this.prisma.client.$transaction(async tx => {
        // NO KEY UPDATE keeps account/session writers serialized while remaining
        // compatible with inbox FK KEY SHARE, avoiding actor→outbox lock inversion.
        await tx.$queryRaw`SELECT id FROM users WHERE id=${actor.userId}::uuid FOR NO KEY UPDATE`;
        await tx.$queryRaw`SELECT id FROM user_sessions WHERE id=${actor.sessionId}::uuid FOR SHARE`;
        await tx.$queryRaw`SELECT g.id FROM user_roles g JOIN roles r ON r.id=g.role_id WHERE g.user_id=${actor.userId}::uuid AND r.code='PLATFORM_ADMIN' ORDER BY g.id FOR SHARE OF g`;
        await this.admin(tx, actor);
        await tx.$queryRaw`SELECT id FROM notification_outboxs WHERE id=${id}::uuid FOR UPDATE`;
        const row = await tx.notificationOutbox.findUnique({ where: { id }, select });
        if (!row) throw new NotFoundException('Outbox event not found');
        if (row.attempts !== input.expectedAttempts || +row.updatedAt !== Date.parse(input.expectedUpdatedAt)) throw new ConflictException('Outbox event changed; reload before recovering');
        const inspection = await this.inspect(tx, row);
        if (!inspection.eligible) throw new ConflictException('Outbox event is not eligible for recovery');
        const now = new Date(), updatedAt = new Date(Math.max(+now, +row.updatedAt + 1));
        await tx.notificationOutbox.update({ where: { id }, data: { status: 'PENDING', availableAt: now, updatedAt } });
        await tx.auditLog.create({ data: { actorId: actor.userId, action: 'OUTBOX_RECOVERY_REQUESTED', entityType: 'NotificationOutbox', entityId: id,
          metadata: { reason, fromStatus: 'FAILED', toStatus: 'PENDING', attempts: row.attempts, expectedUpdatedAt: row.updatedAt.toISOString(), recoveryUpdatedAt: updatedAt.toISOString() } } });
        await this.admin(tx, actor);
        return { id, status: 'PENDING' as const, attempts: row.attempts, updatedAt, additionalAttempts: 1 };
      }, { isolationLevel: 'Serializable', maxWait: 5000, timeout: 15000 }); }
      catch (error) { if (classifyBookingDatabaseFailure(error) !== 'RETRY_TRANSACTION') throw error; if (attempt === 3) throw new ConflictException('Outbox changed concurrently; reload before recovering'); }
    }
    throw new ConflictException('Outbox changed concurrently');
  }
}
