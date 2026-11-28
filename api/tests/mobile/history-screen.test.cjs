const { test } = require('node:test'), assert = require('node:assert/strict');
const { setup, all, settle } = require('./history-screen-harness.cjs');
const { session } = require('./booking-create-harness.cjs');
async function respond(s, index) { s.reply(index); await settle(); return s.frame(); }
const nodes = (tree, name) => all(tree, node => node.type === name || typeof node.type === 'function' && node.type.name === name);
const button = (tree, label) => all(tree, node => node.type === 'AppButton' && node.props.label === label || node.type === 'Pressable' && node.props.accessibilityLabel === label)[0];

test('history screen preserves the reviewed GlowMe StyleSheet and original source attribution', () => {
  const fs = require('node:fs'), path = require('node:path');
  const root = require('./source-harness.cjs').mobileRoot;
  const original = require('node:child_process').execFileSync('git', ['-c', 'safe.directory=' + root, 'show', 'HEAD:src/screens/LichHenScreen.tsx'], { cwd: root, encoding: 'utf8' });
  const current = fs.readFileSync(path.join(root, 'src/screens/LichHenScreen.tsx'), 'utf8');
  const styles = source => source.slice(source.indexOf('const styles = StyleSheet.create(')).replace(/\r\n/g, '\n');
  assert.ok(original.includes('const styles = StyleSheet.create('));
  assert.equal(styles(current).trimEnd(), require('./style-snapshot.cjs').source('src/screens/LichHenScreen.tsx').trimEnd());
});

test('original upcoming UI uses one bounded page20, preserves all active states and only the first page claims the next-Booking hero', async t => {
  const s = setup(); t.after(s.h.dispose); s.rows[0].status = 'CHECKED_IN'; s.frame(); await settle(); assert.equal(s.h.calls.length, 1); let tree = await respond(s, 0);
  const hero = nodes(tree, 'HeroCard')[0]; assert.equal(hero.props.item.status, 'CHECKED_IN'); assert.equal(nodes(tree, 'AppointmentCard').length, 19); assert.equal(button(tree, 'Trang trước').props.disabled, true); assert.equal(button(tree, 'Trang tiếp').props.disabled, false);
  button(tree, 'Trang tiếp').props.onPress(); s.render(); hero.props.onPress(); assert.equal(s.routes.length, 0); s.h.flush(); await settle(); assert.equal(s.h.calls.length, 2); assert.equal(new URL(s.h.calls[1].url).searchParams.get('page'), '2'); tree = await respond(s, 1);
  assert.equal(nodes(tree, 'HeroCard').length, 0); assert.equal(nodes(tree, 'AppointmentCard').length, 1); assert.equal(button(tree, 'Trang tiếp').props.disabled, true); assert.equal(button(tree, 'Trang trước').props.disabled, false); nodes(tree, 'AppointmentCard')[0].props.onPress(); assert.deepEqual(JSON.parse(JSON.stringify(s.routes)), [['AppointmentDetail', { id: s.rows[20].id }]]); assert.equal(s.h.calls.length, 2);
});

