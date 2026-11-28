const { test } = require('node:test'), assert = require('node:assert/strict'), { randomUUID } = require('node:crypto');
const { setup, all, settle } = require('./recurring-plan-detail-screen-harness.cjs'), { session } = require('./booking-create-harness.cjs');
const { bookingReference } = require('./source-harness.cjs').load('src/utils/humanReference.ts');
const nodes = (tree, name) => all(tree, node => node.type === name), button = (tree, label) => nodes(tree, 'AppButton').find(node => node.props.label === label);
const text = node => (node === null || node === undefined || typeof node === 'boolean' ? '' : typeof node !== 'object' ? String(node) : Array.isArray(node) ? node.map(text).join(' ') : text(node.props?.children)).replace(/\s+/g, ' ');
const writes = s => s.h.calls.filter(call => call.init.method !== 'GET'), confirm = s => s.alerts.at(-1)[2][1].onPress();
async function start(t, options) { const s = setup(options); t.after(s.h.dispose); await s.ready(); return s; }

test('own plan detail renders persisted occurrence states/HCMC/originalpolicy, ID-only Booking intents and explicit status-only confirmation; pause/resume/cancel leave Booking snapshots untouched', async t => {
  const s = await start(t); let tree = s.frame(); const original = JSON.stringify(s.row.occurrences); assert.equal(s.h.calls.length, 1); assert.match(text(tree), /3 lịch hẹn đã tạo/); assert.match(text(tree), /31\/01\/2062/); assert.match(nodes(tree, 'Notice')[0].props.message, /không thay đổi/); assert.equal(button(tree, 'Xem lịch hẹn').props.accessibilityLabel, 'Xem lịch hẹn ' + bookingReference(s.row.occurrences[0].bookingCode, s.row.occurrences[0].startAt)); button(tree, 'Xem lịch hẹn').props.onPress(); assert.equal(s.routes[0][0], 'AppointmentDetail'); assert.deepEqual(Object.keys(s.routes[0][1]), ['id']); assert.equal(s.routes[0][1].id, s.row.occurrences[0].bookingId);
  for (const [label, target, method] of [['Tạm dừng kế hoạch', 'PAUSED', 'PATCH'], ['Tiếp tục kế hoạch', 'ACTIVE', 'PATCH'], ['Hủy kế hoạch', 'CANCELLED', 'DELETE']]) {
    const before = s.row.status; tree = s.frame(); button(tree, label).props.onPress(); assert.match(s.alerts.at(-1)[1], /Các lịch hẹn đã tạo vẫn giữ nguyên/); const writeCount = writes(s).length; assert.equal(writeCount, target === 'PAUSED' ? 0 : target === 'ACTIVE' ? 1 : 2); confirm(s); await settle(); const call = s.h.calls.at(-1), body = JSON.parse(call.init.body); assert.equal(call.init.method, method); assert.equal(body.expectedStatus, before); assert.equal(body.resultVersion, undefined); assert.equal(call.init.headers.has('Idempotency-Key'), false); if (method === 'PATCH') assert.equal(body.status, target);
    const oldBooking = button(tree, 'Xem lịch hẹn'); s.reply(s.h.calls.length - 1); await settle(); tree = await s.ready(); assert.equal(s.row.status, target); assert.equal(JSON.stringify(s.row.occurrences), original); assert.equal(nodes(tree, 'StatusPill')[1].props.label, 'Đã xác nhận'); assert.equal(writes(s).length, writeCount + 1); assert.match(nodes(tree, 'Notice')[0].props.message, /Các lịch hẹn đã tạo giữ nguyên/); const navs = s.routes.length; oldBooking.props.onPress(); assert.equal(s.routes.length, navs); assert.equal(button(tree, 'Đã xem trạng thái mới').props.disabled, false); button(tree, 'Đã xem trạng thái mới').props.onPress(); tree = s.frame();
  }
  tree = s.frame(); assert.equal(button(tree, 'Tạm dừng kế hoạch'), undefined); assert.equal(button(tree, 'Tiếp tục kế hoạch'), undefined); assert.equal(button(tree, 'Hủy kế hoạch'), undefined); assert.equal(s.row.resultVersion, 1); assert.equal(writes(s).length, 3);
});

