const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { harness } = require('./public-resource-harness.cjs');
const root = path.resolve(__dirname, '../..'), base = 'http://127.0.0.1:3000/api/v1';
let completed = false, teardown = () => {}, release = () => {};
process.once('beforeExit', () => { if (!completed) { process.stderr.write('Incomplete P06-T058 live acceptance\n'); process.exitCode = 1; } });
(async () => {
  const env = JSON.parse(fs.readFileSync(path.join(root, '.local/mvp48/web-browser-fixture.json'), 'utf8'));
  assert.ok(env.scope.includes('mvp48_api_preview_20261016a'), 'Dedicated NEW preview required');
  const fixture = JSON.parse(fs.readFileSync(path.join(root, '.local/mvp48/public-browser-fixture.json'), 'utf8'));
  const requests = [], results = [], feeds = [], observed = {}; let heldPath = null, arrived = () => {}, held;
  const h = harness({ entry: 'src/hooks/useDetailPages.ts', also: ['src/api/catalogDetail.ts', 'src/context/detailPages.ts'], clock: false, base, transport: async (url, init) => {
    assert.ok(url.startsWith(base + '/')); assert.equal(init.method ?? 'GET', 'GET'); assert.equal(init.credentials, 'omit');
    for (const header of ['Authorization', 'Cookie', 'Proxy-Authorization']) assert.equal(init.headers.has(header), false);
    assert.ok(init.signal instanceof AbortSignal);
    const u = new URL(url), route = u.pathname.replace('/api/v1', ''), hold = heldPath === route; if (hold) heldPath = null;
    const response = await fetch(url, { ...init, signal: init.signal ?? AbortSignal.timeout(15000) }), body = await response.text();
    requests.push({ path: route, query: u.search, method: 'GET', status: response.status, bearer: false, actualBufferedBodyHeld: hold });
    if (hold) { arrived(); await held; }
    return new Response(body, { status: response.status, headers: response.headers });
  } });
  teardown = () => { for (const feed of feeds) feed.dispose(); h.dispose(); };
  const api = h.modules['src/api/catalogDetail.ts'].catalogDetailApi, context = h.modules['src/context/detailPages.ts'];
  const create = (slot, primary) => { const feed = context.createDetailPages(slot, primary); feeds.push(feed); return feed; };
  const pass = scenario => { results.push({ scenario, status: 'PASS' }); process.stdout.write('PASS ' + scenario + '\n'); };
  const arm = route => { heldPath = route; held = new Promise(resolve => { release = resolve; }); return new Promise(resolve => { arrived = resolve; }); };
  const pause = () => new Promise(resolve => setTimeout(resolve, 5));
  async function until(slot, primary, predicate, enabled = true) {
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline) { const state = h.render(slot, primary, enabled); h.flush(); if (predicate(state)) return state; await pause(); }
    throw Error('Detail page hook condition timed out');
  }
  const service = await api.service(fixture.services[0].id, { signal: new AbortController().signal });
  h.render('variants', service); h.flush(); h.restart();
  let state = await until('variants', service, s => s.phase === 'READY');
  observed.variants = state.total; assert.ok(state.items.every(v => v.serviceId === service.service.id)); assert.ok(state.items.length > 0 && state.items.length <= 20);
  assert.equal(requests.filter(r => r.path.endsWith('/variants')).length, 1);
  const staff = create('staff', service), serviceGallery = create('gallery', service); await Promise.all([staff.initialize(), serviceGallery.initialize()]);
  assert.ok(staff.getSnapshot().items.every(person => person.branchId === service.branch.id)); assert.ok(staff.getSnapshot().items.some(person => person.id === fixture.staff[0].id));
  observed.qualifiedStaff = staff.getSnapshot().total; observed.serviceGallery = serviceGallery.getSnapshot().total;
  pass('Actual primary Service independently loads a bounded Variant hook page, Service-qualified public Staff and marketing gallery with exact current resource IDs and anonymous signals; Strict replay does not duplicate the Variant read');

  const person = await api.staff(fixture.staff[0].id, { signal: new AbortController().signal }), qualified = create('services', person); await qualified.initialize();
  assert.ok(qualified.getSnapshot().items.every(item => item.staffId === person.staff.id && item.branchId === person.branch.id));
  assert.ok(qualified.getSnapshot().items.some(item => item.id === service.service.id)); observed.qualifiedServices = qualified.getSnapshot().total;
  pass('Actual Staff-qualified Service page retains verified Staff and Branch provenance and includes the real Service, without inventing full detail or slot availability');

  const branch = await api.branch(fixture.branchId, { signal: new AbortController().signal }), branchServices = create('services', branch), branchStaff = create('staff', branch), branchGallery = create('gallery', branch);
  await Promise.all([branchServices.initialize(), branchStaff.initialize(), branchGallery.initialize()]);
  assert.ok(branchServices.getSnapshot().items.every(item => item.branchId === branch.branch.id)); assert.ok(branchStaff.getSnapshot().items.every(item => item.branchId === branch.branch.id));
  observed.branchServices = branchServices.getSnapshot().total; observed.branchStaff = branchStaff.getSnapshot().total; observed.branchGallery = branchGallery.getSnapshot().total;
  const actualPhoto = branchGallery.getSnapshot().items.find(item => item.mediaId === fixture.marketing.id); assert.ok(actualPhoto); assert.equal(actualPhoto.imageType, 'PROMOTIONAL');
  assert.equal(actualPhoto.contentUrl, '/api/v1/media/public/' + fixture.marketing.id);
  const beforeMore = requests.length, hasMore = branchServices.getSnapshot().hasMore;
  const more = branchServices.loadMore(); if (hasMore) assert.equal(branchServices.loadMore(), more); await more;
  assert.equal(requests.length, beforeMore + (hasMore ? 1 : 0)); assert.ok(branchServices.getSnapshot().items.length <= 40);
  assert.equal(branchServices.getSnapshot().phase, 'READY'); assert.equal(branchServices.getSnapshot().moreError, null);
  assert.equal(branchServices.getSnapshot().page, hasMore ? 2 : 1);
  observed.branchLoadedAfterExplicitMore = branchServices.getSnapshot().items.length;
  assert.equal(observed.branchLoadedAfterExplicitMore, Math.min(40, observed.branchServices));
  assert.equal(new Set(branchServices.getSnapshot().items.map(item => item.id)).size, observed.branchLoadedAfterExplicitMore);
  if (observed.branchServices <= 40) assert.equal(branchServices.getSnapshot().hasMore, false);
  pass('Actual Venue independently reads current Branch Services/Staff and real public promotional photo; page20 never auto-walks and explicit load-more follows the server hasMore proof');

  const old = state, seen = arm('/services/' + service.service.id + '/variants'), pending = state.reload(); await seen;
  const suspended = h.render('variants', undefined); assert.equal(suspended.items.length, 0); assert.equal(suspended.total, null); h.flush();
  const freshProof = await api.service(service.service.id, { signal: new AbortController().signal }), beforeFresh = requests.length;
  state = await until('variants', freshProof, s => s.phase === 'READY'); assert.equal(requests.length, beforeFresh + 1);
  const beforeRelease = requests.length; release(); await pending; await old.reload(); await old.loadMore(); await pause(); assert.equal(requests.length, beforeRelease); assert.equal(h.render('variants', freshProof).items[0].serviceId, service.service.id); h.flush();
  pass('Genuinely buffered old Variant page is masked through primary-loading undefined and a fresh same-ID primary proof; it cannot append old options or revive old reload/load-more actions');

  state = await until('gallery', branch, s => s.phase === 'READY'); assert.ok(state.items.some(item => item.mediaId === fixture.marketing.id));
  const oldGallery = state, off = h.render('gallery', branch, false); assert.equal(off.phase, 'SUSPENDED'); assert.equal(off.total, null); h.flush();
  const beforeEnable = requests.length; state = await until('gallery', branch, s => s.phase === 'READY'); assert.equal(requests.length, beforeEnable + 1); await oldGallery.reload(); assert.equal(requests.length, beforeEnable + 1);
  pass('Gallery disable masks prior public entries immediately, re-enable revalidates the same actual Branch gallery and old view callbacks remain inactive');

  const seenGallery = arm('/media/gallery/public/branch/' + branch.branch.id), captured = state.reload, stopped = state.reload(); await seenGallery;
  teardown(); const beforeStop = requests.length; release(); await stopped; await captured(); await pause(); assert.equal(requests.length, beforeStop); assert.equal(h.late, 0);
  pass('Unmount settles a genuinely held gallery read, discards old public entries and prevents late hook notifications or captured-action requests');

  const evidence = { task: 'P06-T058', status: 'PASS', createdAt: new Date().toISOString(), scope: 'Actual useDetailPages and current feed/resource/catalog/media adapters over dedicated NEW anonymous HTTP/PostgreSQL; controlled React effects and readonly TEST ONLY fixtures', observed, results, requests,
    limits: ['No original detail-screen UI/native Image/cache/Result consent/booking/mounted Root acceptance.', 'Actual Branch total/loaded counts and explicit page2 are recorded;20+1/duplicate/changed-total/overlap/error/RetryAfter/deadline/reentry cases are additionally proven offline rather than fabricating extra live rows.', 'Held responses contain actual server body and deliberately ignore later transport abort; each public request has its own Backend snapshot.', 'No schema/model/migration/Backend/OLD/Web/privateCustomer/fixture writes/native/push/PR changes.'] };
  fs.writeFileSync(path.join(root, '.local/mvp48/mobile-detail-pages-http-result.json'), JSON.stringify(evidence, null, 2) + '\n');
  completed = true; process.stdout.write(JSON.stringify({ task: evidence.task, status: evidence.status, scenarios: results.length, requests: requests.length }) + '\n');
})().catch(error => { release(); teardown(); completed = true; process.stderr.write(error.stack + '\n'); process.exitCode = 1; });
