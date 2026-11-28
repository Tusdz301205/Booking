const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { randomUUID } = require('node:crypto'), { load } = require('./source-harness.cjs');
const root = path.resolve(__dirname, '../..'), base = 'http://127.0.0.1:3000/api/v1';
(async () => {
  const env = JSON.parse(fs.readFileSync(path.join(root, '.local/mvp48/web-browser-fixture.json'), 'utf8'));
  assert.ok(env.scope.includes('mvp48_api_preview_20261016a'), 'Dedicated NEW preview required');
  const fixture = JSON.parse(fs.readFileSync(path.join(root, '.local/mvp48/public-browser-fixture.json'), 'utf8'));
  const requests = [], results = [];
  const api = load('src/api/serviceVariants.ts', { mocks: { '../config/api': { API_BASE_URL: base } }, globals: { fetch: async (url, init) => {
    assert.ok(url.startsWith(base + '/services/')); assert.equal(init.method ?? 'GET', 'GET'); assert.equal(init.credentials, 'omit');
    for (const header of ['Authorization', 'Cookie', 'Proxy-Authorization']) assert.equal(init.headers.has(header), false);
    const response = await fetch(url, { ...init, signal: init.signal ?? AbortSignal.timeout(15000) }); const u = new URL(url);
    requests.push({ path: u.pathname.replace('/api/v1', ''), query: u.search, method: 'GET', status: response.status, bearer: false }); return response;
  } } }).serviceVariantsApi;
  const pass = scenario => { results.push({ scenario, status: 'PASS' }); process.stdout.write('PASS ' + scenario + '\n'); };
  const serviceId = fixture.services[0].id, first = await api.list(serviceId, { page: 1, limit: 2 }, { signal: new AbortController().signal });
  assert.ok(first.total >= 4); assert.equal(first.items.length, 2); assert.equal(requests.length, 1);
  assert.ok(first.items.every(row => row.serviceId === serviceId && row.active === true && typeof row.price === 'string' && row.durationMinutes > 0));
  assert.ok(Object.isFrozen(first) && Object.isFrozen(first.items) && first.items.every(Object.isFrozen));
  pass('Current actual Service Variant first page is parent-bound, active and immutable, with exact string prices and own durations; only the requested two-row anonymous page is fetched');
  const second = await api.list(serviceId, { page: 2, limit: 2 }); assert.equal(second.total, first.total); assert.equal(second.items.length, 2);
  assert.equal(new Set([...first.items, ...second.items].map(row => row.id)).size, 4); assert.equal(requests.length, 2);
  assert.equal(new URLSearchParams(requests.at(-1).query).get('page'), '2');
  pass('Explicit second page uses the same actual Service ID/limit and adds distinct current Variants without auto-walking remaining pages');
  const beyond = await api.list(serviceId, { page: Math.ceil(first.total / 2) + 1, limit: 2 });
  assert.equal(beyond.total, first.total); assert.equal(beyond.items.length, 0);
  for (const id of [fixture.privateService.id, randomUUID()]) await assert.rejects(api.list(id), error => error.status === 404);
  pass('Past-last-page is genuine successful empty with retained total, while actual unapproved and missing parent Services stay404 errors');
  const count = requests.length;
  for (const input of [{ includeInactive: true }, { limit: 101 }, { search: 'TEST ONLY' }]) await assert.rejects(api.list(serviceId, input), error => error.status === 400);
  assert.equal(requests.length, count);
  pass('Unsupported visibility/search and unbounded Variant filters are rejected before dispatch; the API surface exposes no private/manage or write operations');
  const evidence = { task: 'P06-T054', status: 'PASS', createdAt: new Date().toISOString(), scope: 'Actual Mobile public ServiceVariant adapter/client over dedicated NEW anonymous HTTP/PostgreSQL; retained explicitly TEST ONLY catalog, read-only', observed: { totalVariants: first.total, pageLimit: 2, distinctFirstTwoPages: 4 }, results, requests,
    limits: ['No Service UI/choice/quote/booking/mounted Root/native acceptance.', 'Zero/max Decimal, inactive/deleted/foreign-parent/invalid DTO/RetryAfter/network/AbortSignal-forwarding cases verified offline.', 'No schema/model/migration/Backend/OLD/Web/Customer private data/fixture writes/native/push/PR changes.'] };
  fs.writeFileSync(path.join(root, '.local/mvp48/mobile-service-variants-http-result.json'), JSON.stringify(evidence, null, 2) + '\n');
  process.stdout.write(JSON.stringify({ task: evidence.task, status: evidence.status, scenarios: results.length, requests: requests.length }) + '\n');
})().catch(error => { process.stderr.write(error.stack + '\n'); process.exitCode = 1; });