test('queued duplicate command, old action/confirmation and changed current read cannot launch new status writes before passive cleanup', async t => {
  const s = await start(t); let tree = s.frame(); const pause = button(tree, 'Tạm dừng kế hoạch'), cancel = button(tree, 'Hủy kế hoạch'); pause.props.onPress(); const pausedConfirmation = s.alerts.at(-1)[2][1].onPress; cancel.props.onPress(); const cancelledConfirmation = s.alerts.at(-1)[2][1].onPress; pausedConfirmation(); cancelledConfirmation(); pause.props.onPress(); await settle(); assert.equal(writes(s).length, 1); assert.equal(writes(s)[0].init.method, 'PATCH'); assert.equal(JSON.parse(writes(s)[0].init.body).status, 'PAUSED');
  s.reply(s.h.calls.length - 1); await settle(); tree = await s.ready(); button(tree, 'Đã xem trạng thái mới').props.onPress(); tree = s.frame(); cancelledConfirmation(); assert.equal(writes(s).length, 1);
  button(tree, 'Hủy kế hoạch').props.onPress(); const late = s.alerts.at(-1)[2][1].onPress; button(tree, 'Tải lại kế hoạch').props.onPress(); s.render(); late(); await settle(); assert.equal(writes(s).length, 1);
});

test('lost status reply is UNKNOWN, never replayed on reload/remount/reauth; fresh current state plus explicit review unlocks a new command', async t => {
  const s = await start(t), owner = s.client.getApiSession(); let tree = s.frame(); button(tree, 'Tạm dừng kế hoạch').props.onPress(); confirm(s); await settle(); const call = s.h.calls.at(-1); s.row.status = 'PAUSED'; call.responded = true; call.reject(Error('TEST ONLY dropped committed200')); await settle(); tree = await s.ready(); assert.equal(nodes(tree, 'Notice')[0].props.title, 'Chưa xác minh được kết quả'); assert.equal(writes(s).length, 1); assert.equal(button(tree, 'Tiếp tục kế hoạch'), undefined);
  s.h.dispose(); s.h.remount(); s.client.replaceApiSession({ ...owner, sessionId: randomUUID() }); tree = await s.ready(); assert.equal(nodes(tree, 'Notice')[0].props.title, 'Chưa xác minh được kết quả'); assert.equal(writes(s).length, 1); button(tree, 'Kiểm tra lại kế hoạch').props.onPress(); tree = await s.ready(); assert.equal(writes(s).length, 1); button(tree, 'Đã xem trạng thái mới').props.onPress(); tree = s.frame(); button(tree, 'Tiếp tục kế hoạch').props.onPress(); confirm(s); await settle(); assert.equal(writes(s).length, 2); assert.equal(JSON.parse(writes(s)[1].init.body).expectedStatus, 'PAUSED'); s.reply(s.h.calls.length - 1); await settle(); await s.ready();
});

test('409 rejected status requires new read and review,429 knownRetryAfter persists status bucket, and terminalplan is never reactivated', async t => {
  for (const code of [409, 429]) {
    const s = await start(t); let tree = s.frame(); button(tree, 'Tạm dừng kế hoạch').props.onPress(); confirm(s); await settle(); s.reply(s.h.calls.length - 1, { message: 'TEST ONLY concurrent or throttled plan' }, code, code === 429 ? { 'Retry-After': '2' } : {}); await settle(); tree = await s.ready(); assert.equal(nodes(tree, 'Notice')[0].props.title, undefined); button(tree, 'Đã xem trạng thái mới').props.onPress(); tree = s.frame();
    if (code === 429) { button(tree, 'Tạm dừng kế hoạch').props.onPress(); confirm(s); await settle(); assert.equal(writes(s).length, 1); tree = s.frame(); assert.match(nodes(tree, 'Notice')[0].props.message, /2 giây/); button(tree, 'Kiểm tra lại kế hoạch').props.onPress(); tree = await s.ready(); button(tree, 'Đã xem trạng thái mới').props.onPress(); s.h.advance(2001); tree = s.frame(); }
    s.row.status = 'CANCELLED'; button(tree, 'Tải lại kế hoạch').props.onPress(); tree = await s.ready(); assert.equal(button(tree, 'Tiếp tục kế hoạch'), undefined); assert.equal(button(tree, 'Tạm dừng kế hoạch'), undefined); assert.equal(button(tree, 'Hủy kế hoạch'), undefined); assert.equal(writes(s).length, 1);
  }
});

