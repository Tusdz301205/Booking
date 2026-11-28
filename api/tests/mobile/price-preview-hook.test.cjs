const test = require('node:test'), assert = require('node:assert/strict'), { randomUUID } = require('node:crypto');
const { setup } = require('./price-preview-hook-harness.cjs');
const settle = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); await new Promise(resolve => setImmediate(resolve)); };
async function start(t, options) { const s = setup(options); t.after(s.h.dispose); s.frame(); await settle(); return s; }
async function ready(s, body = s.f.quote(), index = s.h.calls.length - 1) { s.h.reply(index, body); await settle(); const view = s.frame(); assert.equal(view.phase, 'READY'); assert.ok(Object.isFrozen(view.data)); return view; }

test('canonical equal inline inputs retain one immutable anonymous POST and Strict replay has one flight', async t => {
  const s = setup(); t.after(s.h.dispose); s.frame(); s.h.restart(); await settle(); assert.equal(s.h.calls.length, 1);
  const call = s.h.calls[0]; assert.equal(call.init.method, 'POST'); assert.equal(call.init.credentials, 'omit'); assert.ok(call.init.signal instanceof AbortSignal);
  for (const key of ['Authorization', 'Cookie', 'Idempotency-Key']) assert.equal(call.init.headers.has(key), false);
  assert.deepEqual(JSON.parse(call.init.body), s.f.input); const view = await ready(s);
  s.input = { selections: [{ quantity: 1, serviceId: s.f.serviceId }], branchId: s.f.branchId }; assert.equal(s.frame().data, view.data); await settle(); assert.equal(s.h.calls.length, 1); assert.equal(s.frame().reload, view.reload);
});

test('mutating caller input starts a new canonical request, masks old quote before effects and fences its reload', async t => {
  const s = await start(t), original = s.h.calls[0].init.body; const old = await ready(s);
  s.input.selections[0].quantity = 2; assert.equal(s.render().data, undefined); s.h.flush(); await settle();
  assert.equal(JSON.parse(original).selections[0].quantity, 1); assert.equal(JSON.parse(s.h.calls[1].init.body).selections[0].quantity, 2);
  await old.reload(); assert.equal(s.h.calls.length, 2); const current = await ready(s, s.f.quote([s.f.line(), s.f.line({ unitOrdinal: 1 })])); assert.equal(current.data.totalEstimatedAmount, '180.00');
});

test('variant, Staff, ordered repeated selections and Combo identity all bind distinct current requests', async t => {
  const s = await start(t); await ready(s);
  const selections = [
    [{ serviceId: s.f.serviceId, variantId: s.f.variantId, quantity: 1 }],
    [{ serviceId: s.f.serviceId, staffId: randomUUID(), quantity: 1 }],
    [{ serviceId: s.f.serviceId, quantity: 1 }, { comboId: s.f.comboId, quantity: 1 }],
    [{ comboId: s.f.comboId, quantity: 1 }, { serviceId: s.f.serviceId, quantity: 1 }],
  ];
  for (const next of selections) { const before = s.h.calls.length; s.input = { branchId: s.f.branchId, selections: next }; assert.equal(s.render().data, undefined); s.h.flush(); await settle(); assert.equal(s.h.calls.length, before + 1); assert.deepEqual(JSON.parse(s.h.calls.at(-1).init.body).selections, next); }
});

test('fresh same-ID caller proof and selection gap prevent old data and captured reload from reviving', async t => {
  const s = await start(t); const old = await ready(s); s.proof = {}; assert.equal(s.render().data, undefined); s.h.flush(); await settle(); await old.reload(); assert.equal(s.h.calls.length, 2); await ready(s);
  const input = s.input; s.input = undefined; assert.equal(s.render().phase, 'SUSPENDED'); s.h.flush(); s.input = input; s.frame(); await settle(); assert.equal(s.h.calls.length, 3); await ready(s);
});

test('undefined proof, disabled and unknown Native state suspend without zero-price or network inference', async t => {
  const s = await start(t); const old = await ready(s);
  for (const key of ['proof', 'enabled']) { if (key === 'proof') s.proof = undefined; else s.enabled = false; const paused = s.frame(); assert.equal(paused.phase, 'SUSPENDED'); assert.equal(paused.data, undefined); await paused.reload(); await old.reload(); assert.equal(s.h.calls.length, 1); }
  s.proof = {}; s.enabled = true; s.emit(null); assert.equal(s.frame().phase, 'SUSPENDED'); await settle(); assert.equal(s.h.calls.length, 1);
  s.emit('active'); s.frame(); await settle(); assert.equal(s.h.calls.length, 2); await ready(s);
});

test('defined invalid input gives explicit400 pre-I/O, including after a valid429 cooldown, then valid input honors it', async t => {
  const s = await start(t); s.h.reply(0, { message: 'TEST ONLY wait' }, 429, { 'Retry-After': '2' }); await settle(); assert.equal(s.frame().error.status, 429);
  const valid = s.input; s.input = { ...valid, selections: [{ serviceId: s.f.serviceId, quantity: 0 }] }; const invalid = s.frame(); assert.equal(invalid.error.status, 400); assert.equal(invalid.data, undefined); await invalid.reload(); assert.equal(s.h.calls.length, 1);
  s.proof = {}; s.input = valid; let view = s.frame(); await settle(); view = s.frame(); assert.equal(view.error.status, 429); assert.equal(s.h.calls.length, 1);
  s.h.advance(2000); await settle(); assert.equal(s.h.calls.length, 1); const pending = view.reload(); await settle(); assert.equal(s.h.calls.length, 2); s.h.reply(1, s.f.quote()); await pending; assert.equal(s.frame().phase, 'READY');
});

