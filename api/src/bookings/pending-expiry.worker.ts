import { depositTransition } from '../payments/deposit-core.js';
import {recoverTestWalletInbox} from '../payments/test-wallet-inbox.js';
import { walletMode } from '../payments/wallet-core.js';
import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { setTimeout } from 'node:timers/promises';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { classifyBookingDatabaseFailure } from './booking-db-errors.js';
import { expireChangeRequests } from './change-request-expiry.js';
@Injectable()
export class PendingExpiryWorker implements OnModuleDestroy {
  private readonly logger = new Logger(PendingExpiryWorker.name);
  private timer?: ReturnType<typeof setInterval>;
  private running = false;
  private stopping = false;
  private completion?: Promise<void>;
  private finish?: () => void;
  constructor(private readonly prisma: PrismaService) { prisma.beforeDisconnect(() => this.onModuleDestroy()); }
  start() {
    if (this.timer) return;
    const interval = Number(process.env.BOOKING_EXPIRY_INTERVAL_MS ?? 60000);
    if (!Number.isInteger(interval) || interval < 1000 || interval > 3600000) throw new Error('Invalid booking expiry interval');
    this.stopping = false;
    const tick = () => { void this.runBatch().then(result => { if (result.failed) this.logger.warn('Booking expiry batch contains failed transactions'); }).catch(() => this.logger.warn('Booking expiry batch failed')); };
    this.timer = setInterval(tick, interval); this.timer.unref(); tick();
  }
  async onModuleDestroy() {
    this.stopping = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    await this.completion;
  }
  async runBatch(limit = 50) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error('Invalid expiry batch size');
    if (this.running || this.stopping) return { scanned: 0, expired: 0, failed: 0, busy: true };
    this.running = true;
    this.completion = new Promise(resolve => { this.finish = resolve; });
    try {
      await recoverTestWalletInbox(this.prisma.client,limit);
      if (walletMode()) {
        // Bounded batch; racing callbacks recheck PENDING and expiry under row lock.
        const due = await this.prisma.client.walletTopUp.findMany({where:{status:'PENDING',expiresAt:{lte:new Date()}},orderBy:[{expiresAt:'asc'},{id:'asc'}],take:limit,select:{id:true}});
        if(due.length) await this.prisma.client.walletTopUp.updateMany({where:{id:{in:due.map(row=>row.id)},status:'PENDING',expiresAt:{lte:new Date()}},data:{status:'EXPIRED'}});
      }
      const candidates = await this.prisma.client.booking.findMany({ where: { status: 'PENDING', pendingExpiresAt: { lte: new Date() } },
        orderBy: [{ pendingExpiresAt: 'asc' }, { id: 'asc' }], take: limit,
        select: { id: true, customerId: true, branchId: true, customer: { select: { userId: true } }, branch: { select: { businessId: true } } } });
      let expired = 0, failed = 0;
      for (const candidate of candidates) {
        if (this.stopping) break;
        for (let attempt = 0; attempt < 4; attempt++) {
          try {
            const changed = await this.prisma.client.$transaction(async tx => {
              // Same acquisition order as Customer create; no live login needed
              // for server expiry, including inactive/deleted tenants/accounts.
              await tx.$queryRaw`SELECT id FROM users WHERE id=${candidate.customer.userId}::uuid FOR NO KEY UPDATE`;
              await tx.$queryRaw`SELECT id FROM customer_profiles WHERE id=${candidate.customerId}::uuid FOR UPDATE`;
              await tx.$executeRaw`UPDATE businesses SET updated_at=updated_at WHERE id=${candidate.branch.businessId}::uuid`;
              await tx.$queryRaw`SELECT id FROM branches WHERE id=${candidate.branchId}::uuid FOR UPDATE`;
              await tx.$executeRaw`UPDATE branches SET updated_at=updated_at WHERE id=${candidate.branchId}::uuid`;
              const items = await tx.bookingService.findMany({ where: { bookingId: candidate.id }, select: { staffId: true }, distinct: ['staffId'], orderBy: { staffId: 'asc' } });
              if (items.length) await tx.$queryRaw(Prisma.sql`SELECT id FROM staff_profiles WHERE id IN (${Prisma.join(items.map(i => Prisma.sql`${i.staffId}::uuid`))}) ORDER BY id FOR UPDATE`);
              await tx.$queryRaw`SELECT id FROM bookings WHERE id=${candidate.id}::uuid FOR UPDATE`;
              const now = new Date(), booking = await tx.booking.findUnique({ where: { id: candidate.id }, select: { status: true, pendingExpiresAt: true } });
              if (!booking || booking.status !== 'PENDING' || !booking.pendingExpiresAt || +booking.pendingExpiresAt > +now) return false;
              await depositTransition(tx, candidate.id, 'EXPIRED', {now});
              await tx.booking.update({ where: { id: candidate.id }, data: { status: 'EXPIRED', pendingExpiresAt: null, version: { increment: 1 } } });
              await expireChangeRequests(tx, { bookingId: candidate.id, dueOnly: false, now });
              await tx.bookingStatusHistory.create({ data: { bookingId: candidate.id, fromStatus: 'PENDING', toStatus: 'EXPIRED', reason: 'PENDING_HOLD_EXPIRED', occurredAt: now } });
              await tx.auditLog.create({ data: { businessId: candidate.branch.businessId, branchId: candidate.branchId, action: 'BOOKING_EXPIRE', entityType: 'Booking', entityId: candidate.id } });
              await tx.notificationOutbox.create({ data: { eventType: 'BOOKING_EXPIRED', aggregateId: candidate.id, bookingId: candidate.id, userId: candidate.customer.userId,
                dedupeKey: `BOOKING_EXPIRED:${candidate.id}:${candidate.customer.userId}`, payload: { bookingId: candidate.id, branchId: candidate.branchId } } });
              return true;
            }, { isolationLevel: 'Serializable', maxWait: 5000, timeout: 15000 });
            if (changed) expired++;
            break;
          } catch (error) {
            if (classifyBookingDatabaseFailure(error) === 'RETRY_TRANSACTION' && attempt < 3) { await setTimeout(10 * (attempt + 1)); continue; }
            failed++; break;
          }
        }
      }
      return { scanned: candidates.length, expired, failed, busy: false };
    } finally { this.running = false; this.finish?.(); this.finish = undefined; this.completion = undefined; }
  }
}
