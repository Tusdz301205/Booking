const { test } = require('node:test'), assert = require('node:assert/strict'), { randomUUID } = require('node:crypto');
const { setup, paint, settle } = require('./venue-extras-fixture.cjs');
const paths = f => ['/branches/' + f.primary.branch.id + '/working-hours', '/services/categories', '/combos'];
const ready = state => { for (const slot of ['hours', 'categories', 'combos']) assert.equal(state[slot].phase, 'READY', slot); };

test('Venue extras use one real current weekly read and Business-category/Branch-Combo20row pages with no metadata fanout or Strict duplicates', async t => {
  const f = await setup(); t.after(f.dispose); f.h.render(f.primary); f.h.flush(); f.h.restart(); const state = await paint(f.h, f.primary); ready(state);
  assert.equal(f.h.calls.length, f.baseline + 3); assert.equal(state.hours.data.configured, false); assert.equal(state.hours.data.days.length, 0);
  for (const slot of ['categories', 'combos']) { const value = state[slot]; assert.equal(value.items.length, 20); assert.equal(value.total, 21); assert.equal(value.hasMore, true); assert.ok(Object.isFrozen(value.items)); }
  for (const call of f.h.calls.slice(f.baseline)) { const u = new URL(call.url); assert.ok(paths(f).includes(u.pathname.replace('/api/v1', ''))); assert.ok(call.init.signal instanceof AbortSignal); assert.equal(call.init.credentials, 'omit'); for (const key of ['Authorization', 'Cookie', 'Proxy-Authorization']) assert.equal(call.init.headers.has(key), false);
    if (!u.pathname.endsWith('/working-hours')) { assert.equal(u.searchParams.get('limit'), '20'); assert.equal(u.searchParams.get('page'), '1'); assert.equal(u.searchParams.get(u.pathname.endsWith('/combos') ? 'branchId' : 'businessId'), u.pathname.endsWith('/combos') ? f.primary.branch.id : f.primary.business.id); } }
  const card = state.combos.items[0]; assert.equal(card.shopName, f.primary.branch.name); assert.equal(card.address, f.primary.branch.address); assert.equal(card.priceLabel, '0,01 đ'); assert.equal(card.comparisonPriceLabel, '1.999.999.999.999,98 đ'); assert.equal(card.durationMinutes, 10); assert.equal(card.members[0].quantity, 2); assert.equal('rating' in card, false);
});

test('each category/Combo page advances only explicitly, singleflight20+1, and neither reload nor more touches other rails', async t => {
  const f = await setup(); t.after(f.dispose); let state = await paint(f.h, f.primary); ready(state);
  for (const slot of ['categories', 'combos']) { const before = f.h.calls.length, first = state[slot].loadMore(); await Promise.all([first, state[slot].loadMore()]); state = await paint(f.h, f.primary); assert.equal(state[slot].items.length, 21); assert.equal(state[slot].hasMore, false); assert.equal(state[slot].page, 2); assert.equal(f.h.calls.length, before + 1); await state[slot].loadMore(); assert.equal(f.h.calls.length, before + 1); }
  const before = f.h.calls.length; await state.combos.reload(); state = await paint(f.h, f.primary); assert.equal(f.h.calls.length, before + 1); assert.equal(state.combos.items.length, 20); assert.equal(state.categories.items.length, 21);
});

test('weekly failure is independent of successful cards; retry preserves incomplete/off-day semantics and true zero differs from error', async t => {
  const f = await setup(); t.after(f.dispose); f.extraFault.route = paths(f)[0]; let state = await paint(f.h, f.primary);
  assert.equal(state.hours.error.status, 503); assert.equal(state.hours.data, undefined); assert.equal(state.combos.phase, 'READY'); assert.equal(state.categories.phase, 'READY');
  f.data.hours = { configured: false, days: [{ dayOfWeek: 2, isOff: true, openTime: null, closeTime: null }] };
  const before = f.h.calls.length; await state.hours.reload(); state = await paint(f.h, f.primary); assert.equal(f.h.calls.length, before + 1); assert.equal(state.hours.data.configured, false); assert.equal(state.hours.data.days.length, 1); assert.equal(state.hours.data.days[0].isOff, true); assert.equal('openNow' in state.hours.data, false);
  f.extraFault.route = '/combos'; await state.combos.reload(); state = await paint(f.h, f.primary); assert.equal(state.combos.phase, 'ERROR'); assert.equal(state.combos.total, null); assert.equal(state.hours.phase, 'READY'); f.data.combos.length = 0; await state.combos.reload(); state = await paint(f.h, f.primary); assert.equal(state.combos.phase, 'READY'); assert.equal(state.combos.total, 0); assert.equal(state.combos.items.length, 0);
});

test('foreign Business categories and Branch Combos fail before publication instead of becoming usable options', async t => {
  for (const slot of ['categories', 'combos']) { const f = await setup(); t.after(f.dispose); f.data[slot][0][slot === 'combos' ? 'branchId' : 'businessId'] = randomUUID(); const state = await paint(f.h, f.primary); assert.equal(state[slot].phase, 'ERROR'); assert.equal(state[slot].error.status, 502); assert.equal(state[slot].items.length, 0); assert.equal(state[slot].total, null); assert.equal(state.hours.phase, 'READY'); }
});

