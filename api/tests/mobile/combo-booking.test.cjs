const { test } = require('node:test'), assert = require('node:assert/strict'), { randomUUID } = require('node:crypto');
const { setup, all, text } = require('./booking-ui-harness.cjs');
const button = (tree, label) => all(tree, 'TouchableOpacity', props => props.accessibilityLabel === label)[0];
const comboRoute = h => { h.props.route.params = { branchId: h.branch.id, comboId: h.combo.id }; };
async function selected(h) { let tree = await h.paint(); all(tree, 'TextInput', props => props.accessibilityLabel === 'Số điện thoại liên hệ')[0].props.onChangeText('0000000000'); tree = await h.paint(); button(tree, 'Đồng ý xử lý thông tin đặt lịch').props.onPress(); tree = await h.paint(); button(tree, '08:00, còn trống').props.onPress(); return h.paint(); }
test('original shared Booking Combo UI shows actual fixed recipe/quantity and exact150 estimate distinct from retail200; no AddService/Variant recipe editing', async t => {
  const h = setup({ mode: 'booking' }); t.after(h.dispose); comboRoute(h); const tree = await h.paint();
  assert.match(text(tree), /TEST ONLY Combo/); assert.match(text(tree), /TEST ONLY service × 2/); assert.match(text(tree), /150 đ/); assert.match(text(tree), /Giá trước ưu đãi/); assert.match(text(tree), /Mức giảm có thể gồm phần tiết kiệm của combo/); assert.doesNotMatch(text(tree), /Khuyến mãi trong giá dự kiến/);
  assert.equal(button(tree, 'Thêm hoặc sửa dịch vụ'), undefined); assert.equal(button(tree, 'Tiêu chuẩn TEST ONLY service'), undefined);
  const body = JSON.parse(h.calls.find(row => row.path === '/bookings/preview-price').init.body); assert.deepEqual(body.selections, [{ comboId: h.combo.id, quantity: 1 }]); assert.equal(h.calls.some(row => row.path === '/services/' + h.services[0].id), false);
});
test('selected Combo slot projects every purchased unit in server order with actual Staff/start/end; requested Staff and create keep Combo ID intact', async t => {
  const h = setup({ mode: 'booking' }); t.after(h.dispose); comboRoute(h); let tree = await h.paint(); button(tree, 'Nhân viên: TEST ONLY Staff').props.onPress(); tree = await selected(h);
  assert.match(text(tree), /Thứ tự dịch vụ dự kiến/); assert.match(text(tree), /1\. TEST ONLY service/); assert.match(text(tree), /2\. TEST ONLY service/); assert.match(text(tree), /08:00–08:05 · TEST ONLY Staff/); assert.match(text(tree), /08:05–08:10 · TEST ONLY Staff/);
  button(tree, 'Xem lại đặt lịch').props.onPress(); tree = await h.paint(); button(tree, 'Xác nhận gửi đặt lịch').props.onPress(); tree = await h.paint();
  const posts = h.calls.filter(row => row.path === '/bookings'); assert.equal(posts.length, 1); const body = JSON.parse(posts[0].init.body); assert.deepEqual(body.selections, [{ comboId: h.combo.id, quantity: 1, staffId: h.staff[0].id }]); assert.match(text(tree), /Đặt lịch thành công/); assert.match(text(tree), /TEST ONLY Combo/); assert.ok(button(tree, 'Xem lịch hẹn'));
});
test('Combo UNKNOWN retains captured timeline and retries the same body/key without catalogue/policy/quote/availability; another Customer sees no assignment', async t => {
  let once = true; const h = setup({ mode: 'booking', handle: route => { if (route === '/bookings' && once) { once = false; throw Error('TEST ONLY uncertain Combo'); } } }); t.after(h.dispose); comboRoute(h);
  let tree = await selected(h); button(tree, 'Xem lại đặt lịch').props.onPress(); tree = await h.paint(); button(tree, 'Xác nhận gửi đặt lịch').props.onPress(); tree = await h.paint();
  assert.match(text(tree), /Chưa rõ kết quả đặt lịch/); assert.match(text(tree), /08:05–08:10 · TEST ONLY Staff/); const owner = h.client.getApiSession(), first = h.calls.find(row => row.path === '/bookings');
  h.client.replaceApiSession({ ...owner, user: { ...owner.user, id: randomUUID() } }); tree = await h.paint(); assert.doesNotMatch(text(tree), /Thứ tự dịch vụ dự kiến|TEST ONLY Staff|TEST ONLY Combo/); assert.ok(button(tree, 'Đăng nhập lại để kiểm tra yêu cầu đã gửi'));
  h.client.replaceApiSession(owner); tree = await h.paint(); const before = h.calls.length; button(tree, 'Thử lại yêu cầu đặt lịch đã gửi').props.onPress(); tree = await h.paint(); const after=h.calls.slice(before); assert.equal(after.filter(c=>c.path==='/bookings').length,1); assert.ok(after.every(c=>c.path==='/bookings'||/^\/payments\/bookings\/[^/]+\/deposit$/.test(c.path))); const second = after.find(c=>c.path==='/bookings'); assert.equal(second.init.body, first.init.body); assert.equal(second.init.headers.get('Idempotency-Key'), first.init.headers.get('Idempotency-Key'));
});
test('changing Combo Staff/date or Native epoch removes selected assignment immediately; unavailable is not an invented slot', async t => {
  let empty = false; const h = setup({ mode: 'booking', handle: (route, init, fixture) => { if (empty && route === '/bookings/available-slots') return new Response(JSON.stringify({ ...fixture.slots(JSON.parse(init.body)), slots: [] })); } }); t.after(h.dispose); comboRoute(h);
  let tree = await selected(h); assert.match(text(tree), /Thứ tự dịch vụ dự kiến/); empty = true; button(tree, 'Nhân viên: TEST ONLY Staff').props.onPress(); tree = await h.paint(); assert.doesNotMatch(text(tree), /Thứ tự dịch vụ dự kiến/); assert.equal(all(tree, 'TouchableOpacity', props => props.accessibilityLabel?.endsWith(', còn trống')).length, 0); assert.equal(button(tree, 'Xem lại đặt lịch').props.disabled, true);
  h.emit('background'); h.emit('active'); tree = await h.paint(); assert.doesNotMatch(text(tree), /Thứ tự dịch vụ dự kiến/); assert.equal(h.calls.filter(row => row.path === '/bookings').length, 0);
});
test('mixed Combo member Variant/order/quantities and distinct server-assigned Staff survive the real quote-slot-UI pipeline', async t => {
  const otherStaff = randomUUID(); let h;
  h = setup({ mode: 'booking', handle: (route, init, fixture) => {
    if (!['/bookings/preview-price', '/bookings/available-slots'].includes(route)) return;
    const body = JSON.parse(init.body), items = [...fixture.f.component({ order: 0, quantity: 1, id: fixture.services[0].id, variant: fixture.variants[0].id, name: fixture.services[0].name, original: '100.00', final: '50.00', duration: 7 }),
      ...fixture.f.component({ order: 1, quantity: 2, id: fixture.services[1].id, name: fixture.services[1].name, original: '100.00', final: '50.00', duration: 5 })];
    const quote = fixture.f.quote(items, { serverNow: new Date(h.now).toISOString() }); if (route === '/bookings/preview-price') return new Response(JSON.stringify(quote));
    const slot = hour => { let cursor = Date.parse(body.date + 'T' + hour + ':00:00.000Z'); const start = new Date(cursor).toISOString();
      const assignments = items.map((item, index) => { const begin = new Date(cursor).toISOString(); cursor += item.durationSnapshot * 60000; return { selectionOrder: item.selectionOrder, unitOrdinal: item.unitOrdinal, start: begin, end: new Date(cursor).toISOString(), staffId: index ? otherStaff : fixture.staff[0].id, staffName: index ? 'TEST ONLY Other Staff' : fixture.staff[0].name }; });
      return { start, end: new Date(cursor).toISOString(), staffId: null, staffName: null, assignments };
    };
    return new Response(JSON.stringify({ slots: [slot('01'), slot('02')], serverNow: quote.serverNow, date: body.date, timezone: 'Asia/Ho_Chi_Minh', durationMinutes: 17, slotStepMinutes: 30 }));
  } }); t.after(h.dispose); comboRoute(h);
  h.combo.members = [{ serviceId: h.services[0].id, variantId: h.variants[0].id, quantity: 1, sortOrder: 0, service: { name: h.services[0].name, price: '100', durationMinutes: 5 }, variant: { name: 'TEST ONLY variant', price: '100', durationMinutes: 7 } },
    { serviceId: h.services[1].id, variantId: null, quantity: 2, sortOrder: 1, service: { name: h.services[1].name, price: '100', durationMinutes: 5 }, variant: null }]; h.combo.totalUnits = 3; h.combo.durationMinutes = 17;
  let tree = await selected(h); const content = text(tree); assert.match(content, /TEST ONLY service · TEST ONLY variant × 1/); assert.match(content, /TEST ONLY Service 1 × 2/);
  assert.ok(content.indexOf('1. TEST ONLY service · TEST ONLY variant') < content.indexOf('2. TEST ONLY Service 1')); assert.match(content, /08:00–08:07 · TEST ONLY Staff/); assert.match(content, /08:07–08:12 · TEST ONLY Other Staff/); assert.match(content, /08:12–08:17 · TEST ONLY Other Staff/);
  button(tree, 'Xem lại đặt lịch').props.onPress(); tree = await h.paint(); button(tree, 'Xác nhận gửi đặt lịch').props.onPress(); await h.paint(); assert.deepEqual(JSON.parse(h.calls.find(row => row.path === '/bookings').init.body).selections, [{ comboId: h.combo.id, quantity: 1 }]);
});
