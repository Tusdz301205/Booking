const { test } = require('node:test'), assert = require('node:assert/strict'), { randomUUID } = require('node:crypto');
const { load } = require('./source-harness.cjs');
const plain = value => JSON.parse(JSON.stringify(value)), settle = () => new Promise(resolve => setImmediate(resolve));
const session = () => ({ accessToken: 'TEST ONLY ACCESS', refreshToken: 'TEST ONLY REFRESH', expiresIn: 900, sessionId: randomUUID(), workspace: 'CUSTOMER',
  user: { id: randomUUID(), email: 'test@example.invalid', fullName: 'TEST ONLY Customer' }, scopes: [{ role: 'CUSTOMER', businessId: null, branchId: null }] });
const scope = () => ({ branchId: randomUUID(), businessId: randomUUID() });
const body = (input, score = 0, restriction = null) => ({ businessId: input.businessId, businessName: 'TEST ONLY Business', windowDays: 90,
  lateCancellations: score % 2, noShows: Math.floor(score / 2), score, warningLevel: score >= 3 ? 'WARNING_LEVEL_2' : score === 2 ? 'WARNING_LEVEL_1' : 'NORMAL',
  acknowledgmentRequired: score === 3 && !restriction?.active, selfBookingAllowed: !restriction?.active, restriction });