test('invalid input while proof absent or disabled stays suspended and cannot bypass source gating', async t => {
  const s = setup(); t.after(s.h.dispose); s.input = { selections: [] }; s.proof = undefined; assert.equal(s.frame().phase, 'SUSPENDED'); await settle(); assert.equal(s.h.calls.length, 0);
  s.proof = {}; s.enabled = false; assert.equal(s.frame().phase, 'SUSPENDED'); s.enabled = true; assert.equal(s.frame().error.status, 400); await settle(); assert.equal(s.h.calls.length, 0);
});

test('rapid Native background-active before commit invalidates old action synchronously and reads fresh once', async t => {
  const s = await start(t); const old = await ready(s); s.emit('background'); s.emit('active'); await old.reload(); assert.equal(s.h.calls.length, 1);
  assert.equal(s.render().data, undefined); s.h.flush(); await settle(); assert.equal(s.h.calls.length, 2); await ready(s); await old.reload(); assert.equal(s.h.calls.length, 2); assert.equal(s.listeners.size, 1);
});

test('Native background before queued dispatch forbids the POST without waiting for React commit', async t => {
  const s = setup(); t.after(s.h.dispose); s.frame(); s.emit('background'); await settle(); assert.equal(s.h.calls.length, 0);
  assert.equal(s.frame().phase, 'SUSPENDED'); s.emit('active'); s.frame(); await settle(); assert.equal(s.h.calls.length, 1); await ready(s);
});

test('Native event synchronously aborts active request; old429 before React commit cannot block the resumed quote', async t => {
  const s = await start(t); s.emit('background'); s.emit('active'); assert.equal(s.h.calls[0].init.signal.aborted, true);
  s.h.reply(0, { message: 'TEST ONLY obsolete wait' }, 429, { 'Retry-After': '60' }); await settle();
  s.frame(); await settle(); assert.equal(s.h.calls.length, 2); await ready(s); assert.equal(s.frame().error, null);
});

test('held obsolete quote cannot replace changed selection or poison its cooldown with late429', async t => {
  const s = await start(t); s.input = { branchId: s.f.branchId, selections: [{ comboId: s.f.comboId, quantity: 1 }] }; s.frame(); await settle(); assert.equal(s.h.calls[0].init.signal.aborted, true);
  const combo = s.f.quote(s.f.component({ final: '75.00', quantity: 2 })); await ready(s, combo, 1); s.h.reply(0, { message: 'TEST ONLY old wait' }, 429, { 'Retry-After': '60' }); await settle(); assert.equal(s.frame().data.totalEstimatedAmount, '150.00');
  const pending = s.frame().reload(); await settle(); assert.equal(s.h.calls.length, 3); s.h.reply(2, combo); await pending; assert.equal(s.frame().phase, 'READY');
});

test('ignored transport abort is logically bounded at15seconds and a current successful retry wins late data', async t => {
  const s = await start(t); s.h.advance(15000); await settle(); let view = s.frame(); assert.equal(view.phase, 'ERROR'); assert.equal(view.data, undefined); assert.equal(s.h.calls[0].init.signal.aborted, true);
  const pending = view.reload(); await settle(); assert.equal(s.h.calls.length, 2); s.h.reply(1, s.f.quote()); await pending; const current = s.frame().data; s.h.reply(0, s.f.quote([], { durationMinutes: 0 })); await settle(); assert.equal(s.frame().data, current); assert.equal(s.h.timers.size, 0);
});

test('actual parser failures, private404 and transport failures stay errors rather than a successful zero quote', async t => {
  const s = await start(t);
  for (const [body, status, expected] of [[s.f.quote([], { durationMinutes: 0 }), 200, 502], [{ message: 'TEST ONLY hidden' }, 404, 404]]) {
    s.h.reply(s.h.calls.length - 1, body, status); await settle(); const view = s.frame(); assert.equal(view.phase, 'ERROR'); assert.equal(view.error.status, expected); assert.equal(view.data, undefined); const retry = view.reload(); await settle(); void retry;
  }
  s.h.calls.at(-1).reject(Error('TEST ONLY transport')); await settle(); assert.equal(s.frame().error.status, 0); assert.equal(s.frame().data, undefined);
});

test('unavailable AppState avoids unsupported subscription; unmount cancels held work and ignores obsolete native events', async t => {
  const absent = setup(); t.after(absent.h.dispose); absent.app.isAvailable = false; absent.frame(); await settle(); assert.equal(absent.listeners.size, 0); await ready(absent);
  const s = await start(t); const native = s.historical[0], old = s.frame(); s.h.dispose(); assert.equal(s.listeners.size, 0); assert.equal(s.h.calls[0].init.signal.aborted, true); s.h.reply(0, s.f.quote()); native('active'); await old.reload(); await settle(); assert.equal(s.h.calls.length, 1); assert.equal(s.h.late, 0); assert.equal(s.h.timers.size, 0);
});
