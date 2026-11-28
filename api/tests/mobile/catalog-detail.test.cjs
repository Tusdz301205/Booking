const { test } = require('node:test'), assert = require('node:assert/strict'), { randomUUID } = require('node:crypto');
const { setup } = require('./catalog-detail-fixture.cjs');
const settle = () => new Promise(resolve => setImmediate(resolve));
const routes = h => h.calls.map(call => new URL(call.url).pathname.replace('/api/v1', ''));
async function paint(h, kind, id, enabled = true) { let state = h.render(kind, id, enabled); h.flush(); for (let n = 0; n < 5; n++) await settle(); state = h.render(kind, id, enabled); h.flush(); return state; }

test('Service primary detail reads exactly its Service, Branch and Business with one signal and immutable actual zero-price metadata', async t => {
  const { h, rows, api } = setup(); t.after(h.dispose); const controller = new AbortController();
  rows.service.private = 'PRIVATE TEST ONLY'; rows.branch.private = 'PRIVATE TEST ONLY'; rows.business.private = 'PRIVATE TEST ONLY';
  const detail = await api.service(rows.service.id, { signal: controller.signal });
  assert.equal(detail.kind, 'service'); assert.equal(detail.service.id, rows.service.id); assert.equal(detail.service.price, '0');
  assert.equal(detail.branch.id, detail.service.branchId); assert.equal(detail.business.id, detail.branch.businessId);
  assert.deepEqual(routes(h), ['/services/' + rows.service.id, '/branches/' + rows.branch.id, '/business/' + rows.business.id + '/detail']);
  assert.ok(Object.isFrozen(detail) && Object.isFrozen(detail.service) && Object.isFrozen(detail.branch) && Object.isFrozen(detail.branch.district) && Object.isFrozen(detail.business));
  for (const call of h.calls) { assert.equal(call.init.signal, controller.signal); assert.equal(call.init.credentials, 'omit'); assert.equal(call.init.headers.has('Authorization'), false); assert.equal(call.init.headers.has('Cookie'), false); }
  assert.equal(JSON.stringify(detail).includes('PRIVATE TEST ONLY'), false);
  for (const field of ['rating', 'reviewCount', 'distanceKm', 'latitude', 'longitude', 'priceType', 'phone']) assert.equal(field in detail.branch, false);
});

test('Staff and Venue primary details use actual resource names/nullable contacts and bounded three or two reads without catalog walking', async t => {
  for (const kind of ['staff', 'branch']) {
    const { h, rows, api } = setup(); t.after(h.dispose); const id = rows[kind].id, detail = await api[kind](id);
    assert.equal(detail.kind, kind); assert.equal(detail.business.contactPhone, null); assert.equal(detail.business.contactEmail, null);
    assert.equal(detail.branch.name, rows.branch.name); assert.equal(detail.business.name, rows.business.name); assert.equal(h.calls.length, kind === 'staff' ? 3 : 2);
    if (kind === 'staff') { assert.equal(detail.staff.name, rows.staff.name); assert.equal(detail.staff.branchId, detail.branch.id); assert.equal('role' in detail.staff, false); }
  }
});

test('invalid primary IDs fail400 before I/O and mismatched primary/Branch/Business response IDs fail502 before later metadata', async t => {
  const invalid = setup(); t.after(invalid.h.dispose);
  for (const kind of ['service', 'staff', 'branch']) await assert.rejects(invalid.api[kind]('../manage'), error => error.status === 400);
  assert.equal(invalid.h.calls.length, 0);
  for (const stage of ['service', 'branch', 'business']) {
    const { h, rows, api } = setup({ handle: (route, _init, source) => {
      const target = source[stage], path = stage === 'business' ? '/business/' + target.id + '/detail' : '/' + (stage === 'service' ? 'services' : 'branches') + '/' + target.id;
      if (route === path) return new Response(JSON.stringify({ ...target, id: randomUUID() }));
    } }); t.after(h.dispose);
    await assert.rejects(api.service(rows.service.id), error => error.status === 502);
    assert.equal(h.calls.length, { service: 1, branch: 2, business: 3 }[stage]);
  }
});

test('unsupported Branch timezone and malformed current required metadata fail rather than inventing HCMC/address/default salon', async t => {
  for (const patch of [{ timezone: 'UTC' }, { timezone: '' }, { address: null }, { businessId: 'bad' }]) {
    const { h, rows, api } = setup(); t.after(h.dispose); Object.assign(rows.branch, patch);
    await assert.rejects(api.service(rows.service.id), error => error.status === 502); assert.equal(h.calls.length, 2);
  }
});

test('404 at each dependency and429 RetryAfter remain whole primary detail failures without partial or false-empty success', async t => {
  for (const stage of ['service', 'branch', 'business']) {
    const { h, rows, fault, api } = setup(); t.after(h.dispose);
    fault.route = stage === 'business' ? '/business/' + rows.business.id + '/detail' : '/' + (stage === 'service' ? 'services' : 'branches') + '/' + rows[stage].id;
    await assert.rejects(api.service(rows.service.id), error => error.status === 404); assert.equal(h.calls.length, { service: 1, branch: 2, business: 3 }[stage]);
  }
  const { h, rows, fault, api } = setup(); t.after(h.dispose); fault.route = '/branches/' + rows.branch.id; fault.status = 429; fault.headers = { 'Retry-After': '3' };
  await assert.rejects(api.service(rows.service.id), error => error.status === 429 && error.retryAfterMs === 3000); assert.equal(h.calls.length, 2);
});

