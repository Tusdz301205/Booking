const { test } = require('node:test'), assert = require('node:assert/strict');
const { harness } = require('./public-resource-harness.cjs'), { settle } = require('./history-screen-harness.cjs');
test('public exact READY receipt proof is revoked synchronously by reload, rejects clones, and recovers only for the next response', async t => {
  const h = harness(); t.after(h.dispose); const waits = [], loader = () => new Promise(resolve => waits.push(resolve));
  let view = h.render(loader); h.flush(); await settle(); assert.equal(view.isCurrent(undefined), false); const a = Object.freeze({ branchId: 'TEST ONLY A' }); waits[0](a); await settle(); view = h.render(loader); h.flush(); assert.equal(view.isCurrent(a), true); assert.equal(view.isCurrent({ ...a }), false);
  const pending = view.reload(); assert.equal(view.isCurrent(a), false); await settle(); const b = Object.freeze({ branchId: 'TEST ONLY B' }); waits[1](b); await pending; view = h.render(loader); h.flush(); assert.equal(view.isCurrent(a), false); assert.equal(view.isCurrent(b), true);
});
test('disabled or changed loader render withdraws old proof before passive cleanup; old proof does not revive on re-enable or unmount', async t => {
  const h = harness(); t.after(h.dispose); const data = Object.freeze({ scope: 'TEST ONLY' }), loader = async () => data;
  h.render(loader); h.flush(); await settle(); const old = h.render(loader); h.flush(); assert.equal(old.isCurrent(data), true); const disabled = h.render(loader, false); assert.equal(old.isCurrent(data), false); assert.equal(disabled.isCurrent(data), false); h.flush(); h.render(loader, true); h.flush(); await settle(); const current = h.render(loader); h.flush(); assert.equal(current.isCurrent(data), true); assert.equal(old.isCurrent(data), false);
  h.render(async () => data); assert.equal(current.isCurrent(data), false); h.flush(); await settle(); const final = h.render(loader); h.flush(); await settle(); const ready = h.render(loader); h.flush(); h.dispose(); assert.equal(ready.isCurrent(data), false); assert.equal(final.isCurrent(data), false);
});
test('stopped/late/failed public resource cannot authorize an earlier policy receipt through proof even when an old closure still exists', async t => {
  const h = harness(); t.after(h.dispose); const waits = [], loader = () => new Promise((resolve, reject) => waits.push({ resolve, reject })); h.render(loader); h.flush(); await settle(); waits[0].resolve({ policy: 'TEST ONLY' }); await settle(); const view = h.render(loader); h.flush(); const pending = view.reload(); await settle(); waits[1].reject(new h.ApiError('TEST ONLY unavailable', 503)); await pending; const failed = h.render(loader); h.flush(); assert.equal(failed.error.status, 503); assert.equal(failed.isCurrent(view.data), false); assert.equal(view.isCurrent(view.data), false);
});
