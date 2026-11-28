const { test } = require('node:test'), assert = require('node:assert/strict'), { randomUUID } = require('node:crypto');
const { setup } = require('./promotions-fixture.cjs');
const target = id => ({ id, name: 'TEST ONLY target', privateSecret: 'omit' });

test('actual candidate page projects immutable minimal fixed2/serverNow/target metadata for each current primary kind and never invents quote or legacy fields', async () => {
  for (const kind of ['branch', 'service', 'combo']) { const f = setup({ kind }), row = f.candidate({ privateSecret: 'omit' }); f.respond(f.page([row])); const value = await f.api.list(f.primary); assert.equal(value.pricing, 'CANDIDATES_ONLY'); assert.equal(value.serverNow, f.serverNow); assert.equal(value.items[0].value, '10.00'); assert.equal(JSON.stringify(value).includes('privateSecret'), false); for (const item of [value, value.items, value.items[0], value.items[0].serviceTargets, value.items[0].comboTargets]) assert.ok(Object.isFrozen(item)); for (const key of ['active', 'description', 'audience', 'stackingAllowed', 'quota', 'discountType', 'priceFinal', 'discountAmount']) assert.equal(key in value.items[0], false); assert.equal(new URL(f.calls[0].url).pathname, '/api/v1/promotions/' + kind + '/' + (kind === 'branch' ? f.branch.id : f[kind].id)); }
});

test('ALL and scoped SELECTED candidates preserve current target labels for Branch, exact Service, and Combo-member or whole-Combo alternatives', async () => {
  for (const kind of ['branch', 'service', 'combo']) { const f = setup({ kind }), inputs = [f.candidate({ branchId: null }), f.candidate({ targetMode: 'SELECTED', serviceTargets: [target(f.service.id)] })]; if (kind !== 'service') inputs.push(f.candidate({ targetMode: 'SELECTED', comboTargets: [target(f.combo.id)] })); f.respond(f.page(inputs)); const page = await f.api.list(f.primary); assert.equal(page.items.length, inputs.length); const selected = page.items.find(row => row.serviceTargets.length); assert.equal(selected.serviceTargets[0].id, f.service.id); assert.equal('privateSecret' in selected.serviceTargets[0], false); assert.ok(Object.isFrozen(selected.serviceTargets[0])); }
  const f = setup(), id = randomUUID(); f.respond(f.page([f.candidate({ targetMode: 'SELECTED', serviceTargets: [target(id)], comboTargets: [target(id)] })])); assert.equal((await f.api.list(f.primary)).items[0].comboTargets[0].id, id, 'Service and Combo UUID namespaces are distinct');
});

test('unsupported/malformed primary scope and retired/unbounded filters fail400 before any public I/O', async () => {
  for (const [kind, mutate] of [['branch', f => { f.primary.kind = 'staff'; }], ['branch', f => { f.branch.id = 'bad'; }], ['branch', f => { f.branch.businessId = randomUUID(); }], ['branch', f => { f.branch.timezone = 'UTC'; }], ['service', f => { f.primary.service.branchId = randomUUID(); }], ['combo', f => { f.primary.combo.totalUnits = 3; }]]) { const f = setup({ kind }); mutate(f); await assert.rejects(f.api.list(f.primary), e => e.status === 400); assert.equal(f.calls.length, 0); }
  const f = setup(); for (const input of [{ page: 0 }, { page: 100001 }, { limit: 0 }, { limit: 101 }, { page: '1' }, { page: null }, { limit: [20] }, { search: 'TEST' }, { active: true }, { businessId: f.business.id }, { serviceId: f.service.id }, { branchId: f.branch.id }, { autoApply: true }, { sort: 'name' }]) await assert.rejects(f.api.list(f.primary, input), e => e.status === 400); assert.equal(f.calls.length, 0);
});

test('foreign Business/Branch or mismatched Service/Combo candidate targets are rejected before rows become usable', async () => {
  for (const kind of ['branch', 'service', 'combo']) for (const patch of [{ businessId: randomUUID() }, { branchId: randomUUID() }, { branchId: undefined }, { autoApply: false }, { targetMode: 'SELECTED' }, { serviceTargets: [target(randomUUID())] }]) { const f = setup({ kind }); f.respond(f.page([f.candidate(patch)])); await assert.rejects(f.api.list(f.primary), e => e.status === 502); }
  for (const [kind, targets] of [['service', { serviceTargets: [target(randomUUID())] }], ['service', { comboTargets: [target(randomUUID())] }], ['combo', { serviceTargets: [target(randomUUID())] }], ['combo', { comboTargets: [target(randomUUID())] }]]) { const f = setup({ kind }); f.respond(f.page([f.candidate({ targetMode: 'SELECTED', ...targets })])); await assert.rejects(f.api.list(f.primary), e => e.status === 502); }
});

test('fixed2 values stay exact through zero and maximum money; percentages above100 or legacy/numeric/fractional values never pass', async () => {
  const f = setup(); for (const patch of [{ type: 'FIXED', value: '0.00' }, { type: 'FIXED', value: '999999999999.99' }, { type: 'PERCENT', value: '100.00' }]) { f.respond(f.page([f.candidate(patch)])); assert.equal((await f.api.list(f.primary)).items[0].value, patch.value); }
  for (const patch of [{ value: '100.01' }, { value: '101.00' }, { value: 10 }, { value: '10' }, { value: '0.001' }, { value: '01.00' }, { value: '-1.00' }, { value: 'NaN' }, { type: 'FIXED', value: '1000000000000.00' }, { type: 'PERCENTAGE' }]) { f.respond(f.page([f.candidate(patch)])); await assert.rejects(f.api.list(f.primary), e => e.status === 502); }
});

