const { test } = require('node:test'), assert = require('node:assert/strict');
const { setup, all, settle } = require('./recurring-plans-screen-harness.cjs'), { session } = require('./booking-create-harness.cjs');
const nodes = (tree, name) => all(tree, node => node.type === name), cards = tree => nodes(tree, 'Pressable'), button = (tree, label) => nodes(tree, 'AppButton').find(node => node.props.label === label);
const text = node => (node === null || node === undefined || typeof node === 'boolean' ? '' : typeof node !== 'object' ? String(node) : Array.isArray(node) ? node.map(text).join(' ') : text(node.props?.children)).replace(/\s+/g, ' ');

test('plan list uses current20+1 server pages, exact owned IDs, truthful plan/occurrence labels and ID-only detail intent; stale row/filter callbacks stop before cleanup', async t => {
  const s = setup(); t.after(s.h.dispose); let tree = await s.ready(); assert.equal(s.h.calls.length, 1); assert.equal(cards(tree).length, 20); assert.match(text(tree), /21 kế hoạch/); assert.match(text(tree), /3 lần hẹn/); assert.match(nodes(tree, 'Notice')[0].props.message, /không hủy các lịch đã tạo/);
  const q = new URL(s.h.calls[0].url).searchParams; assert.equal(q.get('limit'), '20'); assert.equal(q.get('page'), '1'); assert.equal(q.has('status'), false);
  const rows = cards(tree), firstNames = rows.map(text), oldFilter = nodes(tree, 'Segmented')[0].props.onChange;
  rows[0].props.onPress(); assert.equal(s.routes[0][0], 'RecurringPlanDetail'); assert.deepEqual(Object.keys(s.routes[0][1]), ['id']); assert.ok(s.rows.some(row => row.id === s.routes[0][1].id));
  const before = s.routes.length; button(tree, 'Trang tiếp').props.onPress(); assert.equal(cards(s.render()).length, 0); rows[1].props.onPress(); oldFilter('PAUSED'); assert.equal(s.routes.length, before); tree = await s.ready(); assert.equal(cards(tree).length, 1); assert.equal(firstNames.includes(text(cards(tree)[0])), false); assert.equal(s.h.calls.length, 2); assert.equal(new URL(s.h.calls[1].url).searchParams.get('page'), '2'); assert.equal(button(tree, 'Trang tiếp').props.disabled, true);
  nodes(tree, 'Segmented')[0].props.onChange('CANCELLED'); tree = await s.ready(); const currentQuery = new URL(s.h.calls.at(-1).url).searchParams; assert.equal(currentQuery.get('page'), '1'); assert.equal(currentQuery.get('status'), 'CANCELLED'); assert.equal(cards(tree).length, 1); assert.match(text(tree), /1 kế hoạch/); assert.equal(nodes(tree, 'StatusPill')[0].props.label, 'Đã hủy kế hoạch'); assert.ok(s.rows.find(row => row.status === 'CANCELLED').occurrences.every(row => row.status === 'CONFIRMED'));
  const calls = s.h.calls.length; nodes(tree, 'Segmented')[0].props.onChange('INVALID'); s.frame(); await settle(); assert.equal(s.h.calls.length, calls); assert.ok(s.h.calls.every(call => call.init.method === 'GET' && !call.init.headers.has('Idempotency-Key')));
});

test('held old filter data never publishes, real empty page has first-page recovery and does not invent plan totals', async t => {
  const s = setup(); t.after(s.h.dispose); let tree = await s.ready(); nodes(tree, 'Segmented')[0].props.onChange('ACTIVE'); s.frame(); await settle(); const held = s.h.calls.length - 1;
  nodes(s.frame(), 'Segmented')[0].props.onChange('PAUSED'); s.frame(); await settle(); const latest = s.h.calls.length - 1; s.reply(latest); await settle(); tree = s.frame(); assert.equal(cards(tree).length, 1); assert.equal(nodes(tree, 'StatusPill')[0].props.label, 'Tạm dừng'); s.reply(held); await settle(); tree = s.frame(); assert.equal(cards(tree).length, 1); assert.equal(nodes(tree, 'StatusPill')[0].props.label, 'Tạm dừng');
  nodes(tree, 'Segmented')[0].props.onChange('ALL'); tree = await s.ready(); button(tree, 'Trang tiếp').props.onPress(); s.rows.length = 0; tree = await s.ready(); assert.equal(cards(tree).length, 0); assert.match(text(tree), /0 kế hoạch/); assert.equal(nodes(tree, 'EmptyState')[0].props.title, 'Không còn kế hoạch ở trang này'); button(tree, 'Trang đầu').props.onPress(); tree = await s.ready(); assert.equal(new URL(s.h.calls.at(-1).url).searchParams.get('page'), '1'); assert.equal(nodes(tree, 'EmptyState')[0].props.title, 'Chưa có lịch định kỳ trong bộ lọc này');
});

