const { test } = require('node:test'), assert = require('node:assert/strict'), { randomUUID } = require('node:crypto');
const { setup, session } = require('./booking-cancellation-fixture.cjs');
const input = () => ({ expectedVersion: 2, reason: ' TEST ONLY hu\u0309y li\u0323ch ' });
const receipt = (id, version = 3) => ({ id, status: 'CANCELLED', version });
const matches = (outcome, status) => error => error.name === 'BookingCancellationError' && error.outcome === outcome && error.status === status;
const settle = () => new Promise(resolve => setImmediate(resolve));

test('one explicit cancel sends canonical immutable body and current Customer bearer, minimal correlated frozen receipt without keys or follow-up reads', async () => {
  const h = setup(), id = randomUUID(), supplied = input(), pending = h.api.cancel(id.toUpperCase(), supplied); supplied.reason = 'MUTATED'; supplied.expectedVersion = 9;
  assert.equal(h.calls.length, 1); const call = h.calls[0]; assert.equal(new URL(call.url).pathname, `/api/v1/bookings/${id}/cancel`); assert.equal(call.init.method, 'POST'); assert.equal(call.init.credentials, 'omit');
  assert.equal(call.init.headers.get('Authorization'), 'Bearer TEST ONLY ACCESS'); assert.equal(call.init.headers.has('Cookie'), false); assert.equal(call.init.headers.has('Idempotency-Key'), false);
  assert.deepEqual(JSON.parse(call.init.body), { expectedVersion: 2, reason: input().reason.normalize('NFC').trim() }); h.reply(0, { ...receipt(id), actorId: 'PRIVATE' });
  const result = await pending; assert.deepEqual(JSON.parse(JSON.stringify(result)), receipt(id)); assert.equal(Object.isFrozen(result), true); assert.deepEqual(Object.keys(h.api), ['cancel']); assert.equal(h.calls.length, 1);
});
test('unknown fields, missing/empty/overlong reasons, bad UUID/version/retired operation reject NOT_SENT400 before I/O', async () => {
  const h = setup(), id = randomUUID(); for (const body of [null, {}, { ...input(), reason: null }, { ...input(), reason: '' }, { ...input(), reason: ' \n ' }, { ...input(), reason: 'a'.repeat(1001) }, { ...input(), expectedVersion: -1 }, { ...input(), expectedVersion: 2147483647 }, { ...input(), expectedVersion: 1.1 }, { ...input(), expectedVersion: '2' }, { ...input(), status: 'CANCELLED' }, { ...input(), customerId: randomUUID() }, { ...input(), bookingServiceId: randomUUID() }, { ...input(), idempotencyKey: 'FAKE' }]) await assert.rejects(h.api.cancel(id, body), matches('NOT_SENT', 400));
  await assert.rejects(h.api.cancel('../mine', input()), matches('NOT_SENT', 400)); assert.equal(h.calls.length, 0);
});
test('reason accepts Backend1000 Unicode characters and canonical NFC; boundary versions0/max roundtrip exactly', async () => {
  const h = setup(); for (const version of [0, 2147483646]) { const id = randomUUID(), pending = h.api.cancel(id, { expectedVersion: version, reason: '😀'.repeat(1000) }); assert.equal(JSON.parse(h.calls.at(-1).init.body).reason, '😀'.repeat(1000)); h.reply(h.calls.length - 1, receipt(id, version + 1)); assert.equal((await pending).version, version + 1); }
  const normalized = h.contract.bookingCancellationInput(input()); assert.equal(Object.isFrozen(normalized), true); assert.equal(normalized.reason, 'TEST ONLY hủy lịch');
});
test('Guest, stale lease, expired Customer grant and pre-aborted request remain NOT_SENT with zero transport calls', async () => {
  const guest = setup({ guest: true }); await assert.rejects(guest.api.cancel(randomUUID(), input()), matches('NOT_SENT', 403)); assert.equal(guest.calls.length, 0);
  const h = setup(), lease = h.client.captureApiSession(); h.client.replaceApiSession(session()); await assert.rejects(h.api.cancel(randomUUID(), input(), lease), matches('NOT_SENT', 401));
  const owner = session(); owner.scopes[0].expiresAt = new Date(h.now + 10).toISOString(); h.client.replaceApiSession(owner); h.advance(11); await assert.rejects(h.api.cancel(randomUUID(), input()), matches('NOT_SENT', 403));
  h.client.replaceApiSession(session()); const controller = new AbortController(); controller.abort(); await assert.rejects(h.api.cancel(randomUUID(), input(), undefined, { signal: controller.signal }), matches('NOT_SENT', 0)); assert.equal(h.calls.length, 0);
});
test('receipt identity, exact version increment and whole Booking CANCELLED status are required; malformed success is UNKNOWN, never false rejection', async () => {
  const h = setup(); for (const patch of [{ id: randomUUID() }, { status: 'CONFIRMED' }, { status: 'cancelled' }, { version: 2 }, { version: 4 }, { version: '3' }, { version: -1 }, { version: 2147483648 }]) { const id = randomUUID(), pending = h.api.cancel(id, input()); h.reply(h.calls.length - 1, { ...receipt(id), ...patch }); await assert.rejects(pending, matches('UNKNOWN', 502)); }
  const pending = h.api.cancel(randomUUID(), input()); h.calls.at(-1).resolve(new Response('not JSON', { status: 200 })); await assert.rejects(pending, matches('UNKNOWN', 502));
});
test('current server400/403/404/409/422/429 are definitive REJECTED, RetryAfter retained with no automatic command or read replay', async () => {
  for (const status of [400, 403, 404, 409, 422, 429]) { const h = setup(), pending = h.api.cancel(randomUUID(), input()); h.reply(0, { message: 'TEST ONLY server rejection' }, status, { 'Retry-After': '3' }); await assert.rejects(pending, error => matches('REJECTED', status)(error) && (status !== 429 || error.retryAfterMs === 3000)); assert.equal(h.calls.length, 1); }
});
test('network/5xx/failed response-body delivery after dispatch are UNKNOWN without leaking transport details or automatically retrying', async () => {
  for (const kind of ['network', '500', '503', 'body']) { const h = setup(), pending = h.api.cancel(randomUUID(), input()); if (kind === 'network') h.calls[0].reject(Error('PRIVATE network')); else if (kind === 'body') h.calls[0].resolve({ status: 200, ok: true, headers: new Headers(), text: async () => { throw Error('PRIVATE body'); } }); else h.reply(0, { message: 'PRIVATE server' }, +kind);
    await assert.rejects(pending, error => matches('UNKNOWN', kind === 'network' || kind === 'body' ? 0 : +kind)(error) && !error.message.includes('PRIVATE')); assert.equal(h.calls.length, 1);
  }
});
test('dispatched success or old429 cannot cross reauthentication, caller-mutated lease, grant expiry or abort; all discarded results remain UNKNOWN', async () => {
  for (const race of ['session', 'grant', 'abort']) for (const status of [200, 429]) {
    const h = setup(), owner = session(), id = randomUUID(); if (race === 'grant') owner.scopes[0].expiresAt = new Date(h.now + 10).toISOString(); h.client.replaceApiSession(owner);
    const lease = { ...h.client.captureApiSession() }, controller = new AbortController(), pending = h.api.cancel(id, input(), lease, { signal: controller.signal });
    if (race === 'session') { h.client.replaceApiSession(session()); Object.assign(lease, h.client.captureApiSession()); } else if (race === 'grant') h.advance(11); else controller.abort();
    h.reply(0, status === 200 ? receipt(id) : { message: 'PRIVATE old rejection' }, status, { 'Retry-After': '3' });
    await assert.rejects(pending, error => matches('UNKNOWN', race === 'session' ? 401 : race === 'grant' ? 403 : 0)(error) && !error.message.includes('PRIVATE') && error.retryAfterMs === undefined); assert.equal(h.calls.length, 1);
  }
});
test('a same-owner central401 token renewal resends only unchanged version/reason under renewed bearer, not a new cancellation/version/key', async () => {
  const h = setup(), id = randomUUID(), current = h.client.getApiSession(); let renewals = 0;
  h.client.setApiRefreshHandler(async () => { renewals++; return { ...current, accessToken: 'TEST ONLY RENEWED', refreshToken: 'TEST ONLY ROTATED' }; });
  const pending = h.api.cancel(id, input()); h.reply(0, { message: 'TEST ONLY expired access' }, 401); await settle(); assert.equal(h.calls.length, 2); assert.equal(renewals, 1); assert.equal(h.calls[1].init.headers.get('Authorization'), 'Bearer TEST ONLY RENEWED'); assert.equal(h.calls[0].init.body, h.calls[1].init.body); assert.equal(h.calls[1].init.headers.has('Idempotency-Key'), false); h.reply(1, receipt(id)); assert.equal((await pending).version, 3);
});
test('central401 logout or rejected renewal after dispatch remains UNKNOWN and never becomes a false not-sent cancellation', async () => {
  const h = setup(), pending = h.api.cancel(randomUUID(), input()); h.reply(0, { message: 'TEST ONLY expired session' }, 401); await assert.rejects(pending, matches('UNKNOWN', 401)); assert.equal(h.client.getApiSession(), null); assert.equal(h.calls.length, 1);
  const other = setup(); other.client.setApiRefreshHandler(async () => { other.client.replaceApiSession(session()); return other.client.getApiSession(); }); const sent = other.api.cancel(randomUUID(), input()); other.reply(0, { message: 'TEST ONLY expired session' }, 401); await assert.rejects(sent, matches('UNKNOWN', 401)); assert.equal(other.calls.length, 1);
});
