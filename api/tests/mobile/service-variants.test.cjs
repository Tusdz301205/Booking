const { test } = require('node:test'), assert = require('node:assert/strict'), { randomUUID } = require('node:crypto');
const { load } = require('./source-harness.cjs');
const { publicServiceVariant } = load('src/utils/serviceVariantContract.ts');
const parent = randomUUID();
const row = (patch = {}) => ({ id: randomUUID(), serviceId: parent, code: 'TEST_ONLY-01', name: 'TEST ONLY Variant', price: '0', durationMinutes: 5, active: true, deletedAt: null, createdAt: '2026-10-18T00:00:00.000Z', updatedAt: '2026-10-18T00:00:00.000Z', ...patch });
const invalid = value => assert.throws(() => publicServiceVariant(value, parent), error => error.status === 502);
function setup() {
  const calls = [];
  const { serviceVariantsApi: api } = load('src/api/serviceVariants.ts', { mocks: { '../config/api': { API_BASE_URL: 'https://mobile-test.invalid/api/v1' } }, globals: { fetch: (url, init) => new Promise((resolve, reject) => calls.push({ url, init, resolve, reject })) } });
  return { api, calls, page(items, total = items.length, page = 1, limit = 20) { calls.at(-1).resolve(new Response(JSON.stringify({ items, total, page, limit }))); } };
}

test('current Variant preserves exact zero and maximum Decimal prices, own duration/code/parent and immutable safe projection', () => {
  for (const price of ['0', '0.01', '999999999999.99']) {
    const source = row({ price, durationMinutes: 2147483647, privateNote: 'PRIVATE TEST ONLY' }), value = publicServiceVariant(source, parent);
    assert.equal(value.price, price); assert.equal(value.durationMinutes, 2147483647); assert.equal(value.serviceId, parent); assert.ok(Object.isFrozen(value));
    source.price = '10'; assert.equal(value.price, price);
    for (const key of ['createdAt', 'deletedAt', 'privateNote', 'priceType', 'maxPrice']) assert.equal(key in value, false);
  }
});
test('foreign parent, invalid IDs, inactive/deleted Variants and missing public proof fail502 instead of being filtered into false empty', () => {
  for (const patch of [{ serviceId: randomUUID() }, { serviceId: 'bad' }, { id: 'bad' }, { active: false }, { active: 1 }, { active: undefined }, { deletedAt: '2026-10-18T00:00:00.000Z' }, { deletedAt: undefined }]) invalid(row(patch));
});
test('Variant code, Unicode name and current ISO timestamp have exact Backend boundaries without retired price types', () => {
  for (const code of ['', '_test', '-test', 'test space', 'é', 'a'.repeat(65)]) invalid(row({ code }));
  for (const name of ['', '  ', '😀'.repeat(161)]) invalid(row({ name }));
  for (const updatedAt of ['', null, '2026-02-30T00:00:00.000Z', '2026-10-18', '2026-10-18T00:00:00Z']) invalid(row({ updatedAt }));
  assert.equal(publicServiceVariant(row({ code: 'A'.repeat(64), name: '😀'.repeat(160) }), parent).name, '😀'.repeat(160));
});
test('money and duration reject floats, quote/range substitutes, negative amounts and unsafe integers', () => {
  for (const price of [0, -1, '-1', '1e3', '0.001', '1000000000000', null, undefined]) invalid(row({ price }));
  for (const durationMinutes of [0, -1, 1.5, '30', 2147483648, null]) invalid(row({ durationMinutes }));
});
test('one requested Variant page uses exact parent UUID, bounded page/limit, anonymous credentials and the supplied AbortSignal', async () => {
  const h = setup(), controller = new AbortController(), promise = h.api.list(parent.toUpperCase(), { page: 2, limit: 1 }, { signal: controller.signal });
  assert.equal(h.calls.length, 1); const { url, init } = h.calls[0], u = new URL(url);
  assert.equal(u.pathname, '/api/v1/services/' + parent + '/variants'); assert.equal(u.searchParams.get('page'), '2'); assert.equal(u.searchParams.get('limit'), '1');
  assert.equal(init.credentials, 'omit'); assert.equal(init.method ?? 'GET', 'GET'); assert.equal(init.signal, controller.signal);
  for (const header of ['Authorization', 'Cookie', 'Proxy-Authorization']) assert.equal(init.headers.has(header), false);
  const item = row(); h.page([item], 2, 2, 1); const page = await promise;
  assert.equal(page.items[0].id, item.id); assert.ok(Object.isFrozen(page) && Object.isFrozen(page.items) && Object.isFrozen(page.items[0]));
  assert.deepEqual(Object.keys(h.api), ['list']);
});
test('Variant pages do not auto-walk even with further results, preserving explicit true empty and past-last-page', async () => {
  for (const [items, total, page] of [[[row()], 8, 1], [[], 0, 1], [[], 1, 2]]) {
    const h = setup(), promise = h.api.list(parent, { page, limit: 1 }); h.page(items, total, page, 1);
    const result = await promise; assert.equal(result.total, total); assert.equal(result.items.length, items.length); assert.equal(h.calls.length, 1);
  }
});
test('invalid parent/page/limit and unsupported legacy filters reject400 before any request', async () => {
  const h = setup();
  for (const id of [null, '', parent + '/manage', '../variants']) await assert.rejects(h.api.list(id), error => error.status === 400);
  for (const query of [{ page: 0 }, { limit: 101 }, { page: '1' }, { limit: null }, { search: 'test' }, { active: true }, { includeInactive: true }, { serviceId: parent }, { priceType: 'QUOTE' }]) await assert.rejects(h.api.list(parent, query), error => error.status === 400);
  assert.equal(h.calls.length, 0);
});
test('mismatched envelopes, duplicates, code collisions and foreign or hidden page members remain502 without partial publication', async () => {
  const a = row();
  for (const [items, total, page, limit] of [[[a], 1, 2, 20], [[a], 1, 1, 10], [[a, a], 2, 1, 20], [[a, row()], 2, 1, 20], [[a, row({ serviceId: randomUUID(), code: 'OTHER' })], 2, 1, 20], [[a, row({ active: false, code: 'OTHER' })], 2, 1, 20]]) {
    const h = setup(), promise = h.api.list(parent); h.page(items, total, page, limit); await assert.rejects(promise, error => error.status === 502);
  }
});
test('public404/403/429/503 and network errors remain failures with RetryAfter and no empty fallback or automatic replay', async () => {
  for (const status of [403, 404, 429, 503]) {
    const h = setup(), promise = h.api.list(parent); h.calls[0].resolve(new Response(JSON.stringify({ message: 'TEST ONLY error' }), { status, headers: { 'Retry-After': '2' } }));
    await assert.rejects(promise, error => error.status === status && error.retryAfterMs === 2000); assert.equal(h.calls.length, 1);
  }
  const h = setup(), promise = h.api.list(parent); h.calls[0].reject(new Error('TEST ONLY offline'));
  await assert.rejects(promise, error => error.status === 0); assert.equal(h.calls.length, 1);
});
