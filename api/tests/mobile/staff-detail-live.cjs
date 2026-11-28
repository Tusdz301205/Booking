const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { harness } = require('./public-resource-harness.cjs');
const root = path.resolve(__dirname, '../..'), base = 'http://127.0.0.1:3000/api/v1';
let completed = false, teardown = () => {}, release = () => {};
process.once('beforeExit', () => { if (!completed) { process.stderr.write('Incomplete P06-T063 live acceptance\n'); process.exitCode = 1; } });
(async () => {
  const env = JSON.parse(fs.readFileSync(path.join(root, '.local/mvp48/web-browser-fixture.json'), 'utf8'));
  assert.ok(env.scope.includes('mvp48_api_preview_20261016a'), 'Dedicated NEW preview required');
  const fixture = JSON.parse(fs.readFileSync(path.join(root, '.local/mvp48/public-browser-fixture.json'), 'utf8'));
  const requests = [], results = [], observed = {}, navigations = [], pushes = []; let focused = true, heldPath = null, arrived = () => {}, held;
  const h = harness({ entry: 'src/screens/StaffDetailScreen.tsx', also: ['src/api/media.ts', 'src/api/staffServices.ts'], clock: false, base,
    mocks: { 'react-native': { Text: 'Text', View: 'View', ScrollView: 'ScrollView', Image: 'Image', StyleSheet: { create: value => value } }, '@react-navigation/native': { useIsFocused: () => focused },
      '../ui': { AppButton: 'AppButton', Avatar: 'Avatar', EmptyState: 'EmptyState', LoadingState: 'LoadingState', Notice: 'Notice', ScreenHeader: 'ScreenHeader' }, '../components/DiscoveryReviews': { __esModule: true, default: 'DiscoveryReviews' } },
    transport: async (url, init) => {
      assert.ok(url.startsWith(base + '/')); assert.equal(init.method ?? 'GET', 'GET'); assert.equal(init.credentials, 'omit');
      for (const header of ['Authorization', 'Cookie', 'Proxy-Authorization']) assert.equal(init.headers.has(header), false);
      const u = new URL(url), route = u.pathname.replace('/api/v1', ''), hold = heldPath === route; if (hold) heldPath = null;
      const response = await fetch(url, { ...init, signal: init.signal ?? AbortSignal.timeout(15000) }), body = await response.text();
      requests.push({ path: route, query: u.search, method: 'GET', status: response.status, bearer: false, actualBufferedBodyHeld: hold });
      if (hold) { arrived(); await held; }
      return new Response(body, { status: response.status, headers: response.headers });
    } }); teardown = h.dispose;
  const props = { route: { name: 'StaffDetail', key: 'TEST ONLY StaffDetail', params: { staffId: fixture.staff[0].id } }, navigation: { navigate: (...args) => navigations.push(args), push: (...args) => pushes.push(args), goBack: () => {} } };
  const all = (tree, type, predicate = () => true) => { const found = []; function walk(node) { if (!node || typeof node !== 'object') return; if (Array.isArray(node)) return node.forEach(walk); if (node.type === type && predicate(node.props)) found.push(node); walk(node.props?.children); if (typeof node.type === 'function' && node.type.name === 'DetailPageStatus') walk(node.type(node.props)); } walk(tree); return found; };
  const find = (tree, type, predicate) => all(tree, type, predicate)[0], choices = tree => all(tree, 'AppButton', p => p.label === 'Xem dịch vụ và đặt với chuyên viên');
  const text = tree => all(tree, 'Text').map(node => { const content = value => Array.isArray(value) ? value.map(content).join('') : typeof value === 'string' || typeof value === 'number' ? String(value) : ''; return content(node.props.children); }).join(' ');
  const render = () => h.render(props), pass = scenario => { results.push({ scenario, status: 'PASS' }); process.stdout.write('PASS ' + scenario + '\n'); }, pause = () => new Promise(resolve => setTimeout(resolve, 5));
  const arm = route => { heldPath = route; held = new Promise(resolve => { release = resolve; }); return new Promise(resolve => { arrived = resolve; }); };
  async function until(predicate) { const deadline = Date.now() + 20000; while (Date.now() < deadline) { const tree = render(); h.flush(); if (predicate(tree)) return tree; await pause(); } throw Error('Actual Staff screen condition timed out'); }
  const current = await h.catalog.staffMember(fixture.staff[0].id), peer = await h.catalog.staffMember(fixture.staff[1].id);
  const galleryProof = await h.modules['src/api/media.ts'].mediaApi.gallery('staff', current.id, { page: 1, limit: 20 }), serviceProof = await h.modules['src/api/staffServices.ts'].staffServicesApi.list(current.id, { page: 1, limit: 20 });
  const beforeStart = requests.length; render(); h.flush(); h.restart();
  let tree = await until(t => Boolean(find(t, 'Avatar')) && choices(t).length > 0 && all(t, 'LoadingState').length === 0);
  assert.ok(text(tree).includes(current.name)); assert.ok(text(tree).includes(current.bio || 'Chuyên viên chưa cập nhật giới thiệu.')); const avatar = find(tree, 'Avatar'); assert.equal(avatar.props.size, 88); assert.equal(avatar.props.uri, undefined);
  assert.equal(choices(tree).length, serviceProof.items.length); assert.equal(all(tree, 'Image').length, galleryProof.items.length); assert.equal(requests.length - beforeStart, 5); assert.ok(requests.slice(beforeStart).every(request => request.status === 200)); assert.equal(find(tree, 'DiscoveryReviews').props.id, current.id);
  observed.qualifiedServiceTotal = serviceProof.total; observed.publishedStaffGalleryTotal = galleryProof.total;
  pass('Actual original Staff screen renders current public profile, Avatar initials, qualified Service cards and published gallery using exactly three primary plus two bounded optional reads after Strict replay');

  choices(tree)[0].props.onPress(); assert.deepEqual(JSON.parse(JSON.stringify(pushes.at(-1))), ['ServiceDetail', { serviceId: serviceProof.items[0].id, initialStaffId: current.id }]); await h.catalog.service(pushes.at(-1)[1].serviceId);
  const branchLink = all(tree, 'AppButton').find(node => node.props.label?.startsWith('Xem ') && node.props.label !== 'Xem dịch vụ và đặt với chuyên viên'); branchLink.props.onPress(); assert.deepEqual(JSON.parse(JSON.stringify(navigations.at(-1))), ['VenueDetail', { venueId: fixture.branchId }]);
  pass('Original Service and Branch controls carry the actual qualified Service/Staff/Branch IDs, with the selected Service independently confirmed public and no Staff login or Booking command');

  const image = find(tree, 'Image'); observed.nativeImageErrorExercisedLive = Boolean(image);
  if (image) {
    assert.equal(image.props.source.uri, base + '/media/public/' + galleryProof.items[0].mediaId); image.props.onError(); tree = await until(t => Boolean(find(t, 'Notice', p => p.title === 'Một số ảnh chưa tải được'))); assert.ok(text(tree).includes('Ảnh chưa tải được.'));
    const beforePhoto = requests.length; find(tree, 'Notice', p => p.title === 'Một số ảnh chưa tải được').props.onAction(); tree = await until(t => all(t, 'Image').length > 0 && !find(t, 'Notice', p => p.title === 'Một số ảnh chưa tải được'));
    assert.equal(requests.length, beforePhoto + 1); assert.ok(requests.at(-1).path.startsWith('/media/gallery/public/staff/')); image.props.onError(); tree = render(); h.flush(); assert.equal(find(tree, 'Notice', p => p.title === 'Một số ảnh chưa tải được'), undefined);
  } else { assert.equal(galleryProof.total, 0); assert.ok(text(tree).includes('Chưa có ảnh chuyên viên được công bố.')); }
  pass('Staff gallery follows actual publication proof without inventing an avatar or photo; a present real image supports explicit gallery-only recovery, while genuine zero remains an honest empty state');

  const old = choices(tree)[0], beforeFocus = requests.length, beforePush = pushes.length; focused = false; tree = render(); h.flush(); assert.equal(text(tree).includes(current.name), false); assert.equal(find(tree, 'EmptyState'), undefined); old.props.onPress(); assert.equal(pushes.length, beforePush);
  focused = true; tree = await until(t => text(t).includes(current.name) && choices(t).length > 0 && all(t, 'LoadingState').length === 0); assert.equal(requests.length, beforeFocus + 5);
  pass('Blur masks public profile/choices without falsely declaring the Staff unavailable; refocus performs five current reads and a captured old Service choice remains inactive');

  focused = false; render(); h.flush(); const seen = arm('/staff/' + current.id); focused = true; render(); h.flush(); await seen;
  const beforePeer = requests.length; props.route.params = { staffId: peer.id }; tree = render(); assert.ok(find(tree, 'LoadingState')); assert.equal(text(tree).includes(current.name), false); h.flush();
  tree = await until(t => text(t).includes(peer.name) && choices(t).length > 0 && all(t, 'LoadingState').length === 0); assert.equal(requests.length, beforePeer + 5); assert.ok(requests.slice(beforePeer).every(request => request.status === 200)); const beforeRelease = requests.length; release(); await pause(); tree = render(); h.flush(); assert.equal(requests.length, beforeRelease); assert.ok(text(tree).includes(peer.name)); assert.equal(find(tree, 'DiscoveryReviews').props.id, peer.id);
  pass('Genuinely buffered old Staff profile cannot start Branch/Business follow-ups or replace a different current Staff profile, Service membership or Review target after navigation');

  props.route.params = { staffId: fixture.privateStaff.id }; tree = await until(t => Boolean(find(t, 'EmptyState', p => p.title === 'Chưa mở được chuyên viên'))); assert.equal(requests.at(-1).status, 404); assert.equal(find(tree, 'DiscoveryReviews'), undefined); const retry = find(tree, 'EmptyState').props.onAction, beforeRetry = requests.length; await retry(); await until(t => Boolean(find(t, 'EmptyState'))); assert.equal(requests.length, beforeRetry + 1);
  props.route.params = { staffId: peer.id }; tree = await until(t => text(t).includes(peer.name) && choices(t).length > 0 && all(t, 'LoadingState').length === 0); const restored = requests.length; await retry(); assert.equal(requests.length, restored);
  pass('Actual unapproved Staff404 starts no optional rows or Review child; explicit retry stays on the failed primary resource and cannot act after another Staff profile is restored');

  const captured = choices(tree)[0]; focused = false; render(); h.flush(); const seenPage = arm('/staff/' + peer.id + '/services'); let pageArrived = false; void seenPage.then(() => { pageArrived = true; }); focused = true; render(); h.flush(); await until(t => pageArrived && Boolean(find(t, 'Avatar'))); await seenPage;
  h.dispose(); const beforeStop = requests.length; release(); captured.props.onPress(); await pause(); assert.equal(requests.length, beforeStop); assert.equal(h.late, 0);
  pass('Unmount during a genuinely buffered Staff-qualified Service page settles the old lifecycle and prevents late profile updates or captured Service navigation');

  const evidence = { task: 'P06-T063', status: 'PASS', createdAt: new Date().toISOString(), scope: 'Actual original StaffDetailScreen/current primary+qualified-Service/gallery hooks over dedicated NEW anonymous HTTP/PostgreSQL; controlled native/focus/navigation and independently accepted real061Review child boundary', observed, results, requests,
    limits: ['No mounted full Detail/Root/native visual/cache, Staff account/login, slot availability or Booking command acceptance.', 'Native positive image recovery is exercised only when the actual Staff gallery has an entry and recorded explicitly; positive image-error/20+1/qualification409 cases are additionally proven offline.', 'Review child source/API is accepted independently061; its boundary is controlled here and no fake production component is shipped.', 'Four independent read-only profile/gallery/qualification proof GETs precede the five-read screen initialization; held replies use actual buffered server bodies.', 'No Backend/schema/model/migration/OLD/Web/privateCustomer/fixture writes/native/push/PR changes.'] };
  fs.writeFileSync(path.join(root, '.local/mvp48/mobile-staff-detail-http-result.json'), JSON.stringify(evidence, null, 2) + '\n'); completed = true;
  process.stdout.write(JSON.stringify({ task: evidence.task, status: evidence.status, scenarios: results.length, requests: requests.length }) + '\n');
})().catch(error => { release(); teardown(); completed = true; process.stderr.write(error.stack + '\n'); process.exitCode = 1; });
