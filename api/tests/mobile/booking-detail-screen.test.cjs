const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { setup, all, settle } = require('./booking-detail-screen-harness.cjs'), { session } = require('./booking-create-harness.cjs');
const text = node => (!node || typeof node === 'boolean' ? '' : typeof node !== 'object' ? String(node) : Array.isArray(node) ? node.map(text).join(' ') : text(node.props?.children)).replace(/\s+/g, ' ');
const touch = (tree, label) => all(tree, node => node.type === 'TouchableOpacity' && text(node).trim() === label)[0];
const button = (tree, label) => all(tree, node => node.type === 'AppButton' && node.props.label === label)[0];
const field = tree => all(tree, node => node.type === 'TextField')[0];
const notice = (tree, title) => all(tree, node => node.type === 'Notice' && node.props.title === title)[0];
const postIndices = s => s.h.calls.map((call, index) => ({ call, index })).filter(({ call }) => call.init.method === 'POST').map(({ index }) => index);
async function reason(s) { field(s.frame()).props.onChangeText(' TEST ONLY hủy lịch '); return s.frame(); }
function confirm(s, tree, label) { touch(tree, label).props.onPress(); assert.ok(s.alerts.length); s.alerts.at(-1)[2].at(-1).onPress(); }

test('DIRECT and CANCEL-request old confirmations are revoked by reason edits before and after render, and current confirmation sends only the new reason', async t => {
  for (const mode of ['DIRECT', 'REQUEST']) for (const render of [false, true]) {
    const s = setup(); t.after(s.h.dispose); if (mode === 'REQUEST') s.setStart(1); await s.ready(); let tree = await reason(s); const label = mode === 'DIRECT' ? 'Hủy lịch hẹn' : 'Gửi yêu cầu hủy sát giờ'; touch(tree, label).props.onPress(); const oldConfirm = s.alerts.at(-1)[2].at(-1).onPress; field(tree).props.onChangeText(' TEST ONLY corrected reason '); if (render) tree = s.frame(); oldConfirm(); await settle(); assert.equal(postIndices(s).length, 0, mode + ' old draft cannot send'); tree = s.frame(); assert.equal(field(tree).props.value, ' TEST ONLY corrected reason '); confirm(s, tree, label); await settle(); assert.equal(postIndices(s).length, 1); const index = postIndices(s)[0], call = s.h.calls[index]; assert.equal(JSON.parse(call.init.body).reason, 'TEST ONLY corrected reason'); assert.equal(call.init.headers.has('Idempotency-Key'), mode === 'REQUEST'); s.reply(index, undefined, mode === 'REQUEST' ? 201 : 200); await settle(); await s.ready();
  }
});

test('DIRECT UNKNOWN cannot review a GET started during cancellation; both early and late old replies require a post-settlement owned read', async t => {
  for (const completion of ['before', 'after']) {
    const s = setup(); t.after(s.h.dispose); await s.ready(); let tree = await reason(s); const reload = button(tree, 'Tải lại lịch hẹn').props.onPress;
    confirm(s, tree, 'Hủy lịch hẹn'); await settle(); const command = postIndices(s)[0]; reload(); s.frame(); await settle(); const oldRead = s.h.calls.length - 1; assert.equal(s.h.calls[oldRead].init.method, 'GET'); assert.ok(new URL(s.h.calls[oldRead].url).pathname.endsWith('/bookings/' + s.row.id));
    if (completion === 'before') { s.reply(oldRead); await settle(); tree = await s.ready(); }
    s.h.advance(15001); tree = s.frame(); assert.ok(notice(tree, 'Chưa xác minh được kết quả')); assert.equal(button(tree, 'Xem lại thao tác').props.disabled, true, 'Pre-settlement owned GET cannot unlock DIRECT UNKNOWN'); button(tree, 'Xem lại thao tác').props.onPress(); assert.equal(touch(s.frame(), 'Hủy lịch hẹn'), undefined); assert.equal(postIndices(s).length, 1);
    if (completion === 'after') { s.reply(oldRead); await settle(); tree = s.frame(); assert.equal(button(tree, 'Xem lại thao tác').props.disabled, true); }
    tree = await s.ready(); assert.equal(button(tree, 'Xem lại thao tác').props.disabled, false); assert.ok(s.h.calls.some((call, index) => index > oldRead && call.init.method === 'GET' && new URL(call.url).pathname.endsWith('/bookings/' + s.row.id))); button(tree, 'Xem lại thao tác').props.onPress(); tree = s.frame(); assert.ok(touch(tree, 'Hủy lịch hẹn')); assert.equal(postIndices(s).length, 1); s.reply(command); await settle(); assert.equal(postIndices(s).length, 1);
  }
});