test('undefined/disabled/non-Venue proof dispatches nothing, same-ID fresh primary masks and revalidates all three rails, old actions stay inactive', async t => {
  const f = await setup(); t.after(f.dispose);
  for (const [proof, enabled] of [[undefined, true], [f.primary, false], [{ ...f.primary, kind: 'staff', staff: f.rows.staff }, true]]) { const state = await paint(f.h, proof, enabled); for (const slot of ['hours', 'categories', 'combos']) assert.equal(state[slot].phase, 'SUSPENDED'); }
  assert.equal(f.h.calls.length, f.baseline); const old = await paint(f.h, f.primary); ready(old); const freshProof = Object.freeze({ ...f.primary, branch: Object.freeze({ ...f.primary.branch, name: 'TEST ONLY refreshed branch' }) }), before = f.h.calls.length;
  const masked = f.h.render(freshProof); assert.equal(masked.hours.data, undefined); assert.equal(masked.combos.items.length, 0); assert.equal(masked.categories.total, null); f.h.flush(); const fresh = await paint(f.h, freshProof); ready(fresh); assert.equal(f.h.calls.length, before + 3); assert.equal(fresh.combos.items[0].shopName, freshProof.branch.name);
  for (const slot of ['hours', 'categories', 'combos']) { await old[slot].reload(); if (slot !== 'hours') await old[slot].loadMore(); } assert.equal(f.h.calls.length, before + 3);
  await paint(f.h, freshProof, false); const next = await paint(f.h, freshProof); ready(next); const enabledCalls = f.h.calls.length; for (const slot of ['hours', 'categories', 'combos']) await fresh[slot].reload(); assert.equal(f.h.calls.length, enabledCalls);
});

test('new page total changes or cross-page duplicate IDs enter409 retaining previous proof and require explicit whole reload', async t => {
  for (const slot of ['categories', 'combos']) for (const change of ['total', 'duplicate']) { const f = await setup(); t.after(f.dispose); let state = await paint(f.h, f.primary); if (change === 'total') f.data[slot].pop(); else f.data[slot][20].id = f.data[slot][0].id;
    await state[slot].loadMore(); state = await paint(f.h, f.primary); assert.equal(state[slot].moreError.status, 409); assert.equal(state[slot].items.length, 20); assert.equal(state[slot].page, 1); const before = f.h.calls.length; await state[slot].loadMore(); assert.equal(f.h.calls.length, before); await state[slot].reload(); state = await paint(f.h, f.primary); assert.equal(state[slot].phase, 'READY'); assert.equal(state[slot].moreError, null); }
});

test('each known429 cooldown survives primary gaps/disable/new proof without blocking successful sibling rails or auto-fetching at expiry', async t => {
  for (const slot of ['hours', 'categories', 'combos']) { const f = await setup(); t.after(f.dispose); f.extraFault.route = paths(f)[['hours', 'categories', 'combos'].indexOf(slot)]; f.extraFault.status = 429; f.extraFault.headers = { 'Retry-After': '2' }; let state = await paint(f.h, f.primary); assert.equal(state[slot].error.status, 429);
    await paint(f.h, undefined); const next = Object.freeze({ ...f.primary }); await paint(f.h, next, false); state = await paint(f.h, next); assert.equal(state[slot].error.status, 429); for (const other of ['hours', 'categories', 'combos'].filter(value => value !== slot)) assert.equal(state[other].phase, 'READY'); const before = f.h.calls.length;
    await state[slot].reload(); assert.equal(f.h.calls.length, before); f.h.advance(2000); await settle(); assert.equal(f.h.calls.length, before); await state[slot].reload(); state = await paint(f.h, next); assert.equal(state[slot].phase, 'READY'); assert.equal(f.h.calls.length, before + 1); }
});

test('held old optional bodies cannot overwrite a new primary, and captured callbacks cannot issue reads after unmount', async t => {
  let hold = false, release; const held = new Promise(resolve => { release = resolve; }); const f = await setup({ handle: async route => { if (hold && ['/combos', '/services/categories'].includes(route)) await held; } }); t.after(() => { release(); f.dispose(); });
  const old = await paint(f.h, f.primary); hold = true; const work = [old.categories.reload(), old.combos.reload()]; await settle(); const oldCalls = f.h.calls.slice(-2); hold = false; const proof = Object.freeze({ ...f.primary }); const next = await paint(f.h, proof); ready(next); assert.ok(oldCalls.every(call => call.init.signal.aborted)); release(); await Promise.all(work); const before = f.h.calls.length; for (const slot of ['hours', 'categories', 'combos']) await old[slot].reload(); assert.equal(f.h.calls.length, before); assert.equal(f.h.render(proof).combos.items[0], next.combos.items[0]); f.h.flush();
  f.h.dispose(); for (const slot of ['hours', 'categories', 'combos']) await next[slot].reload(); assert.equal(f.h.calls.length, before); assert.equal(f.h.late, 0); assert.equal(f.h.timers.size, 0);
});

test('all optional rails enforce15s logical deadline even ignored transport, and disposal clears pending deadlines synchronously', async t => {
  let hold = true; const f = await setup({ handle: route => hold && (route.endsWith('/working-hours') || ['/combos', '/services/categories'].includes(route)) ? new Promise(() => {}) : undefined }); t.after(f.dispose);
  f.h.render(f.primary); f.h.flush(); await settle(); assert.equal(f.h.timers.size, 3); f.h.advance(15000); let state = await paint(f.h, f.primary); for (const slot of ['hours', 'categories', 'combos']) assert.equal(state[slot].error.status, 408); assert.ok(f.h.calls.slice(-3).every(call => call.init.signal.aborted)); assert.equal(f.h.timers.size, 0);
  const pending = [state.hours.reload(), state.categories.reload(), state.combos.reload()]; await settle(); assert.equal(f.h.timers.size, 3); f.h.dispose(); assert.equal(f.h.timers.size, 0); await Promise.all(pending); assert.equal(f.h.late, 0); hold = false;
});
