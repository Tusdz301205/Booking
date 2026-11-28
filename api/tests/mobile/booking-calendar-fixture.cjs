const { load } = require('./source-harness.cjs'), { randomUUID } = require('node:crypto'), { session } = require('./booking-create-harness.cjs');
const states = ['PENDING', 'CONFIRMED', 'CHECKED_IN', 'COMPLETED', 'CANCELLED', 'NO_SHOW', 'REJECTED', 'EXPIRED'];
const query = () => ({ from: '2061-12-31T00:00:00+07:00', to: '2062-01-02T00:00:00+07:00' });
const day = (date, values = { PENDING: 1 }) => ({ date, totalBookings: Object.values(values).reduce((sum, count) => sum + count, 0), byStatus: { ...Object.fromEntries(states.map(status => [status, 0])), ...values } });
function summary(input = query(), days = [day('2061-12-31', { PENDING: 110 }), day('2062-01-01', { CANCELLED: 2 })]) { return { from: new Date(input.from).toISOString(), to: new Date(input.to).toISOString(), branchId: input.branchId ?? null, timezone: 'Asia/Ho_Chi_Minh', totalBookings: days.reduce((sum, row) => sum + row.totalBookings, 0), days, metric: 'Booking count by HCMC start date; includes terminal history and deleted salon references' }; }
function setup({ guest = false, transport, realClock = false, commands = false, base = 'https://mobile-test.invalid/api/v1' } = {}) {
  let now = Date.parse('2062-01-01T00:00:00Z'); class Clock extends Date { static now() { return now; } }
  const calls = [], h = load('src/api/bookingCalendar.ts', { also: ['src/api/client.ts', 'src/api/auth.ts', 'src/utils/bookingCalendarContract.ts', ...(commands ? ['src/api/recurringCreate.ts', 'src/api/bookingHistory.ts'] : [])], mocks: { '../config/api': { API_BASE_URL: base }, 'expo-crypto': { randomUUID } }, globals: { Error, Date: realClock ? Date : Clock, fetch: (url, init) => { calls.push({ url, init }); return transport ? transport(url, init) : new Promise((resolve, reject) => Object.assign(calls.at(-1), { resolve, reject })); } } });
  const client = h.modules['src/api/client.ts']; if (!guest) client.replaceApiSession(session());
  return { api: h.entry.bookingCalendarApi, client, auth: h.modules['src/api/auth.ts'].authApi, contract: h.modules['src/utils/bookingCalendarContract.ts'], create: h.modules['src/api/recurringCreate.ts']?.recurringCreateApi, history: h.modules['src/api/bookingHistory.ts']?.bookingHistoryApi, calls,
    get now() { return now; }, advance(ms) { now += ms; }, reply(index, value, status = 200, headers = {}) { calls[index].resolve(new Response(JSON.stringify(value), { status, headers })); } };
}
module.exports = { setup, query, summary, day, states, session };
