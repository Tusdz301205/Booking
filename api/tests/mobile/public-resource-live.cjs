const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { harness } = require('./public-resource-harness.cjs');
const root = path.resolve(__dirname, '../..'), base = 'http://127.0.0.1:3000/api/v1';
let completed = false, teardown = () => {}, release = () => {};
process.once('beforeExit', () => { if (!completed) { process.stderr.write('Incomplete P06-T056 live acceptance\n'); process.exitCode = 1; } });
(async () => {
  const env = JSON.parse(fs.readFileSync(path.join(root, '.local/mvp48/web-browser-fixture.json'), 'utf8'));
  assert.ok(env.scope.includes('mvp48_api_preview_20261016a'), 'Dedicated NEW preview required');
  const fixture = JSON.parse(fs.readFileSync(path.join(root, '.local/mvp48/public-browser-fixture.json'), 'utf8'));
  const requests = [], results = []; let heldPath = null, arrived = () => {}, held = null;
  const h = harness({ clock: false, base, transport: async (url, init) => {
    assert.ok(url.startsWith(base + '/')); assert.equal(init.method ?? 'GET', 'GET'); assert.equal(init.credentials, 'omit');
    for (const header of ['Authorization', 'Cookie', 'Proxy-Authorization']) assert.equal(init.headers.has(header), false);
    assert.ok(init.signal instanceof AbortSignal);
    const route = new URL(url).pathname.replace('/api/v1', ''), hold = heldPath === route; if (hold) heldPath = null;
    const response = await fetch(url, { ...init, signal: init.signal ?? AbortSignal.timeout(15000) });
    const body = await response.text();
    requests.push({ path: route, method: 'GET', status: response.status, bearer: false, actualBufferedBodyHeld: hold });
    if (hold) { arrived(); await held; }
    return new Response(body, { status: response.status, headers: response.headers });
  } }); teardown = h.dispose;
  const pass = scenario => { results.push({ scenario, status: 'PASS' }); process.stdout.write('PASS ' + scenario + '\n'); };
  const arm = route => { heldPath = route; held = new Promise(resolve => { release = resolve; }); return new Promise(resolve => { arrived = resolve; }); };
  const pause = () => new Promise(resolve => setTimeout(resolve, 5));
  async function until(loader, predicate, enabled = true) {
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline) { const value = h.render(loader, enabled); h.flush(); if (predicate(value)) return value; await pause(); }
    throw Error('Public resource hook condition timed out');
  }
  const a = options => h.catalog.service(fixture.services[0].id, options), b = options => h.catalog.service(fixture.services[1].id, options);
  h.render(a); h.flush(); h.restart();
  let state = await until(a, state => state.phase === 'READY');
  assert.equal(state.data.id, fixture.services[0].id); assert.equal(state.data.price, fixture.services[0].price);
  assert.equal(requests.length, 1);
  pass('Actual detail hook and current Service adapter resolve one anonymous current Service after Strict replay, preserving exact price and forwarding an actual AbortSignal');

  const seen = arm('/services/' + fixture.services[0].id), older = state, first = state.reload(), duplicate = state.reload();
  assert.equal(first, duplicate); await seen;
  const switched = h.render(b); assert.equal(switched.data, undefined); h.flush();
  state = await until(b, state => state.phase === 'READY'); assert.equal(state.data.id, fixture.services[1].id);
  const count = requests.length; release(); await first; await older.reload(); await pause();
  state = h.render(b); h.flush(); assert.equal(state.data.id, fixture.services[1].id); assert.equal(requests.length, count);
  pass('Genuinely fetched old Service body held across an ID change cannot restore old data or reactivate its captured reload; duplicate refresh shares its installed flight');

  const prior = state, disabled = h.render(b, false); assert.equal(disabled.phase, 'SUSPENDED'); assert.equal(disabled.data, undefined); h.flush();
  state = await until(b, state => state.phase === 'READY'); const afterEnable = requests.length;
  await prior.reload(); await pause(); assert.equal(requests.length, afterEnable); assert.equal(state.data.id, fixture.services[1].id);
  pass('Disabling the public view masks data before cleanup; enabling reads fresh current Service data and a captured previous-view action cannot dispatch');

  const unavailable = options => h.catalog.service(fixture.privateService.id, options);
  state = await until(unavailable, state => state.phase === 'ERROR'); assert.equal(state.error.status, 404); assert.equal(state.data, undefined);
  const beforeRetry = requests.length; await state.reload(); state = await until(unavailable, state => state.phase === 'ERROR');
  assert.equal(state.error.status, 404); assert.equal(requests.length, beforeRetry + 1);
  pass('Actual unapproved Service404 stays an explicit unknown/error state; user retry performs one current public read and never publishes a fabricated empty detail');

  for (const [method, id] of [['branch', fixture.branchId], ['business', fixture.businessId], ['staffMember', fixture.staff[0].id]]) {
    const loader = options => h.catalog[method](id, options);
    state = await until(loader, state => state.phase === 'READY'); assert.equal(state.data.id, id);
  }
  pass('The same real hook consumes current approved Branch, Business and Staff resource DTOs through all updated anonymous single-detail signal adapters');

  const seenStaff = arm('/staff/' + fixture.staff[0].id), captured = state.reload, pending = state.reload(); await seenStaff;
  h.dispose(); const beforeStop = requests.length; release(); await pending; await captured(); await pause();
  assert.equal(requests.length, beforeStop); assert.equal(h.late, 0);
  pass('Unmount during a genuinely buffered Staff response settles the old read and prevents late hook updates or captured-action I/O');

  const evidence = { task: 'P06-T056', status: 'PASS', createdAt: new Date().toISOString(), scope: 'Actual useDiscoveryResource/controller/catalog/client with controlled React-hook effects and real anonymous dedicated NEW HTTP/PostgreSQL DTOs; original detail screens not yet integrated', results, requests,
    limits: ['React effects are a controlled hook boundary; no mounted Detail UI/Root/navigation/native render acceptance.', 'Ignored-signal deadline/RetryAfter/reentrant observers/undefined payload/error edge cases proven offline with controlled clock.', 'Held replies contain actual buffered server body and deliberately ignore later transport abort so publication fences are exercised.', 'No Backend/schema/model/migration/OLD/Web/privateCustomer/fixture writes/native/push/PR changes.'] };
  fs.writeFileSync(path.join(root, '.local/mvp48/mobile-public-resource-http-result.json'), JSON.stringify(evidence, null, 2) + '\n');
  completed = true; process.stdout.write(JSON.stringify({ task: evidence.task, status: evidence.status, scenarios: results.length, requests: requests.length }) + '\n');
})().catch(error => { release(); teardown(); completed = true; process.stderr.write(error.stack + '\n'); process.exitCode = 1; });
