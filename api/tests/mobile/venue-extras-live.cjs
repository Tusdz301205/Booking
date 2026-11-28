const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { harness } = require('./public-resource-harness.cjs');
const root = path.resolve(__dirname, '../..'), base = 'http://127.0.0.1:3000/api/v1';
let completed = false, teardown = () => {}, release = () => {};
process.once('beforeExit', () => { if (!completed) { process.stderr.write('Incomplete P06-T064 live acceptance\n'); process.exitCode = 1; } });
(async () => {
  const env = JSON.parse(fs.readFileSync(path.join(root, '.local/mvp48/web-browser-fixture.json'), 'utf8'));
  assert.ok(env.scope.includes('mvp48_api_preview_20261016a'));
  const fixture = JSON.parse(fs.readFileSync(path.join(root, '.local/mvp48/public-browser-fixture.json'), 'utf8'));
  const requests = [], results = [], observed = {}; let heldPath = null, arrived = () => {}, held;
  const h = harness({ entry: 'src/hooks/useVenueExtras.ts', also: ['src/api/catalogDetail.ts', 'src/api/combos.ts'], clock: false, base, transport: async (url, init) => {
    assert.ok(url.startsWith(base + '/')); assert.equal(init.method ?? 'GET', 'GET'); assert.equal(init.credentials, 'omit'); assert.ok(init.signal instanceof AbortSignal);
    for (const key of ['Authorization', 'Cookie', 'Proxy-Authorization']) assert.equal(init.headers.has(key), false);
    const u = new URL(url), route = u.pathname.replace('/api/v1', ''), hold = route === heldPath; if (hold) heldPath = null;
    const response = await fetch(url, init), body = await response.text();
    requests.push({ path: route, query: u.search, status: response.status, method: 'GET', bearer: false, actualBufferedBodyHeld: hold });
    if (hold) { arrived(); await held; }
    return new Response(body, { status: response.status, headers: response.headers });
  } });
  teardown = () => h.dispose();
  const api = h.modules['src/api/catalogDetail.ts'].catalogDetailApi, comboApi = h.modules['src/api/combos.ts'].combosApi;
  const pass = scenario => { results.push({ scenario, status: 'PASS' }); process.stdout.write('PASS ' + scenario + '\n'); };
  const arm = route => { heldPath = route; held = new Promise(resolve => { release = resolve; }); return new Promise(resolve => { arrived = resolve; }); };
  const pause = () => new Promise(resolve => setTimeout(resolve, 5));
  const healthy = s => s.hours.phase === 'READY' && s.categories.phase === 'READY' && s.combos.phase === 'READY';
  async function until(proof, predicate, enabled = true) {
    const end = Date.now() + 20000;
    while (Date.now() < end) { const state = h.render(proof, enabled); h.flush(); if (predicate(state)) return state; await pause(); }
    throw Error('Venue extras hook condition timed out');
  }
  const proof = await api.branch(fixture.branchId, { signal: new AbortController().signal }), before = requests.length;
  h.render(proof); h.flush(); h.restart(); let state = await until(proof, healthy);
  assert.equal(requests.length, before + 3); assert.ok(requests.slice(before).every(r => r.status === 200));
  const expected = ['/branches/' + proof.branch.id + '/working-hours', '/services/categories', '/combos'];
  assert.ok(requests.slice(before).every(r => expected.includes(r.path)));
  for (const r of requests.slice(before).filter(r => r.path !== expected[0])) { const q = new URLSearchParams(r.query); assert.equal(q.get('page'), '1'); assert.equal(q.get('limit'), '20'); assert.equal(q.get(r.path === '/combos' ? 'branchId' : 'businessId'), r.path === '/combos' ? proof.branch.id : proof.business.id); }
  assert.ok(state.categories.items.length > 0 && state.categories.items.length <= 20); assert.ok(state.combos.items.length > 0 && state.combos.items.length <= 20);
  assert.ok(state.categories.items.every(c => c.businessId === proof.business.id)); assert.ok(state.combos.items.every(c => c.branchId === proof.branch.id && c.shopName === proof.branch.name && c.address === proof.branch.address));
  observed.weeklyConfigured = state.hours.data.configured; observed.weeklyDays = state.hours.data.days.length; observed.businessCategoryTotal = state.categories.total; observed.branchComboTotal = state.combos.total;
  pass('Actual current Venue proof loads independent weekly hours and bounded Business categories/Branch Combo pages anonymously; Strict replay reads each rail once with no metadata fanout');

  const combo = state.combos.items[0], detail = await comboApi.detail(combo.id, { signal: new AbortController().signal });
  assert.equal(detail.branchId, proof.branch.id); assert.equal(detail.price, combo.price); assert.deepEqual(JSON.parse(JSON.stringify(detail.members)), JSON.parse(JSON.stringify(combo.members))); assert.equal(detail.durationMinutes, combo.durationMinutes);
  observed.comboId = combo.id; observed.comboPrice = combo.price; observed.comboPriceLabel = combo.priceLabel; observed.comboTotalUnits = combo.totalUnits;
  const count = requests.length, hoursProof = state.hours.data, categoryProof = state.categories.items; await state.combos.reload(); state = await until(proof, healthy);
  assert.equal(requests.length, count + 1); assert.equal(requests.at(-1).path, '/combos'); assert.equal(state.hours.data, hoursProof); assert.equal(state.categories.items, categoryProof);
  pass('Actual branch Combo price/members/units/duration match its independent public detail, and Combo-only refresh preserves current weekly hours and category proof');

  for (const slot of ['categories', 'combos']) { const value = state[slot], prior = requests.length, hasMore = value.hasMore, work = value.loadMore(); await work; state = await until(proof, s => healthy(s) && !s[slot].isLoadingMore); assert.equal(state[slot].moreError, null); assert.equal(state[slot].page, hasMore ? 2 : 1); assert.equal(requests.length, prior + (hasMore ? 1 : 0)); assert.equal(state[slot].items.length, Math.min(hasMore ? 40 : 20, state[slot].total)); assert.equal(new Set(state[slot].items.map(row => row.id)).size, state[slot].items.length); }
  observed.liveExplicitSecondPageExercised = observed.businessCategoryTotal > 20 || observed.branchComboTotal > 20;
  pass('Actual category/Combo hasMore is respected: only explicit additional page reads are permitted, and exhausted real lists issue no fabricated next-page read');

  const old = state, seen = arm(expected[0]), pending = state.hours.reload(); await seen;
  const freshProof = await api.branch(proof.branch.id, { signal: new AbortController().signal }), priorFresh = requests.length;
  const masked = h.render(freshProof); assert.equal(masked.hours.data, undefined); assert.equal(masked.categories.total, null); assert.equal(masked.combos.items.length, 0); h.flush(); state = await until(freshProof, healthy); assert.equal(requests.length, priorFresh + 3);
  release(); await pending; const priorRelease = requests.length; for (const slot of ['hours', 'categories', 'combos']) await old[slot].reload(); await pause(); assert.equal(requests.length, priorRelease); assert.equal(h.render(freshProof).hours.data, state.hours.data); h.flush();
  pass('Genuinely buffered old weekly body cannot publish under a fresh same-ID primary; all three rails revalidate once and old retry callbacks remain inactive');

  const captured = state, disabled = h.render(freshProof, false); for (const slot of ['hours', 'categories', 'combos']) assert.equal(disabled[slot].phase, 'SUSPENDED'); h.flush(); const priorEnable = requests.length; state = await until(freshProof, healthy); assert.equal(requests.length, priorEnable + 3); for (const slot of ['hours', 'categories', 'combos']) await captured[slot].reload(); assert.equal(requests.length, priorEnable + 3);
  pass('Focus disable immediately masks optional data; re-enable revalidates all actual rails and prior-view callbacks cannot regain authority');

  const hidden = await api.branch(fixture.privateBranch.id, { signal: new AbortController().signal }).then(() => null, error => error); assert.equal(hidden.status, 404); const beforeMissing = requests.length, unavailable = h.render(undefined); for (const slot of ['hours', 'categories', 'combos']) assert.equal(unavailable[slot].phase, 'SUSPENDED'); h.flush(); await pause(); assert.equal(requests.length, beforeMissing);
  pass('Actual unapproved Branch404 leaves primary proof absent and dispatches no supplemental child reads');

  state = await until(freshProof, healthy); const stopped = state, gotCombo = arm('/combos'), unmountWork = state.combos.reload(); await gotCombo; teardown(); const priorStop = requests.length; release(); await unmountWork; for (const slot of ['hours', 'categories', 'combos']) await stopped[slot].reload(); await pause(); assert.equal(requests.length, priorStop); assert.equal(h.late, 0);
  pass('Unmount logically settles a genuinely held Combo body and rejects all captured optional actions without late React notifications');

  const evidence = { task: 'P06-T064', status: 'PASS', createdAt: new Date().toISOString(), scope: 'Actual useVenueExtras/useDetailPages/publicResource/current anonymous adapters over dedicated NEW HTTP/PostgreSQL with controlled React effects, readonly TEST ONLY fixtures', observed, results, requests,
    limits: ['Data-only integration; original Venue UI/Promo004/Booking/Root/native acceptance remains pending.', 'Actual positive totals and whether a live second page occurred are recorded;20+1/changed-total/duplicates/foreign-scope/errors/429/deadlines are additionally proven offline, without fabricated live rows.', 'Weekly hours do not establish holiday/current-open/slot availability; no whole Business review metrics are labeled Branch metrics.', 'Held bodies are actual server replies buffered after fetch; each public request has its own Backend snapshot.', 'No Backend/schema/migration/OLD/Web/privateCustomer/fixture writes/newdeps/native/push/PR changes.'] };
  fs.writeFileSync(path.join(root, '.local/mvp48/mobile-venue-extras-http-result.json'), JSON.stringify(evidence, null, 2) + '\n'); completed = true;
  process.stdout.write(JSON.stringify({ task: evidence.task, status: evidence.status, scenarios: results.length, requests: requests.length, observed }) + '\n');
})().catch(error => { release(); teardown(); completed = true; process.stderr.write(error.stack + '\n'); process.exitCode = 1; });
