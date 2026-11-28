import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { Actor } from '../common/tenant-scope.js';
import { lockCustomer } from '../customers/customer-access.js';
import { requireMediaSession } from '../media/media-access.js';
import { BookingsService } from '../bookings/bookings.service.js';
import { BookingPricingService } from '../bookings/booking-pricing.js';
import { validateSelections, loadBookingSelection } from '../bookings/booking-selection.js';
import { localDayMinute, assertBranchWindow, assertBookingPolicy } from '../bookings/bookings.validation.js';
import { DEFAULT_POLICY } from '../branches/branch-policy.service.js';
import { readCustomerBookingPolicy } from '../bookings/customer-booking-policy.js';
import { classifyBookingDatabaseFailure } from '../bookings/booking-db-errors.js';
import { AcceptWaitlistBody, JoinWaitlistBody, WaitlistPageQuery } from './waitlist.dto.js';
import { bookingCommandIdentity, readBookingCommand } from '../bookings/booking-command.js';
import { closeBookingCommand } from '../bookings/booking-command-resolution.js';
import { checkWaitlistOffer } from './waitlist-core.js';

const hash = (value: string) => createHash('sha256').update(value).digest('hex');
export const waitlistSelect = { id: true, status: true, date: true, fromMinute: true, toMinute: true, label: true, branchId: true, version: true, createdAt: true,
  branch: { select: { id: true, businessId: true, name: true, address: true } },
  offers: { orderBy: [{ createdAt: 'desc' as const }, { id: 'desc' as const }], take: 10, select: { id: true, status: true, startAt: true, endAt: true, expiresAt: true, bookingId: true, createdAt: true } } } satisfies Prisma.WaitlistEntrySelect;
