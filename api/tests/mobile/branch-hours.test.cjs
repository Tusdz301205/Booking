const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { load } = require('./source-harness.cjs');
const { publicBranchHours } = load('src/utils/branchHoursContract.ts');
const days = () => Array.from({ length: 7 }, (_, dayOfWeek) => ({ dayOfWeek, isOff: dayOfWeek === 0, openTime: dayOfWeek ? '00:00' : null, closeTime: dayOfWeek ? '24:00' : null }));
const invalid = value => assert.throws(() => publicBranchHours(value), error => error.status === 502);

test('actual complete weekly DTO preserves Sunday-first off/nulls and midnight-to-24:00 intervals as immutable safe data', () => {
  const input = { configured: true, days: days(), conflicts: [{ bookingId: 'PRIVATE TEST ONLY' }] };
  input.days[1].private = 'PRIVATE TEST ONLY';
  const value = publicBranchHours(input);
  assert.deepEqual(JSON.parse(JSON.stringify(value)), { configured: true, days: days() });
  assert.ok(Object.isFrozen(value) && Object.isFrozen(value.days) && value.days.every(Object.isFrozen));
  input.days[1].openTime = '09:00'; assert.equal(value.days[1].openTime, '00:00');
  assert.equal('conflicts' in value, false); assert.equal('private' in value.days[1], false);
});

test('unconfigured empty or partial hours retain unknown configuration without filling weekdays or inferring closure', () => {
  for (const count of [0, 1, 6]) {
    const value = publicBranchHours({ configured: false, days: days().slice(0, count) });
    assert.equal(value.configured, false); assert.equal(value.days.length, count);
    assert.equal('isOpen' in value, false); assert.equal('available' in value, false);
  }
});

test('configured/count parity, boolean shape and maximum-seven-day bounds reject malformed actual responses', () => {
  for (const value of [null, [], {}, { configured: 'true', days: days() }, { configured: true, days: [] }, { configured: false, days: days() }, { configured: true, days: [...days(), days()[0]] }, { configured: false, days: null }]) invalid(value);
});

test('weekdays must be exact unique integers in server Sunday-first order; duplicates, swaps and missing indices cannot become a valid week', () => {
  for (const bad of [-1, 7, 0.5, '1', null, undefined]) { const rows = days(); rows[1].dayOfWeek = bad; invalid({ configured: true, days: rows }); }
  const duplicate = days(); duplicate[1].dayOfWeek = 0; invalid({ configured: true, days: duplicate });
  const swapped = days(); [swapped[1], swapped[2]] = [swapped[2], swapped[1]]; invalid({ configured: true, days: swapped });
});

test('off-day fields require explicit null rather than missing clocks, opening intervals or truthy strings', () => {
  for (const patch of [{ isOff: 'true' }, { isOff: 1 }, { openTime: undefined }, { closeTime: undefined }, { openTime: '09:00' }, { closeTime: '17:00' }]) {
    const rows = days(); Object.assign(rows[0], patch); invalid({ configured: true, days: rows });
  }
});

test('open-day clocks reject invalid format, nulls, equal/reverse/overnight intervals and 24:00 opening, preserving exact minute boundaries', () => {
  for (const patch of [{ openTime: null }, { closeTime: null }, { openTime: '9:00' }, { closeTime: '24:01' }, { openTime: '00:60' }, { openTime: '09:00', closeTime: '09:00' }, { openTime: '22:00', closeTime: '02:00' }, { openTime: '24:00' }]) {
    const rows = days(); Object.assign(rows[1], patch); invalid({ configured: true, days: rows });
  }
  const rows = days(); Object.assign(rows[1], { openTime: '23:59', closeTime: '24:00' });
  assert.equal(publicBranchHours({ configured: true, days: rows }).days[1].openTime, '23:59');
});

function setup(transport) {
  const calls = [];
  const api = load('src/api/branchHours.ts', { mocks: { '../config/api': { API_BASE_URL: 'https://mobile-test.invalid/api/v1' } }, globals: { fetch: async (url, init) => { calls.push({ url, init }); return transport(url, init); } } });
  return { api: api.branchHoursApi, calls };
}
test('weekly read uses one current anonymous GET and canonical UUID, passing the exact caller AbortSignal', async () => {
  const id = randomUUID(), controller = new AbortController(), { api, calls } = setup(async () => new Response(JSON.stringify({ configured: true, days: days() })));
  assert.equal((await api.get(id.toUpperCase(), { signal: controller.signal })).configured, true);
  assert.equal(calls.length, 1); const { url, init } = calls[0];
  assert.equal(url, 'https://mobile-test.invalid/api/v1/branches/' + id + '/working-hours');
  assert.equal(init.method ?? 'GET', 'GET'); assert.equal(init.signal, controller.signal); assert.equal(init.credentials, 'omit');
  for (const header of ['Authorization', 'Cookie', 'Proxy-Authorization']) assert.equal(init.headers.has(header), false);
  assert.deepEqual(Object.keys(api), ['get']);
});

test('invalid Branch IDs reject before any network or private/manage route can be dispatched', async () => {
  const { api, calls } = setup(() => { throw Error('Must not dispatch'); });
  for (const id of ['', '../manage', randomUUID() + '/manage', null, 1]) await assert.rejects(api.get(id), error => error.status === 400);
  assert.equal(calls.length, 0);
});

test('404 and 429 RetryAfter remain actionable errors rather than a fabricated unconfigured or closed week; no automatic replay', async () => {
  for (const status of [404, 429]) {
    const { api, calls } = setup(async () => new Response(JSON.stringify({ message: 'TEST ONLY unavailable' }), { status, headers: { 'Retry-After': '3' } }));
    await assert.rejects(api.get(randomUUID()), error => error.status === status && error.retryAfterMs === 3000);
    assert.equal(calls.length, 1);
  }
});

test('malformed successful schedule remains502 and transport abort follows the existing client network error contract without retry or fabricated hours', async () => {
  const malformed = setup(async () => new Response(JSON.stringify({ configured: true, days: [] })));
  await assert.rejects(malformed.api.get(randomUUID()), error => error.status === 502);
  const reason = Object.assign(new Error('TEST ONLY abort'), { name: 'AbortError' }), aborted = setup(async () => { throw reason; });
  await assert.rejects(aborted.api.get(randomUUID()), error => error.status === 0); assert.equal(aborted.calls.length, 1);
});
