const { test } = require('node:test'), assert = require('node:assert/strict'), { randomUUID } = require('node:crypto');
const { setup, counts, statuses, session } = require('./booking-stats-fixture.cjs');
const plain = value => JSON.parse(JSON.stringify(value)), settle = () => new Promise(resolve => setImmediate(resolve));
function frozen(value) { if (value && typeof value === 'object') { assert.equal(Object.isFrozen(value), true); Object.values(value).forEach(frozen); } }

test('one private stats GET returns complete minimal immutable aggregate, not a page-derived count or member details', async () => {
  const h = setup(), pending = h.api.get(); assert.equal(h.calls.length, 1); const call = h.calls[0], url = new URL(call.url); assert.equal(url.pathname, '/api/v1/users/me/booking-stats'); assert.equal(url.search, ''); assert.equal(call.init.method, 'GET'); assert.equal(call.init.credentials, 'omit'); assert.equal(call.init.headers.get('Authorization'), 'Bearer TEST ONLY ACCESS'); assert.equal(call.init.headers.has('Cookie'), false);
  const body = counts({}, { PENDING: 23, CHECKED_IN: 1, COMPLETED: 8, CANCELLED: 3, NO_SHOW: 2 }); body.customerId = 'PRIVATE'; body.filters.privateEmail = 'PRIVATE'; h.reply(0, body); const result = await pending; frozen(result); assert.equal(result.totalBookings, 37); assert.equal(result.byStatus.PENDING, 23); assert.equal(Object.keys(result.byStatus).length, 8); assert.equal(JSON.stringify(result).includes('PRIVATE'), false); assert.equal(h.calls.length, 1); assert.deepEqual(Object.keys(h.api), ['get']);
});
test('filters canonically normalize offset dates/UUID and echo exact requested scope without paging or tab fields', async () => {
  const h = setup(), branchId = randomUUID(), query = { from: '2062-01-01T00:00:00+07:00', to: '2062-02-01T00:00:00+07:00', branchId: branchId.toUpperCase(), status: 'CANCELLED' }, pending = h.api.get(query);
  const url = new URL(h.calls[0].url), canonical = { from: '2061-12-31T17:00:00.000Z', to: '2062-01-31T17:00:00.000Z', branchId, status: 'CANCELLED' }; assert.deepEqual(Object.fromEntries(url.searchParams), canonical); query.status = 'COMPLETED';
  h.reply(0, counts(canonical, { CANCELLED: 7 })); const result = await pending; assert.deepEqual(plain(result.filters), canonical); assert.equal(result.totalBookings, 7); assert.equal('page' in result, false);
});
test('only a valid complete response proves true zero, including explicit zero for every absent status', async () => {
  const h = setup(), pending = h.api.get(); h.reply(0, counts()); const result = await pending; assert.equal(result.totalBookings, 0); for (const status of statuses) assert.equal(result.byStatus[status], 0);
  for (const body of [{}, { totalBookings: 0 }, { ...counts(), byStatus: {} }, { ...counts(), filters: {} }]) { const sent = h.api.get(); h.reply(h.calls.length - 1, body); await assert.rejects(sent, error => error.status === 502); }
});
test('unsupported selectors, pagination, retired states, malformed or unpaired date ranges reject400 before I/O', async () => {
  const h = setup(); for (const query of [null, { customerId: randomUUID() }, { page: 1 }, { limit: 20 }, { tab: 'upcoming' }, { futureOnly: 'true' }, { status: 'IN_PROGRESS' }, { status: null }, { branchId: 'bad' }, { from: '2062-01-01T00:00:00Z' }, { from: '2062-01-01T00:00:00Z', to: '2062-01-01T00:00:00Z' }, { from: '2062-02-30T00:00:00Z', to: '2062-03-02T00:00:00Z' }, { from: '2062-01-01', to: '2062-02-01' }, { from: '2062-01-01T00:00:00Z', to: '2064-01-01T00:00:00Z' }]) await assert.rejects(h.api.get(query), error => error.status === 400); assert.equal(h.calls.length, 0);
});
test('missing/unknown/noninteger/negative/overflow counts, sum mismatch and wrong metric cannot become a valid aggregate', () => {
  const { contract } = setup(); for (const mutate of [r => { delete r.byStatus.PENDING; }, r => { r.byStatus.IN_PROGRESS = 0; }, r => { r.byStatus.PENDING = '1'; }, r => { r.byStatus.PENDING = -1; }, r => { r.byStatus.PENDING = 0.1; }, r => { r.totalBookings = Number.MAX_SAFE_INTEGER + 1; }, r => { r.totalBookings++; }, r => { r.byStatus.PENDING = Number.MAX_SAFE_INTEGER; r.byStatus.CONFIRMED = 1; r.totalBookings = Number.MAX_SAFE_INTEGER; }, r => { r.metric = 'Revenue'; }]) { const row = counts({}, { PENDING: 1 }); mutate(row); assert.throws(() => contract.bookingStats(row, {}), error => error.status === 502); }
  const max = counts({}, { COMPLETED: Number.MAX_SAFE_INTEGER }); assert.equal(contract.bookingStats(max, {}).totalBookings, Number.MAX_SAFE_INTEGER);
});
test('wrong nullable filter echoes or extra nonzero statuses under a status-only request fail instead of showing another scope count', () => {
  const { contract } = setup(), branchId = randomUUID(), query = contract.bookingStatsQuery({ branchId, status: 'CANCELLED', from: '2062-01-01T00:00:00Z', to: '2062-02-01T00:00:00Z' });
  for (const patch of [{ branchId: randomUUID() }, { from: null }, { to: '2062-03-01T00:00:00.000Z' }, { status: 'COMPLETED' }]) { const row = counts(query, { CANCELLED: 2 }); Object.assign(row.filters, patch); assert.throws(() => contract.bookingStats(row, query), error => error.status === 502); }
  assert.throws(() => contract.bookingStats(counts(query, { CANCELLED: 2, COMPLETED: 1 }), query), error => error.status === 502);
  const omitted = counts(); omitted.filters.branchId = branchId; assert.throws(() => contract.bookingStats(omitted, {}), error => error.status === 502);
});
test('Guest/stale Customer owner/expired grant/preabort cannot dispatch, mutable caller lease never retargets the read', async () => {
  const guest = setup({ guest: true }); await assert.rejects(guest.api.get(), error => error.status === 403); assert.equal(guest.calls.length, 0);
  const h = setup(), old = h.client.captureApiSession(); h.client.replaceApiSession(session()); await assert.rejects(h.api.get({}, old), error => error.name === 'SessionChangedError');
  const expiring = session(); expiring.scopes[0].expiresAt = new Date(h.now + 10).toISOString(); h.client.replaceApiSession(expiring); h.advance(11); await assert.rejects(h.api.get(), error => error.status === 403);
  h.client.replaceApiSession(session()); const controller = new AbortController(); controller.abort(); await assert.rejects(h.api.get({}, undefined, { signal: controller.signal }), error => error.status === 0); assert.equal(h.calls.length, 0);
});
test('held private count bodies or stale429 errors cannot cross session, scope expiry or abort and do not leak old count/cooldown', async () => {
  for (const race of ['session', 'grant', 'abort']) for (const status of [200, 429]) { const h = setup(), owner = session(); if (race === 'grant') owner.scopes[0].expiresAt = new Date(h.now + 10).toISOString(); h.client.replaceApiSession(owner);
    const lease = { ...h.client.captureApiSession() }, controller = new AbortController(), pending = h.api.get({}, lease, { signal: controller.signal });
    if (race === 'session') { h.client.replaceApiSession(session()); Object.assign(lease, h.client.captureApiSession()); } else if (race === 'grant') h.advance(11); else controller.abort();
    h.reply(0, status === 200 ? counts({}, { PENDING: 37 }) : { message: 'PRIVATE OLD RATE LIMIT' }, status, { 'Retry-After': '3' });
    await assert.rejects(pending, error => error.status === (race === 'session' ? 401 : race === 'grant' ? 403 : 0) && error.retryAfterMs === undefined && !error.message.includes('PRIVATE')); assert.equal(h.calls.length, 1);
  }
});
test('current403/404/409/429/5xx/network failures stay explicit without fake zero, all-page reads or automatic retry', async () => {
  for (const status of [403, 404, 409, 429, 503]) { const h = setup(), pending = h.api.get(); h.reply(0, { message: 'TEST ONLY error' }, status, { 'Retry-After': '3' }); await assert.rejects(pending, error => error.status === status && (status !== 429 || error.retryAfterMs === 3000)); assert.equal(h.calls.length, 1); }
  const h = setup(), pending = h.api.get(); h.calls[0].reject(Error('PRIVATE network')); await assert.rejects(pending, error => error.status === 0 && !error.message.includes('PRIVATE')); assert.equal(h.calls.length, 1);
});
test('central401 renewal reads same canonical scope under same Customer renewed token; no count cached from the previous publication', async () => {
  const h = setup(), owner = h.client.getApiSession(); h.client.setApiRefreshHandler(async () => ({ ...owner, accessToken: 'TEST ONLY RENEWED', refreshToken: 'TEST ONLY ROTATED' }));
  const pending = h.api.get({ status: 'CHECKED_IN' }); h.reply(0, { message: 'TEST ONLY expired access' }, 401); await settle(); assert.equal(h.calls.length, 2); assert.equal(h.calls[0].url, h.calls[1].url); assert.equal(h.calls[1].init.headers.get('Authorization'), 'Bearer TEST ONLY RENEWED'); h.reply(1, counts({ status: 'CHECKED_IN' }, { CHECKED_IN: 9 })); assert.equal((await pending).totalBookings, 9);
});
