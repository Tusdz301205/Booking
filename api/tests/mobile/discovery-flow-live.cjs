// Read-only cross-screen protocol acceptance. Native navigation/context rendering remains a later gate.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { harness: homeHarness } = require('./home-screen-harness.cjs');
const { harness: searchHarness } = require('./search-screen-harness.cjs');
const root = path.resolve(__dirname, '../..'), base = 'http://127.0.0.1:3000/api/v1';
let completed = false;
const disposables = [];
process.once('beforeExit', () => {
  if (!completed) { process.stderr.write('Incomplete P06-T002 discovery acceptance\n'); process.exitCode = 1; }
});
(async () => {
  const env = JSON.parse(fs.readFileSync(path.join(root, '.local/mvp48/web-browser-fixture.json'), 'utf8'));
  assert.ok(env.scope.includes('mvp48_api_preview_20261016a'), 'Dedicated NEW preview required');
  const fixture = JSON.parse(fs.readFileSync(path.join(root, '.local/mvp48/public-browser-fixture.json'), 'utf8'));
  const requests = [], results = [];
  const transport = screen => async (url, init) => {
    assert.ok(url.startsWith(base + '/'));
    assert.equal(init.method ?? 'GET', 'GET');
    assert.equal(init.credentials, 'omit');
    for (const header of ['Authorization', 'Cookie', 'Proxy-Authorization']) assert.equal(init.headers.has(header), false);
    const response = await fetch(url, { ...init, signal: init.signal ?? AbortSignal.timeout(15000) });
    const u = new URL(url);
    requests.push({ screen, path: u.pathname.replace('/api/v1', ''), query: u.search, status: response.status, method: 'GET', bearer: false });
    return response;
  };
  const pass = scenario => { results.push({ scenario, status: 'PASS' }); process.stdout.write('PASS ' + scenario + '\n'); };
  async function until(h, predicate) {
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline) {
      const tree = h.render(); h.flush();
      if (predicate(tree)) return tree;
      await new Promise(resolve => setTimeout(resolve, 5));
    }
    throw Error('Discovery screen condition timed out');
  }
  const home = homeHarness({ base, transport: transport('Home') }); disposables.push(home.h);
  const districts = await home.client.publicRequest(home.client.withQuery('/locations/districts', { search: fixture.district.code, page: 1, limit: 1 }));
  assert.equal(districts.items[0].id, fixture.district.id);
  const selectedDistrict = districts.items[0];
  home.setDistrict(selectedDistrict);
  let tree = await until(home.h, t => Boolean(home.find(t, 'Pressable', p => p.accessibilityLabel === 'Tìm ' + fixture.category.name)) && Boolean(home.find(t, 'Pressable', p => p.accessibilityLabel?.startsWith(fixture.services[0].name + ' tại '))));
  home.find(tree, 'Pressable', p => p.accessibilityLabel === 'Tìm ' + fixture.category.name).props.onPress();
  const [routeName, routeParams] = home.tabNavigations.at(-1);
  assert.equal(routeName, 'TimKiem'); assert.equal(routeParams.categoryId, fixture.category.id); assert.equal(routeParams.initialQuery, undefined);
  const search = searchHarness({ base, params: routeParams, district: selectedDistrict, transport: transport('Search') }); disposables.push(search);
  const list = t => search.find(t, 'FlatList');
  const exactRows = t => list(t).props.data.length === fixture.services.length && list(t).props.data.every(row => row.categoryId === fixture.category.id && row.districtId === selectedDistrict.id);
  tree = await until(search, exactRows);
  assert.deepEqual(Array.from(list(tree).props.data, row => row.id).sort(), fixture.services.map(s => s.id).sort());
  assert.equal(search.route.params.categoryId, undefined);
  const firstQuery = new URLSearchParams(requests.find(r => r.screen === 'Search' && r.path === '/services').query);
  assert.equal(firstQuery.get('categoryId'), routeParams.categoryId); assert.equal(firstQuery.get('districtId'), selectedDistrict.id);
  assert.equal(firstQuery.get('limit'), '20'); assert.equal(firstQuery.get('page'), '1');
  pass('Actual Home category callback is consumed by the actual Search screen, preserving the same current District DTO/UUID and returning all thirteen approved fixture Services anonymously');

  search.find(tree, 'Chip', p => p.label === 'Giá cao trước').props.onPress();
  search.find(tree, 'Chip', p => p.label === 'Tối đa 500.000 đ').props.onPress();
  tree = await until(search, t => exactRows(t) && requests.filter(r => r.screen === 'Search' && r.path === '/services').at(-1).query.includes('price-desc'));
  const rows = list(tree).props.data;
  for (let i = 1; i < rows.length; i++) assert.ok(BigInt(rows[i - 1].price) >= BigInt(rows[i].price));
  const priceQuery = new URLSearchParams(requests.filter(r => r.screen === 'Search' && r.path === '/services').at(-1).query);
  assert.equal(priceQuery.get('maxPrice'), '500000'); assert.equal(priceQuery.get('categoryId'), fixture.category.id); assert.equal(priceQuery.get('districtId'), selectedDistrict.id);
  const card = list(tree).props.renderItem({ item: rows[0] }); search.find(card, 'Pressable').props.onPress();
  assert.equal(search.navigations.at(-1)[1].params.serviceId, rows[0].id);
  pass('Original Search price/sort controls intersect the Home Category and District IDs on the real API, keep exact Decimal order and route the returned Service ID');

  const business = await home.client.publicRequest('/business/' + fixture.businessId + '/detail');
  const salonProof = await home.client.publicRequest(home.client.withQuery('/services', { search: business.name, districtId: selectedDistrict.id, maxPrice: '500000', sort: 'price-desc', page: 1, limit: 20 }));
  assert.ok(salonProof.total > 20 && salonProof.total <= 40, 'Retained preview salon must exercise a real second page');
  search.find(tree, 'TextInput', p => p.accessibilityLabel === 'Tìm dịch vụ hoặc cơ sở').props.onChangeText(business.name);
  tree = await until(search, t => list(t).props.data.length === 20 && list(t).props.data.every(row => row.businessId === business.id));
  assert.ok(list(tree).props.data.every(row => !row.displayName.includes(business.name)), 'Salon name must match the real Business filter rather than Service-name coincidence');
  assert.deepEqual(Array.from(list(tree).props.data, row => row.id), Array.from(salonProof.items, row => row.id));
  const salonQuery = new URLSearchParams(requests.filter(r => r.screen === 'Search' && r.path === '/services').at(-1).query);
  assert.equal(salonQuery.get('search'), business.name); assert.equal(salonQuery.has('categoryId'), false);
  assert.equal(salonQuery.get('districtId'), selectedDistrict.id); assert.equal(salonQuery.get('maxPrice'), '500000');
  pass('Searching by the current actual salon name returns its Services whose own names do not contain it, retaining District/Decimal restrictions and clearing the prior Category intentionally');

  const beforeMore = requests.filter(r => r.screen === 'Search' && r.path === '/services').length;
  assert.equal(list(tree).props.onEndReached, undefined);
  const footer = list(tree).props.ListFooterComponent;
  assert.equal(footer.props.label, 'Xem thêm dịch vụ');
  const moreA = footer.props.onPress(), moreB = footer.props.onPress(); assert.equal(moreA, moreB); await moreA;
  tree = await until(search, t => list(t).props.data.length === salonProof.total);
  assert.equal(list(tree).props.ListFooterComponent, null);
  assert.equal(new Set(list(tree).props.data.map(row => row.id)).size, salonProof.total);
  assert.ok(list(tree).props.data.every(row => row.businessId === business.id && row.districtId === selectedDistrict.id));
  assert.ok(fixture.services.every(service => list(tree).props.data.some(row => row.id === service.id)));
  assert.equal(requests.filter(r => r.screen === 'Search' && r.path === '/services').length, beforeMore + 1);
  assert.equal(new URLSearchParams(requests.filter(r => r.screen === 'Search' && r.path === '/services').at(-1).query).get('page'), '2');
  pass('Actual salon search has a real twenty-item first page and bounded final page; only explicit load-more dispatches page2, duplicate presses share one read and append each current Service once');

  search.find(tree, 'TextInput', p => p.accessibilityLabel === 'Tìm dịch vụ hoặc cơ sở').props.onChangeText(fixture.privateService.name);
  tree = await until(search, t => list(t).props.ListEmptyComponent?.props.title === 'Chưa thấy dịch vụ phù hợp');
  assert.equal(list(tree).props.data.length, 0);
  assert.equal(requests.filter(r => r.screen === 'Search' && r.path === '/services').at(-1).status, 200);
  pass('An exact known unapproved Service name yields genuine public HTTP200/empty UI, without exposing the private fixture or reporting a network failure');

  // A new Home receipt reuses Search state, as a tab navigator would; the navigator itself is not mounted here.
  search.route.params = routeParams;
  tree = await until(search, exactRows);
  assert.equal(search.route.params.categoryId, undefined);
  search.find(tree, 'Chip', p => p.label === 'Xóa tất cả').props.onPress();
  tree = await until(search, t => {
    const request = search.calls.filter(r => new URL(r.url).pathname === '/api/v1/services').at(-1);
    const q = request && new URL(request.url).searchParams;
    return q && ['search', 'categoryId', 'districtId', 'maxPrice'].every(key => !q.has(key)) && list(t).props.data.length === 20;
  });
  assert.equal(search.district, null);
  // The last dispatch may be a bounded metadata request; inspect the actual Service dispatch instead.
  const resetService = search.calls.filter(r => new URL(r.url).pathname === '/api/v1/services').at(-1);
  const resetServiceQuery = new URL(resetService.url).searchParams;
  for (const key of ['search', 'categoryId', 'districtId', 'maxPrice']) assert.equal(resetServiceQuery.has(key), false);
  assert.equal(resetServiceQuery.get('limit'), '20');
  assert.equal(resetServiceQuery.get('sort'), 'name');
  search.dispose(); home.h.dispose();
  assert.equal(search.late, 0); assert.equal(home.h.late, 0);
  pass('A second actual Home route receipt replaces existing Search text/Category; original clear-all dispatches only a bounded current query with all four filters removed, then both screen lifetimes dispose');

  const evidence = { task: 'P06-T002', status: 'PASS', createdAt: new Date().toISOString(), scope: 'Read-only actual Home-to-Search route protocol/current District DTO/anonymous HTTPPG; original TSX/hooks/client execute with controlled React/native/navigation/context boundaries', observed: { categoryServices: fixture.services.length, salonServices: salonProof.total, pageLimit: 20 }, results, requests,
    limits: ['Navigator and shared District provider are controlled boundaries; actual DTO and actual Home-produced route params are transferred unchanged. Mounted Root/destination/provider/native flow acceptance remains027/001.', 'Bounded pagination/empty/error/RetryAfter/invalid query/current credential guards and exact original styles are covered by existing domain offline/HTTP evidence, not claimed newly by this run.', 'No native render/cache acceptance, no booking creation or Customer private reads, no fixture writes, schema/Backend/OLD/Web/push/PR changes.'] };
  fs.writeFileSync(path.join(root, '.local/mvp48/mobile-discovery-flow-http-result.json'), JSON.stringify(evidence, null, 2) + '\n');
  completed = true; process.stdout.write(JSON.stringify({ task: evidence.task, status: evidence.status, scenarios: results.length, requests: requests.length }) + '\n');
})().catch(error => { disposables.forEach(h => h.dispose()); completed = true; process.stderr.write(error.stack + '\n'); process.exitCode = 1; });