test('history total boxes use independent server aggregate21 rather than20 loaded cards; failed stats never hide a usable list or invent zero', async t => {
  const s = setup(); t.after(s.h.dispose); s.frame(); await settle(); let tree = await respond(s, 0); nodes(tree, 'Segmented')[0].props.onChange('history'); s.frame(); await settle(); assert.equal(s.h.calls.length, 3);
  const listIndex = s.h.calls.findIndex((call, index) => index > 0 && new URL(call.url).pathname.endsWith('/bookings/mine')), statsIndex = s.h.calls.findIndex(call => new URL(call.url).pathname.endsWith('/booking-stats'));
  tree = await respond(s, listIndex); assert.equal(nodes(tree, 'AppointmentCard').length, 20); assert.equal(all(tree, node => node.props?.accessibilityLabel === 'Tổng số lịch: 20').length, 0); assert.equal(all(tree, node => node.props?.accessibilityLabel === 'Tổng số lịch: 0').length, 0);
  tree = await respond(s, statsIndex); assert.equal(all(tree, node => node.props?.accessibilityLabel === 'Tổng số lịch: 21').length, 1);
  const refresh = nodes(tree, 'RefreshControl')[0].props.onRefresh; refresh(); await settle(); s.frame(); const end = s.h.calls.length, nextList = s.h.calls.findIndex((call, index) => index >= 3 && new URL(call.url).pathname.endsWith('/bookings/mine')), nextStats = s.h.calls.findIndex((call, index) => index >= 3 && new URL(call.url).pathname.endsWith('/booking-stats'));
  await respond(s, nextList); s.h.reply(nextStats, { message: 'TEST ONLY stats failure' }, 503); await settle(); tree = s.frame(); assert.equal(nodes(tree, 'AppointmentCard').length, 20); assert.equal(all(tree, node => node.props?.accessibilityLabel === 'Tổng số lịch: 0').length, 0); const retry = all(tree, node => node.props?.actionLabel === 'Thử lại thống kê')[0]; assert.ok(retry); retry.props.onAction(); await settle(); assert.equal(s.h.calls.length, end + 1); assert.ok(new URL(s.h.calls.at(-1).url).pathname.endsWith('/booking-stats')); await respond(s, s.h.calls.length - 1);
});

test('period picker sends the same bounded HCMC month/year to list and counts; all-years clears month and manual year windows do not fetch data', async t => {
  const s = setup(); t.after(s.h.dispose); s.frame(); await settle(); let tree = await respond(s, 0); nodes(tree, 'Segmented')[0].props.onChange('history'); s.frame(); await settle(); await respond(s, 1); tree = await respond(s, 2);
  button(tree, 'Tất cả tháng').props.onPress(); tree = s.frame(); nodes(tree, 'SelectListSheet')[0].props.onSelect('Tháng 1'); s.frame(); await settle();
  for (const call of s.h.calls.slice(3, 5)) { const url = new URL(call.url); assert.equal(url.searchParams.get('from'), '2025-12-31T17:00:00.000Z'); assert.equal(url.searchParams.get('to'), '2026-01-31T17:00:00.000Z'); }
  await respond(s, 3); tree = await respond(s, 4); assert.ok(button(tree, 'Năm 2026')); button(tree, 'Năm 2026').props.onPress(); tree = s.frame(); const before = s.h.calls.length; nodes(tree, 'SelectListSheet')[0].props.onSelect('Các năm trước'); tree = s.frame(); await settle(); assert.equal(s.h.calls.length, before); assert.equal(nodes(tree, 'SelectListSheet')[0].props.visible, true);
  nodes(tree, 'SelectListSheet')[0].props.onSelect('Năm 2062'); s.frame(); await settle(); for (const call of s.h.calls.slice(before)) { const url = new URL(call.url); assert.equal(url.searchParams.get('from'), '2061-12-31T17:00:00.000Z'); assert.equal(url.searchParams.get('to'), '2062-01-31T17:00:00.000Z'); }
  await respond(s, before); tree = await respond(s, before + 1); button(tree, 'Năm 2062').props.onPress(); tree = s.frame(); nodes(tree, 'SelectListSheet')[0].props.onSelect('Tất cả năm'); s.frame(); await settle(); for (const call of s.h.calls.slice(before + 2)) { const url = new URL(call.url); assert.equal(url.searchParams.has('from'), false); assert.equal(url.searchParams.has('to'), false); } tree = s.frame(); assert.ok(button(tree, 'Tất cả tháng')); assert.ok(button(tree, 'Tất cả năm'));
});

