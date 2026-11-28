const test = require('node:test'), assert = require('node:assert/strict'), { randomUUID } = require('node:crypto');
const { setup, settle } = require('./booking-availability-hook-harness.cjs');
async function start(t) { const s = setup(); t.after(s.h.dispose); s.frame(); await settle(); return s; }
async function ready(s, body = s.f.page(), index = s.h.calls.length - 1) { s.h.reply(index, body); await settle(); const view = s.frame(); assert.equal(view.phase, 'READY'); assert.ok(Object.isFrozen(view.data)); assert.equal(view.isCurrent(view.data), true); return view; }

test('constructor stays pure; canonical equal inline input keeps one actual POST through Strict replay and stable receipt actions', async t => {
  const s = setup(); t.after(s.h.dispose); s.render(); assert.equal(s.h.calls.length, 0); s.h.flush(); s.h.restart(); await settle(); assert.equal(s.h.calls.length, 1); const call = s.h.calls[0]; assert.equal(call.init.method, 'POST'); assert.equal(call.init.credentials, 'omit'); assert.ok(call.init.signal instanceof AbortSignal); assert.deepEqual(JSON.parse(call.init.body), s.f.input); for (const key of ['Authorization', 'Cookie', 'Idempotency-Key']) assert.equal(call.init.headers.has(key), false);
  const current = await ready(s); s.props.input = { date: s.f.input.date, selections: [{ quantity: 1, serviceId: s.f.serviceId }], branchId: s.f.branchId }; const same = s.frame(); await settle(); assert.equal(s.h.calls.length, 1); assert.equal(same.data, current.data); assert.equal(same.reload, current.reload); assert.equal(same.isCurrent, current.isCurrent); assert.equal(same.isCurrent({ ...current.data }), false); assert.equal(same.isCurrent(undefined), false);
});

test('a new date masks old data and revokes its captured receipt/reload during the new render before effects', async t => {
  const s = await start(t), old = await ready(s); s.props.input = { ...s.f.input, date: '2026-10-20' }; const next = s.render(); assert.equal(next.data, undefined); assert.equal(old.isCurrent(old.data), false); await old.reload(); assert.equal(s.h.calls.length, 1); s.h.flush(); await settle(); assert.equal(s.h.calls.length, 2); await ready(s, { ...s.f.page(s.f.proof, []), date: '2026-10-20' }); assert.equal(old.isCurrent(old.data), false);
});

test('old queued dispatch is suppressed as soon as a new date renders, even before the prior resource effect cleans up', async t => {
  const s = setup(); t.after(s.h.dispose); s.frame(); s.props.input = { ...s.f.input, date: '2026-10-20' }; s.render(); await settle(); assert.equal(s.h.calls.length, 0); s.h.flush(); await settle(); assert.equal(s.h.calls.length, 1); assert.equal(JSON.parse(s.h.calls[0].init.body).date, '2026-10-20'); await ready(s, { ...s.f.page(s.f.proof, []), date: '2026-10-20' });
});

test('old429 after a new date render but before passive cleanup cannot poison the new date cooldown', async t => {
  const s = await start(t); s.props.input = { ...s.f.input, date: '2026-10-20' }; s.render(); s.h.reply(0, { message: 'TEST ONLY old wait' }, 429, { 'Retry-After': '60' }); await settle(); s.h.flush(); await settle(); assert.equal(s.h.calls.length, 2); await ready(s, { ...s.f.page(s.f.proof, []), date: '2026-10-20' });
});

test('manual reload synchronously revokes a receipt before React renders and coalesces duplicate calls without a price follow-up', async t => {
  const s = await start(t), old = await ready(s), pending = old.reload(); assert.equal(old.isCurrent(old.data), false); assert.equal(old.reload(), pending); await settle(); assert.equal(s.h.calls.length, 2); s.h.reply(1, s.f.page()); await pending; const current = s.frame(); assert.equal(current.isCurrent(current.data), true); assert.equal(current.isCurrent(old.data), false); assert.ok(s.h.calls.every(call => call.url.endsWith('/bookings/available-slots')));
});

