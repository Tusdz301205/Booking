const { test } = require('node:test'), assert = require('node:assert/strict');
const { setup } = require('./booking-ui-harness.cjs');
const tick = () => new Promise(resolve => setImmediate(resolve));
async function ready(t, options) { const h = setup(options); t.after(h.dispose); const flow = await h.paint(); assert.equal(flow.selection.phase, 'READY'); assert.ok(flow.quote); assert.equal(flow.availability.phase, 'READY'); return h; }
async function filled(h) { let flow = await h.paint(); flow.setPhone('0000000000'); flow = await h.paint(); flow.setConsent(true); flow = await h.paint(); flow.selectSlot(flow.availability.slots[0]); return h.paint(); }

test('insufficient deposit preserves draft across leaving booking and restores only a freshly available slot', async t => {
  const h = await ready(t, { handle: route => route === '/bookings' ? new Response('{"message":"Insufficient wallet balance"}', { status: 402 }) : undefined });
  let flow = await filled(h); flow.setNote('Keep this booking'); flow = await h.paint(); const start = flow.selectedSlot.start;
  flow.openReview(); flow = await h.paint(); await flow.submit(); flow = await h.paint();
  assert.equal(flow.state.phase, 'REJECTED'); assert.ok(h.draftStorage.size);
  const reads = h.calls.filter(c => c.path === '/bookings/available-slots').length;
  h.remount(); flow = await h.paint();
  assert.equal(flow.form.phone, '0000000000'); assert.equal(flow.form.note, 'Keep this booking'); assert.equal(flow.form.consent, false);
  assert.equal(flow.selectedSlot.start, start); assert.ok(h.calls.filter(c => c.path === '/bookings/available-slots').length > reads);
  assert.equal(h.calls.filter(c => c.path === '/bookings').length, 1);
});

