const { test } = require('node:test'), assert = require('node:assert/strict');
const { setup, settle } = require('./reschedule-slots-hook-harness.cjs'), { session } = require('./booking-create-harness.cjs');
async function start(t, options) { const s = setup(options); t.after(s.h.dispose); s.frame(); await settle(); return s; }
async function ready(s, body = s.body(), index = s.h.calls.length - 1) { s.h.reply(index, body); await settle(); const view = s.frame(); assert.equal(view.phase, 'READY'); assert.equal(view.isCurrent(view.data), true); return view; }

test('pure constructor and stable inline source perform one private GET through Strict replay; exact receipt-slot identity required', async t => {
  const s = setup(); t.after(s.h.dispose); s.render(); assert.equal(s.h.calls.length, 0); s.h.flush(); s.h.restart(); await settle(); assert.equal(s.h.calls.length, 1);
  const view = await ready(s); assert.equal(s.h.calls[0].init.method, 'GET'); assert.equal(s.h.calls[0].init.headers.get('Authorization'), 'Bearer TEST ONLY ACCESS'); assert.equal(s.h.calls[0].init.credentials, 'omit'); assert.equal(view.canSelect(view.data, view.slots[0]), true); assert.equal(view.canSelect(view.data, { ...view.slots[0] }), false); assert.equal(view.isCurrent({ ...view.data }), false);
  s.props.source = { ...s.source }; const same = s.frame(); await settle(); assert.equal(same.data, view.data); assert.equal(same.reload, view.reload); assert.equal(s.h.calls.length, 1);
});
test('new date masks data and revokes old actions during render; queued obsolete date cannot dispatch before cleanup', async t => {
  const s = await start(t), old = await ready(s); s.props.date = '2062-01-04'; assert.equal(s.render().data, undefined); assert.equal(old.isCurrent(old.data), false); assert.equal(old.canSelect(old.data, old.slots[0]), false); await old.reload(); assert.equal(s.h.calls.length, 1); s.h.flush(); await settle(); assert.equal(s.h.calls.length, 2); await ready(s);
  const q = setup(); t.after(q.h.dispose); q.frame(); q.props.date = '2062-01-04'; q.render(); await settle(); assert.equal(q.h.calls.length, 0); q.h.flush(); await settle(); assert.equal(q.h.calls.length, 1); assert.equal(new URL(q.h.calls[0].url).searchParams.get('date'), q.props.date);
});
test('parent receipt withdrawal prevents queued dispatch and held-success publication and revokes point-use selection without child render', async t => {
  const q = setup(); t.after(q.h.dispose); q.frame(); q.revokeParent(); await settle(); assert.equal(q.h.calls.length, 0); assert.equal(q.frame().phase, 'SUSPENDED');
  const s = await start(t); s.revokeParent(); s.h.reply(0, s.body()); await settle(); const hidden = s.frame(); assert.equal(hidden.phase, 'SUSPENDED'); assert.equal(hidden.data, undefined);
  const r = await start(t), old = await ready(r); r.revokeParent(); assert.equal(old.isCurrent(old.data), false); assert.equal(old.canSelect(old.data, old.slots[0]), false); await old.reload(); assert.equal(r.h.calls.length, 1);
});
test('same Booking/version new purchased receipt or parent guard function requires fresh slot read and old response cannot win', async t => {
  const s = await start(t), old = await ready(s); s.props.source = { ...s.source, booking: { ...s.booking } }; assert.equal(s.render().data, undefined); assert.equal(old.isCurrent(old.data), false); s.h.flush(); await settle(); const current = await ready(s);
  s.props.source = { ...s.props.source, isCurrent: () => true }; assert.equal(s.render().data, undefined); assert.equal(current.isCurrent(current.data), false); s.h.flush(); await settle(); assert.equal(s.h.calls.length, 3); await ready(s);
});
test('render freezes validated purchased receipt before queued dispatch; mutation cannot retarget version or Staff', async t => {
  const s = setup(); t.after(s.h.dispose); s.frame(); const version = s.booking.version; s.booking.version++; await settle(); assert.equal(new URL(s.h.calls[0].url).searchParams.get('expectedBookingVersion'), String(version)); s.h.reply(0, { ...s.body(), bookingVersion: version }); await settle(); assert.equal(s.render().data, undefined); s.h.flush(); await settle(); assert.equal(new URL(s.h.calls[1].url).searchParams.get('expectedBookingVersion'), String(version + 1));
});
test('Guest, missing source/date, disabled and invalid parent proof do not dispatch; strict invalid date400/proof409 remain distinct', async t => {
  const guest = setup({ guest: true }); t.after(guest.h.dispose); assert.equal(guest.frame().phase, 'SUSPENDED'); await settle(); assert.equal(guest.h.calls.length, 0);
  const s = setup(); t.after(s.h.dispose); s.props.source = undefined; assert.equal(s.frame().phase, 'SUSPENDED'); s.props.source = s.source; s.props.date = undefined; assert.equal(s.frame().phase, 'SUSPENDED'); s.props.date = '2062-02-30'; s.props.enabled = false; assert.equal(s.frame().phase, 'SUSPENDED'); s.props.enabled = true; assert.equal(s.frame().error.status, 400); s.props.date = '2062-01-03'; s.props.source = { ...s.source, booking: {} }; assert.equal(s.frame().error.status, 409); await settle(); assert.equal(s.h.calls.length, 0);
});
test('reauth and Native cycles revoke receipts immediately and abort held responses, including obsolete429 without fresh cooldown', async t => {
  for (const race of ['reauth', 'native']) {
    const s = await start(t), old = await ready(s); if (race === 'reauth') s.client.replaceApiSession(session()); else { s.emit('background'); s.emit('active'); } assert.equal(old.isCurrent(old.data), false); await old.reload(); assert.equal(s.h.calls.length, 1); s.frame(); await settle(); assert.equal(s.h.calls.length, 2);
    if (race === 'reauth') s.client.replaceApiSession(session()); else { s.emit('background'); s.emit('active'); } s.h.reply(1, { message: 'PRIVATE obsolete429' }, 429, { 'Retry-After': '60' }); await settle(); s.frame(); await settle(); assert.equal(s.h.calls.length, 3); await ready(s); assert.equal(s.listeners.size, 1);
  }
});
test('current grant expiration masks data and disables old callbacks before rerender; held429 cannot leak private cooldown', async t => {
  const s = setup(); t.after(s.h.dispose); const owner = session(); owner.scopes[0].expiresAt = new Date(s.h.now + 10).toISOString(); s.client.replaceApiSession(owner); s.frame(); await settle(); const old = await ready(s); s.h.advance(10); assert.equal(old.isCurrent(old.data), false); assert.equal(old.canSelect(old.data, old.slots[0]), false); assert.equal(s.frame().phase, 'SUSPENDED'); assert.equal(s.h.calls.length, 1);
  const p = setup(); t.after(p.h.dispose); const expiring = session(); expiring.scopes[0].expiresAt = new Date(p.h.now + 10).toISOString(); p.client.replaceApiSession(expiring); p.frame(); await settle(); p.h.advance(10); p.h.reply(0, { message: 'PRIVATE expired429' }, 429, { 'Retry-After': '60' }); await settle(); assert.equal(p.frame().data, undefined); p.client.replaceApiSession(session()); p.frame(); await settle(); assert.equal(p.h.calls.length, 2); await ready(p);
});
test('known route429 survives date/purchased-proof/owner changes and invalid-input views without extending to fake empty', async t => {
  const s = await start(t); s.h.reply(0, { message: 'TEST ONLY wait' }, 429, { 'Retry-After': '2' }); await settle(); assert.equal(s.frame().error.status, 429); s.props.date = '2062-02-30'; assert.equal(s.frame().error.status, 400); s.props.date = '2062-01-04'; s.props.source = { ...s.source, booking: { ...s.booking } }; s.client.replaceApiSession(session()); s.frame(); await settle(); let view = s.frame(); assert.equal(view.error.status, 429); assert.equal(s.h.calls.length, 1); await view.reload(); assert.equal(s.h.calls.length, 1); s.h.advance(2000); const pending = view.reload(); await settle(); assert.equal(s.h.calls.length, 2); s.h.reply(1, s.body()); await pending; assert.equal(s.frame().phase, 'READY');
});
test('logical15second deadline settles ignored abort; next receipt wins late bodies and no old authority survives reload', async t => {
  const s = await start(t); s.h.advance(15000); await settle(); const failed = s.frame(); assert.equal(failed.error.status, 408); assert.equal(s.h.calls[0].init.signal.aborted, true); const pending = failed.reload(); await settle(); const current = await ready(s, s.body(), 1); await pending; s.h.reply(0, s.body()); await settle(); assert.equal(s.frame().data, current.data); const again = current.reload(); assert.equal(current.canSelect(current.data, current.slots[0]), false); await settle(); s.h.reply(2, { message: 'TEST ONLY changed' }, 409); await again; assert.equal(s.frame().error.status, 409); assert.equal(s.frame().slots, undefined);
});
test('conservative request round-trip and exact future boundary remove elapsed starts without modifying captured receipt', async t => {
  let mono = 100; const s = await start(t, { monotonic: () => mono }), body = s.body(); body.serverNow = new Date(Date.parse(body.slots[0].start) - 2000).toISOString(); mono = 600; const old = await ready(s, body); assert.equal(old.expiredSlotCount, 0); assert.equal(old.estimatedServerTime, Date.parse(body.serverNow) + 500); assert.equal(old.canSelect(old.data, old.slots[0]), true);
  mono = 2100; assert.equal(old.canSelect(old.data, old.slots[0]), false); const view = s.frame(); assert.equal(view.expiredSlotCount, 1); assert.equal(view.slots[0], view.data.slots[1]); assert.equal(view.data.slots.length, 2);
});
test('unknown or rolled-back monotonic clock cannot select, never becomes successful empty and requires fresh receipt to recover', async t => {
  let mono = 100; const s = await start(t, { monotonic: () => mono }), current = await ready(s); mono = 90; assert.equal(current.canSelect(current.data, current.slots[0]), false); let view = s.frame(); assert.equal(view.slotTime, 'UNKNOWN'); assert.equal(view.slots, undefined); mono = 200; assert.equal(current.canSelect(current.data, current.slots[0]), false); const pending = view.reload(); await settle(); s.h.reply(1, s.body()); await pending; view = s.frame(); assert.equal(view.slotTime, 'KNOWN'); assert.equal(view.canSelect(view.data, view.slots[0]), true);
  const absent = await start(t, { monotonic: () => NaN }), unknown = await ready(absent); assert.equal(unknown.slotTime, 'UNKNOWN'); assert.equal(unknown.canSelect(unknown.data, unknown.data.slots[0]), false); assert.equal(unknown.slots, undefined);
});
test('automatic slot-boundary timers remove starts exactly on expiry and distinguish all elapsed from a genuinely empty receipt', async t => {
  const s = await start(t), body = s.body(); body.serverNow = new Date(Date.parse(body.slots[0].start) - 2000).toISOString(); const first = await ready(s, body); s.h.advance(1999); assert.equal(first.canSelect(first.data, first.slots[0]), true); s.h.advance(1); let view = s.frame(); assert.equal(view.expiredSlotCount, 1); assert.equal(view.slots.length, 1); assert.equal(view.canSelect(view.data, first.slots[0]), false); s.h.advance(30 * 60000); view = s.frame(); assert.equal(view.slotTime, 'KNOWN'); assert.equal(view.expiredSlotCount, 2); assert.equal(view.slots.length, 0); assert.equal(view.data.slots.length, 2); assert.equal(view.nextDelayMs, null); assert.equal(s.h.timers.size, 0); assert.equal(s.booking.status, 'PENDING');
});
test('empty valid receipt proves no current starts, malformed502 and network0 stay explicit; timers never complete a Booking', async t => {
  const s = await start(t), zero = await ready(s, s.body([])); assert.equal(zero.slotTime, 'KNOWN'); assert.equal(zero.slots.length, 0); assert.equal(zero.expiredSlotCount, 0); assert.equal(zero.canSelect(zero.data, undefined), false);
  const reload = zero.reload(); await settle(); s.h.reply(1, { ...s.body(), timezone: 'UTC' }); await reload; assert.equal(s.frame().error.status, 502); const offline = s.frame().reload(); await settle(); s.h.calls[2].reject(Error('PRIVATE network')); await offline; assert.equal(s.frame().error.status, 0); assert.equal(s.frame().slots, undefined); assert.equal(s.booking.status, 'PENDING');
});
test('unavailable AppState avoids subscription; unmount aborts and releases timers/listeners without late publication or revived actions', async t => {
  const absent = setup(); t.after(absent.h.dispose); absent.app.isAvailable = false; absent.frame(); await settle(); assert.equal(absent.listeners.size, 0); await ready(absent);
  const s = await start(t), old = await ready(s), priorNative = s.historical[0], pending = old.reload(); await settle(); s.h.dispose(); assert.equal(s.h.calls[1].init.signal.aborted, true); assert.equal(s.listeners.size, 0); assert.equal(s.h.timers.size, 0); assert.equal(old.isCurrent(old.data), false); s.h.reply(1, s.body()); priorNative('active'); await pending; await old.reload(); await settle(); assert.equal(s.h.calls.length, 2); assert.equal(s.h.late, 0);
});