test('original Detail complete StyleSheet, purchased ordered labels/prices/Staff and scheduled timeline are preserved without route summaries or clock completion', async t => {
  const root=require('./source-harness.cjs').mobileRoot,original=require('node:child_process').execFileSync('git',['-c','safe.directory='+root,'show','HEAD:src/screens/AppointmentDetailScreen.tsx'],{cwd:root,encoding:'utf8'}),current=fs.readFileSync(path.join(root,'src/screens/AppointmentDetailScreen.tsx'),'utf8');
  const styles = source => source.slice(source.indexOf('const styles = StyleSheet.create(')).replace(/\r\n/g, '\n'); assert.equal(styles(current), styles(original));
  const s = setup(); t.after(s.h.dispose); s.row.status = 'CHECKED_IN'; s.row.pendingExpiresAt = null; s.route.params.price = 'FAKE ROUTE PRICE'; s.route.params.title = 'FAKE ROUTE TITLE'; let tree = await s.ready();
  assert.ok(text(tree).includes('Khách đã đến')); assert.ok(text(tree).includes('330')); assert.ok(text(tree).includes('TEST ONLY purchased Variant')); assert.ok(text(tree).includes('TEST ONLY purchased Combo')); assert.ok(text(tree).includes('Dự kiến: 09:00')); assert.ok(text(tree).includes('TEST ONLY private Contact')); assert.equal(text(tree).includes('FAKE ROUTE'), false); assert.equal(text(tree).includes('Hoàn thành'), false); assert.equal(touch(tree, 'Hủy lịch hẹn'), undefined); assert.equal(postIndices(s).length, 0); assert.equal(s.h.calls.length, 2);
});

test('explicit reason and current confirmation submit one versioned direct cancel, never navigate back or fabricate local status, then refresh actual purchased detail', async t => {
  const s = setup(); t.after(s.h.dispose); let tree = await s.ready(); assert.equal(touch(tree, 'Hủy lịch hẹn').props.disabled, true); tree = await reason(s); confirm(s, tree, 'Hủy lịch hẹn'); s.alerts.at(-1)[2].at(-1).onPress(); await settle();
  assert.equal(postIndices(s).length, 1); const index = postIndices(s)[0], call = s.h.calls[index]; assert.ok(new URL(call.url).pathname.endsWith('/cancel')); assert.equal(call.init.headers.has('Idempotency-Key'), false); assert.deepEqual(JSON.parse(call.init.body), { expectedVersion: 0, reason: 'TEST ONLY hủy lịch' }); assert.equal(s.routes.length, 0); assert.equal(touch(s.frame(), 'Hủy lịch hẹn'), undefined);
  s.reply(index); await settle(); tree = await s.ready(); assert.ok(text(tree).includes('Đã hủy')); assert.equal(s.row.version, 1); assert.equal(s.row.totalEstimatedAmount, '330.00'); assert.equal(postIndices(s).length, 1); assert.ok(button(tree, 'Đóng thông báo')); button(tree, 'Đóng thông báo').props.onPress(); tree = s.frame(); assert.ok(touch(tree, 'Đặt lại dịch vụ'));
});

