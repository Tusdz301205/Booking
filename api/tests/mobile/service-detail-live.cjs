const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { randomUUID } = require('node:crypto');
const { harness } = require('./public-resource-harness.cjs');
const root = path.resolve(__dirname, '../..'), base = 'http://127.0.0.1:3000/api/v1';
let completed = false, teardown = () => {}, release = () => {};
process.once('beforeExit', () => { if (!completed) { process.stderr.write('Incomplete P06-T062 live acceptance\n'); process.exitCode = 1; } });
(async () => {
  const env = JSON.parse(fs.readFileSync(path.join(root, '.local/mvp48/web-browser-fixture.json'), 'utf8'));
  assert.ok(env.scope.includes('mvp48_api_preview_20261016a'), 'Dedicated NEW preview required');
  const fixture = JSON.parse(fs.readFileSync(path.join(root, '.local/mvp48/public-browser-fixture.json'), 'utf8'));
  const requests = [], results = [], navigations = [], pushes = []; let focused = true, heldPath = null, arrived = () => {}, held;
  const h = harness({ entry: 'src/screens/ServiceDetailScreen.tsx', clock: false, base,
    mocks: { 'react-native': { Text: 'Text', View: 'View', ScrollView: 'ScrollView', Image: 'Image', Pressable: 'Pressable', StyleSheet: { create: value => value } },
      '@react-navigation/native': { useIsFocused: () => focused }, '../ui': { AppButton: 'AppButton', Avatar: 'Avatar', EmptyState: 'EmptyState', LoadingState: 'LoadingState', Notice: 'Notice', ScreenHeader: 'ScreenHeader' },
      '../components/DiscoveryReviews': { __esModule: true, default: 'DiscoveryReviews' } },
    transport: async (url, init) => {
      assert.ok(url.startsWith(base + '/')); assert.equal(init.method ?? 'GET', 'GET'); assert.equal(init.credentials, 'omit');
      for (const header of ['Authorization', 'Cookie', 'Proxy-Authorization']) assert.equal(init.headers.has(header), false);
      const u = new URL(url), route = u.pathname.replace('/api/v1', ''), hold = heldPath === route; if (hold) heldPath = null;
      const response = await fetch(url, { ...init, signal: init.signal ?? AbortSignal.timeout(15000) }), body = await response.text();
      requests.push({ path: route, query: u.search, method: 'GET', status: response.status, bearer: false, actualBufferedBodyHeld: hold });
      if (hold) { arrived(); await held; }
      return new Response(body, { status: response.status, headers: response.headers });
    } }); teardown = h.dispose;
  const props = { route: { name: 'ServiceDetail', key: 'TEST ONLY ServiceDetail', params: { serviceId: fixture.services[0].id, initialStaffId: fixture.staff[0].id } }, navigation: { navigate: (...args) => navigations.push(args), push: (...args) => pushes.push(args), goBack: () => {} } };
  const all = (tree, type, predicate = () => true) => { const found = []; function walk(node) { if (!node || typeof node !== 'object') return; if (Array.isArray(node)) return node.forEach(walk); if (node.type === type && predicate(node.props)) found.push(node); walk(node.props?.children); if (typeof node.type === 'function' && node.type.name === 'DetailPageStatus') walk(node.type(node.props)); } walk(tree); return found; };
  const find = (tree, type, predicate) => all(tree, type, predicate)[0], book = tree => find(tree, 'AppButton', p => p.label === 'Đặt dịch vụ này' || p.label === 'Đặt lịch với chuyên viên đã chọn');
  const text = tree => all(tree, 'Text').map(node => { const flat = value => Array.isArray(value) ? value.map(flat).join('') : typeof value === 'string' || typeof value === 'number' ? String(value) : ''; return flat(node.props.children); }).join(' ');
  const render = () => h.render(props), pass = scenario => { results.push({ scenario, status: 'PASS' }); process.stdout.write('PASS ' + scenario + '\n'); }, pause = () => new Promise(resolve => setTimeout(resolve, 5));
  const arm = route => { heldPath = route; held = new Promise(resolve => { release = resolve; }); return new Promise(resolve => { arrived = resolve; }); };
  async function until(predicate) { const deadline = Date.now() + 20000; while (Date.now() < deadline) { const tree = render(); h.flush(); if (predicate(tree)) return tree; await pause(); } throw Error('Actual Service detail screen condition timed out'); }
  const current = await h.catalog.service(fixture.services[0].id), peer = await h.catalog.service(fixture.services[1].id), beforeStart = requests.length;
  render(); h.flush(); h.restart();
  let tree = await until(t => Boolean(book(t)) && !book(t).props.disabled && all(t, 'Image').length > 0 && all(t, 'LoadingState').length === 0);
  assert.ok(text(tree).includes(current.name)); const [whole, fraction = ''] = current.price.split('.'), suffix = fraction.replace(/0+$/, '');
  const price = new Intl.NumberFormat('vi-VN').format(BigInt(whole)) + (suffix ? ',' + suffix : '') + ' đ'; assert.ok(text(tree).includes(price)); assert.ok(text(tree).includes(current.durationMinutes + ' phút'));
  assert.equal(requests.length - beforeStart, 6); assert.ok(requests.slice(beforeStart).every(request => request.status === 200));
  assert.ok(requests.slice(beforeStart).some(request => request.path === '/services/' + current.id + '/variants'));
  assert.equal(find(tree, 'DiscoveryReviews').props.id, current.id); assert.equal(find(tree, 'DiscoveryReviews').props.kind, 'service'); assert.ok(all(tree, 'Avatar').every(node => node.props.uri === undefined));
  pass('Actual original Service screen executes three current primary reads plus three bounded optional rails after Strict replay, displaying exact price/duration and real qualified Staff/public-photo data with the current Review child contract');

  book(tree).props.onPress(); assert.deepEqual(JSON.parse(JSON.stringify(navigations.at(-1))), ['Booking', { branchId: fixture.branchId, serviceIds: [current.id], initialStaffId: fixture.staff[0].id }]);
  find(tree, 'Pressable', p => p.accessibilityLabel?.startsWith('Xem chuyên viên ')).props.onPress(); assert.equal(pushes.at(-1)[0], 'StaffDetail'); assert.ok(fixture.staff.some(person => person.id === pushes.at(-1)[1].staffId));
  find(tree, 'AppButton', p => p.label === 'Chọn nhiều dịch vụ tại cơ sở').props.onPress(); assert.equal(navigations.at(-1)[1].venueId, fixture.branchId); assert.equal(navigations.at(-1)[1].serviceId, current.id);
  pass('Current original controls pass verified Branch/Service/Staff IDs as pure Booking or detail intents, without trusting price/name snapshots or creating a Booking');

  const oldImage = find(tree, 'Image'); oldImage.props.onError(); tree = await until(t => Boolean(find(t, 'Notice', p => p.title === 'Một số ảnh chưa tải được'))); assert.ok(text(tree).includes('Ảnh chưa tải được.'));
  const beforePhoto = requests.length; find(tree, 'Notice', p => p.title === 'Một số ảnh chưa tải được').props.onAction(); tree = await until(t => all(t, 'Image').length > 0 && !find(t, 'Notice', p => p.title === 'Một số ảnh chưa tải được'));
  assert.equal(requests.length, beforePhoto + 1); assert.ok(requests.at(-1).path.startsWith('/media/gallery/public/service/')); oldImage.props.onError(); tree = render(); h.flush(); assert.equal(find(tree, 'Notice', p => p.title === 'Một số ảnh chưa tải được'), undefined);
  pass('Controlled native Image error for an actual public entry keeps the original photo-sized fallback and explicit gallery-only retry; an old Image handler cannot clear refreshed entries');

  props.route.params.initialStaffId = randomUUID(); tree = await until(t => Boolean(find(t, 'Notice', p => p.title === 'Chuyên viên đã chọn không còn nhận dịch vụ này'))); assert.equal(book(tree).props.disabled, true);
  const beforeBlocked = navigations.length; book(tree).props.onPress(); assert.equal(navigations.length, beforeBlocked);
  find(tree, 'AppButton', p => p.label === 'Bỏ lựa chọn chuyên viên').props.onPress(); tree = await until(t => Boolean(book(t)) && !book(t).props.disabled); const cleared = book(tree); cleared.props.onPress(); assert.equal('initialStaffId' in navigations.at(-1)[1], false);
  props.route.params.initialStaffId = fixture.staff[0].id; tree = await until(t => book(t)?.props.label === 'Đặt lịch với chuyên viên đã chọn'); const beforeOld = navigations.length; cleared.props.onPress(); assert.equal(navigations.length, beforeOld);
  pass('An unproved route Staff intent cannot silently become AUTO; only explicit clear permits general booking, and restoring a verified Staff intent invalidates the old cleared-view action');

  const oldBook = book(tree), beforeFocus = requests.length; focused = false; tree = render(); h.flush(); assert.equal(text(tree).includes(current.name), false); oldBook.props.onPress(); assert.equal(navigations.length, beforeOld);
  focused = true; tree = await until(t => Boolean(book(t)) && !book(t).props.disabled && all(t, 'LoadingState').length === 0); assert.equal(requests.length, beforeFocus + 6);
  pass('Losing screen focus masks primary and optional data before cleanup; refocus revalidates one bounded composition and cannot reactivate a captured old Booking action');

  focused = false; render(); h.flush(); const seen = arm('/services/' + current.id); focused = true; render(); h.flush(); await seen;
  props.route.params = { serviceId: peer.id }; tree = render(); assert.ok(find(tree, 'LoadingState')); assert.equal(text(tree).includes(current.name), false); h.flush();
  tree = await until(t => text(t).includes(peer.name) && Boolean(book(t)) && all(t, 'LoadingState').length === 0); const beforeRelease = requests.length; release(); await pause(); tree = render(); h.flush(); assert.equal(requests.length, beforeRelease); assert.ok(text(tree).includes(peer.name));
  pass('Genuinely buffered old Service response cannot start Branch/Business follow-ups or replace the new Service/rail view after route navigation');

  props.route.params = { serviceId: fixture.privateService.id }; tree = await until(t => Boolean(find(t, 'EmptyState', p => p.title === 'Chưa mở được dịch vụ'))); assert.equal(requests.at(-1).status, 404); assert.equal(find(tree, 'DiscoveryReviews'), undefined);
  const oldRetry = find(tree, 'EmptyState').props.onAction, beforeRetry = requests.length; await oldRetry(); tree = await until(t => Boolean(find(t, 'EmptyState'))); assert.equal(requests.length, beforeRetry + 1); assert.equal(requests.at(-1).status, 404);
  props.route.params = { serviceId: peer.id }; tree = await until(t => text(t).includes(peer.name) && Boolean(book(t)) && all(t, 'LoadingState').length === 0); const restored = requests.length; await oldRetry(); assert.equal(requests.length, restored);
  pass('Actual unapproved primary Service404 starts no dependent rails or Review child; retry stays a real failed primary read and an old retry cannot dispatch after another Service is restored');

  focused = false; render(); h.flush(); const seenStaff = arm('/staff'); let staffArrived = false; void seenStaff.then(() => { staffArrived = true; }); focused = true; render(); h.flush();
  tree = await until(t => staffArrived && Boolean(book(t))); await seenStaff; const captured = book(tree); h.dispose(); const beforeStop = requests.length; release(); captured?.props.onPress(); oldImage.props.onError(); await pause(); assert.equal(requests.length, beforeStop); assert.equal(h.late, 0);
  pass('Unmount while a genuinely buffered qualified-Staff page is pending settles its lifecycle and prevents late screen updates, image mutations or captured Booking navigation');

  const evidence = { task: 'P06-T062', status: 'PASS', createdAt: new Date().toISOString(), scope: 'Actual original ServiceDetailScreen/current primary+optional hooks/controllers/API over dedicated NEW anonymous HTTP/PostgreSQL; controlled Native/navigation/focus and independently accepted real Review child boundary', results, requests,
    limits: ['No mounted Booking destination/command, Promotions004/fullMOB06, Root or native visual/cache acceptance; only pure real-ID navigation intents are asserted.', 'DiscoveryReviews child boundary is controlled here; actual widget/API acceptance is recorded independently under061 and no fake production component is shipped.', 'Off-page21stStaff, zero-price, per-rail failures/409/20+1 and exact shared styles are additionally proven offline; live includes real public data and two independent Service proof GETs before screen initialization.', 'Native Image onError is a controlled boundary for actual public URI; held replies are actual buffered server data and deliberately ignore later abort.', 'No Backend/schema/model/migration/OLD/Web/privateCustomer/fixture writes/native/push/PR changes.'] };
  fs.writeFileSync(path.join(root, '.local/mvp48/mobile-service-detail-http-result.json'), JSON.stringify(evidence, null, 2) + '\n'); completed = true;
  process.stdout.write(JSON.stringify({ task: evidence.task, status: evidence.status, scenarios: results.length, requests: requests.length }) + '\n');
})().catch(error => { release(); teardown(); completed = true; process.stderr.write(error.stack + '\n'); process.exitCode = 1; });