test('Guest has real Login intent and zero private GETs; old row/filter/calendar/plan callbacks cannot act after another Customer publication', async t => {
  const guest = setup({ guest: true }); t.after(guest.h.dispose); const empty = nodes(guest.frame(), 'EmptyState')[0]; empty.props.onAction(); await settle(); assert.equal(guest.h.calls.length, 0); assert.deepEqual(JSON.parse(JSON.stringify(guest.routes)), [['Login', { returnTo: 'previous' }]]);
  const s = setup(); t.after(s.h.dispose); s.frame(); await settle(); const tree = await respond(s, 0), hero = nodes(tree, 'HeroCard')[0], segment = nodes(tree, 'Segmented')[0], calendar = button(tree, 'Theo lịch'), plans = button(tree, 'Quản lý lịch định kỳ'); s.client.replaceApiSession(session());
  hero.props.onPress(); hero.props.onDirections(); segment.props.onChange('history'); calendar.props.onPress(); plans.props.onPress(); await settle(); assert.equal(s.routes.length, 0); assert.equal(s.links.length, 0); assert.equal(s.h.calls.length, 1);
});

test('rapid Native epoch changes synchronously revoke header/filter and row callbacks before a foreground render', async t => {
  const s = setup(); t.after(s.h.dispose); s.frame(); await settle(); const tree = await respond(s, 0), hero = nodes(tree, 'HeroCard')[0], calendar = button(tree, 'Theo lịch'), segment = nodes(tree, 'Segmented')[0];
  s.emit('background'); s.emit('active'); hero.props.onPress(); calendar.props.onPress(); segment.props.onChange('history'); assert.equal(s.routes.length, 0); s.frame(); await settle(); assert.equal(s.h.calls.length, 2); assert.equal(new URL(s.h.calls[1].url).searchParams.get('tab'), 'upcoming');
});

test('grant timer expiry hides private history and provides existing Login recovery instead of indefinite verification', async t => {
  const s = setup(); t.after(s.h.dispose); const session = s.client.getApiSession(); s.client.replaceApiSession({ ...session, scopes: [{ ...session.scopes[0], expiresAt: new Date(s.h.now + 1000).toISOString() }] });
  s.frame(); await settle(); s.reply(0); await settle(); s.frame(); s.h.advance(1000); const tree = s.frame();
  assert.equal(all(tree, node => typeof node.type === 'function' && (node.type.name === 'HeroCard' || node.type.name === 'AppointmentCard')).length, 0);
  const recovery = all(tree, node => node.props?.actionLabel === 'Đăng nhập lại')[0]; assert.ok(recovery, 'Expired current grant needs an actionable Login CTA'); await recovery.props.onAction();
  assert.equal(s.logouts, 1); assert.equal(s.client.getApiSession(), null); assert.deepEqual(JSON.parse(JSON.stringify(s.routes)), [['Login', { returnTo: 'previous' }]]); assert.equal(s.h.calls.length, 1);
});

test('a later Customer session cannot be navigated away by an expired-grant Login action still waiting on sign-out', async t => {
  const s = setup(); t.after(s.h.dispose); const owner = s.client.getApiSession(); s.client.replaceApiSession({ ...owner, scopes: [{ ...owner.scopes[0], expiresAt: new Date(s.h.now + 10).toISOString() }] });
  s.frame(); await settle(); s.reply(0); await settle(); s.h.advance(10); const recovery = all(s.frame(), node => node.props?.actionLabel === 'Đăng nhập lại')[0]; assert.ok(recovery);
  let release; const held = new Promise(resolve => { release = resolve; }); s.auth.logout = async () => { s.client.clearApiSession(); await held; };
  const pending = recovery.props.onAction(), next = s.client.replaceApiSession(session()); release(); await pending; assert.equal(s.client.getApiSession(), next); assert.equal(s.routes.length, 0);
});

test('blur or Native background with a valid grant suspends private history without signing out or showing expired-grant recovery', async t => {
  const s = setup(); t.after(s.h.dispose); s.frame(); await settle(); s.reply(0); await settle(); s.frame();
  s.state.focused = false; assert.equal(all(s.frame(), node => node.props?.actionLabel === 'Đăng nhập lại').length, 0); assert.equal(s.logouts, 0);
  s.state.focused = true; s.emit('background'); assert.equal(all(s.frame(), node => node.props?.actionLabel === 'Đăng nhập lại').length, 0); assert.equal(s.logouts, 0); assert.ok(s.client.getApiSession());
});