test('live server cutoff including zero and equality uses pending CANCEL request only below cutoff, without cancelling or moving Booking locally', async t => {
  const s = setup(); t.after(s.h.dispose); s.setStart(2); let tree = await s.ready(); assert.ok(touch(tree, 'Hủy lịch hẹn')); s.h.advance(1); tree = s.frame(); assert.equal(touch(tree, 'Hủy lịch hẹn'), undefined); assert.ok(touch(tree, 'Gửi yêu cầu hủy sát giờ')); tree = await reason(s); confirm(s, tree, 'Gửi yêu cầu hủy sát giờ'); await settle(); const index = postIndices(s)[0], call = s.h.calls[index]; assert.ok(new URL(call.url).pathname.endsWith('/change-requests')); assert.ok(call.init.headers.has('Idempotency-Key')); assert.deepEqual(JSON.parse(call.init.body), { expectedBookingVersion: 0, reason: 'TEST ONLY hủy lịch', requestType: 'CANCEL' }); s.reply(index, undefined, 201); await settle(); tree = await s.ready(); assert.equal(s.row.status, 'CONFIRMED'); assert.equal(s.row.version, 0); assert.equal(s.row.changeRequestCount, 1); assert.ok(text(tree).includes('Yêu cầu hủy đang chờ')); assert.equal(touch(tree, 'Hủy lịch hẹn'), undefined);
  const zero = setup(); t.after(zero.h.dispose); zero.setStart(0.5); zero.rules.policy.cancellationHours = 0; assert.ok(touch(await zero.ready(), 'Hủy lịch hẹn'));
  const purchased = setup(); t.after(purchased.h.dispose); purchased.row.cancellationHours = 2; purchased.rules.policy.cancellationHours = 0; purchased.setStart(2);
  assert.ok(touch(await purchased.ready(), 'Hủy lịch hẹn')); purchased.h.advance(1); const changed = purchased.frame();
  assert.equal(touch(changed, 'Hủy lịch hẹn'), undefined); assert.ok(touch(changed, 'Gửi yêu cầu hủy sát giờ'));
});

test('unavailable public policy retains owned purchase and offers explicit server-checked cancellation, never invents four hours or infers cutoff from409', async t => {
  const s = setup(); t.after(s.h.dispose); s.frame(); await settle(); s.reply(0); await settle(); s.frame(); await settle(); s.reply(1, { message: 'TEST ONLY retired Branch' }, 404); await settle(); let tree = s.frame(); assert.ok(notice(tree, 'Chưa tải được quy định của cơ sở')); assert.ok(text(tree).includes('TEST ONLY purchased Service')); assert.equal(text(tree).includes('4 giờ'), false); tree = await reason(s); confirm(s, tree, 'Hủy theo điều kiện cơ sở'); await settle(); const index = postIndices(s)[0]; s.reply(index, { message: 'TEST ONLY Booking changed, not cutoff proof' }, 409); await settle(); tree = await s.ready(); assert.equal(s.row.status, 'PENDING'); assert.equal(postIndices(s).length, 1); assert.equal(touch(tree, 'Gửi yêu cầu hủy sát giờ'), undefined); button(tree, 'Xem lại thao tác').props.onPress(); tree = s.frame(); assert.ok(touch(tree, 'Hủy lịch hẹn')); assert.equal(postIndices(s).length, 1);
});

test('lost direct cancellation stays UNKNOWN until a fresh owned receipt and explicit review; checking never automatically resends or switches commands', async t => {
  const s = setup(); t.after(s.h.dispose); await s.ready(); let tree = await reason(s); confirm(s, tree, 'Hủy lịch hẹn'); await settle(); const index = postIndices(s)[0]; s.h.calls[index].responded = true; s.h.calls[index].reject(Error('TEST ONLY lost cancellation')); await settle(); tree = s.frame(); assert.ok(notice(tree, 'Chưa xác minh được kết quả')); assert.equal(button(tree, 'Xem lại thao tác').props.disabled, true); assert.equal(touch(tree, 'Hủy lịch hẹn'), undefined); assert.equal(postIndices(s).length, 1);
  tree = await s.ready(); assert.equal(button(tree, 'Xem lại thao tác').props.disabled, false); assert.equal(postIndices(s).length, 1); button(tree, 'Xem lại thao tác').props.onPress(); tree = s.frame(); assert.ok(touch(tree, 'Hủy lịch hẹn')); assert.equal(postIndices(s).length, 1);
});

