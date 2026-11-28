import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { FcmFailure, FcmService } from './fcm.service.js';
import { pushEnabled, reminderKey } from './push-policy.js';

type Claim = { id: string; attempts: number; lockedUntil: Date };
@Injectable()
export class PushWorker implements OnModuleDestroy {
  private readonly logger = new Logger(PushWorker.name);
  private timer?: NodeJS.Timeout;
  private flight?: Promise<unknown>;
  private stopping = false;
  private lastReminderScan = 0;
  constructor(private readonly prisma: PrismaService, private readonly fcm: FcmService) { prisma.beforeDisconnect(() => this.onModuleDestroy()); }
  start() {
    if (!pushEnabled() || this.timer) return;
    if (!process.env.FCM_PROJECT_ID) throw new Error('FCM_PROJECT_ID is required when PUSH_ENABLED=true');
    const tick = () => { void this.runBatch().catch(() => this.logger.warn('Push batch failed; retrying later')); };
    this.stopping = false; this.timer = setInterval(tick, 5000); this.timer.unref(); tick();
  }
  async onModuleDestroy() { this.stopping = true; if (this.timer) clearInterval(this.timer); this.timer = undefined; await this.flight; }
  async runBatch() {
    if (!pushEnabled() || this.stopping || this.flight) return;
    const work = this.processBatch(); this.flight = work;
    try { await work; } finally { this.flight = undefined; }
  }
  private async enqueueReminders() {
    if (Date.now() - this.lastReminderScan < 30000) return;
    this.lastReminderScan = Date.now();
    const now = new Date(), soon = new Date(+now + 3600000);
    // NOT EXISTS is essential: a LIMIT must not let already-reminded bookings
    // starve later bookings on a busy day. Each new scheduled time has its key.
    await this.prisma.client.$executeRaw`
      INSERT INTO notification_outboxs (id,event_type,aggregate_id,dedupe_key,payload,user_id,booking_id,available_at,created_at,updated_at)
      SELECT gen_random_uuid(),'BOOKING_REMINDER',b.id::text,
        'BOOKING_REMINDER:' || b.id::text || ':' || to_char(b.start_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
        '{}'::jsonb,c.user_id,b.id,${now},${now},${now}
      FROM bookings b JOIN customer_profiles c ON c.id=b.customer_id JOIN users u ON u.id=c.user_id
      WHERE b.status='CONFIRMED' AND b.deleted_at IS NULL AND c.deleted_at IS NULL AND u.is_active=true AND u.deleted_at IS NULL
        AND b.start_at>${now} AND b.start_at<=${soon}
        AND NOT EXISTS (SELECT 1 FROM notification_outboxs o WHERE o.dedupe_key=
          'BOOKING_REMINDER:' || b.id::text || ':' || to_char(b.start_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
      ORDER BY b.start_at,b.id LIMIT 500 ON CONFLICT (dedupe_key) DO NOTHING`;
  }
  private async processBatch() {
    await this.enqueueReminders();
    const now = new Date(), until = new Date(+now + 300000);
    const claims = await this.prisma.client.$queryRaw<Claim[]>`
      WITH due AS (SELECT id FROM push_deliveries WHERE
        (status='PENDING' AND available_at<=${now}) OR (status='PROCESSING' AND locked_until<=${now})
        ORDER BY available_at,id FOR UPDATE SKIP LOCKED LIMIT 5)
      UPDATE push_deliveries p SET status='PROCESSING',attempts=p.attempts+1,locked_until=${until},updated_at=${now}
      FROM due WHERE p.id=due.id RETURNING p.id,p.attempts,p.locked_until AS "lockedUntil"`;
    for (const claim of claims) {
      if (this.stopping) break;
      try { await this.deliver(claim); }
      catch (error) {
        const failure = error instanceof FcmFailure ? error : new FcmFailure('PUSH_TRANSIENT', true);
        const retry = failure.retryable && claim.attempts < 8;
        await this.prisma.client.pushDelivery.updateMany({ where: this.owned(claim), data: {
          status: retry ? 'PENDING' : 'FAILED', lockedUntil: null, lastError: failure.code,
          availableAt: new Date(Date.now() + Math.max(failure.retryAfterMs, Math.min(3600000, 60000 * 2 ** Math.min(claim.attempts - 1, 6)))),
        } });
      }
    }
  }
  private owned(claim: Claim) { return { id: claim.id, status: 'PROCESSING' as const, attempts: claim.attempts, lockedUntil: claim.lockedUntil }; }
  private async deliver(claim: Claim) {
    const job = await this.prisma.client.pushDelivery.findFirst({ where: this.owned(claim), include: {
      device: { select: { id: true, token: true, tokenHash: true, active: true, userId: true, sessionId: true,
        session: { select: { userId: true, revokedAt: true, expiresAt: true, user: { select: { isActive: true, deletedAt: true } } } } } },
      notification: { select: { id: true, userId: true, type: true, title: true, body: true, dedupeKey: true,
        notification_outbox_notification: { select: { aggregateId: true, eventType: true } },
        booking: { select: { id: true, status: true, startAt: true, deletedAt: true, customer: { select: { userId: true, deletedAt: true } } } } } },
    } });
    if (!job || +claim.lockedUntil <= Date.now()) return;
    const device = job.device, notification = job.notification, session = device.session;
    const reminder = notification.type === 'BOOKING_REMINDER', booking = notification.booking;
    const customerAccess = await this.prisma.client.userRole.findFirst({ where: { userId: notification.userId, role: { code: 'CUSTOMER' }, businessId: null, branchId: null,
      OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] }, select: { id: true, expiresAt: true } });
    const event = notification.notification_outbox_notification;
    const waitlist = notification.type === 'WAITLIST_OFFERED' && event?.eventType === 'WAITLIST_OFFERED' ? await this.prisma.client.waitlistOffer.findFirst({ where: { id: event.aggregateId, status: 'PENDING', expiresAt: { gt: new Date() }, entry: { status: 'OFFERED', customer: { userId: notification.userId, deletedAt: null } } }, select: { expiresAt: true } }) : null;
    const targetValid = notification.type === 'WAITLIST_OFFERED' ? Boolean(waitlist) : booking && !booking.customer.deletedAt && booking.customer.userId === notification.userId;
    const valid = customerAccess && targetValid
      && job.expiresAt > new Date() && device.active && device.userId === notification.userId && job.sessionId === device.sessionId
      && session.userId === device.userId && !session.revokedAt && session.expiresAt > new Date() && session.user.isActive && !session.user.deletedAt
      && (!reminder || booking && !booking.deletedAt && booking.status === 'CONFIRMED' && booking.startAt > new Date() && notification.dedupeKey === reminderKey(booking.id, booking.startAt));
    if (!valid) {
      await this.prisma.client.pushDelivery.updateMany({ where: this.owned(claim), data: { status: 'DELIVERED', lockedUntil: null, lastError: 'SUPPRESSED' } });
      return;
    }
    try {
      await this.fcm.send({ token: device.token, notificationId: notification.id, userId: notification.userId, sessionId: device.sessionId,
        title: notification.title, body: notification.body, ttlSeconds: Math.floor((+job.expiresAt - Date.now()) / 1000),
        validUntil: new Date(Math.min(+job.expiresAt,+claim.lockedUntil,+session.expiresAt,customerAccess?.expiresAt?+customerAccess.expiresAt:Infinity,waitlist?+waitlist.expiresAt:Infinity)) });
    } catch (error) {
      if (error instanceof FcmFailure && error.invalidToken) await this.prisma.client.pushDevice.updateMany({ where: { id: device.id, tokenHash: device.tokenHash, sessionId: device.sessionId }, data: { active: false } });
      throw error;
    }
    await this.prisma.client.pushDelivery.updateMany({ where: this.owned(claim), data: { status: 'DELIVERED', lockedUntil: null, lastError: null, sentAt: new Date() } });
  }
}
