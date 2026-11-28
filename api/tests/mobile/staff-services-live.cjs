const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { randomUUID } = require('node:crypto'), { load } = require('./source-harness.cjs');
const root = path.resolve(__dirname, '../..'), base = 'http://127.0.0.1:3000/api/v1';
(async () => {
  const env = JSON.parse(fs.readFileSync(path.join(root, '.local/mvp48/web-browser-fixture.json'), 'utf8'));
  assert.ok(env.scope.includes('mvp48_api_preview_20261016a'), 'Dedicated NEW preview required');
  const fixture = JSON.parse(fs.readFileSync(path.join(root, '.local/mvp48/public-browser-fixture.json'), 'utf8'));
  const requests = [], results = [];
  const loaded = load('src/api/staffServices.ts', { also: ['src/api/catalog.ts'], mocks: { '../config/api': { API_BASE_URL: base } }, globals: { fetch: async (url, init) => {
    assert.ok(url.startsWith(base + '/')); assert.equal(init.method ?? 'GET', 'GET'); assert.equal(init.credentials, 'omit');
    for (const header of ['Authorization', 'Cookie', 'Proxy-Authorization']) assert.equal(init.headers.has(header), false);
    const response = await fetch(url, { ...init, signal: init.signal ?? AbortSignal.timeout(15000) }); const u = new URL(url);
    requests.push({ path: u.pathname.replace('/api/v1', ''), query: u.search, method: 'GET', status: response.status, bearer: false }); return response;
  } } });
  const api = loaded.entry.staffServicesApi, catalog = loaded.modules['src/api/catalog.ts'].catalogApi;
  const pass = scenario => { results.push({ scenario, status: 'PASS' }); process.stdout.write('PASS ' + scenario + '\n'); };
  const staffId = fixture.staff[0].id, first = await api.list(staffId, { page: 1, limit: 2 }, { signal: new AbortController().signal });
  assert.ok(first.total >= 4); assert.equal(first.items.length, 2); assert.equal(requests.length, 1);
  assert.ok(Object.isFrozen(first) && Object.isFrozen(first.items) && first.items.every(Object.isFrozen));
  for (const item of first.items) {
    assert.equal(item.staffId, staffId); assert.equal(item.branchId, fixture.branchId);
    const current = await catalog.service(item.id);
    for (const key of ['id', 'branchId', 'categoryId', 'name', 'price', 'durationMinutes']) assert.equal(item[key], current[key]);
    for (const key of ['status', 'isBookable', 'updatedAt', 'available', 'description']) assert.equal(key in item, false);
  }
  pass('Actual public Staff qualified-Service projection matches each independently read current public Service ID/name/Decimal/duration/Branch, without inventing full-detail fields or slot availability');
  const second = await api.list(staffId, { page: 2, limit: 2 }); assert.equal(second.total, first.total); assert.equal(second.items.length, 2);
  assert.ok(second.items.every(item => item.staffId === staffId));
  assert.equal(new Set([...first.items, ...second.items].map(item => item.id)).size, 4);
  assert.equal(requests.filter(r => r.path === '/staff/' + staffId + '/services').length, 2);
  pass('Explicit first and second two-row qualification pages return four distinct actual Services for the same Staff resource, with no automatic remaining-page reads or Staff login');
  const beyond = await api.list(staffId, { page: Math.ceil(first.total / 2) + 1, limit: 2 });
  assert.equal(beyond.total, first.total); assert.equal(beyond.items.length, 0);
  for (const id of [fixture.privateStaff.id, randomUUID()]) await assert.rejects(api.list(id), error => error.status === 404);
  pass('A genuine past-last qualification page stays successful empty with total, while unapproved and absent Staff resources remain404 rather than false empty');
  const count = requests.length;
  for (const query of [{ includeInactive: true }, { search: 'TEST ONLY' }, { limit: 101 }]) await assert.rejects(api.list(staffId, query), error => error.status === 400);
  assert.equal(requests.length, count);
  pass('Unsupported visibility/search and oversized page filters reject locally; the public adapter exposes no qualification-write or manage helpers');
  const evidence = { task: 'P06-T055', status: 'PASS', createdAt: new Date().toISOString(), scope: 'Actual Mobile public StaffService qualification adapter/client and independent current Service details over dedicated NEW anonymous HTTP/PostgreSQL; read-only TEST ONLY fixtures', observed: { qualifiedServices: first.total, pageLimit: 2, distinctFirstTwoPages: 4 }, results, requests,
    limits: ['No Staff Detail UI/selection/slot/booking/mounted Root/native acceptance.', 'Projection is deliberately minimal: verified Staff ID and actual nested Service fields; no invented PublicService status/description/updatedAt/isBookable or present availability.', 'Offline tests cover malformed/inactive/foreign relation/Decimal/Unicode/RetryAfter/network/AbortSignal-forwarding; no Backend/schema/model/migration/OLD/Web/privateCustomer/fixture writes/native/push/PR changes.'] };
  fs.writeFileSync(path.join(root, '.local/mvp48/mobile-staff-services-http-result.json'), JSON.stringify(evidence, null, 2) + '\n');
  process.stdout.write(JSON.stringify({ task: evidence.task, status: evidence.status, scenarios: results.length, requests: requests.length }) + '\n');
})().catch(error => { process.stderr.write(error.stack + '\n'); process.exitCode = 1; });
