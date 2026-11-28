const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { setup, all, text } = require('./booking-ui-harness.cjs');
const button = (tree, label) => all(tree, 'TouchableOpacity', p => p.accessibilityLabel === label)[0];
const plain = value => JSON.parse(JSON.stringify(value));
async function create(h, recurring = false) {
  let tree = await h.paint();
  if (recurring) {
    button(tree, 'Đặt lịch định kỳ').props.onPress(); tree = await h.paint();
    all(tree, 'TextInput', p => p.accessibilityLabel === 'Số lần hẹn định kỳ')[0].props.onChangeText('2'); tree = await h.paint();
  }
  all(tree, 'TextInput', p => p.accessibilityLabel === 'Số điện thoại liên hệ')[0].props.onChangeText('0901234567'); tree = await h.paint();
  button(tree, 'Đồng ý xử lý thông tin đặt lịch').props.onPress(); tree = await h.paint();
  button(tree, '08:00, còn trống').props.onPress(); tree = await h.paint();
  button(tree, 'Xem lại đặt lịch').props.onPress(); tree = await h.paint();
  const submit = button(tree, 'Xác nhận gửi đặt lịch'); assert.equal(submit.props.disabled, false); submit.props.onPress();
  return h.paint();
}
test('success replaces the editable form and opens the exact created appointment once, removing completed Booking', async t => {
  const id = randomUUID(), code = 'BB-' + randomUUID();
  const h = setup({ mode: 'booking', handle: route => route === '/bookings' ? new Response(JSON.stringify({ id, bookingCode: code, resultVersion: 1 }), { status: 201 }) : undefined }); t.after(h.dispose);
  const tree = await create(h);
  assert.match(text(tree), /Đặt lịch thành công/); assert.match(text(tree), /LH-181026-/); assert.match(text(tree), /TEST ONLY service/); assert.match(text(tree), /08:00 · 18\/10\/2026/); assert.match(text(tree), /90 đ/);
  assert.doesNotMatch(text(tree), /Đã xác nhận|Đã thanh toán/); assert.equal(all(tree, 'TextInput').length, 0); assert.equal(h.alerts.length, 0); assert.equal(h.prevented, false);
  const view = button(tree, 'Xem lịch hẹn'); view.props.onPress(); view.props.onPress();
  assert.deepEqual(plain(h.navigations), [['LichHen', { screen: 'AppointmentDetail', params: { id } }]]); assert.equal(h.backs, 0); assert.equal(h.resets.length, 1); assert.equal(h.calls.filter(c => c.path === '/bookings').length, 1);
});
test('recurring success uses the returned plan id and complete count, not an occurrence id', async t => {
  const id = randomUUID(), occurrences = [0, 1].map(ordinal => ({ ordinal, bookingId: randomUUID() }));
  const h = setup({ mode: 'booking', handle: route => route === '/recurring' ? new Response(JSON.stringify({ id, resultVersion: 1, occurrences }), { status: 201 }) : undefined }); t.after(h.dispose);
  const tree = await create(h, true);
  assert.match(text(tree), /Đã tạo lịch định kỳ/); assert.match(text(tree), /Đã tạo đủ 2 lịch hẹn/); assert.match(text(tree), /MÃ KẾ HOẠCH KH-/); assert.match(text(tree), /Lần hẹn đầu tiên/);
  button(tree, 'Xem lịch hẹn').props.onPress();
  assert.deepEqual(plain(h.navigations), [['LichHen', { screen: 'RecurringPlanDetail', params: { id } }]]); assert.equal(h.backs, 0); assert.equal(h.resets.length, 1); assert.equal(h.calls.some(c => c.path === '/bookings'), false);
});
test('Android back after success follows the same exact appointment route', async t => {
  const h = setup({ mode: 'booking' }); t.after(h.dispose); await create(h);
  assert.equal(h.backListeners.size, 1); assert.equal([...h.backListeners][0](), true);
  assert.equal(h.navigations[0][0], 'LichHen'); assert.equal(h.navigations[0][1].screen, 'AppointmentDetail'); assert.equal(h.backs, 0); assert.equal(h.resets.length, 1);
});
test('a harmless rerender of the same successful receipt must not swallow the user tap', async t => {
  const h=setup({mode:'booking'});t.after(h.dispose);const tree=await create(h),view=button(tree,'Xem lịch hẹn');
  await h.paint();view.props.onPress();assert.equal(h.navigations.length,1);
});
test('background and stale success callbacks cannot navigate; returning to the current success remains usable', async t => {
  const h = setup({ mode: 'booking' }); t.after(h.dispose); let tree = await create(h);
  const stale = button(tree, 'Xem lịch hẹn'); h.emit('background'); stale.props.onPress(); assert.equal(h.navigations.length, 0);
  h.emit('active'); tree = await h.paint(); stale.props.onPress(); assert.equal(h.navigations.length, 0);
  button(tree, 'Xem lịch hẹn').props.onPress(); assert.equal(h.navigations.length, 1);
});
test('success cannot disclose or navigate a previous customer receipt after session loss', async t => {
  const h = setup({ mode: 'booking' }); t.after(h.dispose); let tree = await create(h);
  const stale = button(tree, 'Xem lịch hẹn'); h.client.clearApiSession(); tree = await h.paint(); stale.props.onPress();
  assert.equal(h.navigations.length, 0); assert.equal(h.backs, 0); assert.doesNotMatch(text(tree), /MÃ LỊCH HẸN|TEST ONLY Branch|0901234567/);
});
test('missing parent navigation preserves the success receipt until its destination is available', async t => {
  const h = setup({ mode: 'booking' }); t.after(h.dispose); let tree = await create(h);
  const parent = h.props.navigation.getParent; h.props.navigation.getParent = () => undefined;
  button(tree, 'Xem lịch hẹn').props.onPress(); tree = await h.paint(); assert.match(text(tree), /Đặt lịch thành công/); assert.equal(h.backs, 0);
  h.props.navigation.getParent = parent; button(tree, 'Xem lịch hẹn').props.onPress(); assert.equal(h.navigations.length, 1);
});
test('success stays visible until the user presses View, then resolves the tab navigator through an intermediate parent', async t => {
  const h=setup({mode:'booking'});t.after(h.dispose);let tree=await create(h);h.advance(5000);tree=await h.paint();assert.equal(h.resets.length,0);assert.match(text(tree),/Đặt lịch thành công/);
  const tabs=h.props.navigation.getParent();h.props.navigation.getParent=()=>({getState:()=>({routeNames:['Intermediate']}),getParent:()=>tabs});
  button(tree,'Xem lịch hẹn').props.onPress();assert.equal(h.resets.length,1);assert.equal(h.backs,0);const state=h.resets[0];assert.equal(state.routes[state.index].name,'LichHen');assert.equal(state.routes[0].state.routes.some(r=>r.name==='Booking'),false);assert.equal(state.routes[2].state.routes[0].name,'HoatDongMain');
});
