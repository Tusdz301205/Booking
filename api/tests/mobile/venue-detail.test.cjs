const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { createHash, randomUUID } = require('node:crypto');
const { setup, paint } = require('./venue-detail-harness.cjs');
const plain = value => JSON.parse(JSON.stringify(value));
const book = (f, tree) => f.find(tree, 'AppButton', p => p.label === 'Tiếp tục đặt lịch' || p.label === 'Chọn dịch vụ');
const boxes = (f, tree) => f.all(tree, 'Pressable', p => p.accessibilityRole === 'checkbox');
const tab = async (f, tree, key) => { f.find(tree, 'Segmented').props.onChange(key); return paint(f); };

test('Venue/Map/Banner retain reviewed GlowMe StyleSheet content and source attribution without legacy fake data', () => {
  const root = path.resolve(__dirname, '../..'), fixture = JSON.parse(fs.readFileSync(path.join(__dirname, 'venue-detail-original.json'), 'utf8'));
  for (const source of fixture.sources) { const text = fs.readFileSync(require('../../tools/layout.cjs').workspacePath(root,source.path), 'utf8'), style = text.slice(text.indexOf('const styles = StyleSheet.create(')).replace(/\r\n/g, '\n'); const currentStyle = require('./fixtures/current-style-snapshots.json')[source.path.replace(/^mobile\//, '')]; assert.equal(createHash('sha256').update(style).digest('hex'), currentStyle ? createHash('sha256').update(currentStyle).digest('hex') : source.normalizedStyleSha256); assert.match(source.originSha256, /^[a-f0-9]{64}$/); }
  const source = fs.readFileSync(require('../../tools/layout.cjs').workspacePath(root,fixture.sources[0].path), 'utf8');
  for (const retired of ['useBranchDetail', 'catalogModels', 'useFavorites', 'SCORE_ROWS', 'venue.rating', 'latitude', 'longitude', 'avatarUrl', 'staffOptions:', 'shopName:']) assert.equal(source.includes(retired), false, retired);
});

test('original Venue source composes eight bounded reads with real profile/zero price/services and independent current rails', async t => {
  const f = await setup(); t.after(f.dispose); const tree = await paint(f), text = f.text(tree);
  assert.equal(f.h.calls.length - f.baseline, 8); assert.ok(text.includes(f.rows.branch.name)); assert.ok(text.includes(f.rows.branch.address)); assert.ok(text.includes('0 đ')); assert.equal(boxes(f, tree).length, 20); assert.equal(book(f, tree).props.disabled, true); assert.equal(f.find(tree, 'BannerCarousel').props.height, 264); assert.equal(f.find(tree, 'BannerCarousel').props.slides.length, 20); assert.equal(f.all(tree, 'FavoriteButton').length, 20); assert.ok(text.includes('Chưa tải tên danh mục')); assert.equal(text.includes('Chưa có đánh giá'), false);
});

test('canonical current selections preserve exact zero and large summed prices while Booking/detail/Favorite actions carry only real IDs', async t => {
  const f = await setup(); t.after(f.dispose); f.collections.services[0].price = '0'; f.collections.services[1].price = '999999999999.99'; f.collections.services[2].price = '999999999999.99'; let tree = await paint(f);
  boxes(f, tree)[0].props.onPress(); tree = await paint(f); assert.ok(f.text(tree).includes('Giá niêm yết 0 đ')); book(f, tree).props.onPress(); assert.deepEqual(plain(f.navigations.at(-1)), ['Booking', { branchId: f.rows.branch.id, serviceIds: [f.collections.services[0].id] }]);
  boxes(f, tree).find(node => node.props.accessibilityLabel.startsWith(f.collections.services[1].name + ',')).props.onPress(); tree = await paint(f); boxes(f, tree).find(node => node.props.accessibilityLabel.startsWith(f.collections.services[2].name + ',')).props.onPress(); tree = await paint(f); assert.ok(f.text(tree).includes('Giá niêm yết 1.999.999.999.999,98 đ')); assert.equal(book(f, tree).props.disabled, false);
  f.find(tree, 'IconButton', p => p.label === 'Xem chi tiết ' + f.collections.services[0].name).props.onPress(); assert.deepEqual(plain(f.pushes.at(-1)), ['ServiceDetail', { serviceId: f.collections.services[0].id }]); f.find(tree, 'FavoriteButton').props.onLoginRequired(); assert.deepEqual(plain(f.navigations.at(-1)), ['Login', { returnTo: 'previous' }]);
});

test('offpage Service intent remains unknown until explicit20+1 proves it; old controls cannot bypass the refreshed selection', async t => {
  const f = await setup(); t.after(f.dispose); f.props.route.params.serviceIds = [f.collections.services[0].id, f.collections.services[20].id]; let tree = await paint(f);
  assert.ok(f.find(tree, 'Notice', p => p.title === 'Chưa xác minh đủ dịch vụ đã chọn')); assert.equal(f.find(tree, 'Notice', p => p.title === 'Một số dịch vụ đã chọn không còn nhận lịch'), undefined); assert.equal(book(f, tree).props.disabled, true); const oldBook = book(f, tree), before = f.h.calls.length;
  await f.find(tree, 'AppButton', p => p.label === 'Xem thêm dịch vụ').props.onPress(); tree = await paint(f); assert.equal(f.h.calls.length, before + 1); assert.equal(boxes(f, tree).length, 21); assert.equal(book(f, tree).props.disabled, false); oldBook.props.onPress(); assert.equal(f.navigations.length, 0); book(f, tree).props.onPress(); assert.deepEqual(plain(f.navigations.at(-1)[1].serviceIds), f.props.route.params.serviceIds);
});

test('fully unavailable and malformed intents stay blocked until explicit clear; fresh route intent resets cleared/selected state before render', async t => {
  const f = await setup(); t.after(f.dispose); f.collections.services.length = 1; f.props.route.params.serviceIds = [f.collections.services[0].id, randomUUID()]; let tree = await paint(f); assert.ok(f.find(tree, 'Notice', p => p.title === 'Một số dịch vụ đã chọn không còn nhận lịch')); assert.equal(book(f, tree).props.disabled, true);
  f.find(tree, 'AppButton', p => p.label === 'Bỏ dịch vụ chưa xác minh').props.onPress(); tree = await paint(f); assert.equal(book(f, tree).props.disabled, false); const oldBook = book(f, tree); f.props.route.params.serviceIds = ['bad']; tree = f.h.render(); assert.equal(book(f, tree).props.disabled, true); f.h.flush(); tree = await paint(f); assert.ok(f.find(tree, 'Notice', p => p.title === 'Lựa chọn dịch vụ không hợp lệ')); oldBook.props.onPress(); assert.equal(f.navigations.length, 0);
  f.find(tree, 'AppButton', p => p.label === 'Bỏ dịch vụ chưa xác minh').props.onPress(); tree = await paint(f); assert.equal(f.find(tree, 'Notice', p => p.title === 'Lựa chọn dịch vụ không hợp lệ'), undefined); boxes(f, tree)[0].props.onPress(); tree = await paint(f); assert.equal(book(f, tree).props.disabled, false);
  f.props.route.params.serviceIds = [randomUUID()]; tree = f.h.render(); assert.equal(book(f, tree).props.disabled, true); f.h.flush();
});

test('known changed Service page409 disables old/current selection, detail and Booking until primary refresh', async t => {
  const f = await setup(); t.after(f.dispose); f.props.route.params.serviceId = f.collections.services[0].id; let tree = await paint(f); const old = book(f, tree), oldBox = boxes(f, tree)[0], oldDetail = f.find(tree, 'IconButton', p => p.label === 'Xem chi tiết ' + f.collections.services[0].name); f.collections.services.pop();
  await f.find(tree, 'AppButton', p => p.label === 'Xem thêm dịch vụ').props.onPress(); tree = await paint(f); assert.equal(book(f, tree).props.disabled, true); assert.ok(boxes(f, tree).every(node => node.props.disabled)); const detail = f.find(tree, 'IconButton', p => p.label === oldDetail.props.label); assert.equal(detail.props.disabled, true); old.props.onPress(); oldBox.props.onPress(); oldDetail.props.onPress(); detail.props.onPress(); book(f, tree).props.onPress(); assert.equal(f.navigations.length + f.pushes.length, 0);
  const before = f.h.calls.length; f.find(tree, 'Notice', p => p.title === 'Chưa tải được trang tiếp').props.onAction(); tree = await paint(f); assert.equal(f.h.calls.length, before + 8); assert.equal(book(f, tree).props.disabled, false);
});

test('Info keeps address-only map/actual Staff IDs/weekly incomplete unknown days and current photo grid without fake rating or coordinates', async t => {
  const f = await setup(); t.after(f.dispose); f.data.hours = { configured: false, days: [{ dayOfWeek: 1, isOff: true, openTime: null, closeTime: null }] }; let tree = await paint(f); tree = await tab(f, tree, 'info'); const text = f.text(tree);
  assert.ok(text.includes('Lịch tuần chưa cấu hình đủ') || f.find(tree, 'Notice', p => p.message?.startsWith('Lịch tuần chưa cấu hình đủ'))); assert.ok(text.includes('Nghỉ theo lịch tuần')); assert.ok(text.includes('Chưa cập nhật')); assert.equal(f.all(tree, 'Image').length, 20); assert.equal(f.all(tree, 'Avatar').length, 20); assert.ok(f.all(tree, 'Avatar').every(node => node.props.uri === undefined && node.props.size === 56));
  const map = f.find(tree, 'VenueMap'); assert.equal(map.props.description, f.rows.branch.address); assert.equal(map.props.latitude, undefined); map.props.onPress(); assert.equal(f.links.at(-1), 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(f.rows.branch.address));
  f.find(tree, 'Pressable', p => p.accessibilityLabel === f.collections.staff[0].name + '. Xem chi tiết chuyên viên').props.onPress(); assert.deepEqual(plain(f.pushes.at(-1)), ['StaffDetail', { staffId: f.collections.staff[0].id }]);
});

test('current category names and original pinned tabs/status-bar thresholds use actual layout and reject old tab events', async t => {
  const f = await setup(); t.after(f.dispose); f.collections.services[0].categoryId = f.data.categories[0].id; let tree = await paint(f); assert.ok(f.text(tree).includes(f.data.categories[0].name)); const offsets = []; f.find(tree, 'ScrollView', p => Boolean(p.ref)).props.ref.current = { scrollTo: options => offsets.push(options) };
  f.find(tree, 'View', p => typeof p.onLayout === 'function').props.onLayout({ nativeEvent: { layout: { y: 200 } } }); tree = await paint(f); f.find(tree, 'ScrollView', p => typeof p.onScroll === 'function').props.onScroll({ nativeEvent: { contentOffset: { y: 210 } } }); tree = await paint(f); assert.equal(f.all(tree, 'Segmented').length, 2); assert.equal(f.find(tree, 'StatusBarShade').props.visible, true); const old = f.find(tree, 'Segmented'); tree = await tab(f, tree, 'offers'); assert.equal(offsets.at(-1).y, 176); old.props.onChange('info'); tree = await paint(f); assert.equal(f.find(tree, 'Segmented').props.value, 'offers');
});

test('Offers uses actual branch Combos and Reviews uses explicitly Business-wide widget target; old tab actions are fenced', async t => {
  const f = await setup(); t.after(f.dispose); let tree = await paint(f); tree = await tab(f, tree, 'offers'); const combo = f.find(tree, 'ComboCard'); assert.equal(combo.props.combo.branchId, f.rows.branch.id); combo.props.onPress(); assert.deepEqual(plain(f.pushes.at(-1)), ['ComboDetail', { comboId: combo.props.combo.id }]); tree = await tab(f, tree, 'reviews'); const count = f.pushes.length; combo.props.onPress(); assert.equal(f.pushes.length, count); const reviews = f.find(tree, 'DiscoveryReviews'); assert.equal(reviews.props.kind, 'business'); assert.equal(reviews.props.id, f.rows.business.id);
});

test('known changed Combo page409 exposes disabled cards and prevents current or captured Combo navigation', async t => {
  const f = await setup(); t.after(f.dispose); let tree = await paint(f); tree = await tab(f, tree, 'offers'); const old = f.find(tree, 'ComboCard'); f.data.combos.pop(); await f.find(tree, 'AppButton', p => p.label === 'Xem thêm combo').props.onPress(); tree = await paint(f); assert.ok(f.find(tree, 'Notice', p => p.title === 'Chưa tải được trang tiếp')); assert.ok(f.all(tree, 'ComboCard').every(node => node.props.disabled)); old.props.onPress(); f.find(tree, 'ComboCard').props.onPress(); assert.equal(f.pushes.length, 0);
});

test('cover/grid share exact image entry failures and gallery-only retry; old image handlers cannot corrupt fresh entries', async t => {
  const f = await setup(); t.after(f.dispose); let tree = await paint(f); const oldBanner = f.find(tree, 'BannerCarousel'), oldEntry = oldBanner.props.slides[0]; oldBanner.props.onImageError(oldEntry); tree = await paint(f); assert.ok(f.find(tree, 'Notice', p => p.title === 'Một số ảnh chưa tải được')); tree = await tab(f, tree, 'info'); assert.equal(f.all(tree, 'Image').length, 19); assert.ok(f.text(tree).includes('Ảnh chưa tải được.')); const oldImage = f.find(tree, 'Image'); const before = f.h.calls.length; f.find(tree, 'Notice', p => p.title === 'Một số ảnh chưa tải được').props.onAction(); tree = await paint(f); assert.equal(f.h.calls.length, before + 1); assert.equal(f.all(tree, 'Image').length, 20); oldBanner.props.onImageError(oldEntry); oldImage.props.onError(); tree = await paint(f); assert.equal(f.find(tree, 'Notice', p => p.title === 'Một số ảnh chưa tải được'), undefined);
});

test('independent optional faults/zero remain truthful without hiding primary or fabricating no-results, and focused view masks stale actions', async t => {
  const f = await setup(); t.after(f.dispose); f.fault.route = '/services'; let tree = await paint(f); assert.ok(f.find(tree, 'Notice', p => p.title === 'Chưa tải được dịch vụ')); assert.ok(f.text(tree).includes(f.rows.branch.name)); assert.equal(f.text(tree).includes('Chưa có dịch vụ nhận lịch.'), false); f.collections.services.length = 0; const before = f.h.calls.length; await f.find(tree, 'Notice', p => p.title === 'Chưa tải được dịch vụ').props.onAction(); tree = await paint(f); assert.equal(f.h.calls.length, before + 1); assert.ok(f.text(tree).includes('Chưa có dịch vụ nhận lịch.'));
  const oldMapAction = f.find(tree, 'Pressable', p => p.accessibilityLabel === 'Chỉ đường'), oldBack = f.find(tree, 'IconButton', p => p.label === 'Quay lại'); f.setFocused(false); tree = f.h.render(); f.h.flush(); assert.equal(f.text(tree).includes(f.rows.branch.name), false); assert.equal(f.find(tree, 'EmptyState'), undefined); oldMapAction.props.onPress(); oldBack.props.onPress(); assert.equal(f.links.length, 0); assert.equal(f.getBacks(), 0); const refocus = f.h.calls.length; f.setFocused(true); tree = await paint(f); assert.equal(f.h.calls.length, refocus + 8); oldMapAction.props.onPress(); assert.equal(f.links.length, 0);
});

test('primary404 starts no child rails; source unmount prevents old navigation, gallery events and delayed external-link failure alerts', async t => {
  let reject; const f = await setup({ openURL: () => new Promise((_resolve, fail) => { reject = fail; }) }); t.after(f.dispose); let tree = await paint(f); f.find(tree, 'Pressable', p => p.accessibilityLabel === 'Chỉ đường').props.onPress(); const oldBanner = f.find(tree, 'BannerCarousel'); f.h.dispose(); reject(Error('TEST ONLY unavailable external app')); oldBanner.props.onImageError(oldBanner.props.slides[0]); await new Promise(resolve => setImmediate(resolve)); assert.equal(f.alerts.length, 0); assert.equal(f.h.late, 0);
  const missing = await setup(); t.after(missing.dispose); missing.primaryFault.route = '/branches/' + missing.rows.branch.id; tree = await paint(missing); assert.ok(missing.find(tree, 'EmptyState')); assert.equal(missing.h.calls.length, missing.baseline + 1); assert.equal(missing.find(tree, 'BannerCarousel'), undefined); assert.equal(missing.find(tree, 'DiscoveryReviews'), undefined);
});
