const { test } = require('node:test'), assert = require('node:assert/strict'), { randomUUID } = require('node:crypto');
const { setup, detail, instant, session } = require('./booking-history-fixture.cjs');
const plain = value => JSON.parse(JSON.stringify(value));
const page = (rows, { tab = 'upcoming', total = rows.length, page = 1, limit = 20 } = {}) => ({ items: rows, total, page, limit, tab });
const event = patch => ({ id: randomUUID(), fromStatus: null, toStatus: 'PENDING', reason: null, occurredAt: '2062-01-01T00:00:00.000Z', actorId: 'STRIP_PRIVATE_METADATA', ...patch });
const change = patch => ({ id: randomUUID(), requestType: 'CANCEL', status: 'PENDING', version: 0, reason: 'TEST ONLY reason', proposedStartAt: null, proposedEndAt: null, proposedStaffId: null,
  expiresAt: '2062-01-01T12:00:00.000Z', reviewedAt: null, reviewNote: null, createdAt: '2062-01-01T01:00:00.000Z', requestedById: 'STRIP_PRIVATE_METADATA', ...patch });
function frozen(value) { if (value && typeof value === 'object') { assert.equal(Object.isFrozen(value), true); for (const child of Object.values(value)) frozen(child); } }

test('own list dispatches one bounded GET with canonical filters, purchased summary only and no detail/catalogue fanout', async () => {
  const h = setup(), row = detail(), pending = h.api.list({ tab: 'all', status: 'PENDING', branchId: row.branch.id.toUpperCase(), page: 2, limit: 1, from: '2062-01-02T09:00:00+07:00', to: '2062-01-03T09:00:00+07:00', futureOnly: 'false' });
  assert.equal(h.calls.length, 1); const request = h.calls[0], url = new URL(request.url);
  assert.equal(url.pathname, '/api/v1/bookings/mine'); assert.equal(url.searchParams.get('from'), row.startAt); assert.equal(url.searchParams.get('branchId'), row.branch.id); assert.equal(url.searchParams.get('page'), '2');
  assert.equal(request.init.method, 'GET'); assert.equal(request.init.credentials, 'omit'); assert.equal(request.init.headers.get('Authorization'), 'Bearer TEST ONLY ACCESS'); assert.equal(request.init.headers.has('Cookie'), false);
  h.reply(0, page([row], { tab: 'all', page: 2, limit: 1, total: 2 })); const result = await pending; frozen(result);
  assert.equal(result.items[0].totalEstimatedAmount, '330.00'); assert.equal(result.items[0].bookingCode, row.bookingCode); assert.equal('contact' in result.items[0], false); assert.equal(result.items[0].items.length, 4); assert.equal(result.items[0].items[0].variantNameSnapshot, row.items[0].variantNameSnapshot); assert.equal(result.items[0].items[0].staff.name, row.items[0].staff.name); assert.equal('priceFinalSnapshot' in result.items[0].items[0], false); assert.equal(JSON.stringify(result).includes('STRIP_PRIVATE_METADATA'), false); assert.equal(h.calls.length, 1);
});
test('default upcoming keeps elapsed CHECKED_IN as server status; terminal tabs and beyond-last-page are explicit, never all-page loads', async () => {
  const h = setup(), row = { ...detail(), status: 'CHECKED_IN', startAt: '2060-01-01T00:00:00.000Z', endAt: '2060-01-01T00:20:00.000Z' };
  let pending = h.api.list(); assert.equal(new URL(h.calls[0].url).searchParams.get('futureOnly'), null); h.reply(0, page([row])); assert.equal((await pending).items[0].status, 'CHECKED_IN');
  for (const [tab, status] of [['completed', 'COMPLETED'], ['cancelled', 'CANCELLED'], ['cancelled', 'NO_SHOW'], ['cancelled', 'REJECTED'], ['cancelled', 'EXPIRED']]) {
    pending = h.api.list({ tab }); h.reply(h.calls.length - 1, page([{ ...row, status }], { tab })); assert.equal((await pending).items[0].status, status);
  }
  pending = h.api.list({ page: 3, limit: 1 }); h.reply(h.calls.length - 1, page([], { page: 3, limit: 1, total: 1 })); assert.equal((await pending).total, 1); assert.equal(h.calls.length, 7);
});
test('unsupported/private/retired filters, bad UUID/page/range/status and invalid IDs reject400 before any I/O', async () => {
  const h = setup(); for (const input of [{ customerId: randomUUID() }, { branchOfferingId: randomUUID() }, { search: 'x' }, { tab: 'history' }, { tab: null }, { page: null }, { page: 0 }, { page: 100001 }, { limit: 101 }, { limit: '20' }, { status: 'IN_PROGRESS' }, { branchId: 'bad' }, { futureOnly: true }, { from: instant(0) }, { from: instant(0), to: instant(0) }, { from: '2062-02-30T02:00:00Z', to: '2062-03-02T02:00:00Z' }, { from: '2062-01-01T00:00:00Z', to: '2064-01-01T00:00:00Z' }]) await assert.rejects(h.api.list(input), e => e.status === 400);
  await assert.rejects(h.api.history(randomUUID(), { tab: 'all' }), e => e.status === 400); await assert.rejects(h.api.detail('../mine'), e => e.status === 400); await assert.rejects(h.api.history('bad'), e => e.status === 400); assert.equal(h.calls.length, 0);
});
test('list rejects wrong requested page/tab/status/Branch/date, short or duplicate pages, wrong sort and unknown DTO states', async () => {
  const h = setup(), row = detail();
  const cases = [[{}, { ...page([row]), page: 2 }], [{}, page([row], { tab: 'all' })], [{}, page([], { total: 1 })], [{}, page([row, row])], [{}, page([{ ...row, status: 'upcoming' }])], [{}, page([{ ...row, status: 'COMPLETED' }])], [{ status: 'CONFIRMED' }, page([row])], [{ branchId: randomUUID() }, page([row])], [{ from: instant(1), to: instant(60) }, page([row])], [{ tab: 'completed' }, page([row], { tab: 'completed' })], [{ tab: 'cancelled' }, page([row], { tab: 'cancelled' })], [{}, page([{ ...row, startAt: instant(30), endAt: instant(50) }, { ...row, id: randomUUID() }])], [{}, page([{ ...row, pendingExpiresAt: null }])], [{}, page([{ ...row, recurringPlanId: randomUUID(), occurrenceOrdinal: null }])], [{}, page([{ ...row, totalEstimatedAmount: 330 }])]];
  for (const [query, body] of cases) { const pending = h.api.list(query); h.reply(h.calls.length - 1, body); await assert.rejects(pending, e => e.status === 502); }
});
test('detail preserves exact purchased mixed Variant/Combo/promotion/price units and private contact, including unavailable Branch', async () => {
  const h = setup(), row = detail(); row.cancellationHours = 2; row.branch.available = false; row.recurringPlanId = randomUUID(); row.occurrenceOrdinal = 11;
  const pending = h.api.detail(row.id.toUpperCase()); h.reply(0, row); const result = await pending; frozen(result);
  assert.equal(result.id, row.id); assert.equal(result.cancellationHours, 2); assert.equal(result.branch.available, false); assert.equal(result.contact.phone, row.contact.phone); assert.equal(result.totalOriginalAmount, '400.00'); assert.equal(result.totalDiscountAmount, '70.00');
  assert.equal(result.items[0].variantNameSnapshot, row.items[0].variantNameSnapshot); assert.equal(result.items[2].comboNameSnapshot, row.items[2].comboNameSnapshot); assert.equal(result.items[2].promotionId, null); assert.equal(result.items[2].discountSnapshot, '25.00');
  assert.equal(result.items[0].staff.name, 'TEST ONLY current Staff'); assert.equal(JSON.stringify(result).includes('STRIP_PRIVATE_METADATA'), false); assert.equal(h.calls.length, 1);
});
test('malformed details cannot invent missing contact, staff identity, unit duration/envelope, Decimal sums or purchased snapshot identities', () => {
  const { contract } = setup();
  for (const mutate of [d => { d.contact = null; }, d => { d.items.pop(); }, d => { d.items[0].staff.id = randomUUID(); }, d => { d.items[0].durationSnapshot++; }, d => { d.items[0].startAt = instant(-5); }, d => { d.startAt = instant(-5); }, d => { d.totalEstimatedAmount = '330'; }, d => { d.totalDiscountAmount = '69.99'; }, d => { d.items[0].priceFinalSnapshot = '89.99'; }, d => { d.items[0].priceFinalSnapshot = '9e1'; }, d => { d.items[0].priceOriginalSnapshot = '-1.00'; }, d => { d.items[0].variantNameSnapshot = null; }, d => { d.items[2].comboNameSnapshot = null; }, d => { d.items[1].id = d.items[0].id; }, d => { d.items[1].unitOrdinal = 0; }, d => { d.historyCount = 0; }, d => { d.occurrenceOrdinal = 12; }]) { const row = detail(); mutate(row); assert.throws(() => contract.purchasedBookingDetail(row), e => e.status === 502); }
  const validGap = detail(); validGap.items[3].startAt = instant(20); validGap.items[3].endAt = instant(25); validGap.endAt = instant(25); assert.equal(contract.purchasedBookingDetail(validGap).endAt, instant(25));
});
test('money uses cents at maximum Decimal precision and rejects one-cent root mismatches; Combo saving requires no Promotion', () => {
  const { contract } = setup(), row = detail(); row.items = [row.items[2]]; row.items[0].selectionOrder = 0; row.items[0].unitOrdinal = 0; row.items[0].startAt = instant(0); row.items[0].endAt = instant(5);
  Object.assign(row.items[0], { priceOriginalSnapshot: '999999999999.99', discountSnapshot: '0.01', priceFinalSnapshot: '999999999999.98' }); Object.assign(row, { serviceUnitCount: 1, totalOriginalAmount: '999999999999.99', totalDiscountAmount: '0.01', totalEstimatedAmount: '999999999999.98', endAt: instant(5) });
  assert.equal(contract.purchasedBookingDetail(row).totalEstimatedAmount, '999999999999.98'); row.totalEstimatedAmount = '999999999999.97'; assert.throws(() => contract.purchasedBookingDetail(row), e => e.status === 502);
});
test('promotion tuple is either complete or null, fixed/percent snapshots bounded and unknown types cannot leak into UI', () => {
  const { contract } = setup(); for (const mutate of [u => { u.promotionId = null; }, u => { u.promotionNameSnapshot = null; }, u => { u.promotionNameSnapshot = ''; }, u => { u.promotionTypeSnapshot = 'VOUCHER'; }, u => { u.promotionValueSnapshot = null; }, u => { u.promotionValueSnapshot = '100.01'; }]) { const row = detail(); mutate(row.items[0]); assert.throws(() => contract.purchasedBookingDetail(row), e => e.status === 502); }
  const row = detail(); row.items[0].promotionTypeSnapshot = 'FIXED'; row.items[0].promotionValueSnapshot = '150.00'; assert.equal(contract.purchasedBookingDetail(row).items[0].promotionTypeSnapshot, 'FIXED');
});
test('bounded five recent structured requests preserve proposal and result without raw actor metadata or fake approval', () => {
  const { contract } = setup(), row = detail(); row.changeRequestCount = 7; row.recentChangeRequests = Array.from({ length: 5 }, (_, index) => change({ createdAt: `2062-01-01T0${5 - index}:00:00.000Z` }));
  Object.assign(row.recentChangeRequests[0], { requestType: 'RESCHEDULE', status: 'REJECTED', proposedStartAt: instant(60), proposedEndAt: instant(80), proposedStaffId: randomUUID(), reviewedAt: '2062-01-01T06:00:00.000Z', reviewNote: 'TEST ONLY declined' });
  const result = contract.purchasedBookingDetail(row); frozen(result); assert.equal(result.recentChangeRequests.length, 5); assert.equal(result.recentChangeRequests[0].status, 'REJECTED'); assert.equal(JSON.stringify(result).includes('STRIP_PRIVATE_METADATA'), false);
  for (const mutate of [d => { d.recentChangeRequests.pop(); }, d => { d.recentChangeRequests[1].id = d.recentChangeRequests[0].id; }, d => { d.recentChangeRequests.reverse(); }, d => { d.recentChangeRequests[0].status = 'DONE'; }, d => { d.recentChangeRequests[0].proposedEndAt = null; }, d => { d.recentChangeRequests[1].proposedStaffId = randomUUID(); }]) { const bad = plain(row); mutate(bad); assert.throws(() => contract.purchasedBookingDetail(bad), e => e.status === 502); }
});
test('status history is bounded newest-first with initial PENDING and same-status reschedule events; no actor IDs', async () => {
  const h = setup(), id = randomUUID(), rows = [event({ fromStatus: 'CONFIRMED', toStatus: 'CONFIRMED', reason: 'TEST ONLY reschedule approved', occurredAt: instant(0) }), event()];
  const pending = h.api.history(id, { limit: 2 }); assert.equal(new URL(h.calls[0].url).pathname, `/api/v1/bookings/${id}/history`); h.reply(0, { items: rows, total: 3, page: 1, limit: 2 }); const result = await pending; frozen(result); assert.equal(result.total, 3); assert.equal(result.items[0].toStatus, 'CONFIRMED'); assert.equal('actorId' in result.items[0], false);
  for (const bad of [rows.toReversed(), [rows[0], rows[0]], [event({ toStatus: 'COMPLETED' })], [event({ occurredAt: '2062-02-30T00:00:00.000Z' })], [event({ fromStatus: 'started' })]]) assert.throws(() => h.contract.bookingStatusPage({ items: bad, total: bad.length, page: 1, limit: 20 }, h.contract.bookingPageQuery()), e => e.status === 502);
});
test('detail identity mismatches409; Guest/stale captured owner/expired grant/abort cannot dispatch any private read', async () => {
  const guest = setup({ guest: true }), id = randomUUID(); for (const call of [() => guest.api.list(), () => guest.api.detail(id), () => guest.api.history(id)]) await assert.rejects(call(), e => e.status === 403); assert.equal(guest.calls.length, 0);
  const h = setup(), lease = h.client.captureApiSession(); h.client.replaceApiSession(session()); await assert.rejects(h.api.list({}, lease), e => e.name === 'SessionChangedError'); assert.equal(h.calls.length, 0);
  const expiring = session(); expiring.scopes[0].expiresAt = new Date(h.now + 10).toISOString(); h.client.replaceApiSession(expiring); h.advance(11); await assert.rejects(h.api.detail(id), e => e.status === 403); assert.equal(h.calls.length, 0);
  h.client.replaceApiSession(session()); const signal = new AbortController(); signal.abort(); await assert.rejects(h.api.history(id, {}, undefined, { signal: signal.signal }), e => e.status === 0); assert.equal(h.calls.length, 0);
  const pending = h.api.detail(id); h.reply(0, detail()); await assert.rejects(pending, e => e.status === 409);
});
test('buffered private success and error cannot cross reauthentication, mutable caller lease, expired grant or abort', async () => {
  for (const method of ['list', 'detail', 'history']) for (const race of ['session', 'grant', 'abort']) for (const status of [200, 429]) {
    const h = setup(), row = detail(), owner = session(); if (race === 'grant') owner.scopes[0].expiresAt = new Date(h.now + 10).toISOString(); h.client.replaceApiSession(owner);
    const lease = { ...h.client.captureApiSession() }, controller = new AbortController(), options = { signal: controller.signal };
    const pending = method === 'list' ? h.api.list({}, lease, options) : method === 'detail' ? h.api.detail(row.id, lease, options) : h.api.history(row.id, {}, lease, options);
    if (race === 'session') { h.client.replaceApiSession(session()); Object.assign(lease, h.client.captureApiSession()); } else if (race === 'grant') h.advance(11); else controller.abort();
    h.reply(0, status === 429 ? { message: 'TEST ONLY old rate limit' } : method === 'list' ? page([row]) : method === 'detail' ? row : { items: [event()], total: 1, page: 1, limit: 20 }, status, { 'Retry-After': '2' });
    await assert.rejects(pending, e => race === 'session' ? e.name === 'SessionChangedError' : e.status === (race === 'grant' ? 403 : 0)); assert.equal(h.calls.length, 1);
  }
});
test('current HTTP403/404/409/429/5xx/network errors remain failures without empty-success, automatic retries or fallback catalogue', async () => {
  for (const method of ['list', 'detail', 'history']) for (const status of [403, 404, 409, 429, 503]) {
    const h = setup(), id = randomUUID(), pending = method === 'list' ? h.api.list() : h.api[method](id); h.reply(0, { message: 'TEST ONLY error' }, status, { 'Retry-After': '2' }); await assert.rejects(pending, e => e.status === status && (status !== 429 || e.retryAfterMs === 2000)); assert.equal(h.calls.length, 1);
  }
  const h = setup(), pending = h.api.list(); h.calls[0].reject(Error('PRIVATE network')); await assert.rejects(pending, e => e.status === 0 && !e.message.includes('PRIVATE')); assert.equal(h.calls.length, 1);
});
