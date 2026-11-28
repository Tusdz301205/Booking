const test = require('node:test'), assert = require('node:assert/strict'), { randomUUID } = require('node:crypto');
const { setup } = require('./booking-availability-fixture.cjs');
const clone = value => JSON.parse(JSON.stringify(value));

test('current availability API uses one anonymous canonical POST and returns a minimal deeply frozen complete timeline', async () => {
  const f = setup(), signal = new AbortController().signal, body = f.page(); body.contact = { phone: 'TEST ONLY private' }; body.slots[0].assignments[0].customerId = randomUUID(); f.respond(body);
  const result = await f.api.list(f.input, f.proof, { signal }); assert.equal(f.calls.length, 1); const call = f.calls[0]; assert.equal(new URL(call.url).pathname, '/api/v1/bookings/available-slots'); assert.equal(call.init.method, 'POST'); assert.equal(call.init.signal, signal); assert.equal(call.init.credentials, 'omit'); assert.deepEqual(JSON.parse(call.init.body), f.input);
  for (const key of ['Authorization', 'Cookie', 'Idempotency-Key']) assert.equal(call.init.headers.has(key), false); assert.equal(result.slots.length, 2); assert.ok(Object.isFrozen(result)); assert.ok(Object.isFrozen(result.slots)); assert.ok(Object.isFrozen(result.slots[0].assignments[0])); assert.equal(result.contact, undefined); assert.equal(result.slots[0].assignments[0].customerId, undefined); assert.equal(result.slots[0].staffId, f.staffId);
});

test('canonical request rejects invalid dates/legacy keys/mixed IDs/unbounded quantities400 before any I/O', async () => {
  const f = setup();
  for (const patch of [{ date: '2026-02-30' }, { date: '2026-1-19' }, { date: '2026-10-19T00:00:00Z' }, { date: null }, { serviceIds: [f.serviceId] }, { selections: [{ serviceId: f.serviceId, comboId: f.comboId, quantity: 1 }] }, { selections: [{ serviceId: f.serviceId, quantity: 101 }] }, { selections: [] }, { branchId: '../private' }]) await assert.rejects(f.api.list({ ...f.input, ...patch }, f.proof), error => error.status === 400);
  assert.equal(f.calls.length, 0);
});

test('invalid or unrelated quote proof fails409 pre-I/O; no implicit quote read or catalogue fallback is invented', async () => {
  const f = setup();
  for (const proof of [undefined, null, {}, f.quote([f.line({ serviceId: randomUUID() })]), f.quote(undefined, { durationMinutes: 6 })]) await assert.rejects(f.api.list(f.input, proof), error => error.status === 409);
  assert.equal(f.calls.length, 0);
});

test('true zero slots, a long unavailable recipe and strict valid leap day remain honest empty successes', async () => {
  const f = setup(); f.respond(f.page(f.proof, [])); assert.equal((await f.api.list(f.input, f.proof)).slots.length, 0);
  const long = f.quote([f.line({ durationSnapshot: 2000 })]); f.respond(f.page(long, [])); assert.equal((await f.api.list(f.input, long)).durationMinutes, 2000);
  const leap = { ...f.input, date: '2028-02-29' }; f.respond({ ...f.page(f.proof, []), date: leap.date }); assert.equal((await f.api.list(leap, f.proof)).date, leap.date);
});

test('slot cap48 and assignment cap100 accept real bounded edges but reject over-limit response arrays', async () => {
  const f = setup(), short = f.quote([f.line({ durationSnapshot: 1 })]);
  const starts = Array.from({ length: 48 }, (_, index) => new Date(Date.parse('2026-10-18T17:00:00Z') + index * 30 * 60000).toISOString()); f.respond(f.page(short, starts)); assert.equal((await f.api.list(f.input, short)).slots.length, 48);
  f.respond(f.page(short, [...starts, starts[47]])); await assert.rejects(f.api.list(f.input, short), error => error.status === 502);
  const input = { ...f.input, selections: [{ serviceId: f.serviceId, quantity: 100 }] }, quote = f.quote(Array.from({ length: 100 }, (_, unitOrdinal) => f.line({ unitOrdinal, durationSnapshot: 1 }))); f.respond(f.page(quote, [starts[0]])); assert.equal((await f.api.list(input, quote)).slots[0].assignments.length, 100);
  const body = f.page(quote, [starts[0]]); body.slots[0].assignments.push(body.slots[0].assignments[0]); f.respond(body); await assert.rejects(f.api.list(input, quote), error => error.status === 502);
});

