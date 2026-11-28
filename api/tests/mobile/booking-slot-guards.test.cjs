const test = require('node:test'), assert = require('node:assert/strict');
const { setup, settle } = require('./booking-availability-hook-harness.cjs');
function near(s) { const body = s.f.page(); body.serverNow = new Date(Date.parse(body.slots[0].start) - 2000).toISOString(); return body; }
function withClock() { const state = { bad: false, offset: 0 }; let s; s = setup({ monotonic: () => state.bad ? NaN : s.h.now + state.offset }); return { ...s, state }; }
async function start(t, s = withClock()) { t.after(s.h.dispose); s.frame(); await settle(); return s; }
async function ready(s, body = near(s)) { s.h.reply(s.h.calls.length - 1, body); await settle(); const view = s.frame(); assert.equal(view.phase, 'READY'); return view; }

test('current receipt plus exact current slot membership is required; clones and old/manual-reloading receipts cannot authorize selection', async t => {
  const s = await start(t), view = await ready(s), slot = view.data.slots[0]; assert.equal(view.slotTime, 'KNOWN'); assert.equal(view.slots.length, 2); assert.equal(view.canSelect(view.data, slot), true); assert.equal(view.canSelect(view.data, { ...slot }), false); assert.equal(view.canSelect({ ...view.data }, slot), false); assert.equal(view.canSelect(view.data, undefined), false);
  const pending = view.reload(); assert.equal(view.canSelect(view.data, slot), false); await settle(); const current = await ready(s); await pending; assert.equal(current.canSelect(view.data, slot), false); assert.equal(current.canSelect(current.data, current.data.slots[0]), true);
});

test('expiry timers filter partial and all elapsed slots without extra I/O or confusing genuine empty', async t => {
  const s = await start(t), view = await ready(s); assert.equal(s.h.timers.size, 1); s.h.advance(1999); assert.equal(view.canSelect(view.data, view.data.slots[0]), true); s.h.advance(1); assert.equal(view.canSelect(view.data, view.data.slots[0]), false); let current = s.frame(); assert.equal(current.slots.length, 1); assert.equal(current.expiredSlotCount, 1); assert.equal(current.data.slots.length, 2); assert.equal(s.h.calls.length, 1);
  s.h.advance(3600000); current = s.frame(); assert.equal(current.slots.length, 0); assert.equal(current.expiredSlotCount, 2); assert.equal(current.slotTime, 'KNOWN'); assert.equal(s.h.timers.size, 0); assert.equal(s.h.calls.length, 1);
  const pending = current.reload(); await settle(); const body = s.f.page(s.f.proof, []); body.serverNow = new Date(Date.parse(near(s).serverNow) + 3602000).toISOString(); const empty = await ready(s, body); await pending; assert.equal(empty.slots.length, 0); assert.equal(empty.expiredSlotCount, 0); assert.equal(empty.isCurrent(empty.data), true);
});

test('request-start capture counts a genuinely held body delay, so an already elapsed slot is never selectable on arrival', async t => {
  const s = await start(t); s.h.advance(3000); const view = await ready(s); assert.equal(view.slotTime, 'KNOWN'); assert.equal(view.expiredSlotCount, 1); assert.equal(view.slots.length, 1); assert.equal(view.canSelect(view.data, view.data.slots[0]), false); assert.equal(s.h.calls.length, 1);
});

test('observed rollback stays unknown through3000-to500-to4000 and explicit fresh data recovers without reviving the old receipt', async t => {
  const s = await start(t), view = await ready(s), first = view.data.slots[0]; s.state.offset = 3000; assert.equal(view.canSelect(view.data, first), false); assert.equal(s.frame().expiredSlotCount, 1); s.state.offset = 500; assert.equal(view.canSelect(view.data, first), false); let current = s.frame(); assert.equal(current.slotTime, 'UNKNOWN'); assert.equal(current.slots, undefined); assert.equal(current.expiredSlotCount, null); assert.equal(s.h.timers.size, 0); s.state.offset = 4000; assert.equal(view.canSelect(view.data, view.data.slots[1]), false); assert.equal(s.frame().slotTime, 'UNKNOWN');
  const pending = current.reload(); await settle(); const fresh = near(s); fresh.serverNow = new Date(Date.parse(fresh.serverNow) + 4000).toISOString(); fresh.slots = fresh.slots.slice(1); current = await ready(s, fresh); await pending; assert.equal(current.slotTime, 'KNOWN'); assert.equal(current.canSelect(current.data, current.data.slots[0]), true); assert.equal(view.canSelect(view.data, first), false); assert.equal(s.h.calls.length, 2);
});

test('missing request-start clock remains unknown after recovery until a fresh read, without false zero or automatic network', async t => {
  const s = withClock(); s.state.bad = true; await start(t, s); let view = await ready(s); assert.equal(view.slotTime, 'UNKNOWN'); assert.equal(view.slots, undefined); assert.equal(view.expiredSlotCount, null); assert.equal(view.data.slots.length, 2); assert.equal(view.isCurrent(view.data), true); assert.equal(view.canSelect(view.data, view.data.slots[0]), false); assert.equal(s.h.timers.size, 0); s.state.bad = false; assert.equal(s.frame().slotTime, 'UNKNOWN'); assert.equal(s.h.calls.length, 1); const pending = view.reload(); await settle(); view = await ready(s); await pending; assert.equal(view.slotTime, 'KNOWN'); assert.equal(view.slots.length, 2);
});

test('long future starts use capped Native timers and cleanup; timer refresh never performs network reads', async t => {
  const s = withClock(); s.props.input = { ...s.f.input, date: '2026-11-19' }; await start(t, s); const body = s.f.page(s.f.proof, ['2026-11-19T01:15:00.000Z']); body.date = '2026-11-19'; let view = await ready(s, body); assert.equal(view.slots.length, 1); assert.equal([...s.h.timers.values()][0].at - s.h.now, 2147483647); s.h.advance(2147483647); view = s.frame(); assert.equal(view.slots.length, 1); assert.equal(s.h.calls.length, 1); assert.ok([...s.h.timers.values()][0].at - s.h.now <= 2147483647);
  s.emit('background'); assert.equal(view.canSelect(view.data, view.data.slots[0]), false); const hidden = s.frame(); assert.equal(hidden.slotTime, 'UNAVAILABLE'); assert.equal(hidden.slots, undefined); assert.equal(s.h.timers.size, 0);
});

test('new render, Native transitions and unmount revoke all captured slot guards and clear expiry timers without late state', async t => {
  const s = await start(t), old = await ready(s); s.props.enabled = false; const hidden = s.render(); assert.equal(hidden.data, undefined); assert.equal(hidden.slotTime, 'UNAVAILABLE'); assert.equal(old.canSelect(old.data, old.data.slots[0]), false); s.h.flush(); assert.equal(s.h.timers.size, 0); s.props.enabled = true; s.frame(); await settle(); const current = await ready(s); s.emit('background'); s.emit('active'); assert.equal(current.canSelect(current.data, current.data.slots[0]), false); s.frame(); await settle(); const fresh = await ready(s); s.h.dispose(); assert.equal(fresh.canSelect(fresh.data, fresh.data.slots[0]), false); s.h.advance(4000000); await settle(); assert.equal(s.h.timers.size, 0); assert.equal(s.h.late, 0);
});
