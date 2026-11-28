const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { createHash, randomUUID } = require('node:crypto');
const { setup: screenSetup } = require('./service-detail-harness.cjs'), setup = options => screenSetup({ ...options, kind: 'staff' });
const settle = () => new Promise(resolve => setImmediate(resolve)), plain = value => JSON.parse(JSON.stringify(value));
async function paint(f) { let tree; for (let frame = 0; frame < 4; frame++) { tree = f.h.render(); f.h.flush(); for (let n = 0; n < 4; n++) await settle(); } tree = f.h.render(); f.h.flush(); return tree; }
const choices = (f, tree) => f.all(tree, 'AppButton', p => p.label === 'Xem dịch vụ và đặt với chuyên viên');

test('original Staff shared style geometry/source attribution stays exact without fabricated profile/rating/Staff account fields', () => {
  const root = path.resolve(__dirname, '../..'), origin = JSON.parse(fs.readFileSync(path.join(__dirname, 'staff-detail-original.json'), 'utf8')), source = fs.readFileSync(require('../workspace.cjs').mobilePath("src/screens/StaffDetailScreen.tsx"), 'utf8');
  assert.match(origin.originSha256, /^[a-f0-9]{64}$/); assert.ok(require('./current-fingerprint.cjs').matches('mobile/src/components/discoveryStyles.ts',fs.readFileSync(require('../workspace.cjs').mobilePath('src/components/discoveryStyles.ts'))));
  for (const old of ['StyleSheet.create', 'HomeStack', 'staffApi', 'fullName', 'professionalTitle', 'experienceYears', 'specialties', 'ratingCount', 'avatarUrl', 'login', 'Booking\',']) assert.equal(source.includes(old), false, old);
  assert.ok(source.includes('DiscoveryReviews kind="staff"'));
});
test('actual original Staff screen renders public name/bio/Avatar88 and bounded current qualified Service/gallery pages in five reads', async t => {
  const f = await setup(); t.after(f.dispose); f.rows.staff.bio = 'TEST ONLY current biography'; const tree = await paint(f), text = f.text(tree);
  for (const expected of [f.rows.staff.name, 'Chuyên viên', f.rows.staff.bio, 'Dịch vụ nhận lịch', f.collections.services[0].name, '5 phút']) assert.ok(text.includes(expected), expected);
  assert.equal(f.find(tree, 'ScreenHeader').props.title, 'Chi tiết chuyên viên'); const avatar = f.find(tree, 'Avatar'); assert.equal(avatar.props.size, 88); assert.equal(avatar.props.uri, undefined); assert.equal(avatar.props.name, f.rows.staff.name);
  assert.equal(choices(f, tree).length, 20); assert.equal(f.all(tree, 'Image').length, 20); assert.equal(f.h.calls.length - f.baseline, 5); assert.equal(f.find(tree, 'DiscoveryReviews').props.id, f.rows.staff.id);
});
test('Branch and Service-detail intents carry the actual Branch, qualified Service and Staff IDs, with no authoritative prices or Booking command', async t => {
  const f = await setup(); t.after(f.dispose); const tree = await paint(f); f.find(tree, 'AppButton', p => p.label === 'Xem ' + f.rows.branch.name).props.onPress();
  assert.deepEqual(plain(f.navigations.at(-1)), ['VenueDetail', { venueId: f.rows.branch.id }]); choices(f, tree)[0].props.onPress(); assert.deepEqual(plain(f.pushes.at(-1)), ['ServiceDetail', { serviceId: f.collections.services[0].id, initialStaffId: f.rows.staff.id }]);
  f.find(tree, 'ScreenHeader').props.onBack(); assert.equal(f.getBacks(), 1);
});
test('explicit20+1 Service page appends once and current last-card link retains its Staff proof, while captured old-page actions cannot act', async t => {
  const f = await setup(); t.after(f.dispose); let tree = await paint(f); const old = choices(f, tree)[0], more = f.find(tree, 'AppButton', p => p.label === 'Xem thêm dịch vụ'), before = f.h.calls.length;
  const first = more.props.onPress(); assert.equal(more.props.onPress(), first); await first; tree = await paint(f); assert.equal(f.h.calls.length, before + 1); assert.equal(choices(f, tree).length, 21); assert.equal(f.find(tree, 'AppButton', p => p.label === 'Xem thêm dịch vụ'), undefined);
  old.props.onPress(); assert.equal(f.pushes.length, 0); choices(f, tree)[20].props.onPress(); assert.deepEqual(plain(f.pushes.at(-1)), ['ServiceDetail', { serviceId: f.collections.services[20].id, initialStaffId: f.rows.staff.id }]);
});
test('known qualification Branch409 disables old and current Service choices until whole primary refresh, without appending the wrong option', async t => {
  const f = await setup(); t.after(f.dispose); let tree = await paint(f); const old = choices(f, tree)[0]; f.collections.services[20].branchId = randomUUID(); await f.find(tree, 'AppButton', p => p.label === 'Xem thêm dịch vụ').props.onPress(); tree = await paint(f);
  const error = f.find(tree, 'Notice', p => p.title === 'Chưa tải được trang tiếp'); assert.ok(error); assert.equal(choices(f, tree).length, 20); assert.ok(choices(f, tree).every(node => node.props.disabled));
  old.props.onPress(); choices(f, tree)[0].props.onPress(); assert.equal(f.pushes.length, 0);
  const before = f.h.calls.length; error.props.onAction(); tree = await paint(f); assert.equal(f.h.calls.length, before + 5); assert.ok(choices(f, tree).every(node => !node.props.disabled)); assert.equal(f.text(tree).includes(f.collections.services[20].name), false);
});
test('optional Service error and zero results remain distinct; explicit retry only touches its own rail and keeps Staff profile/photos', async t => {
  const f = await setup(); t.after(f.dispose); f.fault.route = '/staff/' + f.rows.staff.id + '/services'; let tree = await paint(f); const error = f.find(tree, 'Notice', p => p.title === 'Chưa tải được dịch vụ nhận lịch'); assert.ok(error);
  assert.ok(f.text(tree).includes(f.rows.staff.name)); assert.equal(f.all(tree, 'Image').length, 20); assert.equal(f.text(tree).includes('Chưa có dịch vụ nhận lịch.'), false);
  f.collections.services.length = 0; const before = f.h.calls.length; await error.props.onAction(); tree = await paint(f); assert.equal(f.h.calls.length, before + 1); assert.ok(f.text(tree).includes('Chưa có dịch vụ nhận lịch.')); assert.equal(choices(f, tree).length, 0);
});
test('Staff native Image failure keeps original photo geometry, retries only gallery and ignores captured old entry handlers after refresh', async t => {
  const f = await setup(); t.after(f.dispose); let tree = await paint(f); const old = f.find(tree, 'Image'); old.props.onError(); tree = await paint(f); assert.equal(f.all(tree, 'Image').length, 19); assert.ok(f.text(tree).includes('Ảnh chưa tải được.'));
  const before = f.h.calls.length; f.find(tree, 'Notice', p => p.title === 'Một số ảnh chưa tải được').props.onAction(); tree = await paint(f); assert.equal(f.h.calls.length, before + 1); assert.equal(f.all(tree, 'Image').length, 20); assert.ok(new URL(f.h.calls.at(-1).url).pathname.includes('/media/gallery/public/staff/'));
  old.props.onError(); tree = await paint(f); assert.equal(f.find(tree, 'Notice', p => p.title === 'Một số ảnh chưa tải được'), undefined); assert.equal(f.all(tree, 'Image').length, 20);
});
test('blur/refocus and unmount mask profile/rows immediately, revalidate five reads, and prevent old selection/Photo events', async t => {
  const f = await setup(); t.after(f.dispose); let tree = await paint(f); const oldChoice = choices(f, tree)[0], oldPhoto = f.find(tree, 'Image'), before = f.h.calls.length;
  f.setFocused(false); tree = f.h.render(); f.h.flush(); assert.equal(f.text(tree).includes(f.rows.staff.name), false); assert.equal(f.find(tree, 'EmptyState'), undefined); assert.equal(f.find(tree, 'DiscoveryReviews'), undefined); oldChoice.props.onPress(); oldPhoto.props.onError(); assert.equal(f.pushes.length, 0);
  f.setFocused(true); tree = await paint(f); assert.equal(f.h.calls.length, before + 5); const current = choices(f, tree)[0]; f.h.dispose(); current.props.onPress(); oldPhoto.props.onError(); assert.equal(f.pushes.length, 0); assert.equal(f.h.late, 0); assert.equal(f.h.timers.size, 0);
});
test('primary private/missing Staff failure starts no optional rail/Review child, while different Staff identity masks old profile and choice callbacks', async t => {
  const error = await setup(); t.after(error.dispose); error.primaryFault.route = '/staff/' + error.rows.staff.id; const missing = await paint(error); assert.ok(error.find(missing, 'EmptyState', p => p.title === 'Chưa mở được chuyên viên')); assert.equal(error.find(missing, 'DiscoveryReviews'), undefined); assert.equal(error.h.calls.length - error.baseline, 1);
  const peer = randomUUID(), f = await setup({ handle: (route, _init, rows, url) => {
    if (route === '/staff/' + peer) return new Response(JSON.stringify({ ...rows.staff, id: peer, name: 'TEST ONLY Staff B' }));
    if (route === '/staff/' + peer + '/services') { const q = new URL(url).searchParams; return new Response(JSON.stringify({ items: [], total: 0, page: Number(q.get('page')), limit: Number(q.get('limit')) })); }
  } }); t.after(f.dispose); let tree = await paint(f); const old = choices(f, tree)[0]; f.props.route.params = { staffId: peer }; tree = f.h.render(); assert.equal(f.text(tree).includes(f.rows.staff.name), false); f.h.flush(); tree = await paint(f); assert.ok(f.text(tree).includes('TEST ONLY Staff B')); assert.equal(f.find(tree, 'DiscoveryReviews').props.id, peer); old.props.onPress(); assert.equal(f.pushes.length, 0);
});
