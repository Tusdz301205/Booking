import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { setTimeout } from 'node:timers/promises';
import { PrismaService } from '../prisma/prisma.service.js';
import { classifyBookingDatabaseFailure } from './booking-db-errors.js';
import { expireChangeRequests } from './change-request-expiry.js';
@Injectable()
export class ChangeRequestExpiryWorker implements OnModuleDestroy {
  private readonly logger = new Logger(ChangeRequestExpiryWorker.name);
  private timer?: ReturnType<typeof setInterval>;
  private stopping = false;
  private running = false;
  private completion?: Promise<void>;
  private finish?: () => void;
  constructor(private readonly prisma: PrismaService) { prisma.beforeDisconnect(() => this.onModuleDestroy()); }
  start() {
    if (this.timer) return;
    const interval = Number(process.env.CHANGE_REQUEST_EXPIRY_INTERVAL_MS ?? 60000);
    if (!Number.isInteger(interval) || interval < 1000 || interval > 3600000) throw new Error('Invalid change request expiry interval');
    this.stopping = false;
    const tick = () => { void this.runBatch().then(r => { if (r.failed) this.logger.warn('Change expiry batch contains failed transactions'); }).catch(() => this.logger.warn('Change expiry batch failed')); };
    this.timer = setInterval(tick, interval); this.timer.unref(); tick();
  }
  async onModuleDestroy() { this.stopping = true; if (this.timer) clearInterval(this.timer); this.timer = undefined; await this.completion; }
  async runBatch(limit = 50) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error('Invalid change expiry batch size');
    if (this.running || this.stopping) return { scanned: 0, expired: 0, failed: 0, busy: true };
    this.running = true; this.completion = new Promise(resolve => { this.finish = resolve; });
    try {
      const candidates = await this.prisma.client.appointmentChangeRequest.findMany({ where: { status: 'PENDING', expiresAt: { lte: new Date() } }, orderBy: [{ expiresAt: 'asc' }, { id: 'asc' }], take: limit,
        select: { id: true, bookingId: true, booking: { select: { customerId: true, branchId: true, customer: { select: { userId: true } }, branch: { select: { businessId: true } } } } } });
      let expired = 0, failed = 0;
      for (const candidate of candidates) {
        if (this.stopping) break;
        for (let attempt = 0; attempt < 4; attempt++) {
          try {
            const changed = await this.prisma.client.$transaction(async tx => {
              await tx.$queryRaw`SELECT id FROM users WHERE id=${candidate.booking.customer.userId}::uuid FOR NO KEY UPDATE`;
              await tx.$queryRaw`SELECT id FROM customer_profiles WHERE id=${candidate.booking.customerId}::uuid FOR UPDATE`;
              await tx.$executeRaw`UPDATE businesses SET updated_at=updated_at WHERE id=${candidate.booking.branch.businessId}::uuid`;
              await tx.$queryRaw`SELECT id FROM branches WHERE id=${candidate.booking.branchId}::uuid FOR UPDATE`;
              await tx.$executeRaw`UPDATE branches SET updated_at=updated_at WHERE id=${candidate.booking.branchId}::uuid`;
              await tx.$queryRaw`SELECT id FROM bookings WHERE id=${candidate.bookingId}::uuid FOR UPDATE`;
              await tx.$queryRaw`SELECT id FROM appointment_change_requests WHERE id=${candidate.id}::uuid FOR UPDATE`;
              const now = new Date(), request = await tx.appointmentChangeRequest.findUnique({ where: { id: candidate.id }, select: { status: true, expiresAt: true } });
              if (!request || request.status !== 'PENDING' || +request.expiresAt > +now) return false;
              const expired = await expireChangeRequests(tx, { bookingId: candidate.bookingId, requestId: candidate.id, dueOnly: true, now });
              return expired.count === 1;
            }, { isolationLevel: 'Serializable', maxWait: 5000, timeout: 15000 });
            if (changed) expired++; break;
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