const interval = active => ({ active, startsAt: '2062-01-01T00:00:00.000Z', endsAt: '2062-01-31T00:00:00.000Z' });
function setup({ guest = false } = {}) {
  const calls = [], h = load('src/api/selfBookingPolicy.ts', { also: ['src/api/client.ts', 'src/utils/selfBookingPolicyContract.ts'], mocks: { '../config/api': { API_BASE_URL: 'https://mobile-test.invalid/api/v1' } },
    globals: { Error, fetch: (url, init) => new Promise((resolve, reject) => calls.push({ url, init, resolve, reject })) } });
  const client = h.modules['src/api/client.ts']; if (!guest) client.replaceApiSession(session());
  return { api: h.entry.selfBookingPolicyApi, client, contract: h.modules['src/utils/selfBookingPolicyContract.ts'], calls,
    reply(index, payload, status = 200, headers = {}) { calls[index].resolve(new Response(JSON.stringify(payload), { status, headers })); } };
}
test('policy is one self-scoped GET with captured Branch/Business context and minimal immutable projection, no Customer selector or private fields', async () => {
  const h = setup(), input = scope(), pending = h.api.get(input), request = h.calls[0]; assert.equal(h.calls.length, 1);
  const url = new URL(request.url); assert.equal(url.pathname, '/api/v1/bookings/self-booking-policy'); assert.deepEqual(Object.fromEntries(url.searchParams), { branchId: input.branchId });
  assert.equal(request.init.method, 'GET'); assert.equal(request.init.body, undefined); assert.equal(request.init.credentials, 'omit');
  assert.equal(request.init.headers.get('Authorization'), 'Bearer TEST ONLY ACCESS'); assert.equal(request.init.headers.has('Cookie'), false); assert.equal(request.init.headers.has('Idempotency-Key'), false);
  h.reply(0, { ...body(input, 0, interval(true)), selfBookingAllowed: false, privateSecret: 'PRIVATE', customerId: randomUUID(), events: ['PRIVATE'] });
  const result = await pending; assert.equal(result.branchId, input.branchId); assert.equal(result.businessId, input.businessId); assert.equal(result.selfBookingAllowed, false);
  for (const value of [result, result.restriction]) assert.equal(Object.isFrozen(value), true);
  assert.equal(JSON.stringify(result).includes('PRIVATE'), false); assert.equal('customerId' in result, false); assert.equal(h.calls.length, 1);
});
test('warnings/explicit acknowledgment follow current Backend score; a read does not activate restrictions at4 or erase stored active intervals at0', () => {
  const h = setup(), input = scope();
  for (const score of [0, 1, 2, 3, 4, 17, Number.MAX_SAFE_INTEGER]) for (const restriction of [null, interval(false), interval(true)]) {
    const value = h.contract.selfBookingPolicy(body(input, score, restriction), input);
    assert.equal(value.score, score); assert.equal(value.selfBookingAllowed, !restriction?.active); assert.equal(value.acknowledgmentRequired, score === 3 && !restriction?.active);
    assert.equal(value.warningLevel, score >= 3 ? 'WARNING_LEVEL_2' : score === 2 ? 'WARNING_LEVEL_1' : 'NORMAL');
  }
  assert.equal(h.contract.selfBookingPolicy(body(input, 4), input).selfBookingAllowed, true);
  assert.equal(h.contract.selfBookingPolicy(body(input, 0, interval(true)), input).selfBookingAllowed, false); assert.equal(h.calls.length, 0);
});
test('stored interval active is the server observation, independent of device time and interval dates; no fabricated TTL/serverNow/reason projection', () => {
  const h = setup(), input = scope();
  for (const active of [false, true]) for (const dates of [interval(active), { active, startsAt: '2000-01-01T00:00:00.000Z', endsAt: '2000-01-31T00:00:00.000Z' }]) {
    const result = h.contract.selfBookingPolicy({ ...body(input, 3, dates), serverNow: 'PRIVATE', reason: 'PRIVATE' }, input);
    assert.equal(result.restriction.active, active); assert.equal(result.selfBookingAllowed, !active); assert.equal('serverNow' in result, false); assert.equal('reason' in result, false);
  }
});
test('invalid/legacy/extra scope never dispatches; canonical expected Business mismatch requires409 instead of publishing policy for a different salon', async () => {
  const h = setup(), input = scope();
  for (const value of [undefined, null, [], {}, { ...input, branchId: 'bad' }, { ...input, businessId: null }, { ...input, customerId: randomUUID() }, { ...input, policy: true }, Object.create(input)]) {
    await assert.rejects(h.api.get(value), error => error.status === 400); assert.equal(h.calls.length, 0);
  }
  const upper = { branchId: input.branchId.toUpperCase(), businessId: input.businessId.toUpperCase() }, pending = h.api.get(upper);
  assert.equal(new URL(h.calls[0].url).searchParams.get('branchId'), input.branchId); h.reply(0, body({ ...input, businessId: randomUUID() })); await assert.rejects(pending, error => error.status === 409);
});
test('malformed counts/flags/warnings/intervals fail502; unknown is never treated as allowed or an empty normal policy', () => {
  const h = setup(), input = scope(), valid = body(input);
  const patches = [null, [], {}, { ...valid, restriction: undefined }, ...['businessId', 'businessName', 'windowDays', 'lateCancellations', 'noShows', 'score', 'warningLevel', 'acknowledgmentRequired', 'selfBookingAllowed'].map(key => ({ ...valid, [key]: undefined }))];
  for (const key of ['lateCancellations', 'noShows', 'score']) for (const value of [-1, 0.5, '0', NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) patches.push({ ...valid, [key]: value });
  for (const patch of [{ businessName: '' }, { windowDays: 30 }, { warningLevel: 'WARNING_LEVEL_2' }, { acknowledgmentRequired: true }, { selfBookingAllowed: 'true' }, { selfBookingAllowed: false }, { restriction: {} },
    { restriction: { ...interval(false), active: 0 } }, { restriction: { ...interval(false), endsAt: interval(false).startsAt } }, { restriction: { ...interval(false), startsAt: '2062-02-30T00:00:00.000Z' } },
    { restriction: { ...interval(false), endsAt: '2062-01-31T07:00:00+07:00' } }, { restriction: { ...interval(false), startsAt: null } }]) patches.push({ ...valid, ...patch });
  for (const value of patches) assert.throws(() => h.contract.selfBookingPolicy(value, input), error => error.status === 502);
});
test('scope, session lease and Signal are captured once; caller mutation cannot retarget or abort an already issued current read', async () => {
  const h = setup(), input = scope(), expected = { ...input }, lease = { ...h.client.captureApiSession() }, controller = new AbortController(), other = new AbortController();
  const options = { signal: controller.signal }, pending = h.api.get(input, lease, options);
  Object.assign(input, scope()); Object.assign(lease, { generation: -1, userId: null, sessionId: null }); options.signal = other.signal; other.abort();
  assert.equal(h.calls[0].init.signal, controller.signal); h.reply(0, body(expected)); const result = await pending; assert.equal(result.branchId, expected.branchId); assert.equal(result.businessId, expected.businessId);
});
test('Guest/stale session/logout cannot dispatch and held old identity cannot publish policy for a different Customer', async () => {
  const guest = setup({ guest: true }), input = scope(); await assert.rejects(guest.api.get(input), error => error.status === 403); assert.equal(guest.calls.length, 0);
  const h = setup(), lease = h.client.captureApiSession(); h.client.replaceApiSession(session()); await assert.rejects(h.api.get(input, lease), error => error.name === 'SessionChangedError'); assert.equal(h.calls.length, 0);
  const pending = h.api.get(input); h.client.replaceApiSession(session()); h.reply(0, body(input)); await assert.rejects(pending, error => error.name === 'SessionChangedError');
  h.client.clearApiSession(); await assert.rejects(h.api.get(input), error => error.status === 403); assert.equal(h.calls.length, 1);
});
test('captured abort fences before dispatch and after success or any lateHTTPerror, even when transport ignores Signal', async () => {
  const h = setup(), input = scope(), aborted = new AbortController(); aborted.abort(); await assert.rejects(h.api.get(input, undefined, { signal: aborted.signal }), error => error.status === 0); assert.equal(h.calls.length, 0);
  for (const status of [200, 403, 404, 409, 429, 503]) {
    const controller = new AbortController(), pending = h.api.get(input, undefined, { signal: controller.signal }); controller.abort(); h.reply(h.calls.length - 1, status === 200 ? body(input) : { message: 'TEST ONLY stale error' }, status, { 'Retry-After': '2' });
    await assert.rejects(pending, error => error.status === 0 && error.retryAfterMs === undefined);
  }
});
test('currentHTTP/network errors stay visible with RetryAfter; no automatic policy followups, default allowed or concealed zero', async () => {
  const h = setup(), input = scope();
  for (const status of [400, 403, 404, 409, 429, 503]) {
    const count = h.calls.length, pending = h.api.get(input); h.reply(count, { message: 'TEST ONLY error' }, status, { 'Retry-After': '3' });
    await assert.rejects(pending, error => error.status === status && (status !== 429 || error.retryAfterMs === 3000)); assert.equal(h.calls.length, count + 1);
  }
  const pending = h.api.get(input); h.calls.at(-1).reject(Error('PRIVATE NETWORK')); await assert.rejects(pending, error => error.status === 0 && !error.message.includes('PRIVATE'));
});
test('central401 refresh retries only the same captured Branch for the same Customer once, preserving the policy contract', async () => {
  const h = setup(), input = scope(); let refreshes = 0;
  h.client.setApiRefreshHandler(async current => { refreshes++; return { ...current, accessToken: 'TEST ONLY RENEWED', refreshToken: 'TEST ONLY ROTATED' }; });
  const pending = h.api.get(input); h.reply(0, { message: 'TEST ONLY expired' }, 401); await settle();
  assert.equal(refreshes, 1); assert.equal(h.calls.length, 2); assert.equal(h.calls[1].url, h.calls[0].url); assert.equal(h.calls[1].init.headers.get('Authorization'), 'Bearer TEST ONLY RENEWED');
  h.reply(1, body(input, 3)); assert.equal((await pending).acknowledgmentRequired, true);
  const failed = h.api.get(input); h.reply(2, {}, 401); await settle(); h.reply(3, {}, 401); await assert.rejects(failed, error => error.status === 401); assert.equal(refreshes, 2); assert.equal(h.calls.length, 4); assert.equal(h.client.getApiSession(), null);
});
