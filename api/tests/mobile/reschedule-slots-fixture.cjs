const { load } = require('./source-harness.cjs'), { detail, session } = require('./booking-history-fixture.cjs');
const date = '2062-01-03';
function slots(booking, day = date, starts = ['09:00', '09:30']) {
  const durationMinutes = booking.items.reduce((sum, row) => sum + row.durationSnapshot, 0);
  return { bookingId: booking.id, bookingVersion: booking.version, date: day, timezone: 'Asia/Ho_Chi_Minh', serverNow: '2062-01-01T00:00:00.000Z', durationMinutes, slotStepMinutes: 30,
    slots: starts.map(time => { let cursor = Date.parse(day + 'T' + time + ':00+07:00'); const start = new Date(cursor).toISOString();
      const assignments = booking.items.map(item => { const start = new Date(cursor).toISOString(); cursor += item.durationSnapshot * 60000; return { selectionOrder: item.selectionOrder, unitOrdinal: item.unitOrdinal, staffId: item.staffId, staffName: item.staff.name, start, end: new Date(cursor).toISOString(), privatePhone: 'STRIP_PRIVATE' }; });
      const same = assignments.every(row => row.staffId === assignments[0].staffId); return { start, end: new Date(cursor).toISOString(), staffId: same ? assignments[0].staffId : null, staffName: same ? assignments[0].staffName : null, assignments, customerId: 'STRIP_PRIVATE' }; }), privatePrice: 'STRIP_PRIVATE' };
}
function setup({ guest = false, transport, realClock = false, base = 'https://mobile-test.invalid/api/v1' } = {}) {
  let now = Date.parse('2062-01-01T00:00:00.000Z'); class Clock extends Date { static now() { return now; } }
  const calls = [], h = load('src/api/rescheduleSlots.ts', { also: ['src/api/client.ts', 'src/api/auth.ts', 'src/api/bookingHistory.ts', 'src/api/bookingCreate.ts', 'src/utils/rescheduleSlotsContract.ts'],
    mocks: { '../config/api': { API_BASE_URL: base }, 'expo-crypto': { randomUUID: require('node:crypto').randomUUID } }, globals: { Error, Date: realClock ? Date : Clock,
      fetch: (url, init) => { calls.push({ url, init }); return transport ? transport(url, init) : new Promise((resolve, reject) => Object.assign(calls.at(-1), { resolve, reject })); } } });
  const client = h.modules['src/api/client.ts']; if (!guest) client.replaceApiSession(session());
  return { api: h.entry.rescheduleSlotsApi, client, auth: h.modules['src/api/auth.ts'].authApi, booking: h.modules['src/api/bookingHistory.ts'].bookingHistoryApi, create: h.modules['src/api/bookingCreate.ts'].bookingCreateApi,
    contract: h.modules['src/utils/rescheduleSlotsContract.ts'], calls, get now() { return now; }, advance(ms) { now += ms; }, reply(index, body, status = 200, headers = {}) { calls[index].resolve(new Response(JSON.stringify(body), { status, headers })); } };
}
module.exports = { setup, slots, detail, date, session };
