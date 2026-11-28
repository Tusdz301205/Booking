const { load } = require('./source-harness.cjs'), { detail, session } = require('./booking-history-fixture.cjs'), { randomUUID } = require('node:crypto');
function booking(status = 'COMPLETED') { const row = detail(); row.status = status; row.pendingExpiresAt = status === 'PENDING' ? row.pendingExpiresAt : null; return row; }
function review(row) {
  return { id: randomUUID(), bookingId: row.id, rating: 4, comment: 'TEST ONLY overall review', visibility: 'PUBLIC', createdAt: '2062-01-02T03:00:00.000Z', updatedAt: '2062-01-02T03:01:00.000Z',
    itemRatings: row.items.map((unit, index) => ({ bookingServiceId: unit.id, staffId: unit.staffId, rating: index + 1, comment: index === 0 ? null : 'TEST ONLY unit review', bookingService: { ...unit, privateActor: 'STRIP_PRIVATE' }, customerId: 'STRIP_PRIVATE' })), customer: { email: 'STRIP_PRIVATE' }, audit: 'STRIP_PRIVATE' };
}
const receipt = (row, saved = null) => ({ bookingId: row.id, eligible: row.status === 'COMPLETED' && saved === null, review: saved, ownerContact: 'STRIP_PRIVATE' });
function setup({ guest = false, transport, realClock = false, base = 'https://mobile-test.invalid/api/v1' } = {}) {
  let now = Date.parse('2062-01-01T00:00:00.000Z'); class Clock extends Date { static now() { return now; } }
  const calls = [], h = load('src/api/ownReviews.ts', { also: ['src/api/client.ts', 'src/api/auth.ts', 'src/api/bookingHistory.ts', 'src/api/bookingCreate.ts', 'src/utils/ownReviewContract.ts'],
    mocks: { '../config/api': { API_BASE_URL: base }, 'expo-crypto': { randomUUID } }, globals: { Error, Date: realClock ? Date : Clock,
      fetch: (url, init) => { calls.push({ url, init }); return transport ? transport(url, init) : new Promise((resolve, reject) => Object.assign(calls.at(-1), { resolve, reject })); } } });
  const client = h.modules['src/api/client.ts']; if (!guest) client.replaceApiSession(session());
  return { api: h.entry.ownReviewsApi, client, auth: h.modules['src/api/auth.ts'].authApi, booking: h.modules['src/api/bookingHistory.ts'].bookingHistoryApi, create: h.modules['src/api/bookingCreate.ts'].bookingCreateApi, contract: h.modules['src/utils/ownReviewContract.ts'], calls,
    get now() { return now; }, advance(ms) { now += ms; }, reply(index, body, status = 200, headers = {}) { calls[index].resolve(new Response(JSON.stringify(body), { status, headers })); } };
}
module.exports = { setup, booking, review, receipt, session };
