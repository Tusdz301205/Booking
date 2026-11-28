const { test } = require('node:test'), assert = require('node:assert/strict'), { randomUUID } = require('node:crypto');
const { load } = require('./source-harness.cjs');
const { publicQualifiedService } = load('src/utils/staffServiceContract.ts');
const staffId = randomUUID(), branchId = randomUUID(), categoryId = randomUUID();
const row = (patch = {}) => { const serviceId = randomUUID(); return { staffId, serviceId, active: true, service: { id: serviceId, branchId, categoryId, name: 'TEST ONLY qualified Service', price: '0', durationMinutes: 5 }, ...patch }; };
const invalid = value => assert.throws(() => publicQualifiedService(value, staffId), error => error.status === 502);
function setup() {
  const calls = [];
  const { staffServicesApi: api } = load('src/api/staffServices.ts', { mocks: { '../config/api': { API_BASE_URL: 'https://mobile-test.invalid/api/v1' } }, globals: { fetch: (url, init) => new Promise((resolve, reject) => calls.push({ url, init, resolve, reject })) } });
  return { api, calls, page(items, total = items.length, page = 1, limit = 20) { calls.at(-1).resolve(new Response(JSON.stringify({ items, total, page, limit }))); } };
}
test('actual qualification projects only verified Staff and minimal current Service fields, retaining immutable exact zero/max Decimal prices', () => {
  for (const price of ['0', '0.01', '999999999999.99']) {
    const raw = row({ private: 'PRIVATE TEST ONLY' }); raw.service.price = price; raw.service.private = 'PRIVATE TEST ONLY';
    const value = publicQualifiedService(raw, staffId);
    assert.equal(value.id, raw.serviceId); assert.equal(value.staffId, staffId); assert.equal(value.branchId, branchId); assert.equal(value.price, price); assert.ok(Object.isFrozen(value));
    raw.service.price = '42'; assert.equal(value.price, price);
    for (const field of ['private', 'status', 'updatedAt', 'description', 'isBookable', 'available', 'service', 'active']) assert.equal(field in value, false);
  }
});
test('foreign Staff, mismatched outer/nested Service identity, inactive relation and absent nested data remain failures not false empty', () => {
  for (const patch of [{ staffId: randomUUID() }, { staffId: 'bad' }, { serviceId: randomUUID() }, { serviceId: 'bad' }, { active: false }, { active: 1 }, { service: null }, { service: {} }]) invalid(row(patch));
});
test('minimal nested Service UUID/name/Decimal/Int32 fields follow exact Backend contract and Unicode name boundary', () => {
  const original = row().service;
  for (const patch of [{ id: 'bad' }, { branchId: 'bad' }, { categoryId: null }, { name: '' }, { name: '😀'.repeat(161) }, { price: 0 }, { price: '-1' }, { price: '0.001' }, { durationMinutes: 0 }, { durationMinutes: '5' }, { durationMinutes: 2147483648 }]) {
    const service = { ...original, ...patch }; invalid(row({ serviceId: original.id, service }));
  }
  const value = publicQualifiedService(row({ serviceId: original.id, service: { ...original, name: '😀'.repeat(160), durationMinutes: 2147483647 } }), staffId);
  assert.equal(value.durationMinutes, 2147483647); assert.equal(value.name, '😀'.repeat(160));
});
test('one explicitly requested Staff page uses canonical UUID, bounded query and exact signal without credentials or write helpers', async () => {
  const h = setup(), controller = new AbortController(), promise = h.api.list(staffId.toUpperCase(), { page: 2, limit: 1 }, { signal: controller.signal });
  const { url, init } = h.calls[0], u = new URL(url);
  assert.equal(u.pathname, '/api/v1/staff/' + staffId + '/services'); assert.equal(u.searchParams.get('page'), '2'); assert.equal(u.searchParams.get('limit'), '1');
  assert.equal(init.credentials, 'omit'); assert.equal(init.method ?? 'GET', 'GET'); assert.equal(init.signal, controller.signal);
  for (const header of ['Authorization', 'Cookie', 'Proxy-Authorization']) assert.equal(init.headers.has(header), false);
  const raw = row(); h.page([raw], 2, 2, 1); const result = await promise;
  assert.equal(result.items[0].id, raw.serviceId); assert.ok(Object.isFrozen(result) && Object.isFrozen(result.items) && Object.isFrozen(result.items[0]));
  assert.deepEqual(Object.keys(h.api), ['list']); assert.equal(h.calls.length, 1);
});
test('true empty/past-last and positive bounded pages preserve totals without automatic walking', async () => {
  for (const [items, total, page] of [[[], 0, 1], [[], 1, 2], [[row()], 13, 1]]) {
    const h = setup(), promise = h.api.list(staffId, { page, limit: 1 }); h.page(items, total, page, 1);
    const result = await promise; assert.equal(result.total, total); assert.equal(result.items.length, items.length); assert.equal(h.calls.length, 1);
  }
});
test('invalid route IDs/page/search/visibility/Service filters fail400 before I/O rather than ignoring unsupported filters', async () => {
  const h = setup();
  for (const id of ['', null, staffId + '/manage', '../services']) await assert.rejects(h.api.list(id), error => error.status === 400);
  for (const query of [{ page: 0 }, { limit: 101 }, { page: '1' }, { limit: null }, { search: 'TEST ONLY' }, { active: false }, { serviceId: randomUUID() }, { branchId }, { includeInactive: true }]) await assert.rejects(h.api.list(staffId, query), error => error.status === 400);
  assert.equal(h.calls.length, 0);
});
test('page mismatches, duplicate qualified Service IDs and mixed valid/foreign/inactive rows cannot partially publish', async () => {
  const a = row();
  for (const [items, total, page, limit] of [[[a], 1, 2, 20], [[a], 1, 1, 10], [[a, a], 2, 1, 20], [[a, row({ staffId: randomUUID() })], 2, 1, 20], [[a, row({ active: false })], 2, 1, 20]]) {
    const h = setup(), promise = h.api.list(staffId); h.page(items, total, page, limit); await assert.rejects(promise, error => error.status === 502);
  }
});
test('private/missing Staff404, retryable429/503 and transport errors retain current client semantics with no false empty/replay', async () => {
  for (const status of [403, 404, 429, 503]) {
    const h = setup(), promise = h.api.list(staffId); h.calls[0].resolve(new Response(JSON.stringify({ message: 'TEST ONLY error' }), { status, headers: { 'Retry-After': '2' } }));
    await assert.rejects(promise, error => error.status === status && error.retryAfterMs === 2000); assert.equal(h.calls.length, 1);
  }
  const h = setup(), promise = h.api.list(staffId); h.calls[0].reject(new Error('TEST ONLY aborted/offline'));
  await assert.rejects(promise, error => error.status === 0); assert.equal(h.calls.length, 1);
});
