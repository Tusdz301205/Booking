import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { Actor } from '../common/tenant-scope.js';
import { clock, minute } from '../branches/branch-hours.service.js';
import { lockStaff, PUBLIC_STAFF } from './staff.service.js';
import { StaffWeek } from './dto/staff-hours.dto.js';
import { mutationTransaction, requireMutationAuthority } from '../common/mutation-authority.js';
interface Window { dayOfWeek: number; isOff: boolean; startMinute: number | null; endMinute: number | null }
async function schedule(tx: Prisma.TransactionClient, staffId: string) {
  const rows = await tx.staffWorkingHour.findMany({ where: { staffId }, orderBy: [{ dayOfWeek: 'asc' }, { startMinute: 'asc' }] });
  const days = [...new Set(rows.map(r => r.dayOfWeek))].map(dayOfWeek => ({ dayOfWeek, isOff: rows.some(r => r.dayOfWeek === dayOfWeek && r.isOff),
    intervals: rows.filter(r => r.dayOfWeek === dayOfWeek && !r.isOff).map(r => ({ startTime: clock(r.startMinute), endTime: clock(r.endMinute) })) }));
  return { configured: days.length === 7, days };
}
@Injectable()
export class StaffHoursService {
  constructor(private readonly prisma: PrismaService) {}
  async get(staffId: string, privateRead = false) {
    return this.prisma.client.$transaction(async tx => {
      if (!await tx.staffProfile.findFirst({ where: { AND: [{ id: staffId }, privateRead ? { deletedAt: null } : PUBLIC_STAFF] }, select: { id: true } })) throw new NotFoundException('Staff resource not found');
      return schedule(tx, staffId);
    }, { isolationLevel: 'RepeatableRead' });
  }
  async replace(actor: Actor, staffId: string, input: StaffWeek) {
    if (input.days.length !== 7 || new Set(input.days.map(d => d.dayOfWeek)).size !== 7) throw new BadRequestException('Provide each weekday exactly once');
    const windows: Window[] = [];
    for (const day of input.days) {
      if (day.isOff ? day.intervals.length !== 0 : day.intervals.length === 0) throw new BadRequestException('Off days need no intervals; working days need at least one');
      if (day.isOff) { windows.push({ dayOfWeek: day.dayOfWeek, isOff: true, startMinute: null, endMinute: null }); continue; }
      const sorted = day.intervals.map(i => ({ dayOfWeek: day.dayOfWeek, isOff: false, startMinute: minute(i.startTime)!, endMinute: minute(i.endTime)! })).sort((a, b) => a.startMinute - b.startMinute);
      const merged: typeof sorted = [];
      for (const interval of sorted) {
        if (interval.startMinute == null || interval.endMinute == null || interval.startMinute >= 1440 || interval.endMinute <= interval.startMinute) throw new BadRequestException('Invalid staff working interval');
        const previous = merged.at(-1);
        if (previous && interval.startMinute < previous.endMinute) throw new BadRequestException('Staff working intervals overlap');
        if (previous && interval.startMinute === previous.endMinute) previous.endMinute = interval.endMinute;
        else merged.push(interval);
      }
      windows.push(...merged);
    }
    return mutationTransaction(this.prisma.client, async tx => {
      const { branch } = await lockStaff(tx, actor, staffId);
      const warnings = await tx.$queryRawUnsafe<{ id: string; bookingId: string; startAt: Date; endAt: Date; total: bigint }[]>(`
        WITH proposed AS (SELECT * FROM jsonb_to_recordset($1::jsonb) AS h(day integer,is_off boolean,start_minute integer,end_minute integer)),
        affected AS (SELECT i.id,i.booking_id,i.start_at,i.end_at,
          i.start_at AT TIME ZONE 'Asia/Ho_Chi_Minh' local_start,i.end_at AT TIME ZONE 'Asia/Ho_Chi_Minh' local_end
          FROM booking_services i JOIN bookings b ON b.id=i.booking_id WHERE i.staff_id=$2::uuid
          AND b.status IN ('PENDING','CONFIRMED','CHECKED_IN') AND (i.end_at>now() OR b.status='CHECKED_IN')),
        conflicts AS (SELECT * FROM affected a WHERE NOT EXISTS(SELECT 1 FROM proposed h
          WHERE NOT h.is_off AND h.day=EXTRACT(DOW FROM a.local_start)::integer
          AND a.local_start>=date_trunc('day',a.local_start)+make_interval(mins=>h.start_minute)
          AND a.local_end<=date_trunc('day',a.local_start)+make_interval(mins=>h.end_minute)))
        SELECT id,booking_id AS "bookingId",start_at AS "startAt",end_at AS "endAt",count(*) OVER() total
        FROM conflicts ORDER BY start_at,id LIMIT 100`,
        JSON.stringify(windows.map(w => ({ day: w.dayOfWeek, is_off: w.isOff, start_minute: w.startMinute, end_minute: w.endMinute }))), staffId);
      const total = Number(warnings[0]?.total ?? 0);
      await tx.staffWorkingHour.deleteMany({ where: { staffId } });
      await tx.staffWorkingHour.createMany({ data: windows.map(w => ({ ...w, staffId })) });
      await tx.auditLog.create({ data: { actorId: actor.userId, businessId: branch.businessId, branchId: branch.id,
        action: 'STAFF_HOURS_UPDATE', entityType: 'StaffProfile', entityId: staffId, metadata: { conflictingAssignments: total } } });
      const result = { ...await schedule(tx, staffId), conflicts: warnings.map(({ total: _total, ...row }) => row), conflictCount: total,
        conflictsTruncated: total > warnings.length, existingBookingsPreserved: true };
      await requireMutationAuthority(tx, actor, 'BUSINESS_OWNER', branch.businessId);
      return result;
    });
  }
}
