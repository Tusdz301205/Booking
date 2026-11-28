const { test } = require('node:test'), assert = require('node:assert/strict'), { randomUUID } = require('node:crypto');
const { setup, session } = require('./booking-change-fixture.cjs');
const input = () => ({ requestType: 'CANCEL', expectedBookingVersion: 0, reason: ' TEST ONLY hu\u0309y li\u0323ch ' });
const reschedule = () => ({ ...input(), requestType: 'RESCHEDULE', proposedStartAt: '2062-01-02T09:00:00+07:00', proposedStaffId: randomUUID() });
const receipt = bookingId => ({ id: randomUUID(), bookingId, resultVersion: 1 });
const matches = (outcome, status) => error => error.name === 'BookingChangeError' && error.outcome === outcome && error.status === status;
const plain = value => JSON.parse(JSON.stringify(value)), settle = () => new Promise(resolve => setImmediate(resolve));

test('explicit cancel request captures immutable canonical reason/version/Booking and one secure key, returns minimal correlated receipt without guessing approval', async () => {
  const h = setup(), id = randomUUID(), supplied = input(), attempt = h.api.prepare(id.toUpperCase(), supplied); supplied.reason = 'MUTATED'; supplied.expectedBookingVersion = 9;
  assert.equal(Object.isFrozen(attempt), true); assert.equal(Object.isFrozen(attempt.input), true); assert.equal(attempt.ownerUserId, h.client.getApiSession().user.id); assert.equal(h.calls.length, 0); assert.equal(h.keys, 1); assert.match(attempt.key, /^mobile-change-[0-9a-f-]{36}$/);
  const pending = h.api.submit(attempt), call = h.calls[0]; assert.equal(new URL(call.url).pathname, `/api/v1/bookings/${id}/change-requests`); assert.equal(call.init.method, 'POST'); assert.equal(call.init.credentials, 'omit'); assert.equal(call.init.headers.has('Cookie'), false); assert.equal(call.init.headers.get('Authorization'), 'Bearer TEST ONLY ACCESS'); assert.equal(call.init.headers.get('Idempotency-Key'), attempt.key);
  assert.deepEqual(JSON.parse(call.init.body), { requestType: 'CANCEL', expectedBookingVersion: 0, reason: input().reason.normalize('NFC').trim() }); const row = receipt(id); h.reply(0, { ...row, status: 'APPROVED', requestedById: 'PRIVATE' }); const result = await pending; assert.deepEqual(plain(result), row); assert.equal(Object.isFrozen(result), true); assert.equal('status' in result, false); assert.equal(h.calls.length, 1);
});

test('reschedule captures explicit-offset UTC proposal with optional normalized Staff; never sends proposed end/time/price or inferred assignment', async () => {
  const h = setup(), id = randomUUID(), supplied = reschedule(), staff = supplied.proposedStaffId; supplied.proposedStaffId = staff.toUpperCase();
  const attempt = h.api.prepare(id, supplied); supplied.proposedStartAt = '2062-05-01T00:00:00Z'; assert.equal(attempt.input.proposedStartAt, '2062-01-02T02:00:00.000Z'); assert.equal(attempt.input.proposedStaffId, staff);
  const pending = h.api.submit(attempt); assert.deepEqual(JSON.parse(h.calls[0].init.body), { expectedBookingVersion: 0, reason: input().reason.normalize('NFC').trim(), requestType: 'RESCHEDULE', proposedStartAt: '2062-01-02T02:00:00.000Z', proposedStaffId: staff }); h.reply(0, receipt(id)); await pending;
  const { proposedStaffId, ...omitted } = reschedule(); const noStaff = h.api.prepare(id, omitted); assert.equal('proposedStaffId' in noStaff.input, false); assert.equal(h.calls.length, 1);
});

test('invalid or retired command fields, wrong types, invalid calendar/offset, cancelled proposals and authority injection reject before key generation or I/O', () => {
  const h = setup(), id = randomUUID();
  for (const value of [null, {}, { ...input(), requestType: 'CHAT' }, { ...input(), requestType: 'STAFF_CHANGE' }, { ...input(), reason: '' }, { ...input(), reason: ' \n ' }, { ...input(), reason: null }, { ...input(), reason: 'x'.repeat(1001) }, { ...input(), expectedBookingVersion: -1 }, { ...input(), expectedBookingVersion: 2147483647 }, { ...input(), expectedBookingVersion: 0.1 }, { ...input(), expectedBookingVersion: '0' }, ...['customerId', 'bookingId', 'status', 'idempotencyKey', 'expectedVersion', 'proposedStartAt', 'proposedStaffId'].map(key => ({ ...input(), [key]: randomUUID() })), { ...reschedule(), proposedEndAt: '2062-01-02T02:05:00Z' }, { ...reschedule(), proposedStaffId: null }, { ...reschedule(), proposedStaffId: '../staff' }, { ...reschedule(), price: '0' }]) assert.throws(() => h.api.prepare(id, value), matches('NOT_SENT', 400));
  for (const proposedStartAt of [undefined, null, '', '2062-01-02', '2062-01-02T09:00:00', '2062-02-30T09:00:00Z', '2062-01-02T24:00:00Z', '2062-01-02T09:60:00Z', '2062-01-02T09:00:60Z', '2062-01-02T09:00:00+24:00', '2062-01-02T09:00:00+07:60', '9999-12-31T23:59:59-23:59']) assert.throws(() => h.api.prepare(id, { ...reschedule(), proposedStartAt }), matches('NOT_SENT', 400));
  assert.throws(() => h.api.prepare('../bookings', input()), matches('NOT_SENT', 400)); assert.equal(h.keys, 0); assert.equal(h.calls.length, 0);
});