test('server-clock validity is start-inclusive/end-exclusive and canonical ISO, independent of an incorrect device clock', async () => {
  class FastClock extends Date { static now() { return Date.parse('3000-01-01T00:00:00.000Z'); } }
  const f = setup({ clock: FastClock }); f.respond(f.page([f.candidate({ startsAt: f.serverNow })])); assert.equal((await f.api.list(f.primary)).items[0].startsAt, f.serverNow);
  for (const patch of [{ endsAt: f.serverNow }, { startsAt: '2026-10-18T12:00:00.001Z' }, { endsAt: '2026-10-17T00:00:00.000Z' }, { startsAt: '2026-02-30T00:00:00.000Z' }, { startsAt: '2026-10-18T00:00:00Z' }, { endsAt: null }]) { f.respond(f.page([f.candidate(patch)])); await assert.rejects(f.api.list(f.primary), e => e.status === 502); }
  f.respond(f.page([], { serverNow: 'bad' })); await assert.rejects(f.api.list(f.primary), e => e.status === 502);
});

test('target arrays are canonical ordered unique and total-bound100; names are real required data and absent ALL/SELECTED metadata is never guessed', async () => {
  const f = setup(), ids = Array.from({ length: 101 }, () => randomUUID()).sort(), rows = ids.map(target); f.respond(f.page([f.candidate({ targetMode: 'SELECTED', serviceTargets: rows.slice(0, 100) })])); assert.equal((await f.api.list(f.primary)).items[0].serviceTargets.length, 100);
  for (const patch of [{ targetMode: 'SELECTED', serviceTargets: rows }, { targetMode: 'SELECTED', serviceTargets: rows.slice(0, 50), comboTargets: rows.slice(50) }, { targetMode: 'SELECTED', serviceTargets: [rows[0], rows[0]] }, { targetMode: 'SELECTED', serviceTargets: [rows[1], rows[0]] }, { targetMode: 'SELECTED', serviceTargets: [{ id: ids[0], name: '' }] }, { serviceTargets: undefined }, { comboTargets: null }, { targetMode: 'SOME' }]) { f.respond(f.page([f.candidate(patch)])); await assert.rejects(f.api.list(f.primary), e => e.status === 502); }
});

test('requested page/limit/server metadata are exact, true empty and positive past-last stay distinct, malformed/duplicate/out-of-order programs fail', async () => {
  const f = setup(), row = f.candidate(); f.respond(f.page([], { total: 1, page: 2, limit: 1 })); let value = await f.api.list(f.primary, { page: 2, limit: 1 }); assert.equal(value.total, 1); assert.equal(value.items.length, 0); f.respond(f.page([])); value = await f.api.list(f.primary); assert.equal(value.total, 0);
  for (const body of [f.page([row], { page: 2 }), f.page([row], { limit: 21 }), f.page([], { total: 1 }), f.page([row], { total: 2 }), f.page([row], { pricing: 'APPLIED' }), f.page([row, row]), f.page([row], { total: -1 }), f.page([row, f.candidate({ startsAt: '2026-10-17T00:00:00.000Z' })])]) { if (body.items.length === 2 && body.items[0].id !== body.items[1].id) body.items.reverse(); f.respond(body); await assert.rejects(f.api.list(f.primary), e => e.status === 502); }
  f.respond(f.page([], { page: 100000, limit: 100 })); await f.api.list(f.primary, { page: 100000, limit: 100 }); const u = new URL(f.calls.at(-1).url); assert.equal(u.search, '?page=100000&limit=100');
});

test('mutable caller primary cannot retarget or relax captured response checks while a candidate read is held', async () => {
  for (const retarget of [false, true]) { let release, arrived; const held = new Promise(resolve => { release = resolve; }), seen = new Promise(resolve => { arrived = resolve; }); const f = setup({ kind: 'service', handle: async () => { arrived(); await held; } }), oldId = f.service.id, row = f.candidate({ targetMode: 'SELECTED', serviceTargets: [target(oldId)] }); f.respond(f.page([row])); const work = f.api.list(f.primary); await seen; f.service.id = randomUUID(); if (retarget) row.serviceTargets[0].id = f.service.id; release(); if (retarget) await assert.rejects(work, e => e.status === 502); else assert.equal((await work).items[0].serviceTargets[0].id, oldId); assert.equal(new URL(f.calls[0].url).pathname, '/api/v1/promotions/service/' + oldId); }
});

test('public candidates forward a real AbortSignal anonymously and preserve404/409/429/5xx/network without fallback/replay/manage routes', async () => {
  const f = setup(), controller = new AbortController(); await f.api.list(f.primary, {}, { signal: controller.signal }); assert.equal(f.calls[0].init.signal, controller.signal); assert.equal(f.calls[0].init.credentials, 'omit'); for (const header of ['Authorization', 'Cookie', 'Proxy-Authorization']) assert.equal(f.calls[0].init.headers.has(header), false); assert.equal(f.calls[0].init.method ?? 'GET', 'GET'); assert.deepEqual(Object.keys(f.api), ['findForBooking','list']);
  for (const status of [404, 409, 429, 503]) { f.respond({ message: 'TEST ONLY response' }, status, { 'Retry-After': '2' }); await assert.rejects(f.api.list(f.primary), e => e.status === status && (status !== 429 || e.retryAfterMs === 2000)); } f.fail(); await assert.rejects(f.api.list(f.primary), e => e.status === 0); assert.equal(f.calls.length, 6); assert.ok(f.calls.every(call => new URL(call.url).pathname.startsWith('/api/v1/promotions/branch/')));
});
