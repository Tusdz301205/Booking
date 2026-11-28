const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./source-harness.cjs');
const { bookingReference, recurringPlanReference } = load('src/utils/humanReference.ts');
const id = '003fd50c-97e4-4929-a9dc-72bef0355ff3';

test('Mobile booking references match Web, including HCM midnight, custom codes and missing dates', async () => {
  const web = await import(require('node:url').pathToFileURL(require('../workspace.cjs').webPath("src/utils/humanReference.js")).href);
  for (const value of [id, 'BB-' + id, id.toUpperCase(), 'BB-261021-0042', null, '', undefined, { bookingCode: 'BB-' + id, startAt: '2026-10-20T17:30:00Z' }]) {
    for (const date of [undefined, 'bad-date', '2026-10-20T16:59:59Z', '2026-10-20T17:00:00Z']) {
      assert.equal(bookingReference(value, date), web.bookingReference(value, date));
    }
  }
  assert.equal(bookingReference(id, '2026-10-20T17:00:00Z'), 'LH-211026-003FD50C');
  assert.equal(bookingReference(id), 'LH-003FD50C');
  const row = Object.freeze({ id, bookingCode: 'BB-' + id, startAt: '2026-10-20T17:30:00Z' });
  bookingReference(row);
  assert.equal(row.id, id);
  assert.equal(row.bookingCode, 'BB-' + id);
});

test('recurring plan display references preserve readable codes without exposing UUIDs', () => {
  assert.equal(recurringPlanReference(id), 'KH-003FD50C');
  assert.equal(recurringPlanReference(id.toUpperCase()), 'KH-003FD50C');
  assert.equal(recurringPlanReference('KH-20261021-0042'), 'KH-20261021-0042');
  assert.equal(recurringPlanReference(null), 'Lịch định kỳ');
  assert.equal(recurringPlanReference(''), 'Lịch định kỳ');
});

const text = node => !node || typeof node === 'boolean' ? '' : typeof node !== 'object' ? String(node) : Array.isArray(node) ? node.map(text).join(' ') : text(node.props?.children);

test('actual appointment detail formats its existing date and keeps route/API identity and cancellation guards', async t => {
  const { setup, all } = require('./booking-detail-screen-harness.cjs');
  const s = setup(); t.after(s.h.dispose);
  s.row.bookingCode = 'BB-' + s.row.id;
  const tree = await s.ready(), shown = text(tree);
  assert.ok(shown.replace(/\s/g, '').includes(('Mã đặt lịch #' + bookingReference(s.row.bookingCode, s.row.startAt)).replace(/\s/g, '')));
  assert.ok(!shown.includes(s.row.bookingCode));
  assert.ok(shown.includes('Bạn có thể hủy trước giờ hẹn ít nhất 2 giờ. Sát giờ, hãy gửi yêu cầu để cơ sở xem xét.'));
  assert.ok(!shown.includes('Server kiểm tra'));
  assert.equal(s.route.params.id, s.row.id);
  assert.ok(s.h.calls.some(call => new URL(call.url).pathname.endsWith('/bookings/' + s.row.id)));
  assert.equal(s.h.calls.some(call => call.init.method === 'POST'), false);
  const late = setup(); t.after(late.h.dispose); late.setStart(1);
  const near = await late.ready();
  assert.equal(all(near, node => node.type === 'TouchableOpacity' && text(node).trim() === 'Hủy lịch hẹn').length, 0);
  assert.equal(all(near, node => node.type === 'TouchableOpacity' && text(node).trim() === 'Gửi yêu cầu hủy sát giờ').length, 1);
});

test('unknown cancellation policy uses natural retry copy without claiming a client-side cutoff', async t => {
  const { setup, settle } = require('./booking-detail-screen-harness.cjs');
  const s = setup(); t.after(s.h.dispose);
  s.frame(); await settle(); s.reply(0); await settle(); s.frame(); await settle();
  s.reply(1, { message: 'TEST ONLY unavailable policy' }, 404); await settle();
  const shown = text(s.frame());
  assert.ok(shown.includes('Chưa tải được quy định hủy. Vui lòng thử lại.'));
  assert.ok(!shown.includes('Server kiểm tra'));
  assert.equal(s.h.calls.some(call => call.init.method === 'POST'), false);
});