test('Unicode reason1000 and version0/max boundaries remain exact; valid leap date and offset milliseconds canonicalize without local-clock permission guesses', () => {
  const h = setup(), id = randomUUID(); for (const expectedBookingVersion of [0, 2147483646]) { const attempt = h.api.prepare(id, { ...input(), expectedBookingVersion, reason: '😀'.repeat(1000) }); assert.equal(attempt.input.expectedBookingVersion, expectedBookingVersion); assert.equal(attempt.input.reason, '😀'.repeat(1000)); }
  const attempt = h.api.prepare(id, { ...reschedule(), proposedStartAt: '2064-02-29T23:59:59.1-02:30' }); assert.equal(attempt.input.proposedStartAt, '2064-03-01T02:29:59.100Z'); assert.equal(h.calls.length, 0);
});

test('Guest/expired grant and secure crypto failures never dispatch or mint a fallback key; only authentic prepared handles may submit', async () => {
  const guest = setup({ guest: true }); assert.throws(() => guest.api.prepare(randomUUID(), input()), matches('NOT_SENT', 403)); assert.equal(guest.keys, 0);
  for (const crypto of [() => { throw Error('PRIVATE crypto'); }, () => 'not-secure', () => '00000000-4000-1000-8000-000000000001']) { const h = setup({ crypto }); assert.throws(() => h.api.prepare(randomUUID(), input()), error => matches('NOT_SENT', 0)(error) && !error.message.includes('PRIVATE')); assert.equal(h.calls.length, 0); }
  const h = setup(), owner = session(); owner.scopes[0].expiresAt = new Date(h.now + 10).toISOString(); h.client.replaceApiSession(owner); h.advance(10); assert.throws(() => h.api.prepare(randomUUID(), input()), matches('NOT_SENT', 403)); assert.equal(h.keys, 0);
  h.client.replaceApiSession(session()); const attempt = h.api.prepare(randomUUID(), input()); for (const forged of [{ ...attempt }, plain(attempt), undefined, null]) await assert.rejects(h.api.submit(forged), matches('NOT_SENT', 400)); assert.equal(h.calls.length, 0);
});

test('current definitive4xx preserve errors and RetryAfter with no automatic retry or follow-up read', async () => {
  for (const status of [400, 403, 404, 409, 422, 429]) { const h = setup(), pending = h.api.submit(h.api.prepare(randomUUID(), input())); h.reply(0, { message: 'TEST ONLY server rejection' }, status, { 'Retry-After': '3' }); await assert.rejects(pending, error => matches('REJECTED', status)(error) && (status !== 429 || error.retryAfterMs === 3000)); assert.equal(h.calls.length, 1); assert.equal(h.keys, 1); }
});

test('network/5xx/lost body/malformed or uncorrelated receipt are UNKNOWN, and a later failure cannot erase previous uncertainty', async () => {
  for (const kind of ['network', '500', '503', 'body', 'json', 'id', 'booking', 'version']) {
    const h = setup(), id = randomUUID(), attempt = h.api.prepare(id, input()), pending = h.api.submit(attempt);
    if (kind === 'network') h.calls[0].reject(Error('PRIVATE network')); else if (kind === 'body') h.calls[0].resolve({ status: 201, ok: true, headers: new Headers(), text: async () => { throw Error('PRIVATE body'); } }); else if (kind === 'json') h.calls[0].resolve(new Response('bad JSON', { status: 201 })); else if (kind === '500' || kind === '503') h.reply(0, {}, +kind); else h.reply(0, { ...receipt(id), ...(kind === 'id' ? { id: 'bad' } : kind === 'booking' ? { bookingId: randomUUID() } : { resultVersion: 0 }) });
    await assert.rejects(pending, error => error.outcome === 'UNKNOWN' && !error.message.includes('PRIVATE')); assert.equal(h.calls.length, 1);
    const retry = h.api.submit(attempt); h.reply(1, {}, 409); await assert.rejects(retry, matches('UNKNOWN', 409)); assert.equal(h.calls[1].init.body, h.calls[0].init.body); assert.equal(h.calls[1].init.headers.get('Idempotency-Key'), attempt.key); assert.equal(h.keys, 1);
  }
});

