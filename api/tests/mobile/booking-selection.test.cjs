const { test } = require('node:test'), assert = require('node:assert/strict'), { randomUUID } = require('node:crypto');
const { setup, settle, paint } = require('./booking-selection-fixture.cjs');
const plain = value => JSON.parse(JSON.stringify(value)), routes = f => f.h.calls.map(call => new URL(call.url).pathname.replace('/api/v1', ''));
test('explicit Service IDs resolve Branch/Business/orderedServices/requestedStaff in boundedanonymous reads with exact immutable price and no qualification lookup', async t => {
  const f = setup(); t.after(f.h.dispose); f.rows.service.private = 'PRIVATE'; f.rows.staff.private = 'PRIVATE'; f.rows.business.private = 'PRIVATE'; const controller = new AbortController(), data = await f.api.resolve(f.input, { signal: controller.signal });
  assert.equal(data.kind, 'services'); assert.deepEqual(Array.from(data.services, row => row.id), f.input.serviceIds); assert.equal(data.services[0].price, '0'); assert.equal(data.services[1].price, '999999999999.99'); assert.equal(data.requestedStaff.id, f.rows.staff.id);
  assert.deepEqual(routes(f), ['/branches/' + f.rows.branch.id, '/business/' + f.rows.business.id + '/detail', '/services/' + f.rows.service.id, '/services/' + f.rows.second.id, '/staff/' + f.rows.staff.id]); assert.equal(JSON.stringify(data).includes('PRIVATE'), false);
  for (const value of [data, data.intent, data.intent.serviceIds, data.branch, data.branch.district, data.business, data.services, ...data.services, data.requestedStaff]) assert.equal(Object.isFrozen(value), true);
  for (const call of f.h.calls) { assert.equal(call.init.signal, controller.signal); assert.equal(call.init.credentials, 'omit'); assert.equal(call.init.method ?? 'GET', 'GET'); for (const key of ['Authorization', 'Cookie', 'Idempotency-Key']) assert.equal(call.init.headers.has(key), false); }
  assert.equal('qualified' in data.requestedStaff, false); assert.equal('slots' in data, false); assert.equal('quote' in data, false);
});
test('exclusive Combo keeps current memberVariant/quantities/order and retail facts in three reads, without flattening or selecting a Staff implicitly', async t => {
  const f = setup(); t.after(f.h.dispose); const data = await f.api.resolve({ branchId: f.rows.branch.id, comboId: f.rows.combo.id }); assert.equal(data.kind, 'combo'); assert.equal(data.combo.members[0].quantity, 2); assert.equal(data.combo.members[0].variant.price, '9.25'); assert.equal(data.combo.price, '0'); assert.equal(data.combo.totalUnits, 2); assert.equal(data.combo.durationMinutes, 10);
  assert.equal(data.combo.members[0].sortOrder, 0); assert.equal('services' in data, false); assert.equal('requestedStaff' in data, false); assert.equal('serviceIds' in data.intent, false); assert.equal(f.h.calls.length, 3); assert.equal(Object.isFrozen(data.combo.members[0].variant), true);
});
test('strictintent rejects legacy metadata/empty/duplicate/sparse/ambiguous resources before I/O and normalizes equivalent IDs without changing selection order', async t => {
  const f = setup(); t.after(f.h.dispose);
  for (const value of [null, undefined, [], {}, { ...f.input, serviceIds: [] }, { ...f.input, serviceIds: [f.rows.service.id, f.rows.service.id.toUpperCase()] }, { ...f.input, serviceIds: new Array(2) }, { ...f.input, serviceIds: Array(101).fill(f.rows.service.id) }, { ...f.input, initialStaffId: null }, { ...f.input, service: {} }, { ...f.input, shopName: 'OLD' }, { ...f.input, addresses: [] }, { ...f.input, comboId: f.rows.combo.id }, { branchId: f.rows.branch.id, comboId: f.rows.combo.id, initialStaffId: undefined }, Object.create(f.input)]) await assert.rejects(f.api.resolve(value), error => error.status === 400);
  assert.equal(f.h.calls.length, 0); const canonical = f.contract.bookingSelectionIntent({ branchId: f.input.branchId.toUpperCase(), serviceIds: [...f.input.serviceIds].reverse().map(id => id.toUpperCase()), initialStaffId: f.input.initialStaffId.toUpperCase() }); assert.deepEqual(plain(canonical), { ...f.input, serviceIds: [...f.input.serviceIds].reverse() });
});
test('each current Service/Combo/requestedStaff must match Branch409; mismatched returnedIDs502 and malformed timezone do not publish partial selection', async t => {
  for (const kind of ['service', 'staff', 'combo']) { const f = setup(); t.after(f.h.dispose); f.rows[kind].branchId = randomUUID(); await assert.rejects(f.api.resolve(kind === 'combo' ? { branchId: f.input.branchId, comboId: f.rows.combo.id } : f.input), error => error.status === 409); assert.equal(f.h.calls.length, { service: 3, staff: 5, combo: 3 }[kind]); }
  for (const stage of ['branch', 'business', 'service', 'staff']) { const f = setup({ handle: (route, _init, rows) => { const row = rows[stage], match = stage === 'business' ? '/business/' + row.id + '/detail' : '/' + ({ branch: 'branches', service: 'services', staff: 'staff' })[stage] + '/' + row.id; if (route === match) return new Response(JSON.stringify({ ...row, id: randomUUID() })); } }); t.after(f.h.dispose); await assert.rejects(f.api.resolve(f.input), error => error.status === 502); assert.equal(f.h.calls.length, { branch: 1, business: 2, service: 3, staff: 5 }[stage]); }
  const f = setup(); t.after(f.h.dispose); f.rows.branch.timezone = 'UTC'; await assert.rejects(f.api.resolve(f.input), error => error.status === 502); assert.equal(f.h.calls.length, 1);
});
test('explicit100selectedIDs are bounded exact reads rather than page1 membership or load-all search; no Staff intent remains explicitnull', async t => {
  const ids = Array.from({ length: 100 }, () => randomUUID()), f = setup({ handle: (route, _init, rows) => { const id = route.replace('/services/', ''); if (ids.includes(id)) return new Response(JSON.stringify({ ...rows.service, id })); } }); t.after(f.h.dispose);
  const data = await f.api.resolve({ branchId: f.input.branchId, serviceIds: ids }); assert.equal(data.services.length, 100); assert.deepEqual(Array.from(data.services, row => row.id), ids); assert.equal(data.requestedStaff, null); assert.equal(f.h.calls.length, 102); assert.equal(f.h.calls.some(call => new URL(call.url).search), false);
});
test('API errors at every dependency preserve status/RetryAfter; missing selected record is failure, never silentremoval or falseempty', async t => {
  for (const [stage, count] of [['branch', 1], ['business', 2], ['service', 3], ['staff', 5]]) {
    for (const status of [404, 429, 503]) { const f = setup(); t.after(f.h.dispose); f.fault.route = stage === 'business' ? '/business/' + f.rows.business.id + '/detail' : '/' + ({ branch: 'branches', service: 'services', staff: 'staff' })[stage] + '/' + f.rows[stage].id; f.fault.status = status; f.fault.headers = { 'Retry-After': '2' }; await assert.rejects(f.api.resolve(f.input), error => error.status === status && (status !== 429 || error.retryAfterMs === 2000)); assert.equal(f.h.calls.length, count); }
  }
});
test('captured intent/signal cannot be retargeted across held body; abort before dispatch or after any successful dependency stops all followups', async t => {
  const initial = setup(); t.after(initial.h.dispose); const stopped = new AbortController(); stopped.abort(); await assert.rejects(initial.api.resolve(initial.input, { signal: stopped.signal }), error => error.status === 0); assert.equal(initial.h.calls.length, 0);
  for (const [stage, count] of [['branch', 1], ['business', 2], ['second', 4], ['staff', 5]]) {
    let release, arrived; const held = new Promise(resolve => { release = resolve; }), seen = new Promise(resolve => { arrived = resolve; });
    const f = setup({ handle: async (route, _init, rows) => { const row = rows[stage], expected = stage === 'business' ? '/business/' + row.id + '/detail' : '/' + ({ branch: 'branches', second: 'services', staff: 'staff' })[stage] + '/' + row.id; if (route === expected) { arrived(); await held; } } }); t.after(() => { release(); f.h.dispose(); });
    const controller = new AbortController(), options = { signal: controller.signal }, work = f.api.resolve(f.input, options); await seen; f.input.serviceIds.reverse(); options.signal = new AbortController().signal; controller.abort(); release(); await assert.rejects(work, error => error.status === 0); assert.equal(f.h.calls.length, count); assert.ok(f.h.calls.every(call => call.init.signal === controller.signal));
  }
});
test('constructor/Strict replay performs exactly one composition; equal inline canonicalintent keeps currentreceipt and manualreload revokes it synchronously', async t => {
  const f = setup(); t.after(f.h.dispose); f.render(); assert.equal(f.h.calls.length, 0); f.h.flush(); f.h.restart(); let view = await paint(f); assert.equal(view.phase, 'READY'); assert.equal(f.h.calls.length, 5); assert.equal(view.isCurrent(view.data), true); assert.equal(view.isCurrent({ ...view.data }), false);
  const old = view; f.props.input = { initialStaffId: f.input.initialStaffId, serviceIds: [...f.input.serviceIds], branchId: f.input.branchId }; view = f.frame(); assert.equal(view.data, old.data); assert.equal(view.reload, old.reload); const pending = view.reload(); assert.equal(view.reload(), pending); assert.equal(old.isCurrent(old.data), false); await pending; view = f.frame(); assert.equal(f.h.calls.length, 10); assert.notEqual(view.data, old.data); assert.equal(old.isCurrent(old.data), false);
});
test('new selection order/Staff-or-Combo intent masks oldreceipt/actions duringrender before passivecleanup', async t => {
  const f = setup(); t.after(f.h.dispose); let old = await paint(f); f.props.input = { ...f.input, serviceIds: [...f.input.serviceIds].reverse() }; assert.equal(f.render().data, undefined); assert.equal(old.isCurrent(old.data), false); await old.reload(); assert.equal(f.h.calls.length, 5); f.h.flush(); let view = await paint(f); assert.equal(view.data.services[0].id, f.rows.second.id);
  old = view; f.props.input = { branchId: f.input.branchId, comboId: f.rows.combo.id }; assert.equal(f.render().data, undefined); assert.equal(old.isCurrent(old.data), false); f.h.flush(); view = await paint(f); assert.equal(view.data.kind, 'combo'); assert.equal(view.isCurrent(view.data), true); assert.equal(old.isCurrent(old.data), false);
});
test('old queued dispatch and old429 before passivecleanup cannot start metadata or poison currentselection cooldown', async t => {
  const f = setup(); t.after(f.h.dispose); f.frame(); f.props.input = { branchId: f.input.branchId, comboId: f.rows.combo.id }; f.render(); await settle(); assert.equal(f.h.calls.length, 0); f.h.flush(); const view = await paint(f); assert.equal(view.data.kind, 'combo'); assert.equal(f.h.calls.length, 3);
  let release, arrived; const held = new Promise(resolve => { release = resolve; }), seen = new Promise(resolve => { arrived = resolve; }); let intercept = true;
  const s = setup({ handle: async route => { if (intercept && route.startsWith('/branches/')) { intercept = false; arrived(); await held; return new Response('{}', { status: 429, headers: { 'Retry-After': '60' } }); } } }); t.after(() => { release(); s.h.dispose(); }); s.frame(); await seen; s.props.input = { branchId: s.input.branchId, comboId: s.rows.combo.id }; s.render(); release(); await settle(); s.h.flush(); const current = await paint(s); assert.equal(current.phase, 'READY'); assert.equal(current.data.kind, 'combo'); assert.equal(s.h.calls.length, 4);
});
test('Native queued/pending cycle synchronously aborts oldreads/receipts and cannot launch their linkedmetadata or rememberobsolete429', async t => {
  const f = setup(); t.after(f.h.dispose); f.frame(); f.emit('background'); await settle(); assert.equal(f.h.calls.length, 0); assert.equal(f.frame().phase, 'SUSPENDED'); f.emit('active'); const old = await paint(f); assert.equal(old.phase, 'READY'); const before = f.h.calls.length; f.emit('background'); f.emit('active'); assert.equal(old.isCurrent(old.data), false); await old.reload(); assert.equal(f.h.calls.length, before); const fresh = await paint(f); assert.notEqual(fresh.data, old.data);
  let release, arrived; const held = new Promise(resolve => { release = resolve; }), seen = new Promise(resolve => { arrived = resolve; }); let intercept = true;
  const s = setup({ handle: async (route, init) => { if (intercept && route.startsWith('/branches/')) { intercept = false; arrived(); await held; assert.equal(init.signal.aborted, true); return new Response('{}', { status: 429, headers: { 'Retry-After': '60' } }); } } }); t.after(() => { release(); s.h.dispose(); }); s.frame(); await seen; s.emit('background'); s.emit('active'); release(); await settle(); const current = await paint(s); assert.equal(current.phase, 'READY'); assert.equal(s.h.calls.length, 6);
});
test('known429 retained across undefined/disabled/invalidgaps, invalid400preI/O; expiry only permits manualreload and no implicitretry', async t => {
  const f = setup(); t.after(f.h.dispose); f.fault.route = '/branches/' + f.rows.branch.id; f.fault.status = 429; f.fault.headers = { 'Retry-After': '2' }; let view = await paint(f); assert.equal(view.error.status, 429);
  f.props.input = undefined; assert.equal(f.frame().phase, 'SUSPENDED'); f.props.input = null; view = f.frame(); assert.equal(view.error.status, 400); await view.reload(); assert.equal(f.h.calls.length, 1); f.props.enabled = false; assert.equal(f.frame().phase, 'SUSPENDED'); f.props.input = f.input; f.props.enabled = true; view = await paint(f); assert.equal(view.error.status, 429); f.h.advance(2000); await settle(); assert.equal(f.h.calls.length, 1); await view.reload(); view = f.frame(); assert.equal(view.phase, 'READY'); assert.equal(f.h.calls.length, 6);
});
test('15sdeadline and unmount abort heldcomposition with no children or latehookstate; disposed Native listener/callback cannot revive', async t => {
  let release; const held = new Promise(resolve => { release = resolve; }); let intercept = true;
  const f = setup({ handle: async route => { if (intercept && route.startsWith('/branches/')) { intercept = false; await held; } } }); t.after(() => { release(); f.h.dispose(); }); f.frame(); await settle(); f.h.advance(15000); await settle(); let view = f.frame(); assert.equal(view.error.status, 408); assert.equal(f.h.calls.length, 1); assert.equal(f.h.calls[0].init.signal.aborted, true); release(); await settle(); assert.equal(f.h.calls.length, 1); await view.reload(); view = f.frame(); assert.equal(view.phase, 'READY'); const count = f.h.calls.length; f.h.dispose(); for (const listener of f.historical) listener('active'); await view.reload(); assert.equal(view.isCurrent(view.data), false); assert.equal(f.listeners.size, 0); assert.equal(f.h.timers.size, 0); assert.equal(f.h.late, 0); assert.equal(f.h.calls.length, count);
});
test('a new render revokes every old linked metadata read before passivecleanup, even if an actual successful Branch body arrives in that gap', async t => {
  let release, arrived, intercept = true; const held = new Promise(resolve => { release = resolve; }), seen = new Promise(resolve => { arrived = resolve; });
  const f = setup({ handle: async route => { if (intercept && route.startsWith('/branches/')) { intercept = false; arrived(); await held; } } }); t.after(() => { release(); f.h.dispose(); });
  f.frame(); await seen; f.props.input = { branchId: f.input.branchId, comboId: f.rows.combo.id }; assert.equal(f.render().data, undefined); release();
  for (let i = 0; i < 9; i++) await settle(); assert.equal(f.h.calls.length, 1);
  f.h.flush(); const current = await paint(f); assert.equal(current.data.kind, 'combo'); assert.equal(f.h.calls.length, 4);
});
test('cancellation in the final read-to-assembly microtask gap rejects Service/Staff/Combo publication, even after that read passed its own guard', async t => {
  for (const kind of ['service', 'staff', 'combo']) {
    let finalBody = false, queued = false; const controller = new AbortController();
    const f = setup({ handle: (route, _init, rows) => { const expected = kind === 'combo' ? '/combos/' + rows.combo.id : kind === 'staff' ? '/staff/' + rows.staff.id : '/services/' + rows.second.id; if (route === expected) finalBody = true; } }); t.after(f.h.dispose);
    const input = kind === 'combo' ? { branchId: f.input.branchId, comboId: f.rows.combo.id } : kind === 'staff' ? f.input : { branchId: f.input.branchId, serviceIds: f.input.serviceIds };
    await assert.rejects(f.api.resolve(input, { signal: controller.signal, isCurrent: () => { if (finalBody && !queued) { queued = true; queueMicrotask(() => controller.abort()); } return true; } }), error => error.status === 0);
    assert.equal(controller.signal.aborted, true);
  }
});
