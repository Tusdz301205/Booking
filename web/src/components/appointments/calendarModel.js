const DAY = 86400000, OFFSET = 7 * 3600000;
export const BOOKING_LABELS = {PENDING: 'Chờ xác nhận', CONFIRMED: 'Đã xác nhận', CHECKED_IN: 'Đã đến', COMPLETED: 'Hoàn thành', CANCELLED: 'Đã hủy', NO_SHOW: 'Không đến', REJECTED: 'Từ chối', EXPIRED: 'Hết thời gian giữ chỗ'};
export function hcmDay(value = Date.now()) {return new Date(+new Date(value) + OFFSET).toISOString().slice(0, 10);}
export function calendarDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number(value.slice(0, 4)) < 1) throw new Error('Chọn ngày hợp lệ.');
  const date = new Date(value + 'T00:00:00.000Z');
  if (!Number.isFinite(+date) || date.toISOString().slice(0, 10) !== value) throw new Error('Ngày chưa hợp lệ.');
  return date;
}
export function moveCalendarDate(value, amount) {
  const date = new Date(+calendarDate(value) + amount * DAY), result = date.toISOString().slice(0, 10);
  calendarDate(result);return result;
}
export function moveCalendarMonth(value, amount) {
  const anchor = calendarDate(value), day = anchor.getUTCDate();anchor.setUTCDate(1);anchor.setUTCMonth(anchor.getUTCMonth() + amount);
  const next = new Date(+anchor);next.setUTCMonth(next.getUTCMonth() + 1);next.setUTCDate(0);anchor.setUTCDate(Math.min(day, next.getUTCDate()));
  const result = anchor.toISOString().slice(0, 10);calendarDate(result);return result;
}
export function calendarRange(date, mode) {
  const anchor = calendarDate(date);
  if (!['day', 'week', 'month'].includes(mode)) throw new Error('Chọn lịch ngày, tuần hoặc tháng.');
  if (mode === 'month') {
    const first = date.slice(0, 7) + '-01', last = moveCalendarDate(moveCalendarMonth(first, 1), -1), start = moveCalendarDate(first, -((calendarDate(first).getUTCDay() + 6) % 7)), end = moveCalendarDate(last, 7 - ((calendarDate(last).getUTCDay() + 6) % 7)), count = (+calendarDate(end) - +calendarDate(start)) / DAY;
    return {from: start + 'T00:00:00.000+07:00', to: end + 'T00:00:00.000+07:00', days: Array.from({length: count}, (_, index) => moveCalendarDate(start, index))};
  }
  const first = mode === 'week' ? moveCalendarDate(date, -((anchor.getUTCDay() + 6) % 7)) : date, count = mode === 'week' ? 7 : 1;
  return {from: first + 'T00:00:00.000+07:00', to: moveCalendarDate(first, count) + 'T00:00:00.000+07:00', days: Array.from({length: count}, (_, index) => moveCalendarDate(first, index))};
}
export function calendarSegments(bookings, day) {
  const from = +new Date(day + 'T00:00:00.000+07:00'), to = from + DAY;
  return bookings.flatMap(booking => booking.items.flatMap(item => {
    const start = Math.max(from, +new Date(item.startAt)), end = Math.min(to, +new Date(item.endAt));
    return start < end ? [{id: item.id, booking, item, start, end, startMinute: (start - from) / 60000, endMinute: (end - from) / 60000}] : [];
  }));
}
export function calendarLanes(events) {
  const sorted = [...events].sort((a, b) => a.start - b.start || a.end - b.end || a.id.localeCompare(b.id)), output = [];let group = [], until = -Infinity;
  const finish = () => {const ends = [];for (const event of group) {let lane = ends.findIndex(end => end <= event.start);if (lane < 0) lane = ends.length;ends[lane] = event.end;output.push({...event, lane});}for (let index = output.length - group.length; index < output.length; index++) output[index].laneCount = ends.length;group = [];};
  for (const event of sorted) {if (group.length && event.start >= until) {finish();until = -Infinity;}group.push(event);until = Math.max(until, event.end);}if (group.length) finish();return output;
}
export function calendarVisualLanes(events, hourHeight = 72) {
  return calendarLanes(events.map(event => ({...event, scheduledEnd: event.end, end: Math.max(event.end, event.start + 26 / hourHeight * 3600000)}))).map(({scheduledEnd, ...event}) => ({...event, end: scheduledEnd}));
}
export function calendarStaff(bookings) {
  const result = new Map();for (const booking of bookings) for (const item of booking.items) if (item.staffId) result.set(item.staffId, {id: item.staffId, name: item.staff?.name ?? 'Chuyên viên đã phân công'});return [...result.values()];
}
export function calendarClock(value) {return new Date(+new Date(value) + OFFSET).toISOString().slice(11, 16);}

export function calendarDayLabel(day){if(typeof day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(day))return day;return day.slice(8,10)+'/'+day.slice(5,7)+'/'+day.slice(0,4);}
