const { test } = require('node:test'), assert = require('node:assert/strict'), { randomUUID } = require('node:crypto');
const { setup } = require('./recurring-preview-hook-harness.cjs'), { session } = require('./booking-create-harness.cjs');
const settle = async () => { for (let n = 0; n < 12; n++) await Promise.resolve(); await new Promise(resolve => setImmediate(resolve)); };
async function start(t) { const s = setup(); t.after(s.h.dispose); s.frame(); await settle(); return s; }
async function ready(s, body = s.body()) { s.h.reply(s.h.calls.length - 1, body); await settle(); const view = s.frame(); assert.equal(view.phase, 'READY'); return view; }
const changes = {
  request: s => { s.props.input = { ...s.props.input, occurrenceCount: 2 }; },
  proof: s => { s.props.proof = {}; },
  business: s => { s.props.businessId = randomUUID(); s.props.input = { ...s.props.input, branchId: randomUUID() }; },
  disabled: s => { s.props.enabled = false; },
  lease: s => { s.client.replaceApiSession(session()); },
};
test('equal canonical inline recurrence retains one privatePOST through Strict replay and minimal frozen full receipt authority', async t => {
  const s = setup(); t.after(s.h.dispose); s.frame(); s.h.restart(); await settle(); assert.equal(s.h.calls.length, 1); const call = s.h.calls[0]; assert.equal(call.init.method, 'POST'); assert.equal(call.init.credentials, 'omit'); assert.equal(call.init.headers.get('Authorization'), 'Bearer TEST ONLY ACCESS'); assert.equal(call.init.headers.has('Idempotency-Key'), false); assert.deepEqual(JSON.parse(call.init.body), s.f.input);
  const old = await ready(s); assert.ok(Object.isFrozen(old.data)); assert.equal(old.isCurrent(old.data), true); assert.equal(old.isCurrent({ ...old.data }), false); s.props.input = { ...s.props.input, selections: s.props.input.selections.map(row => ({ quantity: row.quantity, serviceId: row.serviceId })) }; assert.equal(s.frame().data, old.data); assert.equal(s.frame().reload, old.reload); await settle(); assert.equal(s.h.calls.length, 1);
});
test('frequency/time/count/endDate, ordered Variant/Combo/Staff selections each bind a fresh current complete preview', async t => {
  const s = await start(t); let old = await ready(s);
  const inputs = [{ ...s.f.input, frequency: 'WEEKLY' }, { ...s.f.input, preferredTime: '11:30' }, { ...s.f.input, occurrenceCount: 2, endDate: '2062-03-01' }, { ...s.f.input, staffMode: 'SAME_STAFF', staffId: s.f.staffId }, { ...s.f.input, selections: [{ comboId: s.f.comboId, quantity: 1 }, { serviceId: s.f.serviceId, variantId: s.f.variantId, quantity: 2 }] }];
  for (const input of inputs) { const count = s.h.calls.length; s.props.input = input; assert.equal(s.render().data, undefined); assert.equal(old.isCurrent(old.data), false); s.h.flush(); await settle(); assert.equal(s.h.calls.length, count + 1); old = await ready(s); assert.equal(old.isCurrent(old.data), true); }
});
test('manual reload immediately revokes the receipt before render and duplicate reloads coalesce, without plan-create I/O', async t => {
  const s = await start(t), old = await ready(s), pending = old.reload(); assert.equal(old.isCurrent(old.data), false); assert.equal(old.reload(), pending); await settle(); assert.equal(s.h.calls.length, 2); s.h.reply(1, s.body()); await pending; assert.equal(s.frame().phase, 'READY'); assert.ok(s.h.calls.every(call => call.url.endsWith('/recurring/preview')));
});
for (const [kind, change] of Object.entries(changes)) {
  test(`${kind} render before passive cleanup fences queued old private preview POST`, async t => {
    const s = setup(); t.after(s.h.dispose); s.frame(); change(s); s.render(); await settle(); assert.equal(s.h.calls.length, 0); s.h.flush(); await settle(); assert.equal(s.h.calls.length, kind === 'disabled' ? 0 : 1);
  });
  test(`${kind} render before passive cleanup fences captured reload and receipt`, async t => {
    const s = await start(t), old = await ready(s); change(s); assert.equal(s.render().data, undefined); assert.equal(old.isCurrent(old.data), false); const retry = old.reload(); await settle(); assert.equal(s.h.calls.length, 1); await retry; s.h.flush();
  });
  test(`${kind} obsolete429 released before passive cleanup cannot poison the current recurring preview`, async t => {
    const s = await start(t); change(s); s.render(); s.h.reply(0, {}, 429, { 'Retry-After': '60' }); await settle(); s.h.flush(); await settle(); if (kind === 'disabled') { s.props.enabled = true; s.frame(); await settle(); }
    assert.equal(s.h.calls.length, 2); const current = await ready(s); assert.equal(current.error, null); assert.equal(current.isCurrent(current.data), true);
  });
}
test('Guest/missing request-Business-proof/disabled/unknown Native suspend without data/error/false empty or private I/O', async t => {
  const s = setup({ guest: true }); t.after(s.h.dispose); assert.equal(s.frame().phase, 'SUSPENDED'); await settle(); assert.equal(s.h.calls.length, 0); s.client.replaceApiSession(session()); s.frame(); await settle(); const old = await ready(s);
  for (const key of ['input', 'businessId', 'proof']) { const value = s.props[key]; s.props[key] = undefined; const paused = s.frame(); assert.equal(paused.phase, 'SUSPENDED'); assert.equal(paused.data, undefined); assert.equal(paused.error, null); await old.reload(); s.props[key] = value; }
  s.emit(null); assert.equal(s.frame().phase, 'SUSPENDED'); await settle(); assert.equal(s.h.calls.length, 1);
});
test('defined invalid input/business gives400 before I/O even after current429, while valid identity changes retain real cooldown without auto-retry', async t => {
  const s = await start(t); s.h.reply(0, {}, 429, { 'Retry-After': '2' }); await settle(); assert.equal(s.frame().error.status, 429); const valid = s.props.input; s.props.input = { ...valid, occurrenceCount: 13 }; assert.equal(s.frame().error.status, 400); await s.frame().reload(); assert.equal(s.h.calls.length, 1); s.props.input = valid; const business = s.props.businessId; s.props.businessId = 'bad'; assert.equal(s.frame().error.status, 400); s.props.businessId = business; s.props.proof = {}; s.frame(); await settle(); let view = s.frame(); assert.equal(view.error.status, 429); s.h.advance(2000); await settle(); assert.equal(s.h.calls.length, 1); const pending = view.reload(); await settle(); assert.equal(s.h.calls.length, 2); s.h.reply(1, s.body()); await pending; view = s.frame(); assert.equal(view.phase, 'READY');
});
test('grant expiry invalidates current receipt and wakes view without new I/O; logout hides current preview before passive cleanup', async t => {
  const s = setup(); t.after(s.h.dispose); const owner = s.client.getApiSession(); s.client.replaceApiSession({ ...owner, scopes: [{ ...owner.scopes[0], expiresAt: new Date(s.h.now + 1000).toISOString() }] }); s.frame(); await settle(); const old = await ready(s); s.h.advance(1000); assert.equal(old.isCurrent(old.data), false); await old.reload(); assert.equal(s.frame().phase, 'SUSPENDED'); assert.equal(s.h.calls.length, 1);
  s.client.replaceApiSession(owner); s.frame(); await settle(); await ready(s); s.client.clearApiSession(); assert.equal(s.render().phase, 'SUSPENDED'); assert.equal(s.render().data, undefined);
});
test('rapid Native events synchronously revoke point-use actions, abort active Signal and fence old429 before foreground render', async t => {
  const s = await start(t); s.emit('background'); s.emit('active'); assert.equal(s.h.calls[0].init.signal.aborted, true); s.h.reply(0, {}, 429, { 'Retry-After': '60' }); await settle(); s.frame(); await settle(); assert.equal(s.h.calls.length, 2); const old = await ready(s); s.emit('background'); s.emit('active'); assert.equal(old.isCurrent(old.data), false); await old.reload(); assert.equal(s.h.calls.length, 2); s.frame(); await settle(); assert.equal(s.h.calls.length, 3); await ready(s);
});
test('15s logical timeout bounds ignored transport and unmount clears subscriptions/timers/authority with no late hook state', async t => {
  const s = await start(t); s.h.advance(15000); await settle(); let view = s.frame(); assert.equal(view.error.status, 408); assert.equal(s.h.calls[0].init.signal.aborted, true); const pending = view.reload(); await settle(); s.h.reply(1, s.body()); await pending; view = s.frame(); s.h.reply(0, s.body()); await settle(); assert.equal(s.frame().data, view.data);
  const held = view.reload(); await settle(); const count = s.h.calls.length, native = s.historical[0]; s.h.dispose(); await held; native('active'); await view.reload(); s.h.reply(count - 1, s.body()); await settle(); assert.equal(view.isCurrent(view.data), false); assert.equal(s.listeners.size, 0); assert.equal(s.h.timers.size, 0); assert.equal(s.h.late, 0); assert.equal(s.h.calls.length, count);
});
test('valid all-occurrence conflict is READY/current with canCreatefalse; actual404/403/parser/network errors never become a successful empty preview', async t => {
  const s = await start(t), body = s.body(); body.occurrences[1] = { ...body.occurrences[1], available: false, reasonCode: 'STAFF_UNAVAILABLE', assignments: [] }; body.canCreate = false; const current = await ready(s, body); assert.equal(current.data.occurrences.length, 3); assert.equal(current.data.canCreate, false); assert.equal(current.isCurrent(current.data), true);
  for (const [payload, status, expected] of [[{}, 404, 404], [{}, 403, 403], [{}, 200, 502]]) { const pending = s.frame().reload(); await settle(); s.h.reply(s.h.calls.length - 1, payload, status); await pending; assert.equal(s.frame().error.status, expected); assert.equal(s.frame().data, undefined); }
  const pending = s.frame().reload(); await settle(); s.h.calls.at(-1).reject(Error('PRIVATE network')); await pending; assert.equal(s.frame().error.status, 0); assert.equal(s.frame().data, undefined);
});
