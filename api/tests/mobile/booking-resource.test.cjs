const { test } = require('node:test'), assert = require('node:assert/strict'), { randomUUID } = require('node:crypto');
const { setup } = require('./booking-resource-harness.cjs'), { session } = require('./booking-create-harness.cjs');
const settle = async () => { for (let n = 0; n < 12; n++) await Promise.resolve(); await new Promise(resolve => setImmediate(resolve)); };
async function start(t, options) { const s = setup(options); t.after(s.h.dispose); s.frame(); await settle(); return s; }
async function ready(s, body = s.body()) { s.h.reply(s.h.calls.length - 1, body); await settle(); const view = s.frame(); assert.equal(view.phase, 'READY'); assert.equal(view.isCurrent(view.data), true); return view; }
const kinds = s => [{ kind: 'bookings' }, { kind: 'booking', id: s.booking.id }, { kind: 'history', id: s.booking.id }, { kind: 'plans' }, { kind: 'plan', id: s.recurring.id }];

test('all five known private GETs dispatch one current bounded read with exact DTO, no key/cookies/catalogue fanout or mutation; Strict replay restarts cleanly', async t => {
  for (let index = 0; index < 5; index++) { const s = setup(); t.after(s.h.dispose); s.props.input = kinds(s)[index]; s.frame(); s.h.restart(); await settle(); assert.equal(s.h.calls.length, 1); const call = s.h.calls[0]; assert.equal(call.init.method, 'GET'); assert.equal(call.init.credentials, 'omit'); assert.equal(call.init.headers.get('Authorization'), 'Bearer TEST ONLY ACCESS'); assert.equal(call.init.headers.has('Idempotency-Key'), false); assert.equal(call.init.headers.has('Cookie'), false); assert.ok(call.init.signal instanceof AbortSignal);
    const view = await ready(s); assert.equal(Object.isFrozen(view.data), true); assert.equal(view.isCurrent({ ...view.data }), false); s.h.dispose(); }
});
test('canonical inline defaults/UUID case/query order retain same receipt and reload; direct owned deep links need no prior list proof', async t => {
  const s = await start(t), old = await ready(s); s.props.input = { id: s.booking.id.toUpperCase(), kind: 'booking' }; assert.equal(s.frame().data, old.data); assert.equal(s.frame().reload, old.reload); await settle(); assert.equal(s.h.calls.length, 1);
  s.props.input = { kind: 'bookings' }; s.frame(); await settle(); const list = await ready(s); s.props.input = { query: { tab: 'upcoming', limit: 20, page: 1 }, kind: 'bookings' }; assert.equal(s.frame().data, list.data); await settle(); assert.equal(s.h.calls.length, 2);
});
test('kind/ID/page/tab/status query switches hide previous result during render and preserve each actual response type', async t => {
  const s = await start(t); let old = await ready(s);
  for (const input of [{ kind: 'booking', id: randomUUID() }, { kind: 'history', id: s.booking.id, query: { page: 2, limit: 1 } }, { kind: 'bookings', query: { tab: 'all' } }, { kind: 'plans', query: { status: 'PAUSED', limit: 1 } }, { kind: 'plan', id: s.recurring.id }]) {
    const count = s.h.calls.length; s.props.input = input; assert.equal(s.render().data, undefined); assert.equal(old.isCurrent(old.data), false); s.h.flush(); await settle(); assert.equal(s.h.calls.length, count + 1); old = await ready(s);
  }
});
test('manual reload immediately revokes exact READY receipt and coalesces callers without waiting for render', async t => {
  const s = await start(t), old = await ready(s), pending = old.reload(); assert.equal(old.isCurrent(old.data), false); assert.equal(old.reload(), pending); await settle(); assert.equal(s.h.calls.length, 2); s.h.reply(1, s.body()); await pending; assert.equal(s.frame().phase, 'READY');
});
const changes = {
  request: s => { s.props.input = { ...s.props.input, id: randomUUID() }; },
  kind: s => { s.props.input = { kind: 'plan', id: s.recurring.id }; },
  proof: s => { s.props.proof = {}; },
  disabled: s => { s.props.enabled = false; },
  lease: s => { s.client.replaceApiSession(session()); },
};
for (const [kind, change] of Object.entries(changes)) {
  test(`${kind} render fences queued private GET before passive cleanup`, async t => {
    const s = setup(); t.after(s.h.dispose); s.frame(); change(s); s.render(); await settle(); assert.equal(s.h.calls.length, 0); s.h.flush(); await settle(); assert.equal(s.h.calls.length, kind === 'disabled' ? 0 : 1);
  });
  test(`${kind} render revokes captured reload and receipt before passive cleanup`, async t => {
    const s = await start(t), old = await ready(s); change(s); assert.equal(s.render().data, undefined); assert.equal(old.isCurrent(old.data), false); await old.reload(); assert.equal(s.h.calls.length, 1); s.h.flush();
  });
  test(`${kind} obsolete429 released before passive cleanup cannot poison new private view`, async t => {
    const s = await start(t); change(s); s.render(); s.h.reply(0, {}, 429, { 'Retry-After': '60' }); await settle(); s.h.flush(); await settle(); if (kind === 'disabled') { s.props.enabled = true; s.frame(); await settle(); }
    assert.equal(s.h.calls.length, 2); assert.equal((await ready(s)).error, null);
  });
}
test('Guest/undefined request/disabled/unknown Native suspend without private data or false errors, current Customer login can load directly', async t => {
  const s = setup({ guest: true }); t.after(s.h.dispose); assert.equal(s.frame().phase, 'SUSPENDED'); await settle(); assert.equal(s.h.calls.length, 0); s.client.replaceApiSession(session()); s.frame(); await settle(); const old = await ready(s);
  s.props.input = undefined; let view = s.frame(); assert.equal(view.phase, 'SUSPENDED'); assert.equal(view.data, undefined); assert.equal(view.error, null); await old.reload(); s.props.input = { kind: 'booking', id: s.booking.id }; s.emit(null); view = s.frame(); assert.equal(view.phase, 'SUSPENDED'); await settle(); assert.equal(s.h.calls.length, 1);
});
test('authorized invalid kind/fields/filter/ID/page get400 before I/O; missing inputs stay suspended even after known429', async t => {
  const s = await start(t); s.h.reply(0, {}, 429, { 'Retry-After': '60' }); await settle(); assert.equal(s.frame().error.status, 429);
  for (const input of [null, {}, { kind: 'cancel', id: s.booking.id }, { kind: 'booking', id: 'bad' }, { kind: 'plan', id: s.recurring.id, customerId: randomUUID() }, { kind: 'bookings', query: { customerId: randomUUID() } }, { kind: 'history', id: s.booking.id, query: { limit: 101 } }, { kind: 'plans', query: { status: 'CREATING' } }]) { s.props.input = input; const view = s.frame(); assert.equal(view.error.status, 400); assert.equal(view.data, undefined); await view.reload(); await settle(); assert.equal(s.h.calls.length, 1); }
  s.props.input = undefined; assert.equal(s.frame().phase, 'SUSPENDED'); assert.equal(s.frame().error, null);
});
test('known429 survives ID/proof/owner changes and route roundtrip, does not spread to another GET bucket, and never auto-sends at expiry', async t => {
  const s = await start(t); s.h.reply(0, {}, 429, { 'Retry-After': '2' }); await settle(); assert.equal(s.frame().error.status, 429);
  s.props.input = { kind: 'booking', id: randomUUID() }; s.props.proof = {}; s.client.replaceApiSession(session()); s.frame(); await settle(); assert.equal(s.frame().error.status, 429); assert.equal(s.h.calls.length, 1);
  s.props.input = { kind: 'plan', id: s.recurring.id }; s.frame(); await settle(); assert.equal(s.h.calls.length, 2); await ready(s);
  s.props.input = { kind: 'booking', id: s.booking.id }; s.frame(); await settle(); const blocked = s.frame(); assert.equal(blocked.error.status, 429); assert.equal(s.h.calls.length, 2); s.h.advance(2000); await settle(); assert.equal(s.h.calls.length, 2);
  const pending = blocked.reload(); await settle(); assert.equal(s.h.calls.length, 3); s.h.reply(2, s.body()); await pending; assert.equal(s.frame().phase, 'READY');
});
test('grant expiry revokes point-use and wakes hidden private view without GET; bounded long-expiry timer and logout cleanup remain safe', async t => {
  const s = setup(); t.after(s.h.dispose); const owner = s.client.getApiSession(); s.client.replaceApiSession({ ...owner, scopes: [{ ...owner.scopes[0], expiresAt: new Date(s.h.now + 1000).toISOString() }] }); s.frame(); await settle(); const old = await ready(s);
  s.h.advance(1000); assert.equal(old.isCurrent(old.data), false); await old.reload(); assert.equal(s.frame().phase, 'SUSPENDED'); assert.equal(s.h.calls.length, 1);
  s.client.replaceApiSession({ ...owner, scopes: [{ ...owner.scopes[0], expiresAt: new Date(s.h.now + 2147483648).toISOString() }] }); s.frame(); await settle(); await ready(s); assert.ok([...s.h.timers.values()].every(timer => timer.at - s.h.now <= 2147483647));
  s.client.clearApiSession(); assert.equal(s.render().phase, 'SUSPENDED'); assert.equal(s.render().data, undefined);
});
test('rapid Native cycles synchronously abort private GET and old point-use before render; stale429 cannot block foreground view', async t => {
  const s = await start(t); s.emit('background'); s.emit('active'); assert.equal(s.h.calls[0].init.signal.aborted, true); s.h.reply(0, {}, 429, { 'Retry-After': '60' }); await settle(); s.frame(); await settle(); assert.equal(s.h.calls.length, 2); const old = await ready(s);
  s.emit('background'); s.emit('active'); assert.equal(old.isCurrent(old.data), false); await old.reload(); assert.equal(s.h.calls.length, 2); s.frame(); await settle(); assert.equal(s.h.calls.length, 3); await ready(s);
});
test('15s logical deadline bounds ignored transport, late old data cannot replace new receipt and unmount settles work/listeners/timers', async t => {
  const s = await start(t); s.h.advance(15000); await settle(); let view = s.frame(); assert.equal(view.error.status, 408); assert.equal(s.h.calls[0].init.signal.aborted, true);
  const pending = view.reload(); await settle(); s.h.reply(1, s.body()); await pending; view = s.frame(); s.h.reply(0, s.body()); await settle(); assert.equal(s.frame().data, view.data);
  const held = view.reload(); await settle(); const count = s.h.calls.length, native = s.historical[0]; s.h.dispose(); await held; native('active'); await view.reload(); s.h.reply(count - 1, s.body()); await settle(); assert.equal(view.isCurrent(view.data), false); assert.equal(s.listeners.size, 0); assert.equal(s.h.timers.size, 0); assert.equal(s.h.late, 0); assert.equal(s.h.calls.length, count);
});
test('server404/403/parser/network remain explicit read failures without fabricated empty data or mutation retry', async t => {
  const s = await start(t); await ready(s);
  for (const [payload, status, expected] of [[{}, 404, 404], [{}, 403, 403], [{}, 200, 502]]) { const pending = s.frame().reload(); await settle(); s.h.reply(s.h.calls.length - 1, payload, status); await pending; const view = s.frame(); assert.equal(view.error.status, expected); assert.equal(view.data, undefined); }
  const pending = s.frame().reload(); await settle(); s.h.calls.at(-1).reject(Error('PRIVATE network')); await pending; assert.equal(s.frame().error.status, 0); assert.equal(s.frame().data, undefined); assert.ok(s.h.calls.every(call => call.init.method === 'GET'));
});