test('a restored draft keeps contact but cannot revive an occupied slot; logout removes the draft', async t => {
  let occupied = false;
  const h = await ready(t, { handle: (route, init, fixture) => occupied && route === '/bookings/available-slots' ? new Response(JSON.stringify({ ...fixture.slots(JSON.parse(init.body)), slots: [] })) : undefined });
  let flow = await filled(h); occupied = true; h.remount(); flow = await h.paint();
  assert.equal(flow.form.phone, '0000000000'); assert.equal(flow.selectedSlot, undefined); assert.equal(flow.ready, false);
  assert.equal(h.calls.filter(c => c.path === '/bookings').length, 0);
  h.client.clearApiSession(); await h.paint(); assert.equal(h.draftStorage.size, 0);
});
test('flow resolves actualscope/quote/slots/selfpolicy and requires realcontact+currentexactslot before review; preflight then one create', async t => {
  const h = await ready(t); let flow = await filled(h); assert.equal(flow.ready, true); flow.openReview(); flow = await h.paint(); assert.equal(flow.reviewVisible, true);
  const count = h.calls.length, pending = flow.submit(); assert.equal(flow.submit(), pending); await pending; flow = await h.paint();
  assert.equal(flow.state.phase, 'CREATED'); assert.ok(flow.state.receipt.id); assert.equal(h.calls.filter(call => call.path === '/bookings').length, 1);
  assert.deepEqual(h.calls.slice(count).map(call => call.path), ['/bookings/self-booking-policy', '/bookings/preview-price', '/bookings/available-slots', '/bookings']); assert.equal(flow.navigationLocked, false);
  const final = h.calls.length; await flow.retry(); await flow.submit(); assert.equal(h.calls.length, final);
});
test('unknown retry bypasses all preflight/catalogue/policy gates, locks editing/navigation, and replays exact command body/key', async t => {
  let dropped = false; const h = await ready(t, { handle: route => { if (route === '/bookings' && !dropped) { dropped = true; throw Error('TEST ONLY committed response lost'); } } });
  let flow = await filled(h); flow.openReview(); flow = await h.paint(); await flow.submit(); flow = await h.paint(); assert.equal(flow.state.phase, 'UNKNOWN'); assert.equal(flow.locked, true); assert.equal(flow.navigationLocked, true);
  const first = h.calls.find(call => call.path === '/bookings'), count = h.calls.length; flow.setPhone('1111111111'); flow.selectDate('2026-10-19'); assert.equal(flow.addServiceParams(), undefined); await flow.retry(); flow = await h.paint();
  assert.equal(flow.state.phase, 'CREATED'); const second = h.calls.filter(call => call.path === '/bookings')[1]; assert.equal(second.init.body, first.init.body); assert.equal(second.init.headers.get('Idempotency-Key'), first.init.headers.get('Idempotency-Key')); assert.equal(h.calls.length, count + 1);
});
test('closing review and stale actions cannot create, change contact or revive a slot afterdate/Native change', async t => {
  const h = await ready(t); let flow = await filled(h); flow.openReview(); flow = await h.paint(); const old = flow; flow.closeReview(); await old.submit(); assert.equal(h.calls.filter(call => call.path === '/bookings').length, 0);
  flow = await h.paint(); flow.selectDate('2026-10-19'); const next = h.render(); h.flush(); old.setPhone('1111111111'); await old.submit(); assert.notEqual(next.form.date, old.form.date);
  flow = await h.paint(); assert.equal(flow.selectedSlot, undefined); h.emit('background'); h.emit('active'); await flow.submit(); flow.setPhone('2222222222'); await tick(); assert.equal(h.calls.filter(call => call.path === '/bookings').length, 0); const current = await h.paint(); assert.equal(current.form.phone, '0000000000');
});
test('readonly preflight timeout settles without minting a command; ignored heldresponse cannot create later', async t => {
  let intercept = false, release, arrived; const held = new Promise(resolve => { release = resolve; }), seen = new Promise(resolve => { arrived = resolve; });
  const h = await ready(t, { handle: async route => { if (intercept && route === '/bookings/self-booking-policy') { intercept = false; arrived(); await held; } } }); t.after(release);
  let flow = await filled(h); flow.openReview(); flow = await h.paint(); intercept = true; const pending = flow.submit(); await seen; h.advance(15000); await pending; flow = await h.paint(); assert.equal(flow.locked, false); assert.equal(flow.selectedSlot, undefined); assert.equal(h.calls.filter(call => call.path === '/bookings').length, 0); release(); await tick(); await h.paint(); assert.equal(h.calls.filter(call => call.path === '/bookings').length, 0);
});
test('actualcreate409 can recover through explicitnewslot/review and a freshcommand, while previousUNKNOWN remains unreplaceable', async t => {
  let rejected = false; const h = await ready(t, { handle: route => { if (route === '/bookings' && !rejected) { rejected = true; return new Response('{"message":"TEST ONLY conflict"}', { status: 409 }); } } });
  let flow = await filled(h); flow.openReview(); flow = await h.paint(); await flow.submit(); flow = await h.paint(); assert.equal(flow.state.phase, 'REJECTED');
  flow.selectSlot(flow.availability.slots[1]); flow = await h.paint(); assert.equal(flow.state.phase, 'IDLE'); flow.openReview(); flow = await h.paint(); await flow.submit(); flow = await h.paint(); assert.equal(flow.state.phase, 'CREATED');
  const posts = h.calls.filter(call => call.path === '/bookings'); assert.equal(posts.length, 2); assert.notEqual(posts[0].init.headers.get('Idempotency-Key'), posts[1].init.headers.get('Idempotency-Key')); assert.notEqual(JSON.parse(posts[0].init.body).startAt, JSON.parse(posts[1].init.body).startAt);
});
test('changed warning tuple in freshpolicy requires renewedreview and never creates silently at the previous warning level', async t => {
  let warn = false; const h = await ready(t, { handle: (route, _init, fixture) => { if (warn && route === '/bookings/self-booking-policy') return new Response(JSON.stringify({ businessId: fixture.business.id, businessName: fixture.business.name, windowDays: 90, lateCancellations: 0, noShows: 1, score: 2, warningLevel: 'WARNING_LEVEL_1', acknowledgmentRequired: false, selfBookingAllowed: true, restriction: null })); } });
  let flow = await filled(h); flow.openReview(); flow = await h.paint(); warn = true; await flow.submit(); flow = await h.paint(); assert.equal(flow.state.phase, 'IDLE'); assert.equal(flow.error.status, 409); assert.equal(flow.policy.data.score, 2); assert.equal(flow.reviewVisible, false); assert.equal(h.calls.filter(call => call.path === '/bookings').length, 0);
});
test('obsolete price429 released after newselection render before effects cannot poison currentbooking price cooldown', async t => {
  let first = true, release, arrived; const held = new Promise(resolve => { release = resolve; }), seen = new Promise(resolve => { arrived = resolve; });
  const h = setup({ handle: async route => { if (first && route === '/bookings/preview-price') { first = false; arrived(); await held; return new Response('{}', { status: 429, headers: { 'Retry-After': '60' } }); } } }); t.after(() => { release(); h.dispose(); });
  await h.paint(4); await seen; h.props.route.params = { branchId: h.branch.id, serviceIds: [h.services[1].id] }; h.render(); release();
  for (let n = 0; n < 8; n++) await tick(); h.flush(); const flow = await h.paint(); assert.equal(flow.price.phase, 'READY'); assert.equal(flow.quote.items[0].serviceId, h.services[1].id);
});
test('obsolete privatepolicy429 after newselection render cannot block the new currentpolicy', async t => {
  let first = true, release, arrived; const held = new Promise(resolve => { release = resolve; }), seen = new Promise(resolve => { arrived = resolve; });
  const h = setup({ handle: async route => { if (first && route === '/bookings/self-booking-policy') { first = false; arrived(); await held; return new Response('{}', { status: 429, headers: { 'Retry-After': '60' } }); } } }); t.after(() => { release(); h.dispose(); });
  await h.paint(4); await seen; h.props.route.params = { branchId: h.branch.id, serviceIds: [h.services[1].id] }; h.render(); release();
  for (let n = 0; n < 8; n++) await tick(); h.flush(); const flow = await h.paint(); assert.equal(flow.policy.phase, 'READY'); assert.equal(flow.policy.data.selfBookingAllowed, true); assert.equal(flow.policy.error, null);
});
test('AddService callback retains ordered quantities while parent is blurred and revalidates current Service IDs before new quote', async t => {
  const h = await ready(t); const before = await h.paint(), params = before.addServiceParams(); h.setFocused(false); await h.paint();
  const choices = [{ serviceId: h.services[20].id, quantity: 2 }, { serviceId: h.services[0].id, quantity: 1 }]; assert.equal(params.onConfirm(choices), true); h.setFocused(true); const flow = await h.paint();
  assert.deepEqual(JSON.parse(JSON.stringify(flow.form.choices)), choices); assert.deepEqual(Array.from(flow.activePrimary.services, row => row.id), choices.map(row => row.serviceId)); assert.equal(flow.quote.items.length, 3);
  h.client.clearApiSession(); h.render(); assert.equal(params.onConfirm([{ serviceId: h.services[1].id, quantity: 1 }]), false);
});
test('fresh price change cancels review, clears selectedslot and requires a new estimate before any command', async t => {
  let change = false; const h = await ready(t, { handle: (route, init, fixture) => { if (change && route === '/bookings/preview-price') { const quote = fixture.quote(JSON.parse(init.body)); return new Response(JSON.stringify({ ...quote, items: quote.items.map(item => ({ ...item, serviceNameSnapshot: 'TEST ONLY renamed service' })) })); } } });
  let flow = await filled(h); flow.openReview(); flow = await h.paint(); change = true; await flow.submit(); flow = await h.paint();
  assert.equal(flow.error.status, 409); assert.equal(flow.reviewVisible, false); assert.equal(flow.selectedSlot, undefined); assert.equal(flow.state.phase, 'IDLE'); assert.equal(h.calls.filter(call => call.path === '/bookings').length, 0); assert.equal(flow.quote.items[0].serviceNameSnapshot, 'TEST ONLY renamed service');
});
test('returned AddService intent cannot override a newer edit or replay its confirmation; blur alone preserves it', async t => {
  const h = await ready(t); let flow = await h.paint(); const stale = flow.addServiceParams(); flow.setNote('TEST ONLY newer edit'); flow = await h.paint();
  assert.equal(stale.onConfirm([{ serviceId: h.services[1].id, quantity: 1 }]), false); assert.equal((await h.paint()).form.choices[0].serviceId, h.services[0].id);
  const current = (await h.paint()).addServiceParams(); h.setFocused(false); await h.paint(); assert.equal(current.onConfirm([{ serviceId: h.services[1].id, quantity: 2 }]), true); assert.equal(current.onConfirm([{ serviceId: h.services[0].id, quantity: 1 }]), false);
  h.setFocused(true); flow = await h.paint(); assert.equal(flow.form.choices[0].serviceId, h.services[1].id); assert.equal(flow.form.choices[0].quantity, 2);
});
