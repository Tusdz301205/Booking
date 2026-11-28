const { load } = require('./source-harness.cjs'), { randomUUID } = require('node:crypto'), { session } = require('./booking-create-harness.cjs');
function plan() {
  return { id: randomUUID(), status: 'ACTIVE', frequency: 'MONTHLY', staffMode: 'SAME_STAFF', staffId: randomUUID(), anchorDate: '2062-01-31T00:00:00.000Z', preferredMinute: 540, timezone: 'Asia/Ho_Chi_Minh', occurrenceCount: 3, resultVersion: 1,
    createdAt: '2062-01-01T00:00:00.000Z', updatedAt: '2062-01-01T00:00:00.000Z', branch: { id: randomUUID(), name: 'TEST ONLY current Branch', business: { id: randomUUID(), name: 'TEST ONLY current Business', ownerEmail: 'STRIP_PRIVATE' } },
    occurrences: ['2062-01-31', '2062-02-28', '2062-03-31'].map((date, ordinal) => ({ ordinal, bookingId: randomUUID(), bookingCode: 'BB-' + randomUUID(), status: 'CONFIRMED', version: 1, startAt: date + 'T02:00:00.000Z', endAt: date + 'T02:10:00.000Z', commandActorId: 'STRIP_PRIVATE' })), keyHash: 'STRIP_PRIVATE', customerId: 'STRIP_PRIVATE' };
}
const receipt = (value, status) => ({ id: value.id, status, occurrenceCount: value.occurrenceCount, generatedBookingsUnchanged: true, uncreatedOccurrences: 0 });
function setup({ guest = false, transport, commands = false, realClock = false, base = 'https://mobile-test.invalid/api/v1' } = {}) {
  let now = Date.parse('2062-01-01T00:00:00.000Z'); class Clock extends Date { static now() { return now; } }
  const calls = [], h = load('src/api/recurringManagement.ts', { also: ['src/api/client.ts', 'src/api/auth.ts', 'src/api/bookingHistory.ts', 'src/utils/recurringManagementContract.ts', ...(commands ? ['src/api/recurringCreate.ts'] : [])],
    mocks: { '../config/api': { API_BASE_URL: base }, 'expo-crypto': { randomUUID } }, globals: { Error, Date: realClock ? Date : Clock,
      fetch: (url, init) => { calls.push({ url, init }); return transport ? transport(url, init) : new Promise((resolve, reject) => Object.assign(calls.at(-1), { resolve, reject })); } } });
  const client = h.modules['src/api/client.ts']; if (!guest) client.replaceApiSession(session());
  return { api: h.entry.recurringManagementApi, Error: h.entry.RecurringManagementError, client, auth: h.modules['src/api/auth.ts'].authApi, booking: h.modules['src/api/bookingHistory.ts'].bookingHistoryApi,
    contract: h.modules['src/utils/recurringManagementContract.ts'], create: h.modules['src/api/recurringCreate.ts']?.recurringCreateApi, calls,
    get now() { return now; }, advance(ms) { now += ms; }, reply(index, body, status = 200, headers = {}) { calls[index].resolve(new Response(JSON.stringify(body), { status, headers })); } };
}
module.exports = { setup, plan, receipt, session };
