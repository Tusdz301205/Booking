const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { setup, all, text } = require('./booking-ui-harness.cjs');
const button = (tree, label) => all(tree, 'TouchableOpacity', props => props.accessibilityLabel === label)[0];
test('Booking and AddService preserve complete original StyleSheet literals, with current routes and no finance/voucher/partial recurring controls', () => {
  for (const name of ['BookingScreen', 'AddServiceScreen']) {
    const root=require('./source-harness.cjs').mobileRoot,original=require('node:child_process').execFileSync('git',['-c','safe.directory='+root,'show','HEAD:src/screens/'+name+'.tsx'],{cwd:root,encoding:'utf8'}),source=fs.readFileSync(path.join(root,'src/screens/'+name+'.tsx'),'utf8');
    const styles = value => value.slice(value.indexOf('const styles = StyleSheet.create({')).replaceAll('\r\n', '\n'); assert.equal(styles(source), styles(original)); assert.equal(/voucherCode|skipConflicts|navigationRef/.test(source), false);
  }
});
test('real Booking component tree shows originalfive steps/calendar/currentservice/exactprice and opens review then submits one actualsourcecommand', async t => {
  const h = setup({ mode: 'booking' }); t.after(h.dispose); let tree = await h.paint(); assert.match(text(tree), /TEST ONLY Branch/); assert.match(text(tree), /Dịch vụ/); assert.match(text(tree), /Nhân viên/); assert.match(text(tree), /Ngày/); assert.match(text(tree), /Giờ/); assert.match(text(tree), /Thông tin và ghi chú/); assert.match(text(tree), /90 đ/);
  const phone = all(tree, 'TextInput', props => props.accessibilityLabel === 'Số điện thoại liên hệ')[0]; phone.props.onChangeText('0000000000'); tree = await h.paint(); button(tree, 'Đồng ý xử lý thông tin đặt lịch').props.onPress(); tree = await h.paint();
  button(tree, '08:00, còn trống').props.onPress(); tree = await h.paint(); const review = button(tree, 'Xem lại đặt lịch'); assert.equal(review.props.disabled, false); review.props.onPress(); tree = await h.paint(); assert.match(text(tree), /Xem lại đặt lịch/);
  const submit = button(tree, 'Xác nhận gửi đặt lịch'); assert.equal(submit.props.disabled, false); submit.props.onPress(); tree = await h.paint(); assert.equal(h.calls.filter(call => call.path === '/bookings').length, 1); assert.equal(h.alerts.filter(row => row[0] === 'Đã gửi đặt lịch').length, 0); assert.match(text(tree), /Đặt lịch thành công/); assert.ok(button(tree, 'Xem lịch hẹn')); assert.equal(h.prevented, false);
});
test('Guest uses current Login intent and cannot dispatch a privatepolicy or create command; stale text/slot handlers cannot act after newer view', async t => {
  const h = setup({ mode: 'booking', guest: true }); t.after(h.dispose); let tree = await h.paint(); assert.equal(h.calls.some(call => call.path === '/bookings/self-booking-policy'), false); const login = button(tree, 'Đăng nhập để tiếp tục đặt lịch'); login.props.onPress(); assert.deepEqual(JSON.parse(JSON.stringify(h.navigations.at(-1))), ['Login', { returnTo: 'previous' }]);
  const stalePhone = all(tree, 'TextInput', props => props.accessibilityLabel === 'Số điện thoại liên hệ')[0], staleSlot = button(tree, '08:00, còn trống'); button(tree, 'Tuần sau').props.onPress(); tree = await h.paint(); stalePhone.props.onChangeText('1111111111'); staleSlot.props.onPress(); tree = await h.paint(); assert.equal(h.calls.filter(call => call.path === '/bookings').length, 0);
});
test('AddService keeps an existing offpage selection/quantity, loads bounded nextpage and returns pure ordered IDs once', async t => {
  const h = setup({ mode: 'add' }); t.after(h.dispose); const returned = [];
  h.props.route = { name: 'AddService', params: { branchId: h.branch.id, selected: [{ serviceId: h.services[20].id, quantity: 2 }], onConfirm: value => { returned.push(value); return true; } } };
  let tree = await h.paint(); assert.match(text(tree), /Đã chọn 1 dịch vụ/); assert.equal(all(tree, 'Pressable').length, 20);
  const first = all(tree, 'Pressable')[0]; first.props.onPress(); tree = await h.paint();
  const more = all(tree, 'AppButton', props => props.label === 'Xem thêm dịch vụ')[0]; assert.ok(more); more.props.onPress(); tree = await h.paint(); assert.equal(all(tree, 'Pressable').length, 21);
  const done = all(tree, 'AppButton', props => props.label?.startsWith('Xong'))[0]; assert.equal(done.props.disabled, false); done.props.onPress(); done.props.onPress();
  assert.equal(returned.length, 1); assert.deepEqual(JSON.parse(JSON.stringify(returned[0])), [{ serviceId: h.services[20].id, quantity: 2 }, { serviceId: h.services[0].id, quantity: 1 }]); assert.equal(h.backs, 1);
  const pages = h.calls.filter(call => call.path === '/services'); assert.deepEqual(pages.map(call => new URL(call.url).searchParams.get('limit')), ['20', '20']);
});
test('AddService scoped confirmation is disabled after focus loss before passive cleanup', async t => {
  const h = setup({ mode: 'add' }); t.after(h.dispose); let confirmed = 0;
  h.props.route = { name: 'AddService', params: { branchId: h.branch.id, selected: [{ serviceId: h.services[0].id, quantity: 1 }], onConfirm: () => { confirmed++; return true; } } };
  const tree = await h.paint(), done = all(tree, 'AppButton', props => props.label?.startsWith('Xong'))[0]; h.setFocused(false); h.render(); done.props.onPress(); assert.equal(confirmed, 0); assert.equal(h.backs, 0);
});
test('unknown UI locks edits/back, preserves original historyintent and exposes Login recovery after lease loss without another create', async t => {
  let dropped = false; const h = setup({ mode: 'booking', handle: route => { if (route === '/bookings' && !dropped) { dropped = true; throw Error('TEST ONLY lost committed response'); } } }); t.after(h.dispose);
  let tree = await h.paint(); all(tree, 'TextInput', props => props.accessibilityLabel === 'Số điện thoại liên hệ')[0].props.onChangeText('0000000000'); tree = await h.paint(); button(tree, 'Đồng ý xử lý thông tin đặt lịch').props.onPress(); tree = await h.paint(); button(tree, '08:00, còn trống').props.onPress(); tree = await h.paint(); button(tree, 'Xem lại đặt lịch').props.onPress(); tree = await h.paint(); button(tree, 'Xác nhận gửi đặt lịch').props.onPress(); tree = await h.paint();
  assert.match(text(tree), /Chưa rõ kết quả đặt lịch/); assert.equal(h.prevented, true); assert.equal(button(tree, 'Quay lại').props.disabled, true); assert.equal(all(tree, 'TextInput', props => props.accessibilityLabel === 'Số điện thoại liên hệ')[0].props.editable, false);
  button(tree, 'Xem lịch hẹn của tôi').props.onPress(); assert.deepEqual(JSON.parse(JSON.stringify(h.navigations.at(-1))), ['LichHen']);
  h.client.clearApiSession(); tree = await h.paint(); assert.doesNotMatch(text(tree), /TEST ONLY Branch|0000000000/); button(tree, 'Đăng nhập lại để kiểm tra yêu cầu đã gửi').props.onPress(); assert.deepEqual(JSON.parse(JSON.stringify(h.navigations.at(-1))), ['Login', { returnTo: 'previous' }]); assert.equal(h.calls.filter(call => call.path === '/bookings').length, 1);
});
test('grant expiry masks UNKNOWN contact/catalogue/quote and exposes Login without discarding the original immutable attempt', async t => {
  const h = setup({ mode: 'booking', handle: route => { if (route === '/bookings') throw Error('TEST ONLY uncertain response'); } }); t.after(h.dispose);
  const session = h.client.getApiSession(); h.client.replaceApiSession({ ...session, scopes: [{ ...session.scopes[0], expiresAt: new Date(h.now + 5000).toISOString() }] });
  let tree = await h.paint(); all(tree, 'TextInput', props => props.accessibilityLabel === 'Số điện thoại liên hệ')[0].props.onChangeText('0000000000'); tree = await h.paint(); button(tree, 'Đồng ý xử lý thông tin đặt lịch').props.onPress(); tree = await h.paint(); button(tree, '08:00, còn trống').props.onPress(); tree = await h.paint(); button(tree, 'Xem lại đặt lịch').props.onPress(); tree = await h.paint(); button(tree, 'Xác nhận gửi đặt lịch').props.onPress(); tree = await h.paint();
  assert.match(text(tree), /TEST ONLY Branch/); const sent = h.calls.find(row => row.path === '/bookings'); h.advance(5000); tree = await h.paint(); assert.doesNotMatch(text(tree), /TEST ONLY Branch|TEST ONLY service|0000000000/); assert.ok(button(tree, 'Đăng nhập lại để kiểm tra yêu cầu đã gửi')); assert.equal(h.prevented, true);
  h.client.replaceApiSession(session); tree = await h.paint(); assert.ok(button(tree, 'Thử lại yêu cầu đặt lịch đã gửi')); button(tree, 'Thử lại yêu cầu đặt lịch đã gửi').props.onPress(); await h.paint();
  const posts = h.calls.filter(row => row.path === '/bookings'); assert.equal(posts.length, 2); assert.equal(posts[1].init.body, sent.init.body); assert.equal(posts[1].init.headers.get('Idempotency-Key'), sent.init.headers.get('Idempotency-Key'));
});
test('UNKNOWN Variant summary displays captured purchased name and exactprice without reopening a suspended Variant catalogue', async t => {
  const h = setup({ mode: 'booking', handle: route => { if (route === '/bookings') throw Error('TEST ONLY uncertain response'); } }); t.after(h.dispose);
  let tree = await h.paint(); button(tree, 'Chọn TEST ONLY Variant 0 cho TEST ONLY service').props.onPress(); tree = await h.paint(); all(tree, 'TextInput', props => props.accessibilityLabel === 'Số điện thoại liên hệ')[0].props.onChangeText('0000000000'); tree = await h.paint(); button(tree, 'Đồng ý xử lý thông tin đặt lịch').props.onPress(); tree = await h.paint(); button(tree, '08:00, còn trống').props.onPress(); tree = await h.paint(); button(tree, 'Xem lại đặt lịch').props.onPress(); tree = await h.paint(); button(tree, 'Xác nhận gửi đặt lịch').props.onPress(); tree = await h.paint();
  assert.match(text(tree), /Chưa rõ kết quả đặt lịch/); assert.match(text(tree), /TEST ONLY service · TEST ONLY Variant 0/); assert.doesNotMatch(text(tree), /Cần tải lựa chọn đã chọn/); assert.equal(button(tree, 'Chọn TEST ONLY Variant 0 cho TEST ONLY service'), undefined);
});
test('after returning from AddService, both current Service option guards permit a real Variant and review', async t => {
  const h = setup({ mode: 'booking' }); t.after(h.dispose); let tree = await h.paint();
  button(tree, 'Thêm hoặc sửa dịch vụ').props.onPress(); let params = h.navigations.at(-1)[1]; h.setFocused(false); await h.paint(); params.onConfirm([{ serviceId: h.services[0].id, quantity: 2 }, { serviceId: h.services[20].id, quantity: 1 }]); h.setFocused(true); tree = await h.paint();
  button(tree, 'Thêm hoặc sửa dịch vụ').props.onPress(); params = h.navigations.at(-1)[1]; h.setFocused(false); await h.paint(); params.onConfirm([{ serviceId: h.services[0].id, quantity: 2 }, { serviceId: h.services[1].id, quantity: 1 }]); h.setFocused(true); tree = await h.paint();
  button(tree, 'Chọn TEST ONLY Variant 0 cho TEST ONLY service').props.onPress(); tree = await h.paint();
  assert.equal(h.calls.filter(row => row.path === '/bookings/preview-price').some(row => JSON.parse(row.init.body).selections[0].variantId === h.variants[0].id), true);
  all(tree, 'TextInput', props => props.accessibilityLabel === 'Số điện thoại liên hệ')[0].props.onChangeText('0000000000'); tree = await h.paint(); button(tree, 'Đồng ý xử lý thông tin đặt lịch').props.onPress(); tree = await h.paint(); button(tree, '08:00, còn trống').props.onPress(); tree = await h.paint(); assert.equal(button(tree, 'Xem lại đặt lịch').props.disabled, false);
});
