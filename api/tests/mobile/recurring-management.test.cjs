const { test } = require('node:test'), assert = require('node:assert/strict'), { randomUUID } = require('node:crypto');
const { setup, plan, receipt, session } = require('./recurring-management-fixture.cjs');
const plain = value => JSON.parse(JSON.stringify(value)), body = () => ({ expectedVersion: 1, reason: ' TEST ONLY hủy lần hẹn ' });
const page = (items, total = items.length, page = 1, limit = 20) => ({ items, total, page, limit });
const matches = (outcome, status) => error => error.name === 'RecurringManagementError' && error.outcome === outcome && error.status === status;
const settle = () => new Promise(resolve => setImmediate(resolve));
function frozen(value) { if (value && typeof value === 'object') { assert.equal(Object.isFrozen(value), true); Object.values(value).forEach(frozen); } }

test('own list is one bounded status-filtered GET containing complete immutable plan occurrences without private fields, pricing or catalogue fanout', async () => {
  const h = setup(), row = plan(), pending = h.api.list({ status: 'ACTIVE', page: 2, limit: 1 }); assert.equal(h.calls.length, 1); const call = h.calls[0], url = new URL(call.url);
  assert.equal(url.pathname, '/api/v1/recurring/mine'); assert.deepEqual(Object.fromEntries(url.searchParams), { page: '2', limit: '1', status: 'ACTIVE' }); assert.equal(call.init.method, 'GET'); assert.equal(call.init.credentials, 'omit'); assert.equal(call.init.headers.get('Authorization'), 'Bearer TEST ONLY ACCESS'); assert.equal(call.init.headers.has('Cookie'), false);
  h.reply(0, page([row], 2, 2, 1)); const result = await pending; frozen(result); assert.equal(result.items[0].occurrences.length, 3); assert.equal(JSON.stringify(result).includes('STRIP_PRIVATE'), false); assert.equal('totalEstimatedAmount' in result.items[0], false); assert.equal('available' in result.items[0].branch, false); assert.equal(h.calls.length, 1);
});
test('detail keeps original anchor policy and current actual occurrence times/statuses after reschedule, even for cancelled plans', async () => {
  const h = setup(), row = plan(); row.status = 'CANCELLED'; row.occurrences[0].startAt = '2062-04-02T03:00:00.000Z'; row.occurrences[0].endAt = '2062-04-02T03:10:00.000Z'; row.occurrences[0].status = 'CHECKED_IN'; row.occurrences[1].status = 'CANCELLED'; row.occurrences[2].status = 'CONFIRMED';
  const pending = h.api.detail(row.id.toUpperCase()); h.reply(0, row); const result = await pending; frozen(result); assert.equal(result.status, 'CANCELLED'); assert.equal(result.occurrences[0].startAt, row.occurrences[0].startAt); assert.deepEqual(Array.from(result.occurrences, item => item.status), ['CHECKED_IN', 'CANCELLED', 'CONFIRMED']); assert.equal(result.anchorDate, row.anchorDate); assert.equal(result.resultVersion, 1);
  const any = plan(); any.staffMode = 'ANY_AVAILABLE'; any.staffId = null; assert.equal(h.contract.recurringPlan(any).staffId, null);
});
test('invalid/private/retired filters and path IDs reject400 without dispatch; only bounded page/status accepted', async () => {
  const h = setup(); for (const input of [null, { page: null }, { page: 0 }, { page: 100001 }, { limit: 101 }, { limit: '1' }, { status: 'CREATING' }, { status: null }, { customerId: randomUUID() }, { branchId: randomUUID() }, { skipConflicts: true }]) await assert.rejects(h.api.list(input), error => error.status === 400);
  await assert.rejects(h.api.detail('../mine'), error => error.status === 400); assert.equal(h.calls.length, 0);
});
test('malformed committed plan shape, missing/duplicate/reordered occurrences and unknown Booking statuses cannot become a valid plan', () => {
  const { contract } = setup(); for (const mutate of [p => { p.status = 'CREATING'; }, p => { p.frequency = 'DAILY'; }, p => { p.staffMode = 'AUTO'; }, p => { p.staffId = null; }, p => { p.staffMode = 'ANY_AVAILABLE'; }, p => { p.timezone = 'UTC'; }, p => { p.anchorDate = '2062-02-30T00:00:00.000Z'; }, p => { p.anchorDate = '2062-01-31T01:00:00.000Z'; }, p => { p.preferredMinute = 1440; }, p => { p.occurrenceCount = 13; }, p => { p.resultVersion = 0; }, p => { p.occurrences.pop(); }, p => { p.occurrences.reverse(); }, p => { p.occurrences[1].bookingId = p.occurrences[0].bookingId; }, p => { p.occurrences[0].status = 'upcoming'; }, p => { p.occurrences[0].version = -1; }, p => { p.occurrences[0].endAt = p.occurrences[0].startAt; }]) { const row = plan(); mutate(row); assert.throws(() => contract.recurringPlan(row), error => error.status === 502); }
});
test('pages correlate status and exact bounds/order; beyond-last-page is valid, wrong detail ID409 requires reload', async () => {
  const h = setup(), one = plan(), two = plan(); two.createdAt = '2062-01-02T00:00:00.000Z';
  for (const response of [page([one], 1, 2), page([], 1), page([one, one]), page([one, two]), page([{ ...one, status: 'PAUSED' }])]) { const pending = h.api.list({ status: 'ACTIVE' }); h.reply(h.calls.length - 1, response); await assert.rejects(pending, error => error.status === 502); }
  let pending = h.api.list({ page: 3, limit: 1 }); h.reply(h.calls.length - 1, page([], 1, 3, 1)); assert.equal((await pending).total, 1);
  pending = h.api.detail(randomUUID()); h.reply(h.calls.length - 1, one); await assert.rejects(pending, error => error.status === 409);
});
test('pause/resume and plan cancellation capture expectedStatus/count and validate exact generated-unchanged receipt, without mutable-version or idempotency inventions', async () => {
  const h = setup(), row = plan(), pending = h.api.changeStatus(row, 'PAUSED'); row.status = 'CANCELLED'; row.occurrenceCount = 12;
  const call = h.calls[0]; assert.equal(call.init.method, 'PATCH'); assert.equal(new URL(call.url).pathname, `/api/v1/recurring/${row.id}/status`); assert.deepEqual(JSON.parse(call.init.body), { status: 'PAUSED', expectedStatus: 'ACTIVE' }); assert.equal(call.init.headers.has('Idempotency-Key'), false);
  h.reply(0, { ...receipt({ ...row, occurrenceCount: 3 }, 'PAUSED'), actorId: 'PRIVATE' }); const result = await pending; frozen(result); assert.equal(result.occurrenceCount, 3); assert.equal('actorId' in result, false);
  row.status = 'PAUSED'; row.occurrenceCount = 3; const resume = h.api.changeStatus(row, 'ACTIVE'); h.reply(1, receipt(row, 'ACTIVE')); assert.equal((await resume).status, 'ACTIVE');
  const cancel = h.api.cancel(row); assert.equal(h.calls[2].init.method, 'DELETE'); assert.equal(new URL(h.calls[2].url).pathname, `/api/v1/recurring/${row.id}`); assert.deepEqual(JSON.parse(h.calls[2].init.body), { expectedStatus: 'PAUSED' }); h.reply(2, receipt(row, 'CANCELLED')); assert.equal((await cancel).generatedBookingsUnchanged, true); assert.equal(h.calls.length, 3);
});
test('membership-bound occurrence cancellation uses separate explicit DELETE/reason/version and exact Booking receipt, including after plan cancellation', async () => {
  const h = setup(), row = plan(), target = row.occurrences[1], pending = h.api.cancelOccurrence(row.id, target.bookingId, body());
  assert.equal(new URL(h.calls[0].url).pathname, `/api/v1/recurring/${row.id}/occurrences/${target.bookingId}`); assert.equal(h.calls[0].init.method, 'DELETE'); assert.deepEqual(JSON.parse(h.calls[0].init.body), { expectedVersion: 1, reason: body().reason.trim() });
  h.reply(0, { id: target.bookingId, status: 'CANCELLED', version: 2 }); const result = await pending; assert.equal(result.id, target.bookingId); frozen(result); assert.equal(h.calls.length, 1);
  const cancelled = { ...row, status: 'CANCELLED' }, noOp = h.api.cancel(cancelled); h.reply(1, receipt(cancelled, 'CANCELLED')); assert.equal((await noOp).status, 'CANCELLED');
});
test('invalid command expectations/targets/occurrence body remain NOT_SENT; malformed sent receipts always UNKNOWN', async () => {
  const h = setup(), row = plan(); for (const expected of [{ ...row, id: 'bad' }, { ...row, status: 'CREATING' }, { ...row, occurrenceCount: 0 }, { ...row, occurrenceCount: 13 }]) await assert.rejects(h.api.cancel(expected), matches('NOT_SENT', 400));
  await assert.rejects(h.api.changeStatus(row, 'CANCELLED'), matches('NOT_SENT', 400)); await assert.rejects(h.api.cancelOccurrence(row.id, randomUUID(), { ...body(), expectedVersion: -1 }), matches('NOT_SENT', 400)); await assert.rejects(h.api.cancelOccurrence('bad', randomUUID(), body()), matches('NOT_SENT', 400)); assert.equal(h.calls.length, 0);
  for (const patch of [{ id: randomUUID() }, { status: 'ACTIVE' }, { occurrenceCount: 2 }, { generatedBookingsUnchanged: false }, { uncreatedOccurrences: 1 }]) { const pending = h.api.cancel(row); h.reply(h.calls.length - 1, { ...receipt(row, 'CANCELLED'), ...patch }); await assert.rejects(pending, matches('UNKNOWN', 502)); }
  const pending = h.api.cancelOccurrence(row.id, randomUUID(), body()); h.reply(h.calls.length - 1, { id: randomUUID(), status: 'CANCELLED', version: 2 }); await assert.rejects(pending, matches('UNKNOWN', 502));
});
test('Guest/stale/expired grant/preabort cannot read or send commands; captured mutable lease cannot retarget an outstanding action', async () => {
  const guest = setup({ guest: true }), row = plan(); await assert.rejects(guest.api.list(), error => error.status === 403); await assert.rejects(guest.api.detail(row.id), error => error.status === 403); await assert.rejects(guest.api.cancel(row), matches('NOT_SENT', 403)); assert.equal(guest.calls.length, 0);
  const h = setup(), old = h.client.captureApiSession(); h.client.replaceApiSession(session()); await assert.rejects(h.api.changeStatus(row, 'PAUSED', old), matches('NOT_SENT', 401));
  const owner = session(); owner.scopes[0].expiresAt = new Date(h.now + 10).toISOString(); h.client.replaceApiSession(owner); h.advance(11); await assert.rejects(h.api.cancel(row), matches('NOT_SENT', 403));
  h.client.replaceApiSession(session()); const controller = new AbortController(); controller.abort(); await assert.rejects(h.api.cancelOccurrence(row.id, randomUUID(), body(), undefined, { signal: controller.signal }), matches('NOT_SENT', 0)); assert.equal(h.calls.length, 0);
});
test('private buffered success or old429 never crosses session/grant/abort; commands retain UNKNOWN and reads discard private data/errors', async () => {
  for (const operation of ['list', 'detail', 'changeStatus', 'cancel', 'cancelOccurrence']) for (const race of ['session', 'grant', 'abort']) for (const status of [200, 429]) {
    const h = setup(), row = plan(), owner = session(); if (race === 'grant') owner.scopes[0].expiresAt = new Date(h.now + 10).toISOString(); h.client.replaceApiSession(owner);
    const lease = { ...h.client.captureApiSession() }, controller = new AbortController(), options = { signal: controller.signal }, target = row.occurrences[0];
    const pending = operation === 'list' ? h.api.list({}, lease, options) : operation === 'detail' ? h.api.detail(row.id, lease, options) : operation === 'changeStatus' ? h.api.changeStatus(row, 'PAUSED', lease, options) : operation === 'cancel' ? h.api.cancel(row, lease, options) : h.api.cancelOccurrence(row.id, target.bookingId, body(), lease, options);
    if (race === 'session') { h.client.replaceApiSession(session()); Object.assign(lease, h.client.captureApiSession()); } else if (race === 'grant') h.advance(11); else controller.abort();
    h.reply(0, status === 429 ? { message: 'PRIVATE stale rate limit' } : operation === 'list' ? page([row]) : operation === 'detail' ? row : operation === 'cancelOccurrence' ? { id: target.bookingId, status: 'CANCELLED', version: 2 } : receipt(row, operation === 'changeStatus' ? 'PAUSED' : 'CANCELLED'), status, { 'Retry-After': '3' });
    const expected = race === 'session' ? 401 : race === 'grant' ? 403 : 0; await assert.rejects(pending, error => error.status === expected && !error.message.includes('PRIVATE') && error.retryAfterMs === undefined && (['list', 'detail'].includes(operation) || error.outcome === 'UNKNOWN')); assert.equal(h.calls.length, 1);
  }
});
test('current server403/404/409/429 remain read failures or rejected commands; transport5xx remain UNKNOWN without automatic replay or false empty', async () => {
  for (const operation of ['list', 'detail', 'changeStatus', 'cancel', 'cancelOccurrence']) for (const status of [403, 404, 409, 429, 503]) {
    const h = setup(), row = plan(), pending = operation === 'list' ? h.api.list() : operation === 'detail' ? h.api.detail(row.id) : operation === 'changeStatus' ? h.api.changeStatus(row, 'PAUSED') : operation === 'cancel' ? h.api.cancel(row) : h.api.cancelOccurrence(row.id, row.occurrences[0].bookingId, body());
    h.reply(0, { message: 'TEST ONLY error' }, status, { 'Retry-After': '3' }); await assert.rejects(pending, error => error.status === status && (status !== 429 || error.retryAfterMs === 3000) && (['list', 'detail'].includes(operation) || error.outcome === (status < 500 ? 'REJECTED' : 'UNKNOWN'))); assert.equal(h.calls.length, 1);
  }
});
test('same-owner central401 renewal reuses exact expected-status/body under renewed bearer; network mutation remains UNKNOWN without automatic read', async () => {
  const h = setup(), row = plan(), owner = h.client.getApiSession(); h.client.setApiRefreshHandler(async () => ({ ...owner, accessToken: 'TEST ONLY RENEWED', refreshToken: 'TEST ONLY ROTATED' }));
  const pending = h.api.changeStatus(row, 'PAUSED'); h.reply(0, { message: 'TEST ONLY expired access' }, 401); await settle(); assert.equal(h.calls.length, 2); assert.equal(h.calls[1].init.body, h.calls[0].init.body); assert.equal(h.calls[1].init.headers.get('Authorization'), 'Bearer TEST ONLY RENEWED'); h.reply(1, receipt(row, 'PAUSED')); assert.equal((await pending).status, 'PAUSED');
  const failing = setup(), sent = failing.api.cancel(plan()); failing.calls[0].reject(Error('PRIVATE network')); await assert.rejects(sent, error => matches('UNKNOWN', 0)(error) && !error.message.includes('PRIVATE')); assert.equal(failing.calls.length, 1);
});
