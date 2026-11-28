const { load } = require('./source-harness.cjs'), { detail, session } = require('./booking-history-fixture.cjs'), { randomUUID } = require('node:crypto');
function request(status = 'PENDING', requestType = 'RESCHEDULE') {
  const booking = detail(), row = { id: randomUUID(), bookingId: booking.id, requestType, status, version: status === 'PENDING' ? 0 : 1, reason: 'TEST ONLY proposed reason', proposedStartAt: requestType === 'RESCHEDULE' ? '2062-01-02T03:00:00.000Z' : null, proposedEndAt: requestType === 'RESCHEDULE' ? '2062-01-02T03:20:00.000Z' : null, proposedStaffId: null, proposedStaff: null,
    expiresAt: '2062-01-01T00:10:00.000Z', reviewedAt: ['APPROVED', 'REJECTED'].includes(status) ? '2062-01-01T00:02:00.000Z' : null, reviewNote: status === 'REJECTED' ? 'TEST ONLY explicit rejection' : null, createdAt: '2062-01-01T00:01:00.000Z', updatedAt: '2062-01-01T00:03:00.000Z', pendingEffective: status === 'PENDING', booking,
    violation: { privateActor: 'STRIP_PRIVATE' }, rejectionBlockedByViolation: false, requestedById: 'STRIP_PRIVATE' };
  booking.changeRequestCount = 1; booking.recentChangeRequests = [{ ...row, booking: undefined }]; if (status === 'EXPIRED') { booking.status = 'CANCELLED'; booking.pendingExpiresAt = null; booking.version++; }
  return row;
}
const serverNow = '2062-01-01T00:03:00.000Z';
function listRow(row) { const { items, ...booking } = row.booking; return { ...row, booking: { ...booking, contact: { name: 'STRIP_PRIVATE', phone: 'STRIP_PRIVATE' } } }; }
function page(rows = [request()], query = {}) { const values = rows.map(listRow).sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id)); return { items: values, page: query.page ?? 1, limit: query.limit ?? 20, total: values.length, serverNow }; }
function setup({ guest = false, transport, realClock = false, base = 'https://mobile-test.invalid/api/v1' } = {}) {
  let now = Date.parse('2062-01-01T00:00:00.000Z'); class Clock extends Date { static now() { return now; } }
  const calls = [], h = load('src/api/bookingChangeReads.ts', { also: ['src/api/client.ts', 'src/api/auth.ts', 'src/api/bookingHistory.ts', 'src/api/bookingCreate.ts', 'src/api/bookingChange.ts', 'src/utils/bookingChangeReadsContract.ts'], mocks: { '../config/api': { API_BASE_URL: base }, 'expo-crypto': { randomUUID } }, globals: { Error, Date: realClock ? Date : Clock,
    fetch: (url, init) => { calls.push({ url, init }); return transport ? transport(url, init) : new Promise((resolve, reject) => Object.assign(calls.at(-1), { resolve, reject })); } } });
  const client = h.modules['src/api/client.ts']; if (!guest) client.replaceApiSession(session());
  return { api: h.entry.bookingChangeReadsApi, client, auth: h.modules['src/api/auth.ts'].authApi, booking: h.modules['src/api/bookingHistory.ts'].bookingHistoryApi, create: h.modules['src/api/bookingCreate.ts'].bookingCreateApi, change: h.modules['src/api/bookingChange.ts'].bookingChangeApi, contract: h.modules['src/utils/bookingChangeReadsContract.ts'], calls, get now() { return now; }, advance(ms) { now += ms; }, reply(index, body, status = 200, headers = {}) { calls[index].resolve(new Response(JSON.stringify(body), { status, headers })); } };
}
module.exports = { setup, request, page, serverNow, session };