test('Variant quantity and exact requested Staff bind every current unit rather than only a root summary', async () => {
  const f = setup(), input = { ...f.input, selections: [{ serviceId: f.serviceId, variantId: f.variantId, quantity: 2, staffId: f.staffId }] }, quote = f.quote([f.line({ variantId: f.variantId, variantNameSnapshot: 'TEST ONLY Variant' }), f.line({ unitOrdinal: 1, variantId: f.variantId, variantNameSnapshot: 'TEST ONLY Variant' })]);
  f.respond(f.page(quote)); assert.equal((await f.api.list(input, quote)).slots[0].assignments.length, 2); const body = f.page(quote); body.slots[0].assignments[1].staffId = randomUUID(); body.slots[0].staffId = body.slots[0].staffName = null; f.respond(body); await assert.rejects(f.api.list(input, quote), error => error.status === 502);
});

test('mixed repeated multi-component Combo purchases and standalone units retain exact per-selection Staff ownership', async () => {
  const f = setup(), second = randomUUID(), a = randomUUID(), b = randomUUID(), c = randomUUID(), input = { ...f.input, selections: [{ comboId: f.comboId, quantity: 2, staffId: a }, { serviceId: f.serviceId, quantity: 2, staffId: b }, { comboId: f.comboId, quantity: 1, staffId: c }] };
  const units = [];
  for (let purchase = 0; purchase < 2; purchase++) { units.push(...f.component({ order: purchase * 2, quantity: 2 }), ...f.component({ order: purchase * 2 + 1, id: second })); }
  units.push(f.line({ selectionOrder: 4 }), f.line({ selectionOrder: 4, unitOrdinal: 1 }), ...f.component({ order: 5, quantity: 2 }), ...f.component({ order: 6, id: second }));
  const quote = f.quote(units), body = f.page(quote, ['2026-10-19T01:15:00.000Z'], unit => unit.selectionOrder < 4 ? a : unit.selectionOrder === 4 ? b : c); f.respond(body);
  const result = await f.api.list(input, quote); assert.equal(result.slots[0].staffId, null); assert.equal(result.slots[0].staffName, null); assert.equal(result.slots[0].assignments.length, 11);
  for (const order of [0, 2, 4, 5, 6]) { const broken = clone(body); broken.slots[0].assignments.find(unit => unit.selectionOrder === order).staffId = randomUUID(); f.respond(broken); await assert.rejects(f.api.list(input, quote), error => error.status === 502); }
});

test('HCMC day, strict future/start-end and relative30-minute grid do not assume UTC date or global half-hour opening', async () => {
  const f = setup(); f.respond(f.page(f.proof, ['2026-10-18T17:15:00.000Z', '2026-10-18T17:45:00.000Z'])); assert.equal((await f.api.list(f.input, f.proof)).slots.length, 2);
  for (const starts of [['2026-10-19T01:15:00.000Z', '2026-10-19T02:00:00.000Z'], ['2026-10-18T16:45:00.000Z'], ['2026-10-19T17:00:00.000Z'], ['2026-10-19T01:15:00.001Z'], ['2026-10-19T01:15:00.000Z', '2026-10-19T01:15:00.000Z'], ['2026-10-19T02:15:00.000Z', '2026-10-19T01:15:00.000Z']]) { f.respond(f.page(f.proof, starts)); await assert.rejects(f.api.list(f.input, f.proof), error => error.status === 502); }
  const past = f.page(); past.serverNow = past.slots[0].start; f.respond(past); await assert.rejects(f.api.list(f.input, f.proof), error => error.status === 502);
});

test('consecutive identical Combo selections with different requested Staff bind purchase positions rather than Combo ID', async () => {
  const f = setup(), other = randomUUID(), a = randomUUID(), b = randomUUID(), input = { ...f.input, selections: [{ comboId: f.comboId, quantity: 1, staffId: a }, { comboId: f.comboId, quantity: 2, staffId: b }] }, units = [];
  for (let purchase = 0; purchase < 3; purchase++) units.push(...f.component({ order: purchase * 2, quantity: 2 }), ...f.component({ order: purchase * 2 + 1, id: other }));
  const quote = f.quote(units), body = f.page(quote, ['2026-10-19T01:15:00.000Z'], unit => unit.selectionOrder < 2 ? a : b); f.respond(body); assert.equal((await f.api.list(input, quote)).slots[0].assignments.length, 9);
  body.slots[0].assignments.find(unit => unit.selectionOrder === 2).staffId = a; f.respond(body); await assert.rejects(f.api.list(input, quote), error => error.status === 502);
});

