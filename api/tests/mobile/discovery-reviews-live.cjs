const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { harness } = require('./public-resource-harness.cjs');
const root = path.resolve(__dirname, '../..'), base = 'http://127.0.0.1:3000/api/v1';
let completed = false, teardown = () => {}, release = () => {};
process.once('beforeExit', () => { if (!completed) { process.stderr.write('Incomplete P06-T061 HTTP acceptance\n'); process.exitCode = 1; } });
(async () => {
  const env = JSON.parse(fs.readFileSync(path.join(root, '.local/mvp48/web-browser-fixture.json'), 'utf8'));
  assert.ok(env.scope.includes('mvp48_api_preview_20261016a'), 'Dedicated NEW preview required');
  const fixture = JSON.parse(fs.readFileSync(path.join(root, '.local/mvp48/public-browser-fixture.json'), 'utf8'));
  const requests = [], results = [], observed = {}; let heldPath = null, arrived = () => {}, held;
  const h = harness({ entry: 'src/components/DiscoveryReviews.tsx', also: ['src/api/publicReviews.ts'], clock: false, base,
    mocks: { 'react-native': { Text: 'Text', View: 'View', StyleSheet: { create: value => value } }, '../ui': { AppButton: 'AppButton', EmptyState: 'EmptyState', LoadingState: 'LoadingState', RatingPill: 'RatingPill' } },
    transport: async (url, init) => {
      assert.ok(url.startsWith(base + '/')); assert.equal(init.method ?? 'GET', 'GET'); assert.equal(init.credentials, 'omit');
      for (const header of ['Authorization', 'Cookie', 'Proxy-Authorization']) assert.equal(init.headers.has(header), false);
      const u = new URL(url), route = u.pathname.replace('/api/v1', ''), hold = heldPath === route; if (hold) heldPath = null;
      const response = await fetch(url, { ...init, signal: init.signal ?? AbortSignal.timeout(15000) }), body = await response.text();
      requests.push({ path: route, query: u.search, method: 'GET', status: response.status, bearer: false, actualBufferedBodyHeld: hold });
      if (hold) { arrived(); await held; }
      return new Response(body, { status: response.status, headers: response.headers });
    } }); teardown = h.dispose;
  const api = h.modules['src/api/publicReviews.ts'].publicReviewsApi;
  const all = (tree, type, predicate = () => true) => { const found = []; function walk(node) { if (!node || typeof node !== 'object') return; if (Array.isArray(node)) return node.forEach(walk); if (node.type === type && predicate(node.props)) found.push(node); walk(node.props?.children); } walk(tree); return found; };
  const find = (tree, type, predicate) => all(tree, type, predicate)[0];
  const text = tree => all(tree, 'Text').map(node => { const content = value => Array.isArray(value) ? value.map(content).join('') : typeof value === 'string' || typeof value === 'number' ? String(value) : ''; return content(node.props.children); }).join(' ');
  const pass = scenario => { results.push({ scenario, status: 'PASS' }); process.stdout.write('PASS ' + scenario + '\n'); };
  const arm = route => { heldPath = route; held = new Promise(resolve => { release = resolve; }); return new Promise(resolve => { arrived = resolve; }); };
  const pause = () => new Promise(resolve => setTimeout(resolve, 5));
  async function until(props, predicate) { const deadline = Date.now() + 20000; while (Date.now() < deadline) { const tree = h.render(props); h.flush(); if (predicate(tree)) return tree; await pause(); } throw Error('Actual Review widget condition timed out'); }
  const ready = tree => !find(tree, 'LoadingState') && !find(tree, 'EmptyState') && all(tree, 'RatingPill').length > 0;
  const business = { kind: 'business', id: fixture.businessId }, first = await api.list('business', fixture.businessId, { page: 1, limit: 1 });
  assert.ok(first.total >= 2 && first.items[0].itemRatings.length > 0);
  const purchased = first.items[0].itemRatings[0], serviceId = purchased.service.serviceId, staffId = purchased.staff.id;
  await h.catalog.service(serviceId); await h.catalog.staffMember(staffId);
  h.render(business); h.flush(); h.restart(); let tree = await until(business, ready);
  assert.ok(text(tree).includes('Đánh giá toàn salon')); assert.ok(text(tree).includes(purchased.service.serviceNameSnapshot)); assert.ok(text(tree).includes(purchased.staff.name));
  assert.equal(all(tree, 'RatingPill')[0].props.count, first.metrics.reviewCount); assert.equal(all(tree, 'RatingPill')[1].props.count, first.metrics.ratedUnitCount);
  observed.businessReviews = first.metrics.reviewCount; observed.businessRatedUnits = first.metrics.ratedUnitCount;
  assert.equal(requests.filter(r => r.path === '/reviews/business/' + fixture.businessId && new URLSearchParams(r.query).get('limit') === '20').length, 1);
  pass('Actual original Review widget anonymously renders whole-salon scope, separate real Booking/unit counts and purchased Service/Staff attribution with one bounded read after Strict replay');

  const second = await api.list('business', fixture.businessId, { page: 2, limit: 1 }); assert.equal(second.total, first.total); assert.notEqual(second.items[0].id, first.items[0].id);
  const afterLast = await api.list('business', fixture.businessId, { page: first.total + 1, limit: 1 }); assert.equal(afterLast.items.length, 0); assert.equal(afterLast.total, first.total); assert.equal(afterLast.metrics.reviewCount, first.total);
  pass('Actual public Review API serves a distinct explicit second page and genuine past-last empty while retaining positive aggregate totals; it does not walk remaining pages');

  tree = await until({ kind: 'service', id: serviceId }, ready); assert.ok(text(tree).includes(purchased.service.serviceNameSnapshot)); observed.serviceReviewCount = all(tree, 'RatingPill')[0].props.count;
  tree = await until({ kind: 'staff', id: staffId }, ready); assert.ok(text(tree).includes(purchased.staff.name)); observed.staffReviewCount = all(tree, 'RatingPill')[0].props.count;
  pass('Actual Service and Staff target widgets consume current scoped public reviews and preserve purchased names/current Staff attribution without requiring a Staff login or private Customer read');

  const filtered = { ...business, rating: first.items[0].rating }; tree = await until(filtered, ready);
  assert.equal(all(tree, 'RatingPill')[0].props.value, filtered.rating); const query = new URLSearchParams(requests.at(-1).query); assert.equal(query.get('rating'), String(filtered.rating)); assert.equal(query.get('page'), '1');
  pass('A real parent Booking-rating filter reaches the current API on page1, resets the widget query and keeps unit scores separate from the parent rating');

  const seen = arm('/reviews/staff/' + staffId), heldProps = { kind: 'staff', id: staffId, rating: filtered.rating }; h.render(heldProps); h.flush(); await seen;
  tree = h.render(business); assert.ok(find(tree, 'LoadingState')); assert.equal(text(tree).includes(purchased.service.serviceNameSnapshot), false); h.flush(); tree = await until(business, ready);
  const count = requests.length; release(); await pause(); tree = h.render(business); h.flush(); assert.equal(requests.length, count); assert.equal(all(tree, 'RatingPill')[0].props.count, first.metrics.reviewCount); assert.equal(all(tree, 'RatingPill')[1].props.count, first.metrics.ratedUnitCount);
  pass('Genuinely buffered old filtered Staff response cannot replace a new whole-salon widget or its Booking/unit metrics after the target changes');

  const privateProps = { kind: 'staff', id: fixture.privateStaff.id }; tree = await until(privateProps, tree => Boolean(find(tree, 'EmptyState', p => p.title === 'Chưa tải được đánh giá')));
  assert.equal(requests.at(-1).status, 404); assert.equal(text(tree).includes('Chưa có đánh giá.'), false); const oldRetry = find(tree, 'EmptyState').props.onAction, beforeRetry = requests.length;
  await oldRetry(); tree = await until(privateProps, tree => Boolean(find(tree, 'EmptyState'))); assert.equal(requests.length, beforeRetry + 1); assert.equal(requests.at(-1).status, 404);
  assert.equal(h.render({ ...privateProps, enabled: false }), null); h.flush(); tree = await until(business, ready); const restored = requests.length; await oldRetry(); assert.equal(requests.length, restored);
  pass('Actual unapproved Staff404 remains a visible retryable error, never false zero; disabled view masks it and an old retry cannot dispatch after another target is restored');

  const seenBusiness = arm('/reviews/business/' + fixture.businessId); h.render(filtered); h.flush(); await seenBusiness; h.dispose(); const beforeStop = requests.length; release(); await pause(); assert.equal(requests.length, beforeStop); assert.equal(h.late, 0);
  pass('Unmount during a genuinely buffered public review response leaves no late hook update or extra read');

  const evidence = { task: 'P06-T061', status: 'PASS', createdAt: new Date().toISOString(), scope: 'Actual DiscoveryReviews TSX/current strict Review adapter/resource/client over dedicated NEW anonymous HTTP/PostgreSQL; controlled React/native primitives and readonly TEST ONLY review fixtures', observed, results, requests,
    limits: ['No mounted full Service/Staff/Venue screen/Root/native visual acceptance or Review-create flow.', 'Actual fixture has two salon Reviews and three rated units; widget20+1 cursor/error/RetryAfter/past-last states and original shared-style hashes are additionally proven offline.', 'Native components are controlled boundaries; actual page controls use existing AppButton/styles, real native layout remains unrun per device gate.', 'Held replies contain actual server body and deliberately ignore later abort; no schema/model/Backend/OLD/Web/privateCustomer/fixture writes/native/push/PR changes.'] };
  fs.writeFileSync(path.join(root, '.local/mvp48/mobile-discovery-reviews-http-result.json'), JSON.stringify(evidence, null, 2) + '\n'); completed = true;
  process.stdout.write(JSON.stringify({ task: evidence.task, status: evidence.status, scenarios: results.length, requests: requests.length }) + '\n');
})().catch(error => { release(); teardown(); completed = true; process.stderr.write(error.stack + '\n'); process.exitCode = 1; });
