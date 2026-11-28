const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { createHash, randomUUID } = require('node:crypto');
const { setup } = require('./service-detail-harness.cjs'), settle = () => new Promise(resolve => setImmediate(resolve)), plain = value => JSON.parse(JSON.stringify(value));
async function paint(f) {
  let tree;
  for (let frame = 0; frame < 4; frame++) { tree = f.h.render(); f.h.flush(); for (let n = 0; n < 4; n++) await settle(); }
  tree = f.h.render(); f.h.flush(); return tree;
}
const book = (f, tree) => f.find(tree, 'AppButton', p => p.label === 'Đặt dịch vụ này' || p.label === 'Đặt lịch với chuyên viên đã chọn');

test('original Service detail shared styles/source attribution remain exact; no legacy DTO/prices/fabricated Staff fields or runtime navigator', () => {
  const root = path.resolve(__dirname, '../..'), origin = JSON.parse(fs.readFileSync(path.join(__dirname, 'service-detail-original.json'), 'utf8')), source = fs.readFileSync(require('../workspace.cjs').mobilePath("src/screens/ServiceDetailScreen.tsx"), 'utf8');
  assert.match(origin.originSha256, /^[a-f0-9]{64}$/); assert.ok(require('./current-fingerprint.cjs').matches('mobile/src/components/discoveryStyles.ts',fs.readFileSync(require('../workspace.cjs').mobilePath('src/components/discoveryStyles.ts'))));
  for (const old of ['StyleSheet.create', 'HomeStack', 'catalogModels', 'mapService', 'servicesApi', 'Number(variant.price)', 'priceType', 'professionalTitle', 'avatarUrl', 'shopName:', 'staffOptions:', 'originalPrice:']) assert.equal(source.includes(old), false, old);
  assert.ok(source.includes('DiscoveryReviews kind="service"')); const nav = fs.readFileSync(require('../workspace.cjs').mobilePath("src/navigation/customerTypes.ts"), 'utf8'); assert.equal(nav.includes('createNativeStackNavigator'), false); assert.ok(nav.includes('serviceIds: readonly string[]'));
});
test('actual original screen renders current primary/zero price/duration/Variant/qualified Staff/media with bounded independent pages', async t => {
  const f = await setup(); t.after(f.dispose); const tree = await paint(f), text = f.text(tree);
  for (const value of [f.rows.service.name, '0 đ', '5 phút', 'Lựa chọn dịch vụ', f.collections.variants[0].name, 'Chuyên viên thực hiện', f.collections.staff[0].name]) assert.ok(text.includes(value), value);
  assert.equal(f.find(tree, 'ScreenHeader').props.title, 'Chi tiết dịch vụ'); assert.equal(f.all(tree, 'Image').length, 20); assert.equal(f.all(tree, 'Avatar').length, 20); assert.ok(f.all(tree, 'Avatar').every(node => node.props.uri === undefined));
  assert.equal(f.h.calls.length - f.baseline, 6); assert.equal(book(f, tree).props.disabled, false); assert.equal(f.find(tree, 'DiscoveryReviews').props.id, f.rows.service.id);
  const photo = f.find(tree, 'Image'); assert.equal(photo.props.source.uri, 'https://mobile-test.invalid/api/v1/media/public/' + f.collections.gallery[0].mediaId+'/thumbnail?width=640');
});
test('current Branch/Staff/multiple-Service navigation and Booking intent contain actual IDs without authoritative prices or unproved Staff', async t => {
  const f = await setup(); t.after(f.dispose); const tree = await paint(f);
  f.find(tree, 'AppButton', p => p.label === f.rows.branch.name).props.onPress(); assert.deepEqual(plain(f.navigations.at(-1)), ['VenueDetail', { venueId: f.rows.branch.id }]);
  f.find(tree, 'Pressable', p => p.accessibilityLabel === 'Xem chuyên viên ' + f.collections.staff[0].name).props.onPress(); assert.deepEqual(plain(f.pushes.at(-1)), ['StaffDetail', { staffId: f.collections.staff[0].id }]);
  book(f, tree).props.onPress(); assert.deepEqual(plain(f.navigations.at(-1)), ['Booking', { branchId: f.rows.branch.id, serviceIds: [f.rows.service.id] }]);
  f.find(tree, 'AppButton', p => p.label === 'Chọn nhiều dịch vụ tại cơ sở').props.onPress(); assert.deepEqual(plain(f.navigations.at(-1)), ['VenueDetail', { venueId: f.rows.branch.id, serviceId: f.rows.service.id }]);
  f.find(tree, 'ScreenHeader').props.onBack(); assert.equal(f.getBacks(), 1);
});
test('off-page selected Staff is unknown and cannot silently fall back to AUTO; explicit page2 proves the real selection before Booking intent', async t => {
  const f = await setup(); t.after(f.dispose); const chosen = f.collections.staff[20]; f.props.route.params.initialStaffId = chosen.id;
  let tree = await paint(f); assert.ok(f.find(tree, 'Notice', p => p.title === 'Chưa xác minh chuyên viên đã chọn')); assert.equal(book(f, tree).props.disabled, true); book(f, tree).props.onPress(); assert.equal(f.navigations.length, 0);
  const before = f.h.calls.length, more = f.find(tree, 'AppButton', p => p.label === 'Xem thêm chuyên viên'); const first = more.props.onPress(); assert.equal(more.props.onPress(), first); await first; tree = await paint(f);
  assert.equal(f.h.calls.length, before + 1); assert.equal(book(f, tree).props.label, 'Đặt lịch với chuyên viên đã chọn'); assert.equal(book(f, tree).props.disabled, false); book(f, tree).props.onPress();
  assert.equal(f.navigations.at(-1)[1].initialStaffId, chosen.id); assert.equal(new URL(f.h.calls.at(-1).url).searchParams.get('page'), '2');
});
test('unknown/invalid/unavailable Staff can be cleared only by explicit action; route changes restore their own intent', async t => {
  const f = await setup(); t.after(f.dispose); f.props.route.params.initialStaffId = randomUUID(); let tree = await paint(f);
  await f.find(tree, 'AppButton', p => p.label === 'Xem thêm chuyên viên').props.onPress(); tree = await paint(f); assert.ok(f.find(tree, 'Notice', p => p.title === 'Chuyên viên đã chọn không còn nhận dịch vụ này')); assert.equal(book(f, tree).props.disabled, true);
  f.find(tree, 'AppButton', p => p.label === 'Bỏ lựa chọn chuyên viên').props.onPress(); tree = await paint(f); assert.equal(book(f, tree).props.disabled, false); book(f, tree).props.onPress(); assert.equal('initialStaffId' in f.navigations.at(-1)[1], false);
  f.props.route.params.initialStaffId = '../manage'; tree = await paint(f); assert.ok(f.find(tree, 'Notice', p => p.title === 'Chuyên viên đã chọn không hợp lệ')); assert.equal(book(f, tree).props.disabled, true);
});
test('optional Variant error does not hide actual Service/Staff, and its explicit retry reloads only that rail', async t => {
  const f = await setup(); t.after(f.dispose); f.fault.route = '/services/' + f.rows.service.id + '/variants'; let tree = await paint(f);
  const error = f.find(tree, 'Notice', p => p.title === 'Chưa tải được lựa chọn dịch vụ'); assert.ok(error); assert.ok(f.text(tree).includes(f.rows.service.name)); assert.equal(f.all(tree, 'Avatar').length, 20);
  const before = f.h.calls.length; await error.props.onAction(); tree = await paint(f); assert.equal(f.h.calls.length, before + 1); assert.ok(new URL(f.h.calls.at(-1).url).pathname.endsWith('/variants')); assert.ok(f.text(tree).includes(f.collections.variants[0].name));
});
test('more-page409 requires primary refresh and can never append conflicting Variant names', async t => {
  const f = await setup(); t.after(f.dispose); let tree = await paint(f); f.collections.variants[20].code = f.collections.variants[0].code;
  await f.find(tree, 'AppButton', p => p.label === 'Xem thêm lựa chọn').props.onPress(); tree = await paint(f); const error = f.find(tree, 'Notice', p => p.title === 'Chưa tải được trang tiếp'); assert.ok(error); assert.equal(f.text(tree).includes(f.collections.variants[20].name), false);
  const before = f.h.calls.length; error.props.onAction(); tree = await paint(f); const calls = f.h.calls.slice(before).map(c => new URL(c.url).pathname); assert.ok(calls.includes('/api/v1/services/' + f.rows.service.id)); assert.ok(calls.includes('/api/v1/branches/' + f.rows.branch.id)); assert.equal(calls.length, 6);
});
test('native Image error keeps its original photo geometry/explicit gallery-only retry and stale handlers cannot clear fresh entries', async t => {
  const f = await setup(); t.after(f.dispose); let tree = await paint(f); const old = f.find(tree, 'Image'); old.props.onError(); tree = await paint(f);
  assert.ok(f.find(tree, 'Notice', p => p.title === 'Một số ảnh chưa tải được')); assert.ok(f.text(tree).includes('Ảnh chưa tải được.')); assert.equal(f.all(tree, 'Image').length, 19);
  await f.find(tree, 'AppButton', p => p.label === 'Xem thêm ảnh').props.onPress(); tree = await paint(f); assert.equal(f.all(tree, 'Image').length, 20); assert.ok(f.find(tree, 'Notice', p => p.title === 'Một số ảnh chưa tải được'));
  const before = f.h.calls.length; f.find(tree, 'Notice', p => p.title === 'Một số ảnh chưa tải được').props.onAction(); tree = await paint(f); assert.equal(f.h.calls.length, before + 1); assert.equal(f.all(tree, 'Image').length, 20); assert.equal(f.find(tree, 'Notice', p => p.title === 'Một số ảnh chưa tải được'), undefined);
  old.props.onError(); tree = await paint(f); assert.equal(f.all(tree, 'Image').length, 20); assert.equal(f.h.calls.length, before + 1);
});
test('primary failure/true-zero optional data/focus/unmount show honest states and old handlers cannot act', async t => {
  const f = await setup(); t.after(f.dispose); f.rows.service.description = 'TEST ONLY description'; f.collections.gallery.length = f.collections.variants.length = f.collections.staff.length = 0;
  let tree = await paint(f); for (const message of ['Cơ sở chưa công bố ảnh dịch vụ.', 'Cơ sở chưa công bố lựa chọn khác.', 'Chưa có chuyên viên được công bố.']) assert.ok(f.text(tree).includes(message));
  const old = book(f, tree), before = f.h.calls.length; f.setFocused(false); tree = f.h.render(); f.h.flush(); assert.equal(f.text(tree).includes(f.rows.service.name), false); assert.equal(f.find(tree, 'EmptyState'), undefined); old.props.onPress(); assert.equal(f.navigations.length, 0);
  f.setFocused(true); tree = await paint(f); assert.equal(f.h.calls.length, before + 6); const current = book(f, tree); f.h.dispose(); current.props.onPress(); assert.equal(f.navigations.length, 0); assert.equal(f.h.late, 0); assert.equal(f.h.timers.size, 0);
  const error = await setup(); t.after(error.dispose); error.primaryFault.route = '/services/' + error.rows.service.id; let missing = await paint(error); assert.ok(error.find(missing, 'EmptyState', p => p.title === 'Chưa mở được dịch vụ')); assert.equal(error.find(missing, 'DiscoveryReviews'), undefined); assert.equal(error.h.calls.length - error.baseline, 1);
});