test('unknown CANCEL request survives real unmount/remount and same-Customer new lease; explicit retry uses the original key/body even after Booking becomes terminal', async t => {
  const s = setup(); s.setStart(1); const owner = s.client.getApiSession(); await s.ready(); let tree = await reason(s); confirm(s, tree, 'Gửi yêu cầu hủy sát giờ'); await settle(); const index = postIndices(s)[0], original = s.h.calls[index]; s.h.dispose(); assert.equal(original.init.signal.aborted, true); original.responded = true; original.reject(Error('TEST ONLY late abort')); await settle(); s.h.remount(); t.after(s.h.dispose);
  s.client.replaceApiSession({ ...owner, sessionId: require('node:crypto').randomUUID() }); s.row.status = 'CANCELLED'; s.row.version++; tree = await s.ready(); assert.ok(notice(tree, 'Chưa xác minh được kết quả')); assert.equal(button(tree, 'Xem lại thao tác'), undefined); button(tree, 'Kiểm tra lại yêu cầu đã gửi').props.onPress(); await settle(); assert.equal(postIndices(s).length, 2); const retryIndex = postIndices(s)[1], retry = s.h.calls[retryIndex]; assert.equal(retry.init.body, original.init.body); assert.equal(retry.init.headers.get('Idempotency-Key'), original.init.headers.get('Idempotency-Key')); s.reply(retryIndex, { id: require('node:crypto').randomUUID(), bookingId: s.row.id, resultVersion: 1 }, 201); await settle(); await s.ready(); assert.equal(postIndices(s).length, 2); assert.equal(s.h.late, 0);
});

test('captured dialog, row/direction/rebook, reason and old Review callbacks cannot act after another Customer, changed Booking or Native epoch', async t => {
  const s = setup(); t.after(s.h.dispose); await s.ready(); let tree = await reason(s); touch(tree, 'Hủy lịch hẹn').props.onPress(); const confirmOld = s.alerts.at(-1)[2].at(-1).onPress, directions = touch(tree, 'Chỉ đường'), edit = field(tree); s.client.replaceApiSession(session()); confirmOld(); directions.props.onPress(); edit.props.onChangeText('PRIVATE replaced draft'); await settle(); assert.equal(postIndices(s).length, 0); assert.equal(s.links.length, 0); assert.equal(field(s.frame()), undefined);
  const next = setup(); t.after(next.h.dispose); await next.ready(); tree = await reason(next); touch(tree, 'Hủy lịch hẹn').props.onPress(); next.emit('background'); next.emit('active'); next.alerts.at(-1)[2].at(-1).onPress(); touch(tree, 'Chỉ đường').props.onPress(); assert.equal(postIndices(next).length, 0); assert.equal(next.links.length, 0);
});

test('15s logical deadline releases SENDING into UNKNOWN even if transport ignores abort; late200 cannot become visible success or cause automatic retry', async t => {
  const s = setup(); t.after(s.h.dispose); await s.ready(); const tree = await reason(s); confirm(s, tree, 'Hủy lịch hẹn'); await settle(); const index = postIndices(s)[0], call = s.h.calls[index]; s.h.advance(15000); await settle(); let expired = s.frame(); assert.ok(notice(expired, 'Chưa xác minh được kết quả')); assert.equal(call.init.signal.aborted, true); s.reply(index); await settle(); expired = await s.ready(); assert.equal(all(expired, node => node.type === 'Notice' && node.props.message === 'Đã hủy lịch hẹn.').length, 0); assert.equal(postIndices(s).length, 1);
});

test('Guest has no private GETs and actual Login/back intents; expired current grant has explicit sign-out/Login recovery with no private contact fallback', async t => {
  const guest = setup({ guest: true }); t.after(guest.h.dispose); let tree = guest.frame(); all(tree, node => node.type === 'EmptyState')[0].props.onAction(); await settle(); assert.equal(guest.h.calls.length, 0); assert.equal(guest.routes[0][0], 'Login'); all(tree, node => node.props?.accessibilityLabel === 'Quay lại')[0].props.onPress(); assert.equal(guest.routes.at(-1)[0], 'BACK');
  const s = setup(); t.after(s.h.dispose); const owner = session(); owner.scopes[0].expiresAt = new Date(s.h.now + 1000).toISOString(); s.client.replaceApiSession(owner); await s.ready(); s.h.advance(1000); tree = s.frame(); assert.equal(text(tree).includes('TEST ONLY private Contact'), false); const recovery = all(tree, node => node.props?.actionLabel === 'Đăng nhập lại')[0]; assert.ok(recovery); await recovery.props.onAction(); assert.equal(s.logouts, 1); assert.equal(s.client.getApiSession(), null); assert.equal(s.routes.at(-1)[0], 'Login');
});

