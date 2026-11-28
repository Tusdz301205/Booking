import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { AvailableSlotsService } from '../bookings/available-slots.service.js';
import { localDayMinute } from '../bookings/bookings.validation.js';
import { DEFAULT_POLICY } from '../branches/branch-policy.service.js';
import { readCustomerBookingPolicy } from '../bookings/customer-booking-policy.js';
import { Prisma } from '../generated/prisma/client.js';
type Assignment = { staffId: string; start: string; end: string };
export const assignmentsOverlap = (left: Assignment[], right: Assignment[], buffer = 0) => left.some(a => right.some(b => a.staffId === b.staffId && Date.parse(a.start) < Date.parse(b.end) + buffer * 60000 && Date.parse(b.start) < Date.parse(a.end) + buffer * 60000));
@Injectable()
export class WaitlistWorker implements OnModuleDestroy {
  private readonly logger = new Logger('WaitlistWorker');
  private timer?: NodeJS.Timeout;
  private flight?: Promise<unknown>;
  private stopping = false;
  constructor(private readonly prisma: PrismaService, private readonly slots: AvailableSlotsService) { prisma.beforeDisconnect(() => this.onModuleDestroy()); }
  start() {
    if (this.timer || process.env.WAITLIST_WORKER_ENABLED === 'false') return;
    this.stopping = false;
    const tick = () => { void this.runBatch().then(result => { if (result.failed) this.logger.warn('Some waitlist entries will be retried'); }).catch(() => this.logger.warn('Waitlist scan failed; will retry')); };
    this.timer = setInterval(tick, 15000); this.timer.unref(); tick();
  }
  async onModuleDestroy() { this.stopping = true; if (this.timer) clearInterval(this.timer); this.timer = undefined; await this.flight; }
  async runBatch(limit = 50) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error('Invalid waitlist batch');
    if (this.flight || this.stopping) return { offered: 0, processed: 0, failed: 0, busy: true };
    const work = this.scan(limit); this.flight = work;
    try { return await work; } finally { this.flight = undefined; }
  }
  private async scan(limit: number) {
    const rows = await this.prisma.client.waitlistEntry.findMany({ where: { status: { in: ['WAITING', 'OFFERED'] }, nextScanAt: { lte: new Date() } }, orderBy: [{ nextScanAt: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }], take: limit, select: { id: true, branchId: true, customer: { select: { userId: true } }, branch: { select: { businessId: true } } } });
    let offered = 0, failed = 0, processed = 0;
    // Every scan defers work for less than one polling interval. FIFO within a
    // due cohort; branch locks also serialize several worker processes.
    
    for (const row of rows) {
      if (this.stopping) break;
      try { offered += await this.prisma.client.$transaction(async tx => {
        // Identity before business/branch/entry matches customer booking locks.
        // Never wait on a user lock while holding a resource lock.
        await tx.$queryRaw`SELECT id FROM users WHERE id=${row.customer.userId}::uuid FOR NO KEY UPDATE NOWAIT`;
        await tx.$executeRaw`UPDATE businesses SET updated_at=updated_at WHERE id=${row.branch.businessId}::uuid`;
        await tx.$queryRaw`SELECT id FROM branches WHERE id=${row.branchId}::uuid FOR UPDATE`;
        await tx.$queryRaw`SELECT id FROM waitlist_entries WHERE id=${row.id}::uuid FOR UPDATE`;
        const entry = await tx.waitlistEntry.findUniqueOrThrow({ where: { id: row.id }, include: { customer: { include: { user: true } }, branch: { include: { business: true } }, offers: { where: { status: 'PENDING' }, take: 1 } } });
        if (!['WAITING', 'OFFERED'].includes(entry.status)) return 0;
        const now = new Date(), nextScanAt = new Date(+now + 10000), day = entry.date.toISOString().slice(0, 10), current = entry.offers[0];
        const close = async (status: 'EXPIRED' | 'UNAVAILABLE') => {
          await tx.waitlistOffer.updateMany({ where: { entryId: entry.id, status: 'PENDING' }, data: { status } });
          await tx.waitlistEntry.update({ where: { id: entry.id }, data: { status, nextScanAt, version: { increment: 1 } } }); return 0;
        };
        if (current && current.expiresAt <= now || localDayMinute(day, entry.toMinute) <= now) return close('EXPIRED');
        const user = entry.customer.user, branch = entry.branch;
        if (!user.isActive || user.deletedAt || entry.customer.deletedAt || branch.deletedAt || branch.status !== 'APPROVED' || branch.business.deletedAt || branch.business.status !== 'APPROVED' || !await tx.userRole.findFirst({ where: { userId: user.id, role: { code: 'CUSTOMER' }, businessId: null, branchId: null, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] } })) return close('UNAVAILABLE');
        if (!(await readCustomerBookingPolicy(tx, entry.customerId, branch.businessId, now)).selfBookingAllowed) return close('UNAVAILABLE');
        const from = localDayMinute(day, entry.fromMinute), to = localDayMinute(day, entry.toMinute);
        const policy = { ...DEFAULT_POLICY, ...await tx.branchBookingPolicy.findUnique({ where: { branchId: branch.id } }) };
        // Exclude proposals while allocating, so ANY staff can fall through to
        // the next qualified free staff instead of dropping the entire start.
        // This internal argument never changes ordinary booking capacity.
        const pending = await tx.waitlistOffer.findMany({ where: { status: 'PENDING', expiresAt: { gt: now }, entry: { id: { not: entry.id }, branchId: entry.branchId, status: 'OFFERED' },
          startAt: { lt: new Date(+to + policy.defaultBufferMinutes * 60000) }, endAt: { gt: new Date(+from - policy.defaultBufferMinutes * 60000) } }, select: { assignments: true } });
        const proposals = pending.flatMap(p => p.assignments as unknown as Assignment[]);
        let available;
        try { available = await this.slots.list({ branchId: entry.branchId, date: day, selections: entry.selections as unknown[] }, proposals); }
        catch (e) { if ([400, 404].includes((e as { getStatus?: () => number }).getStatus?.() ?? 0)) return close('UNAVAILABLE'); throw e; }
        const occupied = await tx.booking.findMany({ where: { customerId: entry.customerId, status: { in: ['PENDING', 'CONFIRMED', 'CHECKED_IN'] }, startAt: { lt: to }, endAt: { gt: from } }, select: { startAt: true, endAt: true } });
        const options = available.slots.filter(slot => Date.parse(slot.start) >= +from && Date.parse(slot.end) <= +to && !occupied.some(b => +b.startAt < Date.parse(slot.end) && +b.endAt > Date.parse(slot.start)));
        if (current) {
          if (!options.some(s => Date.parse(s.start) === +current.startAt && Date.parse(s.end) === +current.endAt)) {
            await tx.waitlistOffer.update({ where: { id: current.id }, data: { status: 'UNAVAILABLE' } });
            await tx.waitlistEntry.update({ where: { id: entry.id }, data: { status: 'WAITING', nextScanAt, version: { increment: 1 } } });
          } else await tx.waitlistEntry.update({ where: { id: entry.id }, data: { nextScanAt } });
          return 0;
        }
        const chosen = options.find(slot => Date.parse(slot.start) - policy.leadTimeMinutes * 60000 > Date.now() + 30000 && !pending.some(p => assignmentsOverlap(slot.assignments, p.assignments as unknown as Assignment[], policy.defaultBufferMinutes)));
        if (!chosen) { await tx.waitlistEntry.update({ where: { id: entry.id }, data: { nextScanAt } }); return 0; }
        const expiresAt = new Date(Math.min(Date.now() + 600000, Date.parse(chosen.start) - policy.leadTimeMinutes * 60000));
        const offer = await tx.waitlistOffer.create({ data: { entryId: entry.id, startAt: chosen.start, endAt: chosen.end, expiresAt, assignments: chosen.assignments as unknown as Prisma.InputJsonValue } });
        await tx.waitlistEntry.update({ where: { id: entry.id }, data: { status: 'OFFERED', nextScanAt, version: { increment: 1 } } });
        await tx.notificationOutbox.create({ data: { eventType: 'WAITLIST_OFFERED', aggregateId: offer.id, userId: user.id, dedupeKey: 'WAITLIST_OFFERED:' + offer.id + ':' + user.id, payload: {} } });
        return 1;
      }, { isolationLevel: 'Serializable', maxWait: 5000, timeout: 15000 }); processed++; }
      catch { failed++; }
    }
    return { offered, processed, failed, busy: false };
  }
}
