import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { PrismaService } from '../prisma/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { DEFAULT_POLICY, PolicyValues } from '../branches/branch-policy.service.js';
import { addBookingMinutes, branchOpeningWindow, BOOKING_TIMEZONE, localDayMinute } from './bookings.validation.js';
import { BookingUnit, loadBookingSelection } from './booking-selection.js';
import { LegacySlotsQuery, SlotsBody } from './dto/available-slots.dto.js';
interface Assignment { selectionOrder: number; unitOrdinal: number; staffId: string; staffName: string; start: string; end: string }
interface SlotRow { start: Date; assignments: Assignment[] }
export type ProposedOccupancy = { staffId: string; start: string; end: string };
export async function allocateSlotStaff(tx: Prisma.TransactionClient, branchId: string, day: string, starts: Date[], units: BookingUnit[], buffer: number, now: Date, ignoreBookingId: string | null = null, proposals: ProposedOccupancy[] = []) {
  if (!starts.length) return [];
  if (starts.length > 48 || units.length > 100 || !units.length || !Number.isInteger(buffer) || buffer < 0 || buffer > 2147483647) throw new BadRequestException('Invalid bounded slot input');
  let offset = 0;
  const recipe = units.map(u => { const row = { selection_order: u.selectionOrder, unit_ordinal: u.unitOrdinal, service_id: u.serviceId, requested_staff: u.requestedStaffId, duration: u.durationMinutes, offset_minutes: offset }; offset += u.durationMinutes; return row; });
  if (offset > 1440) return [];
  const dayStart = localDayMinute(day, 0), weekday = new Date(day + 'T00:00:00Z').getUTCDay();
  // All recipe identities/durations come from the server-normalized catalog.
  // One bounded grid query avoids loading every staff/calendar/reservation row.
  return tx.$queryRawUnsafe<SlotRow[]>(`
    WITH recipe AS (SELECT * FROM jsonb_to_recordset($1::jsonb) AS u(selection_order integer,unit_ordinal integer,service_id uuid,requested_staff uuid,duration integer,offset_minutes integer)),
    timeline AS (SELECT g.start_at booking_start,r.*,g.start_at+make_interval(mins=>r.offset_minutes) item_start,
      g.start_at+make_interval(mins=>r.offset_minutes+r.duration) item_end
      FROM unnest($2::timestamptz[]) AS g(start_at) CROSS JOIN recipe r WHERE g.start_at>$6::timestamptz),
    matched AS (SELECT t.*,s.id staff_id,s.name staff_name FROM timeline t JOIN LATERAL (
      SELECT p.id,p.name FROM staff_profiles p WHERE p.branch_id=$3::uuid AND p.status='ACTIVE' AND p.is_bookable AND p.public_visible AND p.deleted_at IS NULL
      AND (t.requested_staff IS NULL OR p.id=t.requested_staff)
      AND EXISTS(SELECT 1 FROM staff_services q WHERE q.staff_id=p.id AND q.service_id=t.service_id AND q.active)
      AND COALESCE((SELECT range_agg(tstzrange($5::timestamptz+make_interval(mins=>h.start_minute),$5::timestamptz+make_interval(mins=>h.end_minute),'[)')) FROM staff_working_hours h
        WHERE h.staff_id=p.id AND h.day_of_week=$4::integer AND NOT h.is_off)
        @> tstzrange(t.item_start,t.item_end,'[)'),false)
      AND NOT EXISTS(SELECT 1 FROM staff_time_offs o WHERE o.staff_id=p.id AND o.starts_at<t.item_end AND o.ends_at>t.item_start)
      AND NOT EXISTS(SELECT 1 FROM jsonb_to_recordset($10::jsonb) AS o(staff_id uuid,starts_at timestamptz,ends_at timestamptz)
        WHERE o.staff_id=p.id AND o.starts_at<t.item_end+make_interval(mins=>$7::integer) AND o.ends_at+make_interval(mins=>$7::integer)>t.item_start)
      AND NOT EXISTS(SELECT 1 FROM booking_services i JOIN bookings b ON b.id=i.booking_id WHERE i.staff_id=p.id
        AND b.status IN ('PENDING','CONFIRMED','CHECKED_IN') AND ($8::uuid IS NULL OR b.id<>$8::uuid)
        AND i.start_at<t.item_end+make_interval(mins=>$7::integer)
        AND i.end_at+make_interval(mins=>$7::integer)>t.item_start)
      ORDER BY p.id LIMIT 1) s ON true)
    SELECT booking_start AS start,jsonb_agg(jsonb_build_object('selectionOrder',selection_order,'unitOrdinal',unit_ordinal,
      'staffId',staff_id,'staffName',staff_name,'start',item_start,'end',item_end) ORDER BY selection_order,unit_ordinal) assignments
    FROM matched GROUP BY booking_start HAVING count(*)=$9::integer ORDER BY booking_start`,
    JSON.stringify(recipe), starts, branchId, weekday, dayStart, now, buffer, ignoreBookingId, units.length,
    JSON.stringify(proposals.map(p => ({ staff_id: p.staffId, starts_at: p.start, ends_at: p.end }))));
}
@Injectable()
export class AvailableSlotsService {
  constructor(private readonly prisma: PrismaService) {}
  legacy(query: LegacySlotsQuery) {
    const serviceIds = query.serviceIds.split(',').map(id => id.trim().toLowerCase());
    let variants: Record<string, string> = {};
    if (query.variantSelections) {
      let value: unknown; try { value = JSON.parse(query.variantSelections); } catch { throw new BadRequestException('Invalid variant selections'); }
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw new BadRequestException('Invalid variant selections');
      for (const [serviceId, variantId] of Object.entries(value)) {
        if (!serviceIds.includes(serviceId.toLowerCase()) || !isUUID(serviceId) || typeof variantId !== 'string' || !isUUID(variantId)) throw new BadRequestException('Invalid variant selection binding');
        if (variants[serviceId.toLowerCase()] !== undefined) throw new BadRequestException('Duplicate variant selection binding');
        variants[serviceId.toLowerCase()] = variantId.toLowerCase();
      }
    }
    return this.list({ branchId: query.branchId, date: query.date, selections: serviceIds.map(serviceId => ({ serviceId, quantity: 1,
      ...(query.staffId ? { staffId: query.staffId } : {}), ...(variants[serviceId] ? { variantId: variants[serviceId] } : {}) })) });
  }
  async list(input: SlotsBody, proposals: ProposedOccupancy[] = []) {
    const dayStart = localDayMinute(input.date, 0), date = new Date(input.date + 'T00:00:00Z'), weekday = date.getUTCDay();
    return this.prisma.client.$transaction(async tx => {
      const now = new Date(), branch = await tx.branch.findFirst({ where: { id: input.branchId, deletedAt: null, status: 'APPROVED', business: { deletedAt: null, status: 'APPROVED' }, OR: [{ district: { province: { code: 'HCM' } } }, { ward: { province: { code: 'HCM' } } }] }, select: { id: true, timezone: true } });
      if (!branch) throw new NotFoundException('Branch is unavailable');
      const recipe = await loadBookingSelection(tx, branch.id, input.selections);
      const configured = await tx.branchBookingPolicy.findUnique({ where: { branchId: branch.id } });
      const weekly = await tx.branchWorkingHour.findUnique({ where: { branchId_dayOfWeek: { branchId: branch.id, dayOfWeek: weekday } } });
      const holiday = await tx.branchHoliday.findUnique({ where: { branchId_date: { branchId: branch.id, date } } });
      const policy: PolicyValues = { ...DEFAULT_POLICY, ...configured };
      const earliest = addBookingMinutes(now, policy.leadTimeMinutes), latest = addBookingMinutes(now, policy.bookingHorizonDays * 1440);
      const empty = { slots: [], serverNow: now, date: input.date, timezone: BOOKING_TIMEZONE, durationMinutes: recipe.durationMinutes, slotStepMinutes: 30 };
      let opening; try { opening = branchOpeningWindow(dayStart, weekly, holiday, branch.timezone); } catch (error) { if (error instanceof ConflictException) return empty; throw error; }
      if (recipe.durationMinutes > 1440) return empty;
      const starts: Date[] = [];
      for (let cursor = +opening.startAt; cursor + recipe.durationMinutes * 60000 <= +opening.endAt; cursor += 30 * 60000)
        if (cursor > +now && cursor >= +earliest && cursor <= +latest) starts.push(new Date(cursor));
      const rows = await allocateSlotStaff(tx, branch.id, input.date, starts, recipe.units, policy.defaultBufferMinutes, now, null, proposals);
      return { ...empty, slots: rows.map(row => {
        const assignments = row.assignments.map(a => ({ ...a, start: new Date(a.start).toISOString(), end: new Date(a.end).toISOString() }));
        const singleStaff = assignments.every(a => a.staffId === assignments[0].staffId);
        return { start: row.start.toISOString(), end: addBookingMinutes(row.start, recipe.durationMinutes).toISOString(),
          staffId: singleStaff ? assignments[0].staffId : null, staffName: singleStaff ? assignments[0].staffName : null, assignments };
      }) };
    }, { isolationLevel: 'RepeatableRead', timeout: 10000 });
  }
}