test('actual booking confirmation formats single and recurring references while retaining command IDs', async t => {
  const { setup, all } = require('./booking-ui-harness.cjs');
  for (const recurring of [false, true]) {
    const h = setup({ mode: 'booking' }); t.after(h.dispose);
    let tree = await h.paint();
    const press = label => all(tree, 'TouchableOpacity', props => props.accessibilityLabel === label)[0].props.onPress();
    if (recurring) {
      press('Đặt lịch định kỳ'); tree = await h.paint();
      all(tree, 'TextInput', props => props.accessibilityLabel === 'Số lần hẹn định kỳ')[0].props.onChangeText('2'); tree = await h.paint();
    }
    all(tree, 'TextInput', props => props.accessibilityLabel === 'Số điện thoại liên hệ')[0].props.onChangeText('0000000000'); tree = await h.paint();
    press('Đồng ý xử lý thông tin đặt lịch');tree=await h.paint();
    press('08:00, còn trống'); tree = await h.paint();
    press('Xem lại đặt lịch'); tree = await h.paint();
    press('Xác nhận gửi đặt lịch'); await h.paint();
    const shown=text(await h.paint());assert.match(shown,/Đặt lịch thành công|Đã tạo lịch định kỳ/);assert.match(shown,recurring?/KH-[0-9A-F]{8}/:/LH-\d{6}-[0-9A-F]{8}/);assert.equal(h.alerts.length,0);assert.equal(h.navigations.length,0);const open=all(await h.paint(),'TouchableOpacity',props=>props.accessibilityLabel==='Xem lịch hẹn')[0];assert.ok(open);open.props.onPress();assert.equal(h.navigations.at(-1)[0],'LichHen');
    const calls = h.calls.filter(row => row.path === (recurring ? '/recurring' : '/bookings'));
    assert.equal(calls.length, 1);
    assert.doesNotMatch(calls[0].init.body, /LH-|KH-/);
  }
});

test('request list/detail display and accessibility use short references while routes retain original request and Booking IDs', async t => {
  const { setup, all } = require('./change-request-screens-harness.cjs');
  for (const detail of [false, true]) {
    const s = setup({ detail }); t.after(s.h.dispose);
    if (detail) s.row.booking.bookingCode = 'BB-' + s.row.bookingId;
    else for (const row of s.rows) row.booking.bookingCode = 'BB-' + row.bookingId;
    const row = detail ? s.row : s.rows[0], code = row.booking.bookingCode, expected = bookingReference(code, row.booking.startAt), tree = await s.ready();
    assert.ok(text(tree).replace(/\s/g, '').includes(expected.replace(/\s/g, '')));assert.equal(text(tree).includes(code), false);
    if (detail) {
      all(tree, node => node.type === 'AppButton' && node.props.label === 'Xem lịch hẹn hiện tại')[0].props.onPress();
      assert.equal(s.routes[0][1].id, row.bookingId);
    } else {
      const card = all(tree, node => node.type === 'Pressable')[0];assert.ok(card.props.accessibilityLabel.includes(expected));assert.equal(card.props.accessibilityLabel.includes(code), false);card.props.onPress();
      assert.equal(s.routes[0][1].id, row.id);assert.equal(s.routes[0][1].expectedBookingId, row.bookingId);
    }
    assert.equal(row.booking.bookingCode, code);assert.equal(s.h.calls.every(call => call.init.method === 'GET'), true);
  }
});

test('recurring occurrence labels use the same short dated reference but opening the appointment keeps its full ID', async t => {
  const { setup, all } = require('./recurring-plan-detail-screen-harness.cjs');const s = setup();t.after(s.h.dispose);
  const row = s.row.occurrences[0];row.bookingCode = 'BB-' + row.bookingId;const original = JSON.stringify(s.row.occurrences), expected = bookingReference(row.bookingCode, row.startAt), tree = await s.ready();
  assert.ok(text(tree).includes(expected));assert.equal(text(tree).includes(row.bookingCode), false);
  const open = all(tree, node => node.type === 'AppButton' && node.props.label === 'Xem lịch hẹn')[0];assert.equal(open.props.accessibilityLabel, 'Xem lịch hẹn ' + expected);open.props.onPress();assert.equal(s.routes[0][1].id, row.bookingId);
  assert.equal(JSON.stringify(s.row.occurrences), original);assert.equal(s.h.calls.every(call => (call.init.method ?? 'GET') === 'GET'), true);
});
