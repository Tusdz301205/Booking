const { test } = require('node:test'), assert = require('node:assert/strict'), { randomUUID } = require('node:crypto');
const { webAdapter } = require('./fixtures/public-promotion-adapters.cjs');

test('Web promotion discovery forwards explicit includeCodes with encoded search and paging for each supported scope', async () => {
  const calls = [], api = webAdapter('http://127.0.0.1:1/api/v1', async (url, init) => { calls.push({ url: new URL(url), init }); return Response.json({ items: [], total: 0 }); });
  for (const kind of ['branch', 'service', 'combo']) {
    const id = randomUUID();
    await api.promotions(kind, id, { includeCodes: true, search: 'GLOW & 20', page: 2, limit: 6, secret: 'DROP' });
    const { url, init } = calls.at(-1);
    assert.equal(url.pathname, '/api/v1/promotions/' + kind + '/' + id);
    assert.deepEqual(Object.fromEntries(url.searchParams), { page: '2', limit: '6', search: 'GLOW & 20', includeCodes: 'true' });
    assert.equal(init.method, 'GET'); assert.equal(init.credentials, 'omit'); assert.equal(init.headers, undefined);
  }
});

test('Web legacy callers omit includeCodes; explicit false survives and district query never forwards it', async () => {
  const calls = [], api = webAdapter('http://127.0.0.1:1/api/v1', async url => { calls.push(new URL(url)); return Response.json({ items: [], total: 0 }); });
  await api.promotions('service', randomUUID()); assert.equal(calls.at(-1).searchParams.has('includeCodes'), false);
  await api.promotions('service', randomUUID(), { includeCodes: false }); assert.equal(calls.at(-1).searchParams.get('includeCodes'), 'false');
  await api.districts({ search: 'Tân Phú', includeCodes: true, page: 2, limit: 6 });
  assert.deepEqual(Object.fromEntries(calls.at(-1).searchParams), { page: '2', limit: '6', search: 'Tân Phú' });
});

test('Web promotion adapter rejects unsupported scopes and malformed identities before transport', () => {
  const api = webAdapter('http://127.0.0.1:1/api/v1', () => assert.fail('Invalid request reached transport'));
  assert.throws(() => api.promotions('business', randomUUID(), { includeCodes: true }));
  assert.throws(() => api.promotions('service', '../private', { includeCodes: true }));
});
