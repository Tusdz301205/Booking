const { test } = require('node:test'), assert = require('node:assert/strict');
const { setup, session, input, receipt } = require('./booking-checkout-harness.cjs');
const tick = () => new Promise(resolve => setImmediate(resolve)), plain = value => JSON.parse(JSON.stringify(value));
test('checkout starts no command automatically and exposes stable immutable IDLE/Guest masks; stale session/lifetime actions cannot mint keys', async () => {
  const h = setup({ guest: true }), guest = h.actions(); assert.equal(h.store.getSnapshot().phase, 'SUSPENDED'); h.store.start();
  await guest.confirm(input()); assert.equal(guest.reset(), false); assert.equal(h.keys, 0); assert.equal(h.calls.length, 0);
  h.client.replaceApiSession(session()); assert.equal(h.store.getSnapshot().phase, 'IDLE'); const first = h.store.getSnapshot(); assert.equal(first, h.store.getSnapshot()); assert.equal(Object.isFrozen(first), true);
  const old = h.actions(); h.store.stop(); h.store.start(); await old.confirm(input()); assert.equal(old.reset(), false); assert.equal(h.keys, 0); await guest.retry(); assert.equal(h.keys, 0); h.store.stop(); assert.equal(h.timers.size, 0);
});
test('first confirmation captures once and installs singleflight before observers; immutable input and verifiedreceipt retained after CREATED without implicit navigation/list I/O', async () => {
  const h = setup(); h.store.start(); const actions = h.actions(), body = input(); let observed = false, nested;
  const off = h.store.subscribe(() => { if (h.store.getSnapshot().phase === 'SUBMITTING' && !observed) { observed = true; nested = actions.confirm(input()); assert.equal(actions.reset(), false); } });
  const pending = actions.confirm(body); assert.equal(pending, nested); assert.equal(actions.retry(), pending); assert.equal(h.keys, 1); assert.equal(h.calls.length, 0); body.contact.name = 'MUTATED'; await tick(); assert.equal(h.calls.length, 1);
  const value = receipt(); h.reply(0, value); await pending; const snapshot = h.store.getSnapshot(); assert.equal(snapshot.phase, 'CREATED'); assert.equal(snapshot.locked, true); assert.deepEqual(plain(snapshot.receipt), value); assert.equal(snapshot.input.contact.name, 'TEST ONLY A'); assert.equal(h.timers.size, 0);
  await actions.retry(); await actions.confirm(input()); assert.equal(h.calls.length, 1); assert.equal(h.keys, 1); assert.equal(snapshot, h.store.getSnapshot()); off(); h.store.stop();
});
test('network UNKNOWN locks reset/new commands, explicitretry uses originalbody/key, later4xx remainsUNKNOWN until realreceipt', async () => {
  const h = setup(); h.store.start(); const actions = h.actions(), pending = actions.confirm(input()); await tick(); h.calls[0].reject(Error('TEST ONLY lost')); await pending;
  assert.equal(h.store.getSnapshot().phase, 'UNKNOWN'); assert.equal(h.store.getSnapshot().locked, true); assert.equal(actions.reset(), false); await actions.confirm(input()); assert.equal(h.keys, 1); assert.equal(h.calls.length, 1);
  const retry = actions.retry(); await tick(); assert.equal(h.calls[1].init.body, h.calls[0].init.body); assert.equal(h.calls[1].init.headers.get('Idempotency-Key'), h.calls[0].init.headers.get('Idempotency-Key')); h.reply(1, {}, 409); await retry;
  assert.equal(h.store.getSnapshot().phase, 'UNKNOWN'); assert.equal(actions.reset(), false); const recover = actions.retry(); await tick(); h.reply(2, receipt()); await recover; assert.equal(h.store.getSnapshot().phase, 'CREATED'); assert.equal(h.keys, 1); h.store.stop();
});
test('known actual409 is REJECTED and can explicitlyreset for freshchoice, malformed preparation is NOT_SENT with no mintedkey', async () => {
  const h = setup(); h.store.start(); const a = h.actions(); await a.confirm({ ...input(), voucherCode: 'OLD' }); assert.equal(h.store.getSnapshot().phase, 'REJECTED'); assert.equal(h.store.getSnapshot().error.outcome, 'NOT_SENT'); assert.equal(h.keys, 0); assert.equal(h.calls.length, 0); assert.equal(a.reset(), true);
  const first = a.confirm(input()); await tick(); h.reply(0, { message: 'TEST ONLY capacity' }, 409); await first; const view = h.store.getSnapshot(); assert.equal(view.phase, 'REJECTED'); assert.equal(view.locked, false); assert.equal(view.error.status, 409); assert.equal(view.receipt, undefined);
  assert.equal(a.reset(), true); const second = a.confirm(input()); await tick(); assert.equal(h.keys, 2); assert.notEqual(h.calls[1].init.headers.get('Idempotency-Key'), h.calls[0].init.headers.get('Idempotency-Key')); h.reply(1, receipt()); await second; h.store.stop();
});
test('15s logical deadline settles immediately asUNKNOWN even if port ignores Abort; lateoldsuccess cannot overwrite a freshretry', async () => {
  const h = setup(); h.store.start(); const a = h.actions(), first = a.confirm(input()); await tick(); assert.equal(h.timers.size, 1); h.advance(15000); await first;
  assert.equal(h.store.getSnapshot().phase, 'UNKNOWN'); assert.equal(h.calls[0].init.signal.aborted, true); assert.equal(h.timers.size, 0); assert.equal(a.reset(), false);
  const second = a.retry(); await tick(); assert.equal(h.calls.length, 2); h.reply(0, receipt()); await tick(); assert.equal(h.store.getSnapshot().phase, 'SUBMITTING'); const correct = receipt(); h.reply(1, correct); await second; assert.deepEqual(plain(h.store.getSnapshot().receipt), correct); assert.equal(h.keys, 1); h.store.stop();
});
test('stop before queued dispatch isNOT_SENT/zeroI/O, start does not send and oldlifetime callbacks remain inactive', async () => {
  const h = setup(); h.store.start(); const old = h.actions(), pending = old.confirm(input()); h.store.stop(); await pending; await tick(); assert.equal(h.calls.length, 0); assert.equal(h.store.getSnapshot().phase, 'SUSPENDED'); h.store.start();
  assert.equal(h.store.getSnapshot().phase, 'REJECTED'); assert.equal(h.store.getSnapshot().error.outcome, 'NOT_SENT'); assert.equal(h.store.getSnapshot().locked, false); await old.retry(); assert.equal(old.reset(), false); assert.equal(h.calls.length, 0);
  const fresh = h.actions(); assert.equal(fresh.reset(), true); h.store.stop(); assert.equal(h.timers.size, 0);
});
test('stop after dispatch retainsUNKNOWN, masks data and aborts; restart explicitretry recovers samekey and ignoreslateoldbody', async () => {
  const h = setup(); h.store.start(); const old = h.actions(), first = old.confirm(input()); await tick(); h.store.stop(); await first; const hidden = h.store.getSnapshot(); assert.equal(hidden.phase, 'SUSPENDED'); assert.equal(hidden.locked, true); assert.equal(hidden.input, undefined); assert.equal(hidden.receipt, undefined); assert.equal(h.calls[0].init.signal.aborted, true); assert.equal(h.timers.size, 0);
  h.store.start(); assert.equal(h.store.getSnapshot().phase, 'UNKNOWN'); await old.retry(); assert.equal(h.calls.length, 1); const fresh = h.actions(), second = fresh.retry(); await tick(); h.reply(0, {}, 429, { 'Retry-After': '60' }); await tick(); assert.equal(h.store.getSnapshot().phase, 'SUBMITTING'); h.reply(1, receipt()); await second; assert.equal(h.store.getSnapshot().phase, 'CREATED'); assert.equal(h.keys, 1); assert.equal(h.store.getSnapshot().retryAt, null); h.store.stop();
});
test('account change while sent immediately masks command and logicallysettlesUNKNOWN; sameUserreauth onlynewbinding can retry originalattempt', async () => {
  const h = setup(); h.store.start(); const original = h.client.getApiSession(), old = h.actions(), first = old.confirm(input()); await tick(); h.client.replaceApiSession(session()); await first;
  const hidden = h.store.getSnapshot(); assert.equal(hidden.phase, 'SUSPENDED'); assert.equal(hidden.locked, true); assert.equal(hidden.input, undefined); assert.equal(hidden.error, null); const other = h.actions(); await other.confirm(input()); await other.retry(); assert.equal(other.reset(), false); assert.equal(h.calls.length, 1); assert.equal(h.keys, 1);
  h.reply(0, receipt()); await tick(); h.client.replaceApiSession({ ...session(), user: original.user }); assert.equal(h.store.getSnapshot().phase, 'UNKNOWN'); await old.retry(); assert.equal(h.calls.length, 1); const current = h.actions(), pending = current.retry(); await tick(); h.reply(1, receipt()); await pending; assert.equal(h.store.getSnapshot().phase, 'CREATED'); h.store.stop();
});
test('session change before queueddispatch can safelyreject NOT_SENT with no privatepost; ownerclock expiry aftersend cannot become safe rejection', async () => {
  const h = setup(); h.store.start(); const original = h.client.getApiSession(), old = h.actions(), pending = old.confirm(input()); h.client.replaceApiSession(session()); await pending; await tick(); assert.equal(h.calls.length, 0);
  h.client.replaceApiSession({ ...session(), user: original.user }); assert.equal(h.store.getSnapshot().error.outcome, 'NOT_SENT'); assert.equal(h.actions().reset(), true);
  const expiring = { ...h.client.getApiSession(), scopes: [{ role: 'CUSTOMER', businessId: null, branchId: null, expiresAt: new Date(h.now + 1000).toISOString() }] }; h.client.replaceApiSession(expiring);
  const sent = h.actions().confirm(input()); await tick(); h.advance(1000); h.reply(0, receipt()); await sent; assert.equal(h.store.getSnapshot().phase, 'SUSPENDED'); assert.equal(h.store.getSnapshot().locked, true);
  h.client.replaceApiSession({ ...session(), user: original.user }); assert.equal(h.store.getSnapshot().phase, 'UNKNOWN'); assert.equal(h.actions().reset(), false); h.store.stop();
});
test('known429 cooldown persists through reset/stop-start/newbinding; observers cannot bypass or recursivelynotify, expiry never auto-posts', async () => {
  const h = setup(); h.store.start(); const firstActions = h.actions(), pending = firstActions.confirm(input()); await tick(); h.reply(0, {}, 429, { 'Retry-After': '2' }); await pending; assert.equal(h.store.getSnapshot().retryAt, h.now + 2000); assert.equal(firstActions.reset(), true);
  let notes = 0; const off = h.store.subscribe(() => { if (++notes > 8) throw Error('Observer recursion'); void h.actions().confirm(input()); });
  await h.actions().confirm(input()); assert.equal(h.keys, 1); assert.equal(h.calls.length, 1); h.store.stop(); h.store.start(); await h.actions().confirm(input()); assert.equal(h.keys, 1); assert.equal(h.calls.length, 1); off();
  h.advance(2000); await tick(); assert.equal(h.calls.length, 1); const retry = h.actions().confirm(input()); await tick(); assert.equal(h.keys, 2); h.reply(1, receipt()); await retry; h.store.stop();
});
test('CREATED cannot be retried after unrelatedconsumer failure, only explicitreset makes a new command possible; old session callbacks cannot reset current receipt', async () => {
  const h = setup(); h.store.start(); const a = h.actions(), pending = a.confirm(input()); await tick(); const value = receipt(); h.reply(0, value); await pending;
  try { throw Error('TEST ONLY list refresh/navigation failed'); } catch {} await a.retry(); assert.equal(h.calls.length, 1); assert.deepEqual(plain(h.store.getSnapshot().receipt), value);
  const original = h.client.getApiSession(); h.client.replaceApiSession({ ...session(), user: original.user }); assert.equal(a.reset(), false); const current = h.actions(); assert.equal(current.reset(), true); assert.equal(h.store.getSnapshot().phase, 'IDLE'); assert.equal(h.store.getSnapshot().receipt, undefined); h.store.stop();
});