test('503/403/404/409 are errors with explicit retry, never successful empty; actual429 cooldown survives filter changes', async t => {
  for (const code of [503, 403, 404, 409, 429]) {
    const s = setup(); t.after(s.h.dispose); s.frame(); await settle(); s.reply(0, { message: 'TEST ONLY read error' }, code, code === 429 ? { 'Retry-After': '2' } : {}); await settle(); let tree = s.frame(); assert.equal(cards(tree).length, 0); assert.equal(nodes(tree, 'EmptyState')[0].props.title, 'Không tải được lịch định kỳ'); assert.doesNotMatch(text(tree), /0 kế hoạch/);
    if (code === 429) { assert.match(nodes(tree, 'EmptyState')[0].props.message, /2 giây/); nodes(tree, 'Segmented')[0].props.onChange('PAUSED'); s.frame(); await settle(); assert.equal(s.h.calls.length, 1); s.h.advance(2001); tree = s.frame(); }
    nodes(tree, 'EmptyState')[0].props.onAction(); s.frame(); await settle(); assert.equal(s.h.calls.length, 2); s.reply(1); await settle(); tree = s.frame(); assert.ok(cards(tree).length > 0);
  }
});

test('Guest makes no private IO, real Login/back intents remain and old owner/Native callbacks cannot navigate or change filters', async t => {
  const guest = setup({ guest: true }); t.after(guest.h.dispose); let tree = guest.frame(); await settle(); assert.equal(guest.h.calls.length, 0); nodes(tree, 'EmptyState')[0].props.onAction(); nodes(tree, 'ScreenHeader')[0].props.onBack(); assert.equal(guest.routes[0][0], 'Login'); assert.equal(guest.routes[1][0], 'BACK');
  const s = setup(); t.after(s.h.dispose); tree = await s.ready(); const oldRow = cards(tree)[0], oldFilter = nodes(tree, 'Segmented')[0].props.onChange, oldBack = nodes(tree, 'ScreenHeader')[0].props.onBack;
  s.client.replaceApiSession(session()); assert.equal(cards(s.render()).length, 0); oldRow.props.onPress(); oldFilter('CANCELLED'); oldBack(); assert.equal(s.routes.length, 0); tree = await s.ready(); assert.equal(new URL(s.h.calls.at(-1).url).searchParams.has('status'), false);
  const row = cards(tree)[0], filter = nodes(tree, 'Segmented')[0].props.onChange, back = nodes(tree, 'ScreenHeader')[0].props.onBack; s.emit('background'); s.emit('active'); row.props.onPress(); filter('PAUSED'); back(); assert.equal(s.routes.length, 0); tree = await s.ready(); assert.equal(new URL(s.h.calls.at(-1).url).searchParams.has('status'), false);
  s.state.focused = false; assert.equal(cards(s.frame()).length, 0); assert.equal(nodes(s.frame(), 'EmptyState').length, 0);
});

test('expired Customer grant withdraws private plans and explicitly logs out before Login; late unmount callbacks/listeners are revoked', async t => {
  const s = setup(); t.after(s.h.dispose); const owner = session(); owner.scopes[0].expiresAt = new Date(s.h.now + 1000).toISOString(); s.client.replaceApiSession(owner); let tree = await s.ready(); const old = cards(tree)[0]; s.h.advance(1001); tree = s.frame(); assert.equal(cards(tree).length, 0); old.props.onPress(); assert.equal(s.routes.length, 0); const recovery = nodes(tree, 'Notice').find(node => node.props.actionLabel === 'Đăng nhập lại'); assert.ok(recovery); await recovery.props.onAction(); assert.equal(s.logouts, 1); assert.equal(s.routes[0][0], 'Login'); assert.equal(s.client.getApiSession(), null);
  s.client.replaceApiSession(session()); s.auth.phase = 'AUTHENTICATED'; s.auth.isLoggedIn = true; tree = await s.ready(); const row = cards(tree)[0], back = nodes(tree, 'ScreenHeader')[0].props.onBack, filter = nodes(tree, 'Segmented')[0].props.onChange; button(tree, 'Tải lại lịch định kỳ').props.onPress(); s.frame(); await settle(); const held = s.h.calls.length - 1, routes = s.routes.length; s.h.dispose(); row.props.onPress(); filter('CANCELLED'); back(); s.reply(held); await settle(); assert.equal(s.routes.length, routes); assert.equal(s.listeners.size, 0); assert.equal(s.h.late, 0);
});
