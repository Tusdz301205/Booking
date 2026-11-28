const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { harness } = require('./public-resource-harness.cjs');
const root = path.resolve(__dirname, '../..'), base = 'http://127.0.0.1:3000/api/v1';
let completed = false, teardown = () => {}, release = () => {};
process.once('beforeExit', () => { if (!completed) { process.stderr.write('Incomplete P06-T057 live acceptance\n'); process.exitCode = 1; } });
(async () => {
  const env = JSON.parse(fs.readFileSync(path.join(root, '.local/mvp48/web-browser-fixture.json'), 'utf8'));
  assert.ok(env.scope.includes('mvp48_api_preview_20261016a'), 'Dedicated NEW preview required');
  const fixture = JSON.parse(fs.readFileSync(path.join(root, '.local/mvp48/public-browser-fixture.json'), 'utf8'));
  const requests = [], results = []; let heldPath = null, arrived = () => {}, held;
  const h = harness({ entry: 'src/hooks/useCatalogDetail.ts', also: ['src/api/catalogDetail.ts'], clock: false, base, transport: async (url, init) => {
    assert.ok(url.startsWith(base + '/')); assert.equal(init.method ?? 'GET', 'GET'); assert.equal(init.credentials, 'omit');
    for (const header of ['Authorization', 'Cookie', 'Proxy-Authorization']) assert.equal(init.headers.has(header), false);
    assert.ok(init.signal instanceof AbortSignal);
    const route = new URL(url).pathname.replace('/api/v1', ''), hold = heldPath === route; if (hold) heldPath = null;
    const response = await fetch(url, { ...init, signal: init.signal ?? AbortSignal.timeout(15000) }), body = await response.text();
    requests.push({ path: route, method: 'GET', status: response.status, bearer: false, actualBufferedBodyHeld: hold });
    if (hold) { arrived(); await held; }
    return new Response(body, { status: response.status, headers: response.headers });
  } }); teardown = h.dispose;
  const api = h.modules['src/api/catalogDetail.ts'].catalogDetailApi;
  const pass = scenario => { results.push({ scenario, status: 'PASS' }); process.stdout.write('PASS ' + scenario + '\n'); };
  const arm = route => { heldPath = route; held = new Promise(resolve => { release = resolve; }); return new Promise(resolve => { arrived = resolve; }); };
  const pause = () => new Promise(resolve => setTimeout(resolve, 5));
  async function until(kind, id, predicate, enabled = true) {
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline) { const state = h.render(kind, id, enabled); h.flush(); if (predicate(state)) return state; await pause(); }
    throw Error('Catalog detail composition hook condition timed out');
  }
  const serviceId = fixture.services[0].id, staffId = fixture.staff[0].id;
  h.render('service', serviceId); h.flush(); h.restart();
  let state = await until('service', serviceId, s => s.phase === 'READY');
  assert.equal(state.data.kind, 'service'); assert.equal(state.data.service.id, serviceId); assert.equal(state.data.service.price, fixture.services[0].price);
  assert.equal(state.data.branch.id, fixture.branchId); assert.equal(state.data.business.id, fixture.businessId); assert.equal(state.data.branch.timezone, 'Asia/Ho_Chi_Minh');
  assert.equal(requests.length, 3); assert.deepEqual(requests.map(r => r.path), ['/services/' + serviceId, '/branches/' + fixture.branchId, '/business/' + fixture.businessId + '/detail']);
  pass('Actual Service detail hook resolves the correct current Service, HCMC Branch and Business in exactly three anonymous reads after Strict replay, retaining exact price and relation IDs');

  const old = state, seen = arm('/services/' + serviceId), pending = state.reload(); assert.equal(state.reload(), pending); await seen;
  const changed = h.render('staff', staffId); assert.equal(changed.data, undefined); h.flush();
  state = await until('staff', staffId, s => s.phase === 'READY'); assert.equal(state.data.kind, 'staff'); assert.equal(state.data.staff.id, staffId);
  assert.equal(state.data.staff.branchId, state.data.branch.id); assert.equal(state.data.branch.businessId, state.data.business.id);
  const beforeRelease = requests.length; release(); await pending; await old.reload(); await pause();
  assert.equal(requests.length, beforeRelease); assert.equal(h.render('staff', staffId).data.kind, 'staff'); h.flush();
  pass('Genuinely buffered old Service body released after switching to actual Staff cannot start dependent Branch/Business reads, overwrite the Staff view or revive the old reload');

  const prior = state, disabled = h.render('staff', staffId, false); assert.equal(disabled.data, undefined); assert.equal(disabled.phase, 'SUSPENDED'); h.flush();
  const beforeEnable = requests.length; state = await until('staff', staffId, s => s.phase === 'READY'); assert.equal(requests.length, beforeEnable + 3);
  const count = requests.length; await prior.reload(); assert.equal(requests.length, count);
  pass('Disabled composition masks the entire old Staff/Branch/Business tuple before effects; re-enable reads a fresh bounded composition and prior-view callbacks cannot dispatch');

  const beforeVenue = requests.length; state = await until('branch', fixture.branchId, s => s.phase === 'READY');
  assert.equal(state.data.kind, 'branch'); assert.equal(requests.length, beforeVenue + 2); assert.equal(state.data.branch.id, fixture.branchId); assert.equal(state.data.business.id, fixture.businessId);
  pass('Actual Venue primary detail uses only its current public Branch and related Business, without loading catalog pages or inventing ratings, coordinates or contact data');

  state = await until('service', fixture.privateService.id, s => s.phase === 'ERROR'); assert.equal(state.error.status, 404); assert.equal(state.data, undefined);
  const beforeRetry = requests.length; await state.reload(); state = await until('service', fixture.privateService.id, s => s.phase === 'ERROR'); assert.equal(requests.length, beforeRetry + 1);
  for (const [kind, id] of [['branch', fixture.privateBranch.id], ['staff', fixture.privateStaff.id]]) await assert.rejects(api[kind](id, { signal: new AbortController().signal }), error => error.status === 404);
  pass('Actual unapproved Service/Branch/Staff primary resources stay404 with no false empty or fabricated joins; Service retry repeats exactly one failed primary read');

  const beforeInvalid = requests.length, controller = new AbortController(); controller.abort();
  await assert.rejects(api.service(serviceId, { signal: controller.signal }), error => error.name === 'AbortError');
  state = await until('wrong', serviceId, s => s.phase === 'ERROR'); assert.equal(state.error.status, 400); assert.equal(state.data, undefined); assert.equal(requests.length, beforeInvalid);
  pass('Already cancelled composition and an invalid resource kind both fail before any public or private I/O');

  state = await until('branch', fixture.branchId, s => s.phase === 'READY');
  const seenBranch = arm('/branches/' + fixture.branchId), captured = state.reload, stopped = state.reload(); await seenBranch;
  h.dispose(); const beforeStop = requests.length; release(); await stopped; await captured(); await pause(); assert.equal(requests.length, beforeStop); assert.equal(h.late, 0);
  pass('Unmount during a genuinely buffered Branch response prevents its Business follow-up and all late hook updates or captured-action requests');

  const evidence = { task: 'P06-T057', status: 'PASS', createdAt: new Date().toISOString(), scope: 'Actual useCatalogDetail/useDiscoveryResource/controller/current catalog adapters over dedicated NEW anonymous HTTP/PostgreSQL; controlled React effects, read-only retained TEST ONLY public fixtures', results, requests,
    limits: ['No original detail-screen UI, optional Variant/Staff/gallery/review/promotion rails, booking/mounted Root/native render acceptance.', 'Malformed metadata, captured-options mutation, abort-after-each-stage and RetryAfter cases proven offline; held responses contain actual buffered server data and deliberately ignore later transport abort.', 'Each bounded public read has its own Backend snapshot; the composition checks current relationship identities, not a cross-endpoint database transaction or booking quote.', 'No Backend/schema/model/migration/OLD/Web/privateCustomer/fixture writes/native/push/PR changes.'] };
  fs.writeFileSync(path.join(root, '.local/mvp48/mobile-catalog-detail-http-result.json'), JSON.stringify(evidence, null, 2) + '\n');
  completed = true; process.stdout.write(JSON.stringify({ task: evidence.task, status: evidence.status, scenarios: results.length, requests: requests.length }) + '\n');
})().catch(error => { release(); teardown(); completed = true; process.stderr.write(error.stack + '\n'); process.exitCode = 1; });
