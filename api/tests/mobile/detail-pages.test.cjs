const { test } = require('node:test'), assert = require('node:assert/strict'), { randomUUID } = require('node:crypto');
const { setup } = require('./detail-pages-fixture.cjs');
const settle = () => new Promise(resolve => setImmediate(resolve));
async function paint(h, slot, proof, enabled = true) { let state = h.render(slot, proof, enabled); h.flush(); for (let n = 0; n < 5; n++) await settle(); state = h.render(slot, proof, enabled); h.flush(); return state; }

test('all applicable optional slots use current primary IDs and only one anonymous20row page with a real signal', async t => {
  for (const [kind, slots] of [['service', ['variants', 'staff', 'gallery']], ['staff', ['services', 'gallery']], ['branch', ['services', 'staff', 'gallery']]]) {
    const f = await setup({ kind }); t.after(f.dispose);
    for (const slot of slots) {
      const feed = f.create(slot), before = f.h.calls.length; assert.equal(feed.getSnapshot().total, null); await feed.initialize();
      const state = feed.getSnapshot(), call = f.h.calls.at(-1), u = new URL(call.url);
      assert.equal(state.items.length, 20); assert.equal(state.total, 21); assert.equal(state.hasMore, true); assert.equal(f.h.calls.length, before + 1);
      assert.equal(u.searchParams.get('page'), '1'); assert.equal(u.searchParams.get('limit'), '20'); assert.ok(call.init.signal instanceof AbortSignal); assert.equal(call.init.credentials, 'omit'); assert.equal(call.init.headers.has('Authorization'), false);
      if (slot === 'staff') { assert.equal(u.searchParams.get('branchId'), f.primary.branch.id); assert.equal(u.searchParams.get('serviceId'), kind === 'service' ? f.primary.service.id : null); }
      if (kind === 'staff' && slot === 'services') { assert.match(u.pathname, new RegExp('/staff/' + f.primary.staff.id + '/services$')); assert.ok(state.items.every(row => row.staffId === f.primary.staff.id && row.branchId === f.primary.branch.id)); }
      if (slot === 'gallery') assert.ok(u.pathname.includes('/media/gallery/public/' + kind + '/'));
      assert.ok(Object.isFrozen(state.items)); feed.dispose();
    }
  }
});
test('explicit load-more is singleflight, appends actual20+1 once and never starts a third page automatically', async t => {
  const f = await setup(); t.after(f.dispose); const feed = f.create('variants'); await feed.initialize();
  const before = f.h.calls.length, first = feed.loadMore(); assert.equal(feed.loadMore(), first); await first;
  const state = feed.getSnapshot(); assert.equal(state.items.length, 21); assert.equal(state.hasMore, false); assert.equal(new Set(state.items.map(row => row.id)).size, 21); assert.equal(f.h.calls.length, before + 1);
  assert.equal(new URL(f.h.calls.at(-1).url).searchParams.get('page'), '2'); await feed.loadMore(); assert.equal(f.h.calls.length, before + 1);
});
test('gallery failure does not hide proven Variant options; genuine gallery0 differs from failure and has its own retry', async t => {
  const f = await setup(); t.after(f.dispose); const variants = f.create('variants'), gallery = f.create('gallery'); f.fault.route = '/media/gallery/public/service/' + f.rows.service.id;
  await Promise.all([variants.initialize(), gallery.initialize()]); assert.equal(variants.getSnapshot().items.length, 20); assert.equal(gallery.getSnapshot().phase, 'ERROR'); assert.equal(gallery.getSnapshot().total, null);
  f.collections.gallery.length = 0; const before = f.h.calls.length; await gallery.reload(); assert.equal(gallery.getSnapshot().phase, 'READY'); assert.equal(gallery.getSnapshot().total, 0); assert.equal(f.h.calls.length, before + 1);
  assert.equal(variants.getSnapshot().items.length, 20); assert.ok(new URL(f.h.calls.at(-1).url).pathname.includes('/media/'));
});
test('failed next page preserves prior proof and explicit retry requests page2, while changed total/overlap require whole reload409', async t => {
  for (const change of ['network', 'total', 'overlap']) {
    const f = await setup(); t.after(f.dispose); const feed = f.create('variants'); await feed.initialize();
    if (change === 'network') { f.fault.route = '/services/' + f.rows.service.id + '/variants'; f.fault.page = 2; }
    if (change === 'total') f.collections.variants.push({ ...f.collections.variants[20], id: randomUUID(), code: 'NEW' });
    if (change === 'overlap') f.collections.variants[20].id = f.collections.variants[0].id;
    await feed.loadMore(); assert.equal(feed.getSnapshot().items.length, 20); assert.equal(feed.getSnapshot().moreError.status, change === 'network' ? 503 : 409);
    const before = f.h.calls.length; await feed.loadMore(); assert.equal(f.h.calls.length, before + (change === 'network' ? 1 : 0));
    if (change === 'network') assert.equal(feed.getSnapshot().items.length, 21);
  }
});
test('cross-page Variant code collision is409 before append; current primary Staff Branch mismatch is409 rather than routing a foreign option', async t => {
  const variants = await setup(); t.after(variants.dispose); const feed = variants.create('variants'); await feed.initialize(); variants.collections.variants[20].code = variants.collections.variants[0].code;
  await feed.loadMore(); assert.equal(feed.getSnapshot().items.length, 20); assert.equal(feed.getSnapshot().moreError.status, 409);
  const staff = await setup({ kind: 'staff' }); t.after(staff.dispose); const qualified = staff.create('services'); await qualified.initialize(); staff.collections.services[20].branchId = randomUUID();
  await qualified.loadMore(); assert.equal(qualified.getSnapshot().items.length, 20); assert.equal(qualified.getSnapshot().moreError.status, 409);
});
test('15s deadline settles ignored page transport as408 and disposal synchronously aborts/clears a pending retry', async t => {
  let hold = true; const f = await setup({ handle: route => route.endsWith('/variants') && hold ? new Promise(() => {}) : undefined }); t.after(f.dispose);
  const feed = f.create('variants'), pending = feed.initialize(); await settle(); assert.equal(f.h.timers.size, 1); f.h.advance(15000); await pending;
  assert.equal(feed.getSnapshot().error.status, 408); assert.equal(f.h.calls.at(-1).init.signal.aborted, true); assert.equal(f.h.timers.size, 0);
  const retry = feed.reload(); await settle(); feed.dispose(); assert.equal(f.h.timers.size, 0); assert.equal(f.h.calls.at(-1).init.signal.aborted, true); await retry; hold = false;
});
test('hook suspends undefined/disabled/inapplicable primary with total unknown and never dispatches optional requests', async t => {
  const f = await setup(); t.after(f.dispose); const before = f.h.calls.length;
  for (const [slot, proof, enabled] of [['variants', undefined, true], ['variants', f.primary, false], ['services', f.primary, true]]) {
    const state = await paint(f.h, slot, proof, enabled); assert.equal(state.phase, 'SUSPENDED'); assert.equal(state.total, null); assert.equal(state.items.length, 0);
  }
  assert.equal(f.h.calls.length, before);
  const invalid = await paint(f.h, 'not-a-slot', f.primary); assert.equal(invalid.error.status, 400); assert.equal(f.h.calls.length, before);
});
test('hook Strict replay loads once; same-ID new primary proof revalidates and old scoped actions cannot act after proof change or unmount', async t => {
  const f = await setup(); t.after(f.dispose); f.h.render('variants', f.primary); f.h.flush(); f.h.restart();
  const old = await paint(f.h, 'variants', f.primary); assert.equal(f.h.calls.length, f.baseline + 1); assert.equal(old.items.length, 20);
  const nextProof = await f.api.service(f.rows.service.id), before = f.h.calls.length, changed = f.h.render('variants', nextProof); assert.equal(changed.items.length, 0); assert.equal(changed.total, null); f.h.flush();
  const fresh = await paint(f.h, 'variants', nextProof); await old.reload(); await old.loadMore(); assert.equal(f.h.calls.length, before + 1); assert.equal(fresh.items.length, 20);
  f.h.dispose(); await fresh.loadMore(); assert.equal(f.h.calls.length, before + 1); assert.equal(f.h.late, 0); assert.equal(f.h.timers.size, 0);
});
test('known429 survives primary→undefined→new same-ID proof and disable/enable; expiry does not auto-read', async t => {
  const f = await setup(); t.after(f.dispose); f.fault.route = '/services/' + f.rows.service.id + '/variants'; f.fault.status = 429; f.fault.headers = { 'Retry-After': '2' };
  let state = await paint(f.h, 'variants', f.primary); assert.equal(state.error.status, 429); const before = f.h.calls.length;
  await paint(f.h, 'variants', undefined); const proof = Object.freeze({ ...f.primary }); await paint(f.h, 'variants', proof, false); state = await paint(f.h, 'variants', proof);
  assert.equal(state.error.status, 429); await state.reload(); assert.equal(f.h.calls.length, before); f.h.advance(2000); await settle(); assert.equal(f.h.calls.length, before);
  await state.reload(); state = await paint(f.h, 'variants', proof); assert.equal(state.items.length, 20); assert.equal(f.h.calls.length, before + 1);
});
test('refresh supersedes an ignored pending next page, aborting its signal and leaving one owned deadline for the fresh first page', async t => {
  let holdNext = false, release; const held = new Promise(resolve => { release = resolve; });
  const f = await setup({ handle: async (route, _init, _rows, url) => { if (holdNext && route.endsWith('/variants') && new URL(url).searchParams.get('page') === '2') { holdNext = false; await held; } } }); t.after(() => { release(); f.dispose(); });
  const feed = f.create('variants'); await feed.initialize(); holdNext = true; const more = feed.loadMore(); await settle(); const old = f.h.calls.at(-1);
  await feed.reload(); assert.equal(old.init.signal.aborted, true); assert.equal(f.h.timers.size, 0); await more; release(); assert.equal(feed.getSnapshot().items.length, 20);
});