test('a slot may end exactly at the next HCMC midnight but may not cross that branch-day boundary', async () => {
  const f = setup(); f.respond(f.page(f.proof, ['2026-10-19T16:55:00.000Z'])); assert.equal((await f.api.list(f.input, f.proof)).slots[0].end, '2026-10-19T17:00:00.000Z');
  f.respond(f.page(f.proof, ['2026-10-19T16:56:00.000Z'])); await assert.rejects(f.api.list(f.input, f.proof), error => error.status === 502);
});

test('malformed root metadata and contradictory staff summaries are502, observable recipe duration/count changes409', async () => {
  const f = setup();
  for (const patch of [{ date: '2026-10-20' }, { timezone: 'UTC' }, { slotStepMinutes: 15 }, { serverNow: '2026-10-18T12:00:00Z' }, { slots: {} }, { durationMinutes: '5' }]) { f.respond({ ...f.page(), ...patch }); await assert.rejects(f.api.list(f.input, f.proof), error => error.status === 502); }
  for (const mutate of [body => { body.durationMinutes = 6; }, body => { body.slots[0].assignments.push(body.slots[0].assignments[0]); }, body => { body.slots[0].assignments[0].end = '2026-10-19T01:21:00.000Z'; }]) { const body = f.page(); mutate(body); f.respond(body); await assert.rejects(f.api.list(f.input, f.proof), error => error.status === 409); }
  for (const mutate of [body => { body.slots[0].staffId = null; }, body => { body.slots[0].staffName = 'TEST ONLY different'; }, body => { body.slots[0].end = '2026-10-19T01:21:00.000Z'; }, body => { body.slots[0].assignments[0].unitOrdinal = 1; }, body => { body.slots[0].assignments[0].staffName = ''; }]) { const body = f.page(); mutate(body); f.respond(body); await assert.rejects(f.api.list(f.input, f.proof), error => error.status === 502); }
});

test('canonical body and deep proof capture survive caller mutations while the response is held', async () => {
  let release, seen; const held = new Promise(resolve => { release = resolve; }), arrived = new Promise(resolve => { seen = resolve; }); const f = setup({ handle: async () => { seen(); await held; } });
  const body = f.page(); f.respond(body); const input = clone(f.input), proof = clone(f.proof), pending = f.api.list(input, proof); await arrived;
  input.branchId = randomUUID(); input.date = '2026-10-20'; input.selections[0].quantity = 2; proof.items[0].durationSnapshot = 6; proof.items[0].serviceId = randomUUID(); proof.durationMinutes = 6; release(); const result = await pending;
  assert.deepEqual(JSON.parse(f.calls[0].init.body), f.input); assert.equal(result.date, f.input.date); assert.equal(result.durationMinutes, 5); assert.equal(result.slots.length, 2);
});

test('captured AbortSignal forbids pre-I/O and late success/error even if caller replaces options.signal', async () => {
  const f = setup(), stopped = new AbortController(); stopped.abort(); await assert.rejects(f.api.list(f.input, f.proof, { signal: stopped.signal }), error => error.status === 0); assert.equal(f.calls.length, 0);
  for (const code of [200, 429]) { let release, seen; const held = new Promise(resolve => { release = resolve; }), arrived = new Promise(resolve => { seen = resolve; }), current = new AbortController(), options = { signal: current.signal }, next = setup({ handle: async () => { seen(); await held; } }); next.respond(code === 200 ? next.page() : { message: 'TEST ONLY old wait' }, code, { 'Retry-After': '60' }); const pending = next.api.list(next.input, next.proof, options); await arrived; options.signal = new AbortController().signal; current.abort(); release(); await assert.rejects(pending, error => error.status === 0); assert.equal(next.calls[0].init.signal, current.signal); }
});

test('private404/conflict409/rate429/server/network errors remain explicit without retry/auth/create or falseempty fallback', async () => {
  const f = setup();
  for (const status of [400, 404, 409, 429, 503]) { f.respond({ message: 'TEST ONLY refused' }, status, { 'Retry-After': '2' }); const before = f.calls.length; await assert.rejects(f.api.list(f.input, f.proof), error => error.status === status && (status !== 429 || error.retryAfterMs === 2000)); assert.equal(f.calls.length, before + 1); }
  f.fail(); await assert.rejects(f.api.list(f.input, f.proof), error => error.status === 0); assert.ok(f.calls.every(call => call.url.endsWith('/bookings/available-slots')));
});
