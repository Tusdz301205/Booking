const { test } = require('node:test'), assert = require('node:assert/strict');
const { setup } = require('./booking-ui-harness.cjs');
test('confirmed create409 revokes the picked slot and reloads availability even before React renders SUBMITTING', async t => {
  const h = setup({ handle: route => { if (route === '/bookings') return new Response('{"message":"TEST ONLY occupied slot"}', { status: 409 }); } }); t.after(h.dispose);
  let flow = await h.paint(); flow.setPhone('0000000000'); flow = await h.paint(); flow.setConsent(true); flow = await h.paint(); flow.selectSlot(flow.availability.slots[0]); flow = await h.paint(); flow.openReview(); flow = await h.paint();
  const before = h.calls.filter(row => row.path === '/bookings/available-slots').length; await flow.submit(); flow = await h.paint();
  assert.equal(flow.state.phase, 'REJECTED'); assert.equal(flow.error.status, 409); assert.equal(flow.selectedSlot, undefined); assert.equal(flow.ready, false); assert.equal(flow.reviewVisible, false);
  assert.ok(h.calls.filter(row => row.path === '/bookings/available-slots').length >= before + 2); // fresh preflight plus conflict refresh
  assert.equal(h.calls.filter(row => row.path === '/bookings').length, 1); flow.selectSlot(flow.availability.slots[1]); flow = await h.paint(); assert.equal(flow.state.phase, 'IDLE'); assert.equal(flow.ready, true);
});