test('Guest/expiredgrant/private404 never invent a plan; old owner/route/Native confirmation and Booking callbacks are fenced', async t => {
  const guest = setup({ guest: true }); t.after(guest.h.dispose); let tree = guest.frame(); await settle(); assert.equal(guest.h.calls.length, 0); nodes(tree, 'EmptyState')[0].props.onAction(); assert.equal(guest.routes[0][0], 'Login');
  const s = await start(t); tree = s.frame(); button(tree, 'Hủy kế hoạch').props.onPress(); const lateConfirm = s.alerts.at(-1)[2][1].onPress, lateBooking = button(tree, 'Xem lịch hẹn'), lateBack = nodes(tree, 'ScreenHeader')[0].props.onBack; s.client.replaceApiSession(session()); s.render(); lateConfirm(); lateBooking.props.onPress(); lateBack(); await settle(); assert.equal(writes(s).length, 0); assert.equal(s.routes.length, 0); tree = await s.ready();
  button(tree, 'Tạm dừng kế hoạch').props.onPress(); const nativeConfirm = s.alerts.at(-1)[2][1].onPress; s.emit('background'); s.emit('active'); nativeConfirm(); assert.equal(writes(s).length, 0); tree = await s.ready(); button(tree, 'Hủy kế hoạch').props.onPress(); const routeConfirm = s.alerts.at(-1)[2][1].onPress; s.route.params.id = randomUUID(); assert.doesNotMatch(text(s.render()), /TEST ONLY current Branch/); routeConfirm(); await settle(); assert.equal(writes(s).length, 0); s.frame(); await settle(); s.reply(s.h.calls.length - 1, { message: 'TEST ONLY not found' }, 404); await settle(); tree = s.frame(); assert.equal(nodes(tree, 'EmptyState')[0].props.title, 'Không tải được kế hoạch');
  const expiry = await start(t); const owner = session(); owner.scopes[0].expiresAt = new Date(expiry.h.now + 1000).toISOString(); expiry.client.replaceApiSession(owner); tree = await expiry.ready(); expiry.h.advance(1001); tree = expiry.frame(); assert.doesNotMatch(text(tree), /TEST ONLY current Branch/); await nodes(tree, 'Notice').find(node => node.props.actionLabel === 'Đăng nhập lại').props.onAction(); assert.equal(expiry.logouts, 1); assert.equal(expiry.routes[0][0], 'Login');
});

test('15s command deadline and rapid Native/unmount abort retain UNKNOWN and revoke late replies/state/listeners', async t => {
  for (const mode of ['deadline', 'native', 'unmount']) {
    const s = await start(t); let tree = s.frame(); button(tree, 'Tạm dừng kế hoạch').props.onPress(); confirm(s); await settle(); const index = s.h.calls.length - 1, call = s.h.calls[index];
    if (mode === 'deadline') s.h.advance(15001); else if (mode === 'native') { s.emit('background'); s.emit('active'); } else s.h.dispose();
    assert.equal(call.init.signal.aborted, true); s.reply(index); await settle(); assert.equal(writes(s).length, 1);
    if (mode === 'unmount') { assert.equal(s.listeners.size, 0); assert.equal(s.h.late, 0); s.h.remount(); }
    tree = await s.ready(); assert.equal(nodes(tree, 'Notice')[0].props.title, 'Chưa xác minh được kết quả'); assert.equal(button(tree, 'Tiếp tục kế hoạch'), undefined); assert.equal(writes(s).length, 1);
  }
});

test('read started during SENDING cannot authorize UNKNOWN review even if it completes before timeout; only post-settlement read may unlock', async t => {
  for (const completion of ['before', 'after']) {
    const s = await start(t); let tree = s.frame(); button(tree, 'Tạm dừng kế hoạch').props.onPress(); confirm(s); await settle(); const command = s.h.calls.length - 1;
    tree = s.frame(); button(tree, 'Tải lại kế hoạch').props.onPress(); s.frame(); await settle(); const oldRead = s.h.calls.length - 1;
    if (completion === 'before') { s.reply(oldRead); await settle(); tree = s.frame(); }
    s.h.advance(15001); tree = s.frame(); assert.equal(button(tree, 'Đã xem trạng thái mới').props.disabled, true, 'GET from SENDING is not a reconciliation read'); button(tree, 'Đã xem trạng thái mới').props.onPress(); assert.equal(button(s.frame(), 'Tạm dừng kế hoạch'), undefined); assert.equal(writes(s).length, 1);
    if (completion === 'after') { s.reply(oldRead); await settle(); tree = s.frame(); assert.equal(button(tree, 'Đã xem trạng thái mới').props.disabled, true); }
    await settle(); const freshRead = s.h.calls.length - 1; assert.notEqual(freshRead, oldRead); assert.equal(s.h.calls[freshRead].init.method, 'GET'); s.reply(freshRead); await settle(); tree = s.frame(); assert.equal(button(tree, 'Đã xem trạng thái mới').props.disabled, false); button(tree, 'Đã xem trạng thái mới').props.onPress(); tree = s.frame(); assert.ok(button(tree, 'Tạm dừng kế hoạch')); assert.equal(writes(s).length, 1);
    s.reply(command); await settle(); assert.equal(writes(s).length, 1);
  }
});
