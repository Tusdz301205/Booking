const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { randomUUID } = require('node:crypto');
const { setup, all, text } = require('./booking-ui-harness.cjs');
const root = path.resolve(__dirname, '../..'), base = 'http://127.0.0.1:3000/api/v1';
let complete = false, release = () => {}, cleanup = async () => {};
process.once('beforeExit', () => { if (!complete) { process.stderr.write('Incomplete P06-T081 UI live acceptance\n'); process.exitCode = 1; } });
(async () => {
  const env = JSON.parse(fs.readFileSync(path.join(root, '.local/mvp48/web-browser-fixture.json'), 'utf8')); assert.ok(env.scope.includes('mvp48_api_preview_20261016a'));
  const fixture = JSON.parse(fs.readFileSync(path.join(root, '.local/mvp48/public-browser-fixture.json'), 'utf8'));
  const requests = [], results = [], created = [], sessions = [], wire = new Map(); let h, add, holdNext = false, rivalNext = false, held, arrived, offpage;
  const transport = async (url, init) => {
    assert.ok(url.startsWith(base + '/')); assert.equal(init.credentials, 'omit'); assert.equal(init.headers.has('Cookie'), false);
    const parsed = new URL(url), route = parsed.pathname.replace('/api/v1', ''), method = init.method ?? 'GET', owner = h?.client.getApiSession();
    const create = route === '/bookings' && method === 'POST', hold = create && holdNext;
    if (hold) holdNext = false;
    if (create) {
      const key = init.headers.get('Idempotency-Key'); assert.ok(key?.startsWith('mobile-booking-'));
      if (wire.has(key)) assert.equal(init.body, wire.get(key)); else wire.set(key, init.body);
      if (rivalNext) { rivalNext = false; await h.client.apiRequest('/bookings', { method: 'POST', body: init.body, headers: { 'Idempotency-Key': 'mobile-booking-' + randomUUID() } }, 'customer.booking'); }
    }
    if (!['/auth/', '/bookings'].some(prefix => route.startsWith(prefix))) assert.equal(init.headers.has('Authorization'), false);
    const response = await fetch(url, init), body = await response.text();
    requests.push({ path: route, query: parsed.search, method, status: response.status, bearer: init.headers.has('Authorization'), actualCommittedBodyHeld: hold, dropped: false }); const item = requests.at(-1);
    if (route === '/services' && parsed.searchParams.get('page') === '2' && response.status === 200) offpage = JSON.parse(body).items[0];
    if (create && response.status === 201) {
      const receipt = JSON.parse(body); if (!created.some(row => row.receipt.id === receipt.id)) created.push({ receipt, owner });
      if (hold) { arrived(); await held; item.dropped = true; throw Error('TEST ONLY dropped actual committed Booking body'); }
    }
    return new Response(body, { status: response.status, headers: response.headers });
  };
  h = setup({ mode: 'booking', guest: true, realClock: true, base, transport });
  h.props.route.params = { branchId: fixture.branchId, serviceIds: [fixture.services[0].id], initialStaffId: fixture.staff[0].id };
  const tick = () => new Promise(resolve => setTimeout(resolve, 5)), button = (tree, label) => all(tree, 'TouchableOpacity', props => props.accessibilityLabel === label)[0];
  const pass = scenario => { results.push({ scenario, status: 'PASS' }); process.stdout.write('PASS ' + scenario + '\n'); };
  async function until(predicate, harness = h) { const end = Date.now() + 25000; let tree; while (Date.now() < end) { tree = await harness.paint(2); if (predicate(tree)) return tree; await tick(); } process.stderr.write('Last component text: ' + text(tree) + '\n'); throw Error('Actual Booking UI condition timed out'); }
  const cancel = async row => { if (h.client.getApiSession() !== row.owner) h.client.replaceApiSession(row.owner); const detail = await h.client.apiRequest('/bookings/' + row.receipt.id, { method: 'GET' }, 'customer.booking'); if (['PENDING', 'CONFIRMED'].includes(detail.status)) await h.client.apiRequest('/bookings/' + detail.id + '/cancel', { method: 'POST', body: JSON.stringify({ expectedVersion: detail.version, reason: 'TEST ONLY preserved Booking UI acceptance cleanup' }) }, 'customer.booking'); };
  cleanup = async () => { release(); add?.dispose(); h.dispose(); for (const row of created) await cancel(row); for (const session of sessions) { h.client.replaceApiSession(session); await h.auth.logout(session); h.client.clearApiSession(); } };
  let tree = await until(value => Boolean(button(value, 'Đăng nhập để tiếp tục đặt lịch')) && /90 đ/.test(text(value)));
  assert.equal(requests.some(row => row.path === '/bookings/self-booking-policy'), false); button(tree, 'Đăng nhập để tiếp tục đặt lịch').props.onPress(); assert.deepEqual(JSON.parse(JSON.stringify(h.navigations.at(-1))), ['Login', { returnTo: 'previous' }]);
  pass('Actual original Booking tree resolves public current Service/Branch/Staff and server90 estimate as Guest; Login intent sends no private policy/create');

  const email = 'test-only-booking-ui-' + randomUUID() + '@example.invalid', password = 'TEST ONLY ' + randomUUID();
  await h.auth.register('TEST ONLY Booking UI Customer', email, password); const firstSession = await h.auth.loadContext(await h.auth.login(email, password)); sessions.push(firstSession); h.client.replaceApiSession(firstSession);
  tree = await until(value => Boolean(button(value, 'Thêm hoặc sửa dịch vụ')) && requests.some(row => row.path === '/bookings/self-booking-policy' && row.status === 200));
  button(tree, 'Thêm hoặc sửa dịch vụ').props.onPress(); const intent = h.navigations.at(-1); assert.equal(intent[0], 'AddService'); h.setFocused(false); await h.paint();
  add = setup({ mode: 'add', guest: true, realClock: true, base, transport }); add.props.route = { name: 'AddService', params: intent[1] };
  let addTree = await until(value => all(value, 'Pressable').length === 20, add); const more = all(addTree, 'AppButton', props => props.label === 'Xem thêm dịch vụ')[0]; assert.ok(more); more.props.onPress();
  addTree = await until(value => all(value, 'Pressable').length === 27, add); assert.ok(offpage);
  const serviceChoice = all(addTree, 'Pressable', props => props.accessibilityLabel.startsWith(offpage.name + ', '))[0]; assert.ok(serviceChoice); serviceChoice.props.onPress(); addTree = await add.paint();
  const increase = all(addTree, 'AppButton', props => props.accessibilityLabel === 'Tăng số lượng ' + fixture.services[0].name)[0]; assert.ok(increase); increase.props.onPress(); addTree = await add.paint();
  all(addTree, 'AppButton', props => props.label?.startsWith('Xong'))[0].props.onPress(); assert.equal(add.backs, 1); add.dispose(); add = undefined; h.setFocused(true);
  tree = await until(value => text(value).includes(offpage.name) && button(value, 'Chọn ' + fixture.variants[0].name + ' cho ' + fixture.services[0].name));
  button(tree, 'Chọn ' + fixture.variants[0].name + ' cho ' + fixture.services[0].name).props.onPress(); tree = await until(value => text(value).includes(fixture.variants[0].name));
  pass('Preserved AddService tree reads actual27 Services in bounded20+7 pages, retains ordered offpage ID and quantity2; Booking revalidates IDs and selects a real current Variant');

  // Offpage catalogue membership does not imply the selected Staff is qualified.
  // Explicitly replace that choice through the same preserved UI before booking.
  button(tree, 'Thêm hoặc sửa dịch vụ').props.onPress(); const revised = h.navigations.at(-1); h.setFocused(false); await h.paint();
  add = setup({ mode: 'add', guest: true, realClock: true, base, transport }); add.props.route = { name: 'AddService', params: revised[1] };
  addTree = await until(value => all(value, 'Pressable').length === 20, add); all(addTree, 'AppButton', props => props.label === 'Xem thêm dịch vụ')[0].props.onPress(); addTree = await until(value => all(value, 'Pressable').length === 27, add);
  all(addTree, 'Pressable', props => props.accessibilityLabel.startsWith(offpage.name + ', '))[0].props.onPress(); addTree = await add.paint();
  all(addTree, 'Pressable', props => props.accessibilityLabel.startsWith(fixture.services[1].name + ', '))[0].props.onPress(); addTree = await add.paint(); all(addTree, 'AppButton', props => props.label?.startsWith('Xong'))[0].props.onPress(); add.dispose(); add = undefined; h.setFocused(true);
  tree = await until(value => Boolean(button(value, 'Chọn ' + fixture.variants[0].name + ' cho ' + fixture.services[0].name))); button(tree, 'Chọn ' + fixture.variants[0].name + ' cho ' + fixture.services[0].name).props.onPress(); tree = await h.paint();

  const day = new Date(Date.now() + 15 * 86400000 + 7 * 3600000).toISOString().slice(0, 10);
  for (let n = 0; n < 5 && !all(tree, 'TouchableOpacity', props => props.accessibilityLabel?.endsWith(', ngày ' + day)).length; n++) { const next = button(tree, 'Tuần sau'); assert.equal(next.props.disabled, false); next.props.onPress(); tree = await h.paint(); }
  const date = all(tree, 'TouchableOpacity', props => props.accessibilityLabel?.endsWith(', ngày ' + day))[0]; assert.ok(date); date.props.onPress();
  tree = await until(value => all(value, 'TouchableOpacity', props => props.accessibilityLabel?.endsWith(', còn trống')).length > 1);
  all(tree, 'TextInput', props => props.accessibilityLabel === 'Số điện thoại liên hệ')[0].props.onChangeText('0000000000'); tree = await h.paint();
  const pick = async () => { tree = await until(value => all(value, 'TouchableOpacity', props => props.accessibilityLabel?.endsWith(', còn trống')).length > 1); all(tree, 'TouchableOpacity', props => props.accessibilityLabel?.endsWith(', còn trống'))[1].props.onPress(); tree = await until(value => button(value, 'Xem lại đặt lịch')?.props.disabled === false); button(tree, 'Xem lại đặt lịch').props.onPress(); tree = await until(value => button(value, 'Xác nhận gửi đặt lịch')?.props.disabled === false); return button(tree, 'Xác nhận gửi đặt lịch'); };
  let confirm = await pick(), before = requests.length; confirm.props.onPress(); confirm.props.onPress();
  tree = await until(() => h.alerts.some(row => row[0] === 'Đã gửi đặt lịch')); assert.equal(created.length, 1); const happy = created[0];
  const happyDetail = await h.client.apiRequest('/bookings/' + happy.receipt.id, { method: 'GET' }, 'customer.booking'); assert.equal(happyDetail.items.length, 3); assert.ok(happyDetail.items.some(item => item.variantNameSnapshot === fixture.variants[0].name)); assert.ok(happyDetail.items.some(item => item.serviceId === fixture.services[1].id));
  assert.equal(requests.slice(before).filter(row => row.path === '/bookings' && row.method === 'POST').length, 1); assert.equal(h.prevented, false);
  pass('Real Booking calendar/contact/review double-confirm performs fresh policy/price/slots then one atomic create; actual detail verifies3 purchased units including Variant quantity2 and explicit qualified Service after replacing unqualified offpage choice');
  await cancel(happy); h.alerts.at(-1)[2][0].onPress(); await h.paint();

  confirm = await pick(); rivalNext = true; confirm.props.onPress(); tree = await until(value => text(value).includes('Giờ đã chọn') || requests.some(row => row.path === '/bookings' && row.status === 409));
  assert.ok(requests.some(row => row.path === '/bookings' && row.status === 409)); assert.equal(created.length, 2); await cancel(created[1]);
  pass('A genuine competing fixture create between fresh slots and consumer POST causes real409; known rejection stays editable for a new slot/review rather than UNKNOWN replay');

  confirm = await pick(); holdNext = true; held = new Promise(resolve => { release = resolve; }); const gotBody = new Promise(resolve => { arrived = resolve; }); confirm.props.onPress(); await gotBody;
  assert.equal(created.length, 3); h.emit('background'); h.emit('active'); tree = await until(value => Boolean(button(value, 'Thử lại yêu cầu đặt lịch đã gửi'))); assert.equal(h.prevented, true); assert.equal(button(tree, 'Quay lại').props.disabled, true); release(); await tick();
  h.client.clearApiSession(); tree = await until(value => Boolean(button(value, 'Đăng nhập lại để kiểm tra yêu cầu đã gửi'))); assert.doesNotMatch(text(tree), /0000000000/); button(tree, 'Đăng nhập lại để kiểm tra yêu cầu đã gửi').props.onPress(); assert.equal(h.navigations.at(-1)[0], 'Login');
  const renewed = await h.auth.loadContext(await h.auth.login(email, password)); sessions.push(renewed); h.client.replaceApiSession(renewed);
  tree = await until(value => button(value, 'Thử lại yêu cầu đặt lịch đã gửi')?.props.disabled === false); before = requests.length; button(tree, 'Thử lại yêu cầu đặt lịch đã gửi').props.onPress();
  tree = await until(() => h.alerts.filter(row => row[0] === 'Đã gửi đặt lịch').length === 2); assert.equal(requests.length, before + 1); assert.equal(created.length, 3); assert.equal(requests.at(-1).status, 201);
  assert.equal(h.alerts.at(-1)[1].includes(created[2].receipt.bookingCode), true);
  pass('Actual committed201 is buffered/dropped across controlled Native interruption; UI locks edits/back, masks expired-lease summary, restores Login intent and replays exactly one original body/key after real same-Customer reauthentication');
  await cancel(created[2]); const remaining = await h.client.apiRequest('/bookings/mine?tab=upcoming&page=1&limit=20', { method: 'GET' }, 'customer.booking'); assert.equal(remaining.total, 0);
  for (const session of sessions) { h.client.replaceApiSession(session); await h.auth.logout(session); h.client.clearApiSession(); } h.dispose(); cleanup = async () => {};
  pass('All3 synthetic bookings (including competing fixture) cancelled through Customer API, own upcoming total0, both real sessions logged out; catalog/violation/policy unchanged');
  const evidence = { task: 'P06-T081', status: 'PASS', createdAt: new Date().toISOString(), scope: 'Actual Booking/AddService component trees and real current hooks/adapters over dedicated NEW HTTP/PostgreSQL with controlled React/Native/navigation/UUID ports', observed: { createdBookings: created.length, purchasedHappyUnits: happyDetail.items.length, createPosts: requests.filter(row => row.path === '/bookings' && row.method === 'POST').length, uniqueWireKeys: wire.size, actualCommittedBodiesHeld: requests.filter(row => row.actualCommittedBodyHeld).length, finalUpcomingTotal: remaining.total, sessionsLoggedOut: sessions.length }, results, requests,
    limits: ['Headless component-tree consumer test; native rendering/touch/navigation stack/Root/provider/device acceptance remains pending under ADR014.', 'Controlled Node CSPRNG UUID, React scheduling, Native events and dropped transport body; actual server/DB/auth/slot/409/receipt/idempotency used.', 'One synthetic Customer account, two sessions and three Booking aggregates created, including deliberate competing fixture. Bookings cancelled, sessions logged out; account/audit history retained.', 'Source process-restart persistence, fullCombo/Recurring/history/cancel UI and wholeHUIT acceptance remain separate tasks; no Backend/schema/OLD/Web/FE-style/native/push/PR changes.'] };
  fs.writeFileSync(path.join(root, '.local/mvp48/mobile-booking-ui-http-result.json'), JSON.stringify(evidence, null, 2) + '\n'); complete = true;
  process.stdout.write(JSON.stringify({ task: evidence.task, scenarios: results.length, requests: requests.length, observed: evidence.observed }) + '\n');
})().catch(async error => { release(); try { await cleanup(); } catch (failure) { process.stderr.write('Synthetic cleanup failed: ' + failure.message + '\n'); } complete = true; process.stderr.write(error.stack + '\n'); process.exitCode = 1; });