test('uncertain attempt survives Guest, other Customer and pre-aborted replay without sending; same Customer reauthentication explicitly replays unchanged command then settles receipt', async () => {
  const h = setup(), owner = h.client.getApiSession(), id = randomUUID(), attempt = h.api.prepare(id, input()); let pending = h.api.submit(attempt); h.calls[0].reject(Error('TEST ONLY lost')); await assert.rejects(pending, matches('UNKNOWN', 0));
  h.client.clearApiSession(); await assert.rejects(h.api.submit(attempt), matches('UNKNOWN', 403)); h.client.replaceApiSession(session()); await assert.rejects(h.api.submit(attempt), matches('UNKNOWN', 401)); assert.equal(h.calls.length, 1);
  h.client.replaceApiSession({ ...owner, sessionId: randomUUID(), accessToken: 'TEST ONLY NEW SESSION' }); const abort = new AbortController(); abort.abort(); await assert.rejects(h.api.submit(attempt, { signal: abort.signal }), matches('UNKNOWN', 0)); assert.equal(h.calls.length, 1);
  pending = h.api.submit(attempt); assert.equal(h.calls[1].init.body, h.calls[0].init.body); assert.equal(h.calls[1].init.headers.get('Idempotency-Key'), h.calls[0].init.headers.get('Idempotency-Key')); assert.equal(h.calls[1].init.headers.get('Authorization'), 'Bearer TEST ONLY NEW SESSION'); const row = receipt(id); h.reply(1, row); assert.deepEqual(plain(await pending), row);
  await assert.rejects(h.api.submit(attempt, { signal: abort.signal }), matches('NOT_SENT', 0)); assert.equal(h.keys, 1);
});

test('post-dispatch current lease/expired grant/abort fence both success and obsolete429, while fresh unsent failures stay NOT_SENT', async () => {
  for (const race of ['session', 'grant', 'abort']) for (const status of [201, 429]) {
    const h = setup(), id = randomUUID(), owner = session(); if (race === 'grant') { owner.scopes[0].expiresAt = new Date(h.now + 10).toISOString(); h.client.replaceApiSession(owner); }
    const attempt = h.api.prepare(id, input()), controller = new AbortController(), pending = h.api.submit(attempt, { signal: controller.signal }); if (race === 'session') h.client.replaceApiSession(session()); else if (race === 'grant') h.advance(11); else controller.abort();
    h.reply(0, status === 201 ? receipt(id) : { message: 'PRIVATE old429' }, status, { 'Retry-After': '3' }); await assert.rejects(pending, error => matches('UNKNOWN', race === 'session' ? 401 : race === 'grant' ? 403 : 0)(error) && error.retryAfterMs === undefined && !error.message.includes('PRIVATE')); assert.equal(h.calls.length, 1);
  }
  const h = setup(), attempt = h.api.prepare(randomUUID(), input()); h.client.replaceApiSession(session()); await assert.rejects(h.api.submit(attempt), matches('NOT_SENT', 401)); assert.equal(h.calls.length, 0);
});

test('same-owner central401 token renewal resends exactly the original request key/body without changing expected Booking version', async () => {
  const h = setup(), id = randomUUID(), current = h.client.getApiSession(); let renewals = 0; h.client.setApiRefreshHandler(async () => { renewals++; return { ...current, accessToken: 'TEST ONLY RENEWED', refreshToken: 'TEST ONLY ROTATED' }; });
  const attempt = h.api.prepare(id, reschedule()), pending = h.api.submit(attempt); h.reply(0, {}, 401); await settle(); assert.equal(renewals, 1); assert.equal(h.calls.length, 2); assert.equal(h.calls[1].init.body, h.calls[0].init.body); assert.equal(h.calls[1].init.headers.get('Idempotency-Key'), attempt.key); assert.equal(h.calls[1].init.headers.get('Authorization'), 'Bearer TEST ONLY RENEWED'); h.reply(1, receipt(id)); await pending; assert.equal(h.keys, 1);
});

test('central401 logout/rejected renewal remains UNKNOWN and two explicit concurrent submissions retain one command identity', async () => {
  const h = setup(), attempt = h.api.prepare(randomUUID(), input()); h.client.setApiRefreshHandler(async () => { h.client.clearApiSession(); throw Error('PRIVATE renewal'); }); const pending = h.api.submit(attempt); h.reply(0, {}, 401); await assert.rejects(pending, error => error.outcome === 'UNKNOWN' && !error.message.includes('PRIVATE')); assert.equal(h.calls.length, 1);
  const next = setup(), id = randomUUID(), command = next.api.prepare(id, input()), one = next.api.submit(command), two = next.api.submit(command), row = receipt(id); assert.equal(next.calls.length, 2); assert.equal(next.calls[0].init.body, next.calls[1].init.body); assert.equal(next.calls[0].init.headers.get('Idempotency-Key'), next.calls[1].init.headers.get('Idempotency-Key')); next.reply(0, row); next.reply(1, row); assert.deepEqual(plain(await one), plain(await two)); assert.equal(next.keys, 1);
});