test('request uncertainty is sticky when an explicit retry is abandoned before dispatch or later rejected; only its valid receipt unlocks the original command', async t => {
  const s = setup(); t.after(s.h.dispose); s.setStart(1); await s.ready(); let tree = await reason(s); confirm(s, tree, 'Gửi yêu cầu hủy sát giờ'); await settle(); const firstIndex = postIndices(s)[0], original = s.h.calls[firstIndex]; original.responded = true; original.reject(Error('TEST ONLY lost request'));
  await settle(); tree = await s.ready(); assert.ok(notice(tree, 'Chưa xác minh được kết quả')); button(tree, 'Kiểm tra lại yêu cầu đã gửi').props.onPress(); s.emit('background'); s.emit('active'); await settle(); tree = await s.ready();
  assert.equal(postIndices(s).length, 1); assert.ok(notice(tree, 'Chưa xác minh được kết quả'), 'Earlier UNKNOWN must survive a queued retry aborted before dispatch'); assert.equal(button(tree, 'Xem lại thao tác'), undefined); assert.equal(touch(tree, 'Gửi yêu cầu hủy sát giờ'), undefined);
  button(tree, 'Kiểm tra lại yêu cầu đã gửi').props.onPress(); await settle(); const secondIndex = postIndices(s)[1]; s.reply(secondIndex, { message: 'TEST ONLY later rejection' }, 409); await settle(); tree = await s.ready(); assert.ok(notice(tree, 'Chưa xác minh được kết quả')); assert.equal(button(tree, 'Xem lại thao tác'), undefined);
  button(tree, 'Kiểm tra lại yêu cầu đã gửi').props.onPress(); await settle(); const thirdIndex = postIndices(s)[2], retry = s.h.calls[thirdIndex]; assert.equal(retry.init.headers.get('Idempotency-Key'), original.init.headers.get('Idempotency-Key')); assert.equal(retry.init.body, original.init.body); s.reply(thirdIndex, { id: require('node:crypto').randomUUID(), bookingId: s.row.id, resultVersion: 1 }, 201); await settle(); tree = await s.ready(); assert.equal(notice(tree, 'Chưa xác minh được kết quả'), undefined); assert.ok(button(tree, 'Đóng thông báo'));
});

test('captured directions, Reschedule, reason and confirmation controls cannot bypass the live mutation lock during SENDING or UNKNOWN', async t => {
  const s = setup(); t.after(s.h.dispose); await s.ready(); const tree = await reason(s);
  const directions = touch(tree, 'Chỉ đường'), reschedule = touch(tree, 'Yêu cầu đổi lịch'), edit = field(tree), cancel = touch(tree, 'Hủy lịch hẹn');
  assert.ok(reschedule); confirm(s, tree, 'Hủy lịch hẹn'); await settle(); const index = postIndices(s)[0], alertCount = s.alerts.length;
  for (const phase of ['SENDING', 'UNKNOWN']) {
    directions.props.onPress(); reschedule.props.onPress(); edit.props.onChangeText('MUTATED DURING ' + phase); cancel.props.onPress();
    assert.equal(s.links.length, 0, 'Old directions must obey current mutation lock'); assert.equal(s.routes.length, 0); assert.equal(s.alerts.length, alertCount); assert.equal(postIndices(s).length, 1);
    if (phase === 'SENDING') { s.h.calls[index].responded = true; s.h.calls[index].reject(Error('TEST ONLY lost direct cancellation')); await settle(); await s.ready(); }
  }
  const refreshed = s.frame(); button(refreshed, 'Xem lại thao tác').props.onPress(); const reviewed = s.frame(); assert.equal(field(reviewed).props.value, ' TEST ONLY hủy lịch '); assert.equal(postIndices(s).length, 1);
});