@Injectable()
export class WaitlistService {
  constructor(private readonly prisma: PrismaService, private readonly bookings: BookingsService, private readonly pricing: BookingPricingService) {}
  private async customer(tx: Prisma.TransactionClient, actor: Actor) {
    await requireMediaSession(tx, actor);
    if (!actor.customerId || !await tx.customerProfile.findFirst({ where: { id: actor.customerId, userId: actor.userId, deletedAt: null } }) || !await tx.userRole.findFirst({ where: { userId: actor.userId, role: { code: 'CUSTOMER' }, businessId: null, branchId: null, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] } })) throw new ForbiddenException('Customer account required');
    return actor.customerId;
  }
  private async write<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    for (let n = 0; ; n++) try { return await this.prisma.client.$transaction(work, { isolationLevel: 'Serializable', maxWait: 5000, timeout: 15000 }); }
    catch (e) { if (n >= 3 || classifyBookingDatabaseFailure(e) !== 'RETRY_TRANSACTION') { if ((e as { code?: string }).code === 'P2002') throw new ConflictException('You already joined this waitlist'); throw e; } }
  }
  join(actor: Actor, key: string | undefined, input: JoinWaitlistBody) {
    if (!key || !/^[A-Za-z0-9][A-Za-z0-9._:-]{15,127}$/.test(key) || input.fromMinute >= input.toMinute) throw new BadRequestException('Invalid waitlist request');
    localDayMinute(input.date, 0);
    const from = localDayMinute(input.date, input.fromMinute), to = localDayMinute(input.date, input.toMinute);
    const keyHash = hash('waitlist:' + key);
    return this.write(async tx => {
      const customerId = await lockCustomer(tx, actor);
      const selections = validateSelections(input.selections);
      const fingerprint = hash(JSON.stringify([input.branchId, input.date, input.fromMinute, input.toMinute, selections]));
      const replay = await tx.waitlistEntry.findUnique({ where: { customerId_keyHash: { customerId, keyHash } }, select: { ...waitlistSelect, fingerprint: true } });
      if (replay) { if (replay.fingerprint !== fingerprint) throw new ConflictException('Idempotency-Key payload differs'); const { fingerprint: _, ...safe } = replay; return safe; }
      const branch = await tx.branch.findFirst({ where: { id: input.branchId, status: 'APPROVED', deletedAt: null, business: { status: 'APPROVED', deletedAt: null }, OR: [{ district: { province: { code: 'HCM' } } }, { ward: { province: { code: 'HCM' } } }] } });
      if (!branch) throw new NotFoundException('Branch is unavailable');
      await tx.$executeRaw`UPDATE businesses SET updated_at=updated_at WHERE id=${branch.businessId}::uuid`;
      await tx.$queryRaw`SELECT id FROM branches WHERE id=${branch.id}::uuid FOR UPDATE`;
      const recipe = await loadBookingSelection(tx, branch.id, selections), policy = { ...DEFAULT_POLICY, ...await tx.branchBookingPolicy.findUnique({ where: { branchId: branch.id } }) };
      const day = new Date(input.date + 'T00:00:00Z'), weekly = await tx.branchWorkingHour.findUnique({ where: { branchId_dayOfWeek: { branchId: branch.id, dayOfWeek: day.getUTCDay() } } }), holiday = await tx.branchHoliday.findUnique({ where: { branchId_date: { branchId: branch.id, date: day } } });
      assertBranchWindow(from, to, weekly, holiday, branch.timezone);
      assertBookingPolicy(new Date(+to - recipe.durationMinutes * 60000), new Date(), policy);
      if (+to - +from < recipe.durationMinutes * 60000) throw new BadRequestException('Waitlist window is shorter than the service');
      const restriction = await readCustomerBookingPolicy(tx, customerId, branch.businessId, new Date());
      if (!restriction.selfBookingAllowed) throw new ForbiddenException('Booking is temporarily restricted for this salon');
      if (await tx.waitlistEntry.count({ where: { customerId, status: { in: ['WAITING', 'OFFERED'] } } }) >= 5) throw new ConflictException('At most five active waitlist requests');
      await lockCustomer(tx, actor);
      return tx.waitlistEntry.create({ data: { customerId, branchId: branch.id, date: new Date(input.date + 'T00:00:00Z'), fromMinute: input.fromMinute, toMinute: input.toMinute,
        selections: selections as unknown as Prisma.InputJsonValue, label: [...new Set(recipe.units.map(u => u.comboName || u.serviceName))].join(', ').slice(0, 500), keyHash, fingerprint }, select: waitlistSelect });
    });
  }
  mine(actor: Actor, query: WaitlistPageQuery) { return this.prisma.client.$transaction(async tx => {
    await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY'); const customerId = await this.customer(tx, actor), where = { customerId };
    const total = await tx.waitlistEntry.count({ where });
    return { items: await tx.waitlistEntry.findMany({ where, select: waitlistSelect, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (query.page - 1) * query.limit, take: query.limit }), total, page: query.page, limit: query.limit, serverNow: new Date() };
  }, { isolationLevel: 'RepeatableRead' }); }
  detail(actor: Actor, id: string) { return this.prisma.client.$transaction(async tx => {
    await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY'); const customerId = await this.customer(tx, actor), row = await tx.waitlistEntry.findFirst({ where: { id, customerId }, select: waitlistSelect });
    if (!row) throw new NotFoundException('Waitlist request not found'); return row;
  }, { isolationLevel: 'RepeatableRead' }); }
  close(actor: Actor, id: string, offerId?: string) { return this.write(async tx => {
    const customerId = await lockCustomer(tx, actor); await tx.$queryRaw`SELECT id FROM waitlist_entries WHERE id=${id}::uuid AND customer_id=${customerId}::uuid FOR UPDATE`;
    const entry = await tx.waitlistEntry.findFirst({ where: { id, customerId } }); if (!entry) throw new NotFoundException('Waitlist request not found');
    if (entry.status === 'BOOKED') throw new ConflictException('Cancel the booking through its normal cancellation flow');
    if (offerId && !await tx.waitlistOffer.findFirst({ where: { id: offerId, entryId: id, status: { in: ['PENDING', 'DECLINED'] } } })) throw new ConflictException('Offer is no longer active');
    await tx.waitlistOffer.updateMany({ where: { entryId: id, status: 'PENDING' }, data: { status: offerId ? 'DECLINED' : 'CANCELLED' } });
    await tx.waitlistEntry.updateMany({ where: { id, status: { in: ['WAITING', 'OFFERED'] } }, data: { status: 'CANCELLED', version: { increment: 1 } } });
    await lockCustomer(tx, actor); return tx.waitlistEntry.findUniqueOrThrow({ where: { id }, select: waitlistSelect });
  }); }
  private offer(actor: Actor, id: string) { return this.prisma.client.$transaction(async tx => {
    await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY'); const customerId = await this.customer(tx, actor), offer = await tx.waitlistOffer.findFirst({ where: { id, entry: { customerId } }, include: { entry: true } });
    if (!offer) throw new NotFoundException('Waitlist offer not found'); return offer;
  }, { isolationLevel: 'RepeatableRead' }); }
  async preview(actor: Actor, id: string) {
    const offer = await this.offer(actor, id);
    if (offer.status !== 'PENDING' || offer.expiresAt <= new Date()) throw new ConflictException('Offer is no longer active');
    return this.pricing.preview({ branchId: offer.entry.branchId, selections: offer.entry.selections as unknown[] });
  }
  async accept(actor: Actor, id: string, key: string | undefined, body: AcceptWaitlistBody) {
    const offer = await this.offer(actor, id);
    return this.bookings.create(actor, key, { ...body, branchId: offer.entry.branchId, selections: offer.entry.selections, startAt: offer.startAt.toISOString() }, { offerId: id });
  }
  async resolve(actor: Actor, id: string, key: string | undefined, body: AcceptWaitlistBody) {
    const offer = await this.offer(actor, id);
    const identity = bookingCommandIdentity(actor.userId, key, { ...body, branchId: offer.entry.branchId, selections: offer.entry.selections, startAt: offer.startAt.toISOString() });
    return this.write(async tx => {
      await lockCustomer(tx, actor);
      // Serialize with in-flight creates and invalidate snapshots begun before
      // closure. Locking without this write would leave a stale SSI read able
      // to miss the closure after waiting on the User lock.
      await tx.$executeRaw`UPDATE users SET updated_at=updated_at WHERE id=${actor.userId}::uuid`;
      const receipt = await readBookingCommand(tx, actor, identity);
      if (receipt) {
        await checkWaitlistOffer(tx, actor, identity.input, id, receipt.id);
        return { state: 'BOOKED' as const, receipt };
      }
      if (!await tx.waitlistOffer.findFirst({ where: { id, entry: { customerId: actor.customerId! } }, select: { id: true } })) throw new NotFoundException('Waitlist offer not found');
      await lockCustomer(tx, actor);
      await closeBookingCommand(tx, actor, identity, id);
      return { state: 'NOT_BOOKED' as const };
    });
  }
}
