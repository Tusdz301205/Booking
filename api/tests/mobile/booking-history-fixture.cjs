const { load } = require('./source-harness.cjs'), { randomUUID } = require('node:crypto'), { session } = require('./booking-create-harness.cjs');
const instant = minutes => new Date(Date.parse('2062-01-02T02:00:00.000Z') + minutes * 60000).toISOString();
function detail() {
  const serviceId = randomUUID(), variantId = randomUUID(), comboId = randomUUID(), categorySnapshotId = randomUUID(), staffId = randomUUID(), promotionId = randomUUID();
  const items = Array.from({ length: 4 }, (_, index) => ({ id: randomUUID(), selectionOrder: index < 2 ? 0 : 1, unitOrdinal: index % 2,
    serviceId, variantId: index < 2 ? variantId : null, comboId: index < 2 ? null : comboId,
    serviceNameSnapshot: 'TEST ONLY purchased Service', variantNameSnapshot: index < 2 ? 'TEST ONLY purchased Variant' : null, comboNameSnapshot: index < 2 ? null : 'TEST ONLY purchased Combo',
    categorySnapshotId, categoryNameSnapshot: 'TEST ONLY purchased Category', durationSnapshot: 5, startAt: instant(index * 5), endAt: instant(index * 5 + 5),
    staffId, staff: { id: staffId, name: 'TEST ONLY current Staff', privatePhone: 'STRIP_PRIVATE_METADATA' },
    priceOriginalSnapshot: '100.00', discountSnapshot: index < 2 ? '10.00' : '25.00', priceFinalSnapshot: index < 2 ? '90.00' : '75.00',
    promotionId: index < 2 ? promotionId : null, promotionNameSnapshot: index < 2 ? 'TEST ONLY purchased Promotion' : null,
    promotionTypeSnapshot: index < 2 ? 'PERCENT' : null, promotionValueSnapshot: index < 2 ? '10.00' : null, commandActorId: 'STRIP_PRIVATE_METADATA' }));
  return { id: randomUUID(), bookingCode: 'BB-' + randomUUID(), status: 'PENDING', version: 0, startAt: instant(0), endAt: instant(20), pendingExpiresAt: '2062-01-01T00:15:00.000Z',
    recurringPlanId: null, occurrenceOrdinal: null, totalEstimatedAmount: '330.00', totalOriginalAmount: '400.00', totalDiscountAmount: '70.00', serviceUnitCount: 4, changeRequestCount: 0, historyCount: 1,
    branch: { id: randomUUID(), name: 'TEST ONLY current Branch', address: 'TEST ONLY address', timezone: 'Asia/Ho_Chi_Minh', available: true, business: { id: randomUUID(), name: 'TEST ONLY current Business' } },
    note: null, createdAt: '2062-01-01T00:00:00.000Z', contact: { id: randomUUID(), name: 'TEST ONLY private Contact', phone: '0901234567', email: null, address: null }, items, recentChangeRequests: [], internalAudit: 'STRIP_PRIVATE_METADATA' };
}
function setup({ guest = false, transport, commands = false, realClock = false, base = 'https://mobile-test.invalid/api/v1' } = {}) {
  let now = Date.parse('2062-01-01T00:00:00.000Z'); class Clock extends Date { static now() { return now; } }
  const calls = [], h = load('src/api/bookingHistory.ts', { also: ['src/api/client.ts', 'src/api/auth.ts', 'src/utils/bookingHistoryContract.ts', ...(commands ? ['src/api/bookingCreate.ts', 'src/api/recurringCreate.ts'] : [])],
    mocks: { '../config/api': { API_BASE_URL: base }, 'expo-crypto': { randomUUID } }, globals: { Error, Date: realClock ? Date : Clock,
      fetch: (url, init) => { calls.push({ url, init }); return transport ? transport(url, init) : new Promise((resolve, reject) => Object.assign(calls.at(-1), { resolve, reject })); } } });
  const client = h.modules['src/api/client.ts']; if (!guest) client.replaceApiSession(session());
  return { api: h.entry.bookingHistoryApi, client, auth: h.modules['src/api/auth.ts'].authApi, contract: h.modules['src/utils/bookingHistoryContract.ts'], calls,
    create: h.modules['src/api/bookingCreate.ts']?.bookingCreateApi, recurring: h.modules['src/api/recurringCreate.ts']?.recurringCreateApi,
    get now() { return now; }, advance(ms) { now += ms; }, reply(index, body, status = 200, headers = {}) { calls[index].resolve(new Response(JSON.stringify(body), { status, headers })); } };
}
module.exports = { setup, detail, instant, session };