test('already-aborted caller never dispatches primary detail, while abort after an ignored Service/Branch response stops all follow-up metadata', async t => {
  const initial = setup(); t.after(initial.h.dispose); const cancelled = new AbortController(); cancelled.abort();
  await assert.rejects(initial.api.service(initial.rows.service.id, { signal: cancelled.signal }), error => error.name === 'AbortError'); assert.equal(initial.h.calls.length, 0);
  for (const stage of ['service', 'branch']) {
    let release, arrived; const held = new Promise(resolve => { release = resolve; }), seen = new Promise(resolve => { arrived = resolve; });
    const { h, rows, api } = setup({ handle: async (route, _init, source) => { const path = stage === 'service' ? '/services/' + source.service.id : '/branches/' + source.branch.id; if (route === path) { arrived(); await held; } } }); t.after(() => { release(); h.dispose(); });
    const controller = new AbortController(), promise = api.service(rows.service.id, { signal: controller.signal }); await seen; controller.abort(); release();
    await assert.rejects(promise, error => error.name === 'AbortError'); assert.equal(h.calls.length, stage === 'service' ? 1 : 2);
  }
});
test('caller mutation of an options container cannot swap the captured signal and revive cancelled dependent metadata', async t => {
  let release, arrived; const held = new Promise(resolve => { release = resolve; }), seen = new Promise(resolve => { arrived = resolve; });
  const { h, rows, api } = setup({ handle: async (route, _init, source) => { if (route === '/services/' + source.service.id) { arrived(); await held; } } }); t.after(() => { release(); h.dispose(); });
  const controller = new AbortController(), options = { signal: controller.signal }, promise = api.service(rows.service.id, options);
  await seen; options.signal = new AbortController().signal; controller.abort(); release();
  await assert.rejects(promise, error => error.name === 'AbortError'); assert.equal(h.calls.length, 1);
});

test('hook memoizes kind/ID loader, Strict replay and duplicate pulls make one composition, repeated renders do not refetch', async t => {
  const { h, rows } = setup(); t.after(h.dispose); h.render('service', rows.service.id); h.flush(); h.restart();
  let state = await paint(h, 'service', rows.service.id); assert.equal(state.phase, 'READY'); assert.equal(state.data.service.id, rows.service.id); assert.equal(h.calls.length, 3);
  const same = h.render('service', rows.service.id); h.flush(); assert.equal(same.reload, state.reload); assert.equal(h.calls.length, 3);
  const first = state.reload(), second = state.reload(); assert.equal(first, second); await first;
  state = await paint(h, 'service', rows.service.id); assert.equal(state.data.service.price, '0'); assert.equal(h.calls.length, 6); assert.equal(h.timers.size, 0);
});

test('hook resource change immediately hides prior detail and buffered old primary cannot trigger Branch/Business follow-ups or revive old action', async t => {
  let hold = false, release, arrived; const held = new Promise(resolve => { release = resolve; }), seen = new Promise(resolve => { arrived = resolve; });
  const { h, rows } = setup({ handle: async (route, _init, source) => { if (hold && route === '/services/' + source.service.id) { hold = false; arrived(); await held; } } }); t.after(() => { release(); h.dispose(); });
  const old = await paint(h, 'service', rows.service.id); assert.equal(old.data.service.price, '0'); hold = true; const pending = old.reload(); await seen;
  const changed = h.render('service', rows.second.id); assert.equal(changed.data, undefined); h.flush(); let state = await paint(h, 'service', rows.second.id);
  assert.equal(state.data.service.price, '999999999999.99'); const count = h.calls.length; release(); await pending; await old.reload(); await settle();
  assert.equal(h.calls.length, count); assert.equal(h.render('service', rows.second.id).data.service.id, rows.second.id);
});

test('same UUID under a different kind cannot reuse prior Service data as a Staff profile; disabled old actions cannot refetch', async t => {
  const { h, rows } = setup(); t.after(h.dispose); rows.staff.id = rows.service.id;
  const old = await paint(h, 'service', rows.service.id), changed = h.render('staff', rows.staff.id); assert.equal(changed.data, undefined); h.flush();
  let state = await paint(h, 'staff', rows.staff.id); assert.equal(state.data.kind, 'staff'); assert.equal(state.data.staff.name, rows.staff.name);
  const off = h.render('staff', rows.staff.id, false); assert.equal(off.phase, 'SUSPENDED'); assert.equal(off.data, undefined); h.flush();
  state = await paint(h, 'staff', rows.staff.id); const count = h.calls.length; await old.reload(); assert.equal(h.calls.length, count); assert.equal(state.data.kind, 'staff');
});

test('invalid kind/ID hook emits400 with no I/O; genuine metadata RetryAfter persists across primary IDs and explicit retry recovers', async t => {
  const invalid = setup(); t.after(invalid.h.dispose);
  for (const [kind, id] of [['wrong', randomUUID()], ['service', '../manage']]) { const state = await paint(invalid.h, kind, id); assert.equal(state.error.status, 400); assert.equal(state.data, undefined); }
  assert.equal(invalid.h.calls.length, 0);
  const { h, rows, fault } = setup(); t.after(h.dispose); fault.route = '/branches/' + rows.branch.id; fault.status = 429; fault.headers = { 'Retry-After': '2' };
  let state = await paint(h, 'service', rows.service.id); assert.equal(state.error.status, 429); assert.equal(state.data, undefined); const count = h.calls.length;
  state = await paint(h, 'service', rows.second.id); await state.reload(); assert.equal(h.calls.length, count); h.advance(2000); await settle(); assert.equal(h.calls.length, count);
  await state.reload(); state = await paint(h, 'service', rows.second.id); assert.equal(state.data.service.id, rows.second.id); assert.equal(h.calls.length, count + 3);
});