test('fresh same-content quote identity and mutated valid quote contents each create a fresh masked resource', async t => {
  const s = await start(t), old = await ready(s); s.props.quote = JSON.parse(JSON.stringify(s.f.proof)); assert.equal(s.render().data, undefined); s.h.flush(); await settle(); await old.reload(); assert.equal(s.h.calls.length, 2); await ready(s);
  s.props.quote.serverNow = '2026-10-18T12:00:01.000Z'; assert.equal(s.render().data, undefined); s.h.flush(); await settle(); assert.equal(s.h.calls.length, 3); await ready(s);
});

test('changed Staff, Variant, quantity and Combo selections bind distinct current requests and compatible proofs', async t => {
  const s = await start(t); await ready(s);
  const cases = [
    { selections: [{ serviceId: s.f.serviceId, quantity: 1, staffId: randomUUID() }], quote: s.f.proof },
    { selections: [{ serviceId: s.f.serviceId, quantity: 2, variantId: s.f.variantId }], quote: s.f.quote([s.f.line({ variantId: s.f.variantId, variantNameSnapshot: 'TEST ONLY Variant' }), s.f.line({ unitOrdinal: 1, variantId: s.f.variantId, variantNameSnapshot: 'TEST ONLY Variant' })]) },
    { selections: [{ comboId: s.f.comboId, quantity: 1 }], quote: s.f.quote(s.f.component({ quantity: 2 })) },
  ];
  for (const entry of cases) { const before = s.h.calls.length; s.props.input = { ...s.f.input, selections: entry.selections }; s.props.quote = entry.quote; assert.equal(s.render().data, undefined); s.h.flush(); await settle(); assert.equal(s.h.calls.length, before + 1); assert.deepEqual(JSON.parse(s.h.calls.at(-1).init.body).selections, entry.selections); }
});

test('missing input/quote and disabled/background-unknown views suspend without successful zero or dispatched reads', async t => {
  const s = await start(t), old = await ready(s); s.props.quote = undefined; assert.equal(s.frame().phase, 'SUSPENDED'); s.props.quote = s.f.proof; s.props.input = undefined; assert.equal(s.frame().phase, 'SUSPENDED'); s.props.input = s.f.input; s.props.enabled = false; assert.equal(s.frame().phase, 'SUSPENDED'); s.props.enabled = true; s.emit(null); const view = s.frame(); assert.equal(view.phase, 'SUSPENDED'); assert.equal(view.data, undefined); await view.reload(); await old.reload(); assert.equal(old.isCurrent(old.data), false); assert.equal(s.h.calls.length, 1);
  s.emit('active'); s.frame(); await settle(); assert.equal(s.h.calls.length, 2); await ready(s);
});

test('defined invalid request400 or invalid quote409 overrides a remembered429 without I/O, while valid recovery retains cooldown', async t => {
  const s = await start(t); s.h.reply(0, { message: 'TEST ONLY wait' }, 429, { 'Retry-After': '2' }); await settle(); assert.equal(s.frame().error.status, 429);
  s.props.input = { ...s.f.input, date: '2026-02-30' }; let view = s.frame(); assert.equal(view.error.status, 400); await view.reload(); assert.equal(s.h.calls.length, 1);
  s.props.input = s.f.input; s.props.quote = {}; view = s.frame(); assert.equal(view.error.status, 409); await view.reload(); assert.equal(s.h.calls.length, 1); s.props.quote = null; assert.equal(s.frame().error.status, 409);
  s.props.quote = s.f.proof; view = s.frame(); await settle(); view = s.frame(); assert.equal(view.error.status, 429); assert.equal(view.data, undefined); s.h.advance(2000); await settle(); assert.equal(s.h.calls.length, 1); const pending = view.reload(); await settle(); s.h.reply(1, s.f.page()); await pending; assert.equal(s.frame().phase, 'READY');
});

test('invalid defined data is gated by missing source/disabled, rather than starting a request or authorizing a receipt', async t => {
  const s = setup(); t.after(s.h.dispose); s.props.input = null; s.props.quote = undefined; assert.equal(s.frame().phase, 'SUSPENDED'); s.props.quote = s.f.proof; s.props.enabled = false; assert.equal(s.frame().phase, 'SUSPENDED'); s.props.enabled = true; const view = s.frame(); assert.equal(view.error.status, 400); assert.equal(view.isCurrent(undefined), false); await settle(); assert.equal(s.h.calls.length, 0);
});

