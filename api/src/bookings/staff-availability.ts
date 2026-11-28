import { BadRequestException, ConflictException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { assertBranchWindow, localBookingDay, localDayMinute } from './bookings.validation.js';
export interface StaffAvailabilityInput { branchId: string; staffId: string; serviceId: string; startAt: Date; endAt: Date; requirePublicVisibility?: boolean }
// Call within the same snapshot/transaction as booking validation. Mutating
// callers must already own Branch and sorted Staff locks; this function does
// not acquire them out of order, nor claim that a displayed slot is reserved.
export async function assertStaffAvailability(tx: Prisma.TransactionClient, input: StaffAvailabilityInput) {
  if (!Number.isFinite(+input.startAt) || !Number.isFinite(+input.endAt) || +input.startAt >= +input.endAt) throw new BadRequestException('Invalid staff interval');
  const staff = await tx.staffProfile.findUnique({ where: { id: input.staffId }, select: { id: true, name: true, branchId: true, status: true, isBookable: true, publicVisible: true, deletedAt: true,
    branch: { select: { id: true, businessId: true, deletedAt: true, status: true, timezone: true, business: { select: { deletedAt: true, status: true } }, district: { select: { province: { select: { code: true } } } }, ward: { select: { province: { select: { code: true } } } } } } } });
  if (!staff || staff.branchId !== input.branchId || staff.deletedAt || staff.status !== 'ACTIVE' || !staff.isBookable || (input.requirePublicVisibility !== false && !staff.publicVisible)) throw new ConflictException('Staff resource is unavailable');
  const branch = staff.branch;
  if (branch.deletedAt || branch.status !== 'APPROVED' || branch.business.deletedAt || branch.business.status !== 'APPROVED' || (branch.district?.province.code !== 'HCM' && branch.ward?.province.code !== 'HCM')) throw new ConflictException('Branch is unavailable for booking');
  const service = await tx.service.findFirst({ where: { id: input.serviceId, branchId: branch.id, deletedAt: null, status: 'ACTIVE', isBookable: true,
    category: { businessId: branch.businessId, deletedAt: null } }, select: { id: true } });
  if (!service || !await tx.staffService.findFirst({ where: { staffId: staff.id, serviceId: input.serviceId, active: true }, select: { staffId: true } })) throw new ConflictException('Staff is not qualified for this service');
  const day = localBookingDay(input.startAt), date = new Date(day + 'T00:00:00Z'), weekday = date.getUTCDay();
  // This helper runs on one interactive-transaction connection, so these
  // reads must remain sequential for compatibility with pg 9.
  const weekly = await tx.branchWorkingHour.findUnique({ where: { branchId_dayOfWeek: { branchId: branch.id, dayOfWeek: weekday } } });
  const holiday = await tx.branchHoliday.findUnique({ where: { branchId_date: { branchId: branch.id, date } } });
  // Positive integer-minute nonoverlap constrains this day to at most1440
  // rows; no silent arbitrary resource limit can discard a valid shift.
  const hours = await tx.staffWorkingHour.findMany({ where: { staffId: staff.id, dayOfWeek: weekday }, orderBy: { startMinute: 'asc' }, take: 1440 });
  const timeOff = await tx.staffTimeOff.findFirst({ where: { staffId: staff.id, startsAt: { lt: input.endAt }, endsAt: { gt: input.startAt } }, select: { id: true } });
  assertBranchWindow(input.startAt, input.endAt, weekly, holiday, branch.timezone);
  if (timeOff || !hours.length || hours.some(h => h.isOff)) throw new ConflictException('Staff is not working during this interval');
  const windows: { start: number; end: number }[] = [];
  for (const hour of hours) {
    if (hour.startMinute == null || hour.endMinute == null) throw new BadRequestException('Invalid staff schedule configuration');
    const start = +localDayMinute(day, hour.startMinute), end = +localDayMinute(day, hour.endMinute), previous = windows.at(-1);
    if (end <= start) throw new BadRequestException('Invalid staff schedule configuration');
    if (previous && start <= previous.end) previous.end = Math.max(previous.end, end); else windows.push({ start, end });
  }
  if (!windows.some(w => +input.startAt >= w.start && +input.endAt <= w.end)) throw new ConflictException('Staff interval crosses a working-time gap');
  return { staffId: staff.id, staffName: staff.name, branchId: branch.id, localDate: day };
}
