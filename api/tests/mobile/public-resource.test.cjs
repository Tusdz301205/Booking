const { test } = require('node:test'), assert = require('node:assert/strict'), { randomUUID } = require('node:crypto');
const { harness } = require('./public-resource-harness.cjs');
const settle = () => new Promise(resolve => setImmediate(resolve));
const service = id => ({ id, branchId: randomUUID(), categoryId: randomUUID(), name: 'TEST ONLY Service', description: null, price: '0', durationMinutes: 5, status: 'ACTIVE', isBookable: true, updatedAt: '2026-10-18T00:00:00.000Z' });
function queue() { const calls = []; return { calls, load: options => new Promise((resolve, reject) => calls.push({ options, resolve, reject })) }; }

test('public resource constructor is pure, start plus duplicate reload is singleflight and successful data is explicit', async t => {
  const h = harness(), q = queue(), store = h.create(q.load); t.after(h.dispose);
  assert.equal(q.calls.length, 0); assert.equal(store.getSnapshot().phase, 'IDLE'); assert.equal(store.getSnapshot().data, undefined);
  await store.reload(); assert.equal(q.calls.length, 0); store.start(); const first = store.reload(); assert.equal(first, store.reload());
  await settle(); assert.equal(q.calls.length, 1); assert.ok(q.calls[0].options.signal instanceof AbortSignal);
  const data = Object.freeze({ id: randomUUID() }); q.calls[0].resolve(data); await first;
  assert.equal(store.getSnapshot().phase, 'READY'); assert.equal(store.getSnapshot().data, data); assert.equal(h.timers.size, 0);
  const fresh = store.reload(); assert.equal(store.getSnapshot().data, undefined); await settle(); q.calls[1].resolve(data); await fresh;
});
test('stop synchronously clears deadlines and aborts/logically settles ignored transport without publishing late data', async t => {
  const h = harness(), q = queue(), store = h.create(q.load); t.after(h.dispose); store.start(); const promise = store.reload(); await settle();
  assert.equal(h.timers.size, 1); store.stop(); assert.equal(h.timers.size, 0); assert.equal(q.calls[0].options.signal.aborted, true); await promise;
  assert.equal(store.getSnapshot().data, undefined); q.calls[0].resolve({ id: 'OLD' }); await settle(); assert.equal(store.getSnapshot().phase, 'IDLE');
});
test('15-second logical deadline completes an ignored AbortSignal request as408; retry is explicit and late data cannot replace it', async t => {
  const h = harness(), q = queue(), store = h.create(q.load); t.after(h.dispose); store.start(); const promise = store.reload(); await settle();
  h.advance(15000); await promise; assert.equal(store.getSnapshot().error.status, 408); assert.equal(q.calls[0].options.signal.aborted, true); assert.equal(h.timers.size, 0);
  q.calls[0].resolve({ id: 'OLD' }); await settle(); assert.equal(store.getSnapshot().phase, 'ERROR'); assert.equal(q.calls.length, 1);
  const retry = store.reload(); await settle(); q.calls[1].resolve({ id: 'NEW' }); await retry; assert.equal(store.getSnapshot().data.id, 'NEW');
});
test('stop/restart before dispatch avoids abandoned read; immediate teardown before execution owns no timer', async t => {
  const h = harness(), q = queue(), store = h.create(q.load); t.after(h.dispose); store.start(); const old = store.reload(); store.stop(); store.start();
  const next = store.reload(); await old; await settle(); assert.equal(q.calls.length, 1); q.calls[0].resolve({ id: 'CURRENT' }); await next;
  store.stop(); store.start(); const stopped = store.reload(); store.stop(); assert.equal(h.timers.size, 0); await stopped; assert.equal(q.calls.length, 1);
});
test('subscriber reentry can stop before dispatch and a later restart cannot lose its new pending flight', async t => {
  const h = harness(), q = queue(), store = h.create(q.load); t.after(h.dispose); let once = false;
  const off = store.subscribe(() => { if (!once && store.getSnapshot().phase === 'LOADING') { once = true; store.stop(); store.start(); } });
  store.start(); const pending = store.reload(); await settle(); assert.equal(q.calls.length, 1); assert.equal(store.reload(), pending);
  q.calls[0].resolve({ id: 'CURRENT' }); await pending; off(); assert.equal(store.getSnapshot().data.id, 'CURRENT'); assert.equal(h.timers.size, 0);
});
test('HTTP404, network failure and malformed undefined result remain unknown errors, never successful empty data', async t => {
  const h = harness(); t.after(h.dispose);
  for (const reason of [new h.ApiError('TEST ONLY missing', 404), new Error('TEST ONLY network')]) {
    const q = queue(), store = h.create(q.load); store.start(); const promise = store.reload(); await settle(); q.calls[0].reject(reason); await promise;
    assert.equal(store.getSnapshot().phase, 'ERROR'); assert.equal(store.getSnapshot().data, undefined); assert.equal(store.getSnapshot().error.status, reason.status ?? 0); store.stop();
  }
  const store = h.create(async () => undefined); store.start(); await store.reload(); assert.equal(store.getSnapshot().error.status, 502);
});
test('known429 survives same resource restart and changed loaders through consumer-local cooldown, with no automatic retry at expiry', async t => {
  const h = harness(), cooldown = h.context.createPublicResourceCooldown(), a = queue(), b = queue(), one = h.create(a.load, cooldown), two = h.create(b.load, cooldown); t.after(h.dispose);
  one.start(); const promise = one.reload(); await settle(); a.calls[0].reject(new h.ApiError('TEST ONLY wait', 429, undefined, 2000)); await promise;
  one.stop(); one.start(); await one.reload(); assert.equal(a.calls.length, 1); assert.equal(one.getSnapshot().error.status, 429);
  two.start(); await two.reload(); assert.equal(b.calls.length, 0); assert.equal(two.getSnapshot().error.retryAt, h.now + 2000);
  h.advance(2000); await settle(); assert.equal(b.calls.length, 0); const retry = two.reload(); await settle(); b.calls[0].resolve({ id: 'B' }); await retry;
});
test('abandoned late429 cannot poison a newer loader cooldown or clear its active request', async t => {
  const h = harness(), cooldown = h.context.createPublicResourceCooldown(), a = queue(), b = queue(), one = h.create(a.load, cooldown), two = h.create(b.load, cooldown); t.after(h.dispose);
  one.start(); const old = one.reload(); await settle(); one.stop(); two.start(); const fresh = two.reload(); await settle();
  a.calls[0].reject(new h.ApiError('TEST ONLY old wait', 429, undefined, 60000)); await old; assert.equal(cooldown.get(), null); assert.equal(two.reload(), fresh);
  b.calls[0].resolve({ id: 'B' }); await fresh; assert.equal(two.getSnapshot().data.id, 'B');
});
test('blocked cooldown publication is idempotent when its observer re-enters reload, without recursion or extra reads', async t => {
  const h = harness(), cooldown = h.context.createPublicResourceCooldown(), a = queue(), b = queue(), one = h.create(a.load, cooldown), two = h.create(b.load, cooldown); t.after(h.dispose);
  one.start(); const first = one.reload(); await settle(); a.calls[0].reject(new h.ApiError('TEST ONLY wait', 429, undefined, 2000)); await first; one.stop();
  let notifications = 0;
  const off = two.subscribe(() => { notifications++; if (notifications < 4) void two.reload(); });
  two.start(); await two.reload(); off();
  assert.equal(notifications, 1); assert.equal(b.calls.length, 0); assert.equal(two.getSnapshot().error.status, 429);
});
test('hook masks prior resource before effects on loader change and old committed reload cannot act after transition', async t => {
  const h = harness(), a = queue(), b = queue(); t.after(h.dispose); h.render(a.load); h.flush(); await settle(); a.calls[0].resolve({ id: 'A' }); await settle();
  const old = h.render(a.load); h.flush(); assert.equal(old.data.id, 'A'); const next = h.render(b.load); assert.equal(next.data, undefined); assert.equal(next.loading, true);
  h.flush(); await old.reload(); await settle(); assert.equal(a.calls.length, 1); assert.equal(b.calls.length, 1);
  b.calls[0].resolve({ id: 'B' }); await settle(); assert.equal(h.render(b.load).data.id, 'B');
});
test('disabled hook masks before cleanup, refocus cannot revive an old action and Strict replay restarts the current view once', async t => {
  const h = harness(), q = queue(); t.after(h.dispose); h.render(q.load); h.flush(); h.restart(); await settle(); assert.equal(q.calls.length, 1);
  q.calls[0].resolve({ id: 'A' }); await settle(); const old = h.render(q.load); h.flush(); const disabled = h.render(q.load, false);
  assert.equal(disabled.phase, 'SUSPENDED'); assert.equal(disabled.data, undefined); h.flush(); h.render(q.load, true); h.flush(); await settle();
  await old.reload(); assert.equal(q.calls.length, 2); q.calls[1].resolve({ id: 'B' }); await settle(); const current = h.render(q.load); h.flush(); assert.equal(current.data.id, 'B');
  const stable = h.render(q.load); assert.equal(stable.reload, current.reload); h.dispose(); await current.reload(); assert.equal(q.calls.length, 2); assert.equal(h.late, 0); assert.equal(h.timers.size, 0);
});
test('hook RetryAfter survives different resource keys, disable/enable and Strict replay without fetching until explicit allowed reload', async t => {
  const h = harness(), a = queue(), b = queue(); t.after(h.dispose); h.render(a.load); h.flush(); await settle(); a.calls[0].reject(new h.ApiError('TEST ONLY wait', 429, undefined, 2000)); await settle();
  h.render(b.load); h.flush(); await settle(); assert.equal(b.calls.length, 0); h.render(b.load, false); h.flush(); h.render(b.load, true); h.flush(); h.restart();
  let state = h.render(b.load); h.flush(); assert.equal(state.error.status, 429); await state.reload(); assert.equal(b.calls.length, 0);
  h.advance(2000); await settle(); assert.equal(b.calls.length, 0); const retry = state.reload(); await settle(); b.calls[0].resolve({ id: 'B' }); await retry; state = h.render(b.load); assert.equal(state.data.id, 'B');
});
test('all four actual catalog single-detail adapters forward optional signal and keep anonymous strict DTO/identity checks', async t => {
  const h = harness(); t.after(h.dispose); const id = randomUUID(), businessId = randomUUID(), signal = new AbortController().signal;
  const cases = [['service', service(id)], ['staffMember', { id, branchId: randomUUID(), name: 'TEST ONLY Staff', bio: null, isBookable: true }], ['business', { id, name: 'TEST ONLY Business', slug: 'test-only', description: null, contactEmail: null, contactPhone: null }], ['branch', { id, businessId, name: 'TEST ONLY Branch', address: 'TEST ONLY address', timezone: 'Asia/Ho_Chi_Minh', district: { id: randomUUID(), name: 'TEST ONLY District', code: 'TEST' } }]];
  for (const [name, body] of cases) {
    const promise = h.catalog[name](id, { signal }); const index = h.calls.length - 1; assert.equal(h.calls[index].init.signal, signal); assert.equal(h.calls[index].init.credentials, 'omit'); assert.equal(h.calls[index].init.headers.has('Authorization'), false);
    h.reply(index, body); assert.equal((await promise).id, id);
  }
});