test('Native event before queued dispatch prevents a POST without waiting for React cleanup', async t => {
  const s = setup(); t.after(s.h.dispose); s.frame(); s.emit('background'); await settle(); assert.equal(s.h.calls.length, 0); assert.equal(s.frame().phase, 'SUSPENDED'); s.emit('active'); s.frame(); await settle(); assert.equal(s.h.calls.length, 1); await ready(s);
});

test('rapid Native cycle immediately revokes ready receipt/reload and revalidates exactly once without reviving old authority', async t => {
  const s = await start(t), old = await ready(s); s.emit('background'); s.emit('active'); assert.equal(old.isCurrent(old.data), false); await old.reload(); assert.equal(s.h.calls.length, 1); assert.equal(s.render().data, undefined); s.h.flush(); await settle(); assert.equal(s.h.calls.length, 2); await ready(s); assert.equal(old.isCurrent(old.data), false); assert.equal(s.listeners.size, 1);
});

test('pending Native signal aborts synchronously and obsolete429 before React commit cannot block fresh availability', async t => {
  const s = await start(t); s.emit('background'); s.emit('active'); assert.equal(s.h.calls[0].init.signal.aborted, true); s.h.reply(0, { message: 'TEST ONLY obsolete wait' }, 429, { 'Retry-After': '60' }); await settle(); s.frame(); await settle(); assert.equal(s.h.calls.length, 2); await ready(s);
});

test('held old date body cannot replace a newer successful empty receipt; identity check does not pretend empty is a selected slot', async t => {
  const s = await start(t); s.props.input = { ...s.f.input, date: '2026-10-20' }; s.frame(); await settle(); assert.equal(s.h.calls[0].init.signal.aborted, true); const current = await ready(s, { ...s.f.page(s.f.proof, []), date: '2026-10-20' }, 1); assert.equal(current.data.slots.length, 0); assert.equal(current.isCurrent(current.data), true);
  s.h.reply(0, s.f.page()); await settle(); assert.equal(s.frame().data, current.data); assert.equal(s.h.calls.length, 2);
});

test('15second logical deadline settles ignored abort; a retry wins late data and current errors never authorize old receipts', async t => {
  const s = await start(t); s.h.advance(15000); await settle(); let view = s.frame(); assert.equal(view.phase, 'ERROR'); assert.equal(view.error.status, 408); assert.equal(view.isCurrent(undefined), false); assert.equal(s.h.calls[0].init.signal.aborted, true); const pending = view.reload(); await settle(); s.h.reply(1, s.f.page()); await pending; const receipt = s.frame().data; s.h.reply(0, s.f.page()); await settle(); assert.equal(s.frame().data, receipt);
  const failed = s.frame().reload(); assert.equal(view.isCurrent(receipt), false); await settle(); s.h.reply(2, { message: 'TEST ONLY hidden' }, 404); await failed; view = s.frame(); assert.equal(view.error.status, 404); assert.equal(view.data, undefined); assert.equal(view.isCurrent(receipt), false); assert.equal(s.h.timers.size, 0);
});

test('invalid server data stays502 and transport failure stays0 rather than a false empty grid', async t => {
  const s = await start(t); s.h.reply(0, { ...s.f.page(), timezone: 'UTC' }); await settle(); let view = s.frame(); assert.equal(view.error.status, 502); assert.equal(view.data, undefined); const pending = view.reload(); await settle(); s.h.calls[1].reject(Error('TEST ONLY transport')); await pending; view = s.frame(); assert.equal(view.error.status, 0); assert.equal(view.data, undefined);
});

test('unavailable AppState avoids subscription; unmount while held aborts, removes Native events and revokes receipt guards/reloads', async t => {
  const absent = setup(); t.after(absent.h.dispose); absent.app.isAvailable = false; absent.frame(); await settle(); assert.equal(absent.listeners.size, 0); await ready(absent);
  const s = await start(t), old = await ready(s), native = s.historical[0], pending = old.reload(); await settle(); s.h.dispose(); assert.equal(s.h.calls[1].init.signal.aborted, true); assert.equal(s.listeners.size, 0); assert.equal(old.isCurrent(old.data), false); s.h.reply(1, s.f.page()); native('active'); await old.reload(); await pending; await settle(); assert.equal(s.h.calls.length, 2); assert.equal(s.h.late, 0); assert.equal(s.h.timers.size, 0);
});
